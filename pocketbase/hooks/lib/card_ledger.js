// Razão do cartão de crédito (migração 0120): transforma as compras detalhadas da fatura em
// lançamentos (fin_transactions) na conta do cartão, conforme o dinheiro chega ao cartão.
//
// O débito da fatura no banco é uma transferência banco → cartão (Conciliação bancária). Esse
// dinheiro paga, primeiro, a dívida que o cartão já tinha quando a primeira fatura entrou no
// sistema (saldo anterior) e, depois, as compras detalhadas, da mais antiga para a mais nova.
// Cada compra paga vira uma saída na conta do cartão, com a categoria, o centro de custo, a
// campanha e o fornecedor da parte. Compra paga pela metade (pagamento parcial, mínimo) vira
// lançamento da parte paga; o resto espera o próximo pagamento. Estorno e cashback viram
// entrada (is_refund), que os relatórios descontam da despesa.
//
// Assim os relatórios da igreja seguem o caixa (só o que foi pago conta) e a conta do cartão
// nunca mostra mais despesa do que o dinheiro que saiu do banco. Se o pagamento for estornado,
// os lançamentos de compra mais novos são estornados até a conta voltar a fechar.
//
// Também calcula a situação do pagamento de cada fatura e acompanha o título dela.
// Usado por finance_cards.js (rotas e gatilho). Fica em lib/ para não carregar como hook.

const rules = require(`${__hooks}/lib/card_statement.js`)

const ymd = (s) => String(s || '').slice(0, 10)
const todayBrt = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

function lockedUntil(app, churchId) {
  try {
    const rows = app.findRecordsByFilter(
      'fin_closings',
      "church_id = {:c} && status = 'FECHADO'",
      '-month',
      1,
      0,
      { c: churchId },
    )
    return rows.length ? rows[0].getString('month') : ''
  } catch (_) {
    return ''
  }
}

const isLocked = (locked, day) => !!locked && String(day || '').slice(0, 7) <= locked

/** Efeito de um lançamento no saldo da conta do cartão. */
function effect(tx, accountId) {
  if (tx.getString('status') !== 'CONFIRMADO') return 0
  const v = tx.getInt('amount_cents')
  const type = tx.getString('type')
  if (type === 'TRANSFERENCIA') {
    let out = 0
    if (tx.getString('to_account_id') === accountId) out += v
    if (tx.getString('account_id') === accountId) out -= v
    return out
  }
  if (tx.getString('account_id') !== accountId) return 0
  return type === 'ENTRADA' ? v : -v
}

function statementsOf(app, accountId) {
  try {
    return app.findRecordsByFilter(
      'fin_card_statements',
      'account_id = {:a}',
      'due_date,created',
      0,
      0,
      { a: accountId },
    )
  } catch (_) {
    return []
  }
}

/** Dívida do cartão quando a primeira fatura entrou no sistema. */
function openingDebt(account, statements) {
  if (!statements.length) return 0
  const first = statements[0]
  if (first.getBool('previous_settled_old')) return 0
  // Saldo inicial negativo cadastrado na conta já representa essa dívida
  if (account.getInt('opening_balance_cents') < 0) return 0
  return Math.max(0, first.getInt('previous_balance_cents'))
}

/** Novo de cada fatura: as linhas, sem os pagamentos. */
function newCents(app, statementId) {
  let sum = 0
  try {
    const lines = app.findRecordsByFilter(
      'fin_card_lines',
      'statement_id = {:s}',
      '',
      0,
      0,
      { s: statementId },
    )
    for (const l of lines) {
      if (l.getString('kind') !== 'PAGAMENTO') sum += l.getInt('amount_cents')
    }
  } catch (_) {}
  return sum
}

/**
 * Acerta a conta do cartão. Devolve { created, voided, available_cents, paid_cents,
 * errors: [texto] }. Nunca lança erro: o que não deu certo volta em errors.
 */
function settle(app, accountId, actorId) {
  const out = { created: 0, voided: 0, available_cents: 0, paid_cents: 0, errors: [] }
  let account = null
  try {
    account = app.findRecordById('fin_accounts', accountId)
  } catch (_) {
    return out
  }
  if (account.getString('kind') !== 'CARTAO') return out
  const churchId = account.getString('church_id')
  // Quem fica como autor dos lançamentos das compras: quem fez a ação, ou um MASTER
  if (!actorId) {
    try {
      const ms = app.findRecordsByFilter(
        'church_members',
        "church_id = {:c} && role = 'MASTER' && is_active = true",
        'created',
        1,
        0,
        { c: churchId },
      )
      actorId = ms.length ? ms[0].getString('user_id') : ''
    } catch (_) {}
  }
  const statements = statementsOf(app, accountId)
  const debt = openingDebt(account, statements)
  const locked = lockedUntil(app, churchId)

  let txs = []
  try {
    txs = app.findRecordsByFilter(
      'fin_transactions',
      "church_id = {:c} && (account_id = {:a} || to_account_id = {:a}) && status = 'CONFIRMADO'",
      'date,created',
      0,
      0,
      { c: churchId, a: accountId },
    )
  } catch (_) {}

  let ledger = account.getInt('opening_balance_cents')
  let paidIn = 0
  let lastPayment = ''
  const materialized = []
  for (const tx of txs) {
    ledger += effect(tx, accountId)
    if (tx.getString('type') === 'TRANSFERENCIA' && tx.getString('to_account_id') === accountId) {
      paidIn += tx.getInt('amount_cents')
      if (ymd(tx.getString('date')) > lastPayment) lastPayment = ymd(tx.getString('date'))
    }
    if (tx.getString('type') === 'TRANSFERENCIA' && tx.getString('account_id') === accountId) {
      paidIn -= tx.getInt('amount_cents')
    }
    if (tx.getString('card_split_id')) {
      materialized.push({
        id: tx.id,
        split_id: tx.getString('card_split_id'),
        amount_cents: tx.getInt('amount_cents'),
        kind: tx.getString('type'),
        date: ymd(tx.getString('date')),
        created: tx.getString('created'),
      })
    }
  }
  const available = ledger - debt
  out.paid_cents = paidIn

  // Partes detalhadas das linhas (as pendentes e contestadas esperam)
  let splits = []
  try {
    splits = app.findRecordsByFilter(
      'fin_card_splits',
      "account_id = {:a} && line_id.status = 'DETALHADA'",
      'purchase_date,seq',
      0,
      0,
      { a: accountId },
    )
  } catch (_) {}
  // O que já virou lançamento, por parte (pelos lançamentos, a fonte da verdade)
  const paidBy = {}
  for (const m of materialized) paidBy[m.split_id] = (paidBy[m.split_id] || 0) + m.amount_cents
  const parts = splits.map((s) => ({
    id: s.id,
    amount_cents: s.getInt('amount_cents'),
    paid_cents: paidBy[s.id] || 0,
    date: ymd(s.getString('purchase_date')),
    seq: s.getInt('seq'),
  }))
  // Lançamentos de partes que deixaram de existir ou voltaram a pendente: estorna
  const alive = {}
  for (const s of splits) alive[s.id] = true
  const orphans = materialized.filter((m) => !alive[m.split_id])
  let avail = available
  const voidTx = (id, reason) => {
    try {
      const tx = app.findRecordById('fin_transactions', id)
      if (isLocked(locked, ymd(tx.getString('date')))) {
        out.errors.push(
          'O lançamento de ' + ymd(tx.getString('date')) + ' está num mês fechado e não foi estornado.',
        )
        return false
      }
      tx.set('status', 'ESTORNADO')
      tx.set('void_reason', reason)
      app.save(tx)
      out.voided++
      return true
    } catch (err) {
      out.errors.push(String(err))
      return false
    }
  }
  for (const o of orphans) {
    if (voidTx(o.id, 'A compra no cartão voltou a ficar pendente ou foi detalhada de outro jeito.')) {
      avail += o.kind === 'SAIDA' ? o.amount_cents : -o.amount_cents
    }
  }

  const plan = rules.allocate(
    avail,
    parts,
    materialized.filter((m) => alive[m.split_id]),
  )
  for (const id of plan.voids) {
    voidTx(id, 'O pagamento da fatura do cartão foi desfeito.')
  }

  if (plan.creates.length) {
    const byId = {}
    for (const s of splits) byId[s.id] = s
    const lineCache = {}
    const lineOf = (id) => {
      if (!lineCache[id]) {
        try {
          lineCache[id] = app.findRecordById('fin_card_lines', id)
        } catch (_) {
          lineCache[id] = null
        }
      }
      return lineCache[id]
    }
    let day = lastPayment || todayBrt()
    if (isLocked(locked, day)) day = todayBrt()
    const col = app.findCollectionByNameOrId('fin_transactions')
    for (const c of plan.creates) {
      const s = byId[c.split_id]
      if (!s) continue
      const line = lineOf(s.getString('line_id'))
      if (!line) continue
      const purchase = ymd(s.getString('purchase_date') || line.getString('date'))
      // Crédito: data da própria linha (se o mês estiver aberto)
      let date = c.kind === 'ENTRADA' ? purchase : day
      if (isLocked(locked, date)) date = isLocked(locked, day) ? todayBrt() : day
      const tx = new Record(col)
      tx.set('church_id', churchId)
      tx.set('type', c.kind)
      tx.set('date', date + ' 12:00:00.000Z')
      tx.set('amount_cents', c.amount_cents)
      const desc = s.getString('description') || line.getString('description')
      tx.set('description', String(desc).slice(0, 200))
      tx.set('account_id', accountId)
      tx.set('category_id', s.getString('category_id'))
      tx.set('cost_center_id', s.getString('cost_center_id'))
      tx.set('campaign_id', s.getString('campaign_id'))
      tx.set('supplier_id', s.getString('supplier_id'))
      tx.set('payment_method', 'CARTAO')
      tx.set('status', 'CONFIRMADO')
      tx.set('created_by', actorId)
      tx.set('card_line_id', line.id)
      tx.set('card_split_id', s.id)
      tx.set('purchase_date', purchase + ' 12:00:00.000Z')
      // Estorno de compra (categoria de despesa): desconta a despesa nos relatórios. Crédito
      // numa categoria de entrada (cashback que a igreja trata como receita) é entrada comum.
      let expenseCat = true
      try {
        expenseCat =
          app.findRecordById('fin_categories', s.getString('category_id')).getString('direction') ===
          'SAIDA'
      } catch (_) {}
      tx.set('is_refund', c.kind === 'ENTRADA' && expenseCat)
      const partial = Math.abs(s.getInt('amount_cents')) !== c.amount_cents
      tx.set(
        'notes',
        ('Cartão final ' +
          (line.getString('last4') || '----') +
          ' · compra de ' +
          purchase.slice(8, 10) +
          '/' +
          purchase.slice(5, 7) +
          '/' +
          purchase.slice(0, 4) +
          (partial ? ' · parte paga' : '')).slice(0, 500),
      )
      try {
        app.save(tx)
        out.created++
      } catch (err) {
        out.errors.push('Não foi possível lançar "' + desc + '": ' + err)
      }
    }
  }

  // Quanto de cada parte e de cada linha já foi pago
  try {
    const now = {}
    const fresh = app.findRecordsByFilter(
      'fin_transactions',
      "account_id = {:a} && card_split_id != '' && status = 'CONFIRMADO'",
      '',
      0,
      0,
      { a: accountId },
    )
    for (const t of fresh) {
      const k = t.getString('card_split_id')
      now[k] = (now[k] || 0) + t.getInt('amount_cents')
    }
    const lineSum = {}
    for (const s of splits) {
      const v = now[s.id] || 0
      const lid = s.getString('line_id')
      lineSum[lid] = (lineSum[lid] || 0) + v
      if (s.getInt('paid_cents') !== v) {
        s.set('paid_cents', v)
        app.saveNoValidate(s)
      }
    }
    for (const lid of Object.keys(lineSum)) {
      try {
        const l = app.findRecordById('fin_card_lines', lid)
        if (l.getInt('paid_cents') !== lineSum[lid]) {
          l.set('paid_cents', lineSum[lid])
          app.saveNoValidate(l)
        }
      } catch (_) {}
    }
  } catch (err) {
    out.errors.push(String(err))
  }

  // Situação do pagamento de cada fatura e o título dela
  const st = rules.paymentStatus(
    debt,
    paidIn,
    statements.map((s) => ({
      id: s.id,
      new_cents: newCents(app, s.id),
      total_cents: s.getInt('total_cents'),
    })),
  )
  for (const s of statements) {
    const r = st[s.id]
    if (!r) continue
    const changed =
      s.getString('payment_status') !== r.status || s.getInt('paid_cents') !== r.paid_cents
    if (changed) {
      s.set('payment_status', r.status)
      s.set('paid_cents', r.paid_cents)
      s.set('paid_at', r.status === 'PAGA' && lastPayment ? lastPayment + ' 12:00:00.000Z' : '')
      try {
        app.saveNoValidate(s)
      } catch (_) {}
    }
    const billId = s.getString('bill_id')
    if (!billId) continue
    try {
      const bill = app.findRecordById('fin_bills', billId)
      if (bill.getString('status') === 'CANCELADO') continue
      const want = r.status === 'PAGA' ? 'PAGO' : 'ABERTO'
      if (
        bill.getString('status') !== want ||
        bill.getInt('settled_cents') !== r.paid_cents
      ) {
        bill.set('status', want)
        bill.set('settled_cents', r.paid_cents)
        bill.set('paid_amount_cents', r.paid_cents)
        bill.set('paid_at', want === 'PAGO' && lastPayment ? lastPayment + ' 12:00:00.000Z' : '')
        bill.set('paid_account_id', want === 'PAGO' ? account.getString('pay_account_id') : '')
        app.saveNoValidate(bill)
      }
    } catch (_) {}
  }

  out.available_cents = plan.left_cents
  return out
}

/** Dívida do cartão agora: compras e encargos das faturas menos o que já foi pago. */
function debtOf(app, accountId) {
  let account = null
  try {
    account = app.findRecordById('fin_accounts', accountId)
  } catch (_) {
    return 0
  }
  const statements = statementsOf(app, accountId)
  let owed = openingDebt(account, statements)
  for (const s of statements) owed += newCents(app, s.id)
  // Compras lançadas antes da fatura (comprovante) também já são dívida
  try {
    const waiting = app.findRecordsByFilter(
      'fin_card_lines',
      "account_id = {:a} && statement_id = '' && status = 'AGUARDANDO'",
      '',
      0,
      0,
      { a: accountId },
    )
    for (const l of waiting) owed += l.getInt('amount_cents')
  } catch (_) {}
  let paid = 0
  try {
    const txs = app.findRecordsByFilter(
      'fin_transactions',
      "type = 'TRANSFERENCIA' && status = 'CONFIRMADO' && (to_account_id = {:a} || account_id = {:a})",
      '',
      0,
      0,
      { a: accountId },
    )
    for (const t of txs) {
      if (t.getString('to_account_id') === accountId) paid += t.getInt('amount_cents')
      if (t.getString('account_id') === accountId) paid -= t.getInt('amount_cents')
    }
  } catch (_) {}
  return owed - paid
}

module.exports = { settle: settle, debtOf: debtOf, lockedUntil: lockedUntil, isLocked: isLocked }
