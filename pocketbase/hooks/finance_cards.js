// Cartão de crédito com as compras da fatura detalhadas (migração 0120, pedido do Pedro,
// 29/12/2026). Desenho e regras: Doc "Cartão de crédito: compras detalhadas na conciliação".
//
// POST /backend/v1/finance/cards/{action}
//
//   summary        { church_id }  dívida e pendências de cada cartão                (ver)
//   import         { account_id, source, file_name, due_date, closing_date, period_start,
//                    period_end, previous_balance_cents, total_cents, minimum_cents,
//                    previous_settled_old, lines: [{ date, description, amount_cents, last4,
//                    currency, amount_original_cents, fx_rate }] }  (+ arquivo em "file")
//                  A fatura só entra se fechar no centavo: saldo anterior + linhas = total.
//                  Cada linha é classificada (compra, parcela, estorno, encargo...), ligada à
//                  compra lançada antes pelo comprovante, ao parcelamento, à regra aprendida e
//                  às categorias de encargo do cartão. Cria o título a pagar da fatura. (alterar)
//   parse_pdf      { account_id, pdf_b64 }  a IA lê o PDF da fatura e devolve o que leu, para
//                  a pessoa conferir antes de importar                              (alterar)
//   detail         { line_id, splits: [{ category_id, cost_center_id, campaign_id,
//                    supplier_id, description, amount_cents }], is_asset, save_rule, plan }
//                  As partes somam a linha. Linha já paga: só muda a classificação. (alterar)
//   accept         { statement_id, line_ids? }  aceita as sugestões                 (alterar)
//   ask_ai         { statement_id }  pede as sugestões da IA de novo                 (alterar)
//   link_credit    { line_id, related_line_id }  estorno herda a classificação da compra
//   dispute        { line_id, protocol, undo }  compra que ninguém reconhece          (alterar)
//   receipt        { line_id } + arquivo "file"  comprovante da compra     (alterar, portador)
//   justify        { line_id, reason }  compra sem comprovante, com o motivo   (alterar, portador)
//   approve        { line_id }  aprova compra acima do limite              (aprovar, não o portador)
//   review         { statement_id }  fatura conferida (tudo detalhado, política cumprida)
//   reopen         { statement_id, reason }  volta para conferência                  (MASTER)
//   discard        { statement_id }  apaga uma fatura importada errada, se nada foi pago
//   capture        { card_id, date, amount_cents, description, splits? } + arquivo "file"
//                  compra lançada na hora pelo portador; espera a fatura     (portador, alterar)
//   drop_capture   { line_id }  apaga uma compra lançada que ainda espera a fatura
//   plan_cancel    { plan_id }  parcelamento quitado antes ou cancelado              (alterar)
//   convert_old    { transaction_id, card_account_id }  saída antiga de fatura no banco vira
//                  pagamento da fatura (transferência banco → cartão)              (alterar)
//   settle         { account_id }  refaz as contas do cartão                          (alterar)
//
// Chaves: financeiro.cartoes.ver, .alterar, .aprovar, .portador; congregação da conta do cartão.
// Os lançamentos das compras são criados pelo servidor conforme o pagamento chega ao cartão
// (lib/card_ledger.js).

routerAdd(
  'POST',
  '/backend/v1/finance/cards/{action}',
  (e) => {
    const rules = require(`${__hooks}/lib/card_statement.js`)
    const ledger = require(`${__hooks}/lib/card_ledger.js`)
    const auth = e.auth
    if (!auth) return e.json(401, { message: 'Não autorizado' })
    const action = e.request.pathValue('action')
    let body = e.requestInfo().body || {}
    if (typeof body.payload === 'string') {
      try {
        body = JSON.parse(body.payload) || {}
      } catch (_) {
        return e.json(400, { message: 'Dados inválidos.' })
      }
    }
    const userName = String(auth.getString('name') || auth.getString('email') || '').slice(0, 200)
    const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
    const pbDay = (s) => String(s).slice(0, 10) + ' 12:00:00.000Z'
    const ymd = (s) => String(s || '').slice(0, 10)
    const nowIso = () => new Date().toISOString().replace('T', ' ')
    const findOr = (col, id) => {
      if (!id) return null
      try {
        return $app.findRecordById(col, String(id))
      } catch (_) {
        return null
      }
    }
    const money = (c) => {
      const n = c < 0
      const a = Math.abs(c)
      return (
        (n ? '-R$ ' : 'R$ ') +
        String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') +
        ',' +
        String(a % 100).padStart(2, '0')
      )
    }
    const brDate = (d) => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4)

    const memberCache = {}
    const memberOf = (churchId) => {
      if (memberCache[churchId] !== undefined) return memberCache[churchId]
      let m = null
      try {
        const rows = $app.findRecordsByFilter(
          'church_members',
          'church_id = {:c} && user_id = {:u} && is_active = true',
          '',
          1,
          0,
          { c: churchId, u: auth.id },
        )
        m = rows.length ? rows[0] : null
      } catch (_) {}
      let perms = []
      let cong = []
      if (m) {
        try {
          perms = JSON.parse(m.getString('permissions') || '[]') || []
          cong = JSON.parse(m.getString('cong_financeiro') || '[]') || []
        } catch (_) {}
      }
      memberCache[churchId] = m
        ? { master: m.getString('role') === 'MASTER', perms: perms, cong: cong }
        : null
      return memberCache[churchId]
    }
    // Pode fazer `key` neste cartão? (MASTER pode tudo; quem altera também vê)
    const can = (account, key) => {
      if (!account) return false
      const m = memberOf(account.getString('church_id'))
      if (!m) return false
      if (m.master) return true
      const keys =
        key === 'ver'
          ? ['financeiro.cartoes.ver', 'financeiro.cartoes.alterar', 'financeiro.cartoes.aprovar']
          : ['financeiro.cartoes.' + key]
      if (!keys.some((k) => m.perms.indexOf(k) !== -1 || m.perms.indexOf('*') !== -1)) return false
      const c = account.getString('congregation')
      return m.cong.indexOf('*') !== -1 || !c || m.cong.indexOf(c) !== -1
    }
    const isMaster = (churchId) => {
      const m = memberOf(churchId)
      return !!(m && m.master)
    }
    // Portador do cartão da linha (pode lançar, anexar e justificar as compras dele)
    const isHolder = (line) => {
      const cardId = line.getString('card_id')
      if (!cardId) return false
      const card = findOr('fin_cards', cardId)
      if (!card || card.getString('holder_user_id') !== auth.id) return false
      const m = memberOf(line.getString('church_id'))
      return !!(m && (m.master || m.perms.indexOf('financeiro.cartoes.portador') !== -1))
    }
    const cardAccount = (id) => {
      const a = findOr('fin_accounts', id)
      return a && a.getString('kind') === 'CARTAO' ? a : null
    }
    const settleNow = (accountId) => {
      try {
        return ledger.settle($app, accountId, auth.id)
      } catch (err) {
        console.log('cartões: settle falhou: ' + err)
        return { errors: [String(err)] }
      }
    }
    const statementOpen = (line) => {
      const sid = line.getString('statement_id')
      if (!sid) return true
      const st = findOr('fin_card_statements', sid)
      return !!st && st.getString('status') === 'CONFERINDO'
    }

    // Confere as partes vindas da tela (cadastros da mesma igreja, categoria que não é grupo)
    const cleanSplits = (churchId, lineCents, raw) => {
      const msg = rules.checkSplits(lineCents, raw)
      if (msg) return { error: msg }
      const out = []
      for (const s of raw) {
        const cat = findOr('fin_categories', s.category_id)
        if (!cat || cat.getString('church_id') !== churchId) return { error: 'Categoria inválida.' }
        if (cat.getBool('is_group')) return { error: 'Escolha uma categoria, não um grupo.' }
        const rel = {}
        for (const [field, col] of [
          ['cost_center_id', 'fin_cost_centers'],
          ['campaign_id', 'fin_campaigns'],
          ['supplier_id', 'fin_suppliers'],
        ]) {
          const id = String(s[field] || '')
          if (!id) {
            rel[field] = ''
            continue
          }
          const r = findOr(col, id)
          if (!r || r.getString('church_id') !== churchId) return { error: 'Cadastro inválido.' }
          rel[field] = id
        }
        out.push({
          category_id: cat.id,
          cost_center_id: rel.cost_center_id,
          campaign_id: rel.campaign_id,
          supplier_id: rel.supplier_id,
          description: String(s.description || '').slice(0, 200),
          amount_cents: parseInt(s.amount_cents, 10),
        })
      }
      return { splits: out }
    }

    // Grava as partes da linha. Linha com parte já paga: só a classificação muda (e os
    // lançamentos dela acompanham).
    const writeSplits = (txApp, line, splits) => {
      const old = txApp.findRecordsByFilter(
        'fin_card_splits',
        'line_id = {:l}',
        'seq',
        0,
        0,
        { l: line.id },
      )
      const paid = old.some((s) => s.getInt('paid_cents') > 0)
      if (paid) {
        if (
          old.length !== splits.length ||
          old.some((s, i) => s.getInt('amount_cents') !== splits[i].amount_cents)
        ) {
          throw new Error(
            'Esta compra já foi paga: dá para trocar a categoria, o centro de custo, a campanha e o fornecedor, mas não os valores das partes.',
          )
        }
        old.forEach((s, i) => {
          const n = splits[i]
          for (const f of ['category_id', 'cost_center_id', 'campaign_id', 'supplier_id', 'description']) {
            s.set(f, n[f])
          }
          txApp.save(s)
          const txs = txApp.findRecordsByFilter(
            'fin_transactions',
            "card_split_id = {:s} && status = 'CONFIRMADO'",
            '',
            0,
            0,
            { s: s.id },
          )
          for (const t of txs) {
            t.set('category_id', n.category_id)
            t.set('cost_center_id', n.cost_center_id)
            t.set('campaign_id', n.campaign_id)
            t.set('supplier_id', n.supplier_id)
            if (n.description) t.set('description', n.description)
            txApp.save(t)
          }
        })
        return
      }
      for (const s of old) txApp.delete(s)
      const col = txApp.findCollectionByNameOrId('fin_card_splits')
      splits.forEach((n, i) => {
        const s = new Record(col)
        s.set('church_id', line.getString('church_id'))
        s.set('account_id', line.getString('account_id'))
        s.set('line_id', line.id)
        s.set('seq', i)
        for (const f of ['category_id', 'cost_center_id', 'campaign_id', 'supplier_id', 'description']) {
          s.set(f, n[f])
        }
        s.set('amount_cents', n.amount_cents)
        s.set('paid_cents', 0)
        s.set('purchase_date', pbDay(ymd(line.getString('date'))))
        txApp.save(s)
      })
    }

    // Regra aprendida (mesma coleção das regras da conciliação, na conta do cartão)
    const ruleCode = (merchant) => ('CARTAO:' + merchant).slice(0, 80)
    const findRule = (accountId, direction, merchant) => {
      if (!merchant) return null
      try {
        const rows = $app.findRecordsByFilter(
          'fin_reconcile_rules',
          "account_id = {:a} && direction = {:d} && match_code = {:m} && counterparty = ''",
          '',
          1,
          0,
          { a: accountId, d: direction, m: ruleCode(merchant) },
        )
        return rows.length ? rows[0] : null
      } catch (_) {
        return null
      }
    }
    const learnRule = (txApp, line, split) => {
      const merchant = line.getString('merchant_norm')
      if (!merchant) return
      const direction = line.getInt('amount_cents') > 0 ? 'SAIDA' : 'ENTRADA'
      let rule = null
      try {
        const rows = txApp.findRecordsByFilter(
          'fin_reconcile_rules',
          "account_id = {:a} && direction = {:d} && match_code = {:m} && counterparty = ''",
          '',
          1,
          0,
          { a: line.getString('account_id'), d: direction, m: ruleCode(merchant) },
        )
        rule = rows.length ? rows[0] : null
      } catch (_) {}
      const same =
        rule &&
        rule.getString('category_id') === split.category_id &&
        rule.getString('cost_center_id') === split.cost_center_id &&
        rule.getString('campaign_id') === split.campaign_id &&
        rule.getString('supplier_id') === split.supplier_id
      if (!rule) {
        rule = new Record(txApp.findCollectionByNameOrId('fin_reconcile_rules'))
        rule.set('church_id', line.getString('church_id'))
        rule.set('account_id', line.getString('account_id'))
        rule.set('direction', direction)
        rule.set('match_code', ruleCode(merchant))
        rule.set('counterparty', '')
        rule.set('action', 'LANCAR')
        rule.set('hits', 0)
      } else if (!same) {
        // Fez diferente: a regra muda e perde o "conciliar sozinho"
        rule.set('auto', false)
      }
      rule.set('category_id', split.category_id)
      rule.set('cost_center_id', split.cost_center_id)
      rule.set('campaign_id', split.campaign_id)
      rule.set('supplier_id', split.supplier_id)
      rule.set('payment_method', 'CARTAO')
      rule.set('example', String(line.getString('description')).slice(0, 300))
      rule.set('hits', (rule.getInt('hits') || 0) + 1)
      rule.set('last_used_at', nowIso())
      txApp.save(rule)
    }

    // ================= resumo =================
    if (action === 'summary') {
      const churchId = String(body.church_id || '')
      const m = memberOf(churchId)
      if (!m) return e.json(403, { message: 'Sem acesso.' })
      let accounts = []
      try {
        accounts = $app.findRecordsByFilter(
          'fin_accounts',
          "church_id = {:c} && kind = 'CARTAO'",
          'name',
          0,
          0,
          { c: churchId },
        )
      } catch (_) {}
      const out = []
      for (const a of accounts) {
        if (!can(a, 'ver')) continue
        const count = (filter) => {
          try {
            return $app.countRecords('fin_card_lines', $dbx.exp(filter, { a: a.id }))
          } catch (_) {
            return 0
          }
        }
        let last = null
        try {
          const rows = $app.findRecordsByFilter(
            'fin_card_statements',
            'account_id = {:a}',
            '-due_date',
            1,
            0,
            { a: a.id },
          )
          last = rows.length ? rows[0] : null
        } catch (_) {}
        out.push({
          account_id: a.id,
          debt_cents: ledger.debtOf($app, a.id),
          pending_lines: count("account_id = {:a} AND status = 'PENDENTE'"),
          waiting_lines: count("account_id = {:a} AND status = 'AGUARDANDO'"),
          disputed_lines: count("account_id = {:a} AND status = 'CONTESTADA'"),
          last_statement: last
            ? {
                id: last.id,
                reference_month: last.getString('reference_month'),
                due_date: ymd(last.getString('due_date')),
                total_cents: last.getInt('total_cents'),
                status: last.getString('status'),
                payment_status: last.getString('payment_status'),
                paid_cents: last.getInt('paid_cents'),
              }
            : null,
        })
      }
      return e.json(200, { cards: out })
    }

    // ================= importar a fatura =================
    if (action === 'import') {
      const account = cardAccount(body.account_id)
      if (!account) return e.json(404, { message: 'Cartão não encontrado.' })
      if (!can(account, 'alterar')) {
        return e.json(403, { message: 'Só quem cuida dos cartões pode importar a fatura.' })
      }
      const churchId = account.getString('church_id')
      const lines = Array.isArray(body.lines) ? body.lines : []
      if (!isYmd(body.due_date)) return e.json(400, { message: 'Informe o vencimento da fatura.' })
      if (lines.length === 0) return e.json(400, { message: 'A fatura não tem linhas.' })
      if (lines.length > 2000) return e.json(400, { message: 'No máximo 2000 linhas por fatura.' })
      for (const l of lines) {
        const v = parseInt(l.amount_cents, 10)
        if (!isYmd(l.date) || !Number.isInteger(v) || v === 0 || !String(l.description || '').trim()) {
          return e.json(400, { message: 'Linha inválida na fatura: ' + String(l.description || '').slice(0, 60) })
        }
        if (l.last4 && !/^\d{4}$/.test(String(l.last4))) {
          return e.json(400, { message: 'Use só os 4 últimos números do cartão.' })
        }
      }
      const previous = parseInt(body.previous_balance_cents, 10) || 0
      const total = parseInt(body.total_cents, 10)
      if (!Number.isInteger(total)) return e.json(400, { message: 'Informe o total da fatura.' })
      const eq = rules.checkEquation(
        previous,
        lines.map((l) => ({ description: l.description, amount_cents: parseInt(l.amount_cents, 10) })),
        total,
      )
      if (eq.diff_cents !== 0) {
        return e.json(400, {
          message:
            'A fatura não fecha: saldo anterior ' +
            money(previous) +
            ' + linhas = ' +
            money(eq.expected_total_cents) +
            ', e o total é ' +
            money(total) +
            ' (diferença de ' +
            money(eq.diff_cents) +
            '). Confira se faltou alguma linha.',
          equation: eq,
        })
      }
      const ref = rules.referenceMonth(body.due_date)
      try {
        const dup = $app.findRecordsByFilter(
          'fin_card_statements',
          'account_id = {:a} && reference_month = {:r}',
          '',
          1,
          0,
          { a: account.id, r: ref },
        )
        if (dup.length) {
          return e.json(400, {
            message: 'A fatura com vencimento em ' + ref.slice(5, 7) + '/' + ref.slice(0, 4) + ' já foi importada.',
          })
        }
      } catch (_) {}
      const warnings = []
      let prevSt = null
      try {
        const rows = $app.findRecordsByFilter(
          'fin_card_statements',
          'account_id = {:a} && due_date < {:d}',
          '-due_date',
          1,
          0,
          { a: account.id, d: pbDay(body.due_date) },
        )
        prevSt = rows.length ? rows[0] : null
      } catch (_) {}
      if (prevSt && prevSt.getInt('total_cents') !== previous) {
        warnings.push(
          'O saldo anterior (' +
            money(previous) +
            ') é diferente do total da fatura anterior (' +
            money(prevSt.getInt('total_cents')) +
            '). Confira se não faltou uma fatura.',
        )
      }

      // Cartões (portadores) pelos 4 últimos números
      const cardByLast4 = {}
      try {
        for (const c of $app.findRecordsByFilter('fin_cards', 'account_id = {:a}', '', 0, 0, { a: account.id })) {
          cardByLast4[c.getString('last4')] = c
        }
      } catch (_) {}
      const unknown = {}
      const chargeCat = {
        ANUIDADE: account.getString('card_fee_category_id'),
        TARIFA: account.getString('card_fee_category_id'),
        JUROS: account.getString('card_interest_category_id'),
        MULTA: account.getString('card_interest_category_id'),
        IOF: account.getString('card_iof_category_id'),
        CASHBACK: account.getString('card_cashback_category_id'),
      }

      let statementId = ''
      const counts = { lines: 0, detailed: 0, suggested: 0, captured: 0, plans: 0 }
      try {
        $app.runInTransaction((txApp) => {
          const st = new Record(txApp.findCollectionByNameOrId('fin_card_statements'))
          st.set('church_id', churchId)
          st.set('account_id', account.id)
          st.set('reference_month', ref)
          if (isYmd(body.period_start)) st.set('period_start', pbDay(body.period_start))
          if (isYmd(body.period_end)) st.set('period_end', pbDay(body.period_end))
          if (isYmd(body.closing_date)) st.set('closing_date', pbDay(body.closing_date))
          st.set('due_date', pbDay(body.due_date))
          st.set('previous_balance_cents', previous)
          st.set('previous_settled_old', body.previous_settled_old === true && !prevSt)
          st.set('payments_cents', eq.payments_cents)
          st.set('purchases_cents', eq.purchases_cents)
          st.set('credits_cents', eq.credits_cents)
          st.set('charges_cents', eq.charges_cents)
          st.set('total_cents', total)
          st.set('minimum_cents', Math.max(0, parseInt(body.minimum_cents, 10) || 0))
          st.set('status', 'CONFERINDO')
          st.set('payment_status', total > 0 ? 'EM_ABERTO' : 'PAGA')
          const src = String(body.source || '')
          st.set('source', ['PDF', 'OFX', 'CSV', 'DIGITADA'].indexOf(src) !== -1 ? src : 'DIGITADA')
          st.set('file_name', String(body.file_name || '').slice(0, 200))
          st.set('imported_by_name', userName)
          if (warnings.length) st.set('notes', warnings.join(' ').slice(0, 1000))
          try {
            const files = e.findUploadedFiles('file') || []
            if (files.length) st.set('file', files[0])
          } catch (_) {}
          txApp.save(st)
          statementId = st.id

          const linesCol = txApp.findCollectionByNameOrId('fin_card_lines')
          const splitsCol = txApp.findCollectionByNameOrId('fin_card_splits')
          const usedCaptures = {}
          const seenFp = {}
          const foreign = []
          const saveSplits = (line, parts) => {
            parts.forEach((p, i) => {
              const s = new Record(splitsCol)
              s.set('church_id', churchId)
              s.set('account_id', account.id)
              s.set('line_id', line.id)
              s.set('seq', i)
              for (const f of ['category_id', 'cost_center_id', 'campaign_id', 'supplier_id', 'description']) {
                s.set(f, String(p[f] || ''))
              }
              s.set('amount_cents', parseInt(p.amount_cents, 10))
              s.set('paid_cents', 0)
              s.set('purchase_date', pbDay(ymd(line.getString('date'))))
              txApp.save(s)
            })
          }
          lines.forEach((raw, idx) => {
            const amount = parseInt(raw.amount_cents, 10)
            const desc = String(raw.description).trim().slice(0, 300)
            const last4 = String(raw.last4 || '')
            const kind = rules.kindOf(desc, amount)
            const merchant = rules.merchantOf(desc)
            const inst = rules.installmentOf(desc)
            const base = rules.fingerprint({ last4: last4, date: raw.date, amount_cents: amount, description: desc }, 0)
            seenFp[base] = (seenFp[base] || 0) + 1
            const fp = rules.fingerprint(
              { last4: last4, date: raw.date, amount_cents: amount, description: desc },
              seenFp[base] - 1,
            )
            const card = last4 ? cardByLast4[last4] : null
            if (last4 && !card) unknown[last4] = true

            // Compra lançada antes pelo comprovante: mesmo valor, até 3 dias, mesmo cartão
            let line = null
            if (amount > 0 && (kind === 'COMPRA' || kind === 'PARCELA')) {
              const from = new Date(new Date(raw.date + 'T12:00:00Z').getTime() - 3 * 86400000)
              const to = new Date(new Date(raw.date + 'T12:00:00Z').getTime() + 3 * 86400000)
              try {
                const caps = txApp.findRecordsByFilter(
                  'fin_card_lines',
                  "account_id = {:a} && statement_id = '' && status = 'AGUARDANDO' && amount_cents = {:v} && date >= {:f} && date <= {:t}",
                  'date',
                  10,
                  0,
                  {
                    a: account.id,
                    v: amount,
                    f: from.toISOString().slice(0, 10) + ' 00:00:00.000Z',
                    t: to.toISOString().slice(0, 10) + ' 23:59:59.999Z',
                  },
                )
                for (const c of caps) {
                  if (usedCaptures[c.id]) continue
                  if (last4 && c.getString('last4') && c.getString('last4') !== last4) continue
                  if (inst && inst.n > 1) continue
                  line = c
                  usedCaptures[c.id] = true
                  break
                }
              } catch (_) {}
            }
            const captured = !!line
            if (!line) line = new Record(linesCol)
            line.set('church_id', churchId)
            line.set('account_id', account.id)
            line.set('statement_id', st.id)
            if (card) line.set('card_id', card.id)
            line.set('last4', last4)
            line.set('seq', idx)
            line.set('fingerprint', fp)
            line.set('date', pbDay(raw.date))
            line.set('description', desc)
            line.set('merchant_norm', merchant)
            line.set('amount_cents', amount)
            line.set('kind', kind)
            line.set('installment', inst ? inst.n : 0)
            line.set('installments', inst ? inst.of : 0)
            const cur = String(raw.currency || '').toUpperCase().slice(0, 3)
            if (cur && cur !== 'BRL') {
              line.set('currency', cur)
              line.set('amount_original_cents', parseInt(raw.amount_original_cents, 10) || 0)
              line.set('fx_rate', Number(raw.fx_rate) || 0)
            }
            line.set('paid_cents', 0)
            let parts = null
            let source = ''
            let auto = false
            if (rules.isInfo(kind)) {
              line.set('status', 'INFO')
            } else {
              if (captured) {
                counts.captured++
                const had = txApp.findRecordsByFilter('fin_card_splits', 'line_id = {:l}', '', 1, 0, { l: line.id })
                if (had.length) auto = true // o portador já detalhou
                else {
                  try {
                    const sug = JSON.parse(line.getString('suggestion') || 'null')
                    if (Array.isArray(sug) && sug.length) {
                      parts = sug
                      source = 'COMPROVANTE'
                    }
                  } catch (_) {}
                }
              }
              // Parcelamento conhecido: segue o mesmo detalhamento
              if (!parts && !auto && kind === 'PARCELA' && inst && inst.n > 1) {
                try {
                  const plans = txApp.findRecordsByFilter(
                    'fin_card_plans',
                    "account_id = {:a} && status = 'ATIVO' && merchant_norm = {:m} && installments = {:n}",
                    '-created',
                    10,
                    0,
                    { a: account.id, m: merchant, n: inst.of },
                  )
                  const plan = plans.find(
                    (p) =>
                      Math.abs(p.getInt('installment_cents') - amount) <= 1 &&
                      p.getInt('last_installment') < inst.n &&
                      (!last4 || !p.getString('last4') || p.getString('last4') === last4),
                  )
                  if (plan) {
                    let tpl = []
                    try {
                      tpl = JSON.parse(plan.getString('template') || '[]') || []
                    } catch (_) {}
                    if (tpl.length) {
                      const sum = tpl.reduce((a, p) => a + (parseInt(p.amount_cents, 10) || 0), 0)
                      parts = tpl.map((p) => Object.assign({}, p))
                      parts[parts.length - 1].amount_cents += amount - sum
                      source = 'PLANO'
                      auto = parts[parts.length - 1].amount_cents > 0
                      line.set('plan_id', plan.id)
                      line.set('is_asset', plan.getBool('is_asset'))
                      plan.set('last_installment', inst.n)
                      if (inst.n >= inst.of) plan.set('status', 'TERMINADO')
                      txApp.save(plan)
                      counts.plans++
                    }
                  }
                } catch (_) {}
                if (!parts) line.set('plan_pending', true)
              } else if (kind === 'PARCELA' && inst && inst.n === 1) {
                line.set('plan_pending', true)
              }
              // Encargos: categorias cadastradas no cartão
              if (!parts && !auto && chargeCat[kind]) {
                parts = [{ category_id: chargeCat[kind], amount_cents: amount, description: '' }]
                source = 'ENCARGO'
                auto = true
              }
              // Regra aprendida
              if (!parts && !auto) {
                const rule = findRule(account.id, amount > 0 ? 'SAIDA' : 'ENTRADA', merchant)
                if (rule && rule.getString('action') === 'LANCAR' && rule.getString('category_id')) {
                  parts = [
                    {
                      category_id: rule.getString('category_id'),
                      cost_center_id: rule.getString('cost_center_id'),
                      campaign_id: rule.getString('campaign_id'),
                      supplier_id: rule.getString('supplier_id'),
                      description: '',
                      amount_cents: amount,
                    },
                  ]
                  source = 'REGRA'
                  auto = rule.getBool('auto')
                  if (auto) {
                    rule.set('auto_count', (rule.getInt('auto_count') || 0) + 1)
                    rule.set('last_used_at', nowIso())
                    txApp.save(rule)
                  }
                }
              }
              if (parts) {
                line.set('suggestion', parts)
                line.set('suggest_source', source)
              }
              line.set('status', auto ? 'DETALHADA' : 'PENDENTE')
              if (auto) {
                line.set(
                  'detailed_by_name',
                  source === 'PLANO'
                    ? 'Parcelamento'
                    : source === 'ENCARGO'
                      ? 'Encargo do cartão'
                      : source === 'REGRA'
                        ? 'Regra automática'
                        : line.getString('detailed_by_name'),
                )
              }
            }
            txApp.save(line)
            if (auto && parts) saveSplits(line, parts)
            if (auto) counts.detailed++
            else if (parts) counts.suggested++
            counts.lines++
            if (line.getString('currency')) foreign.push(line)
            // IOF: liga à compra em moeda estrangeira do mesmo dia
            if (kind === 'IOF') {
              const rel = foreign.find((f) => ymd(f.getString('date')) === raw.date) || foreign[foreign.length - 1]
              if (rel) {
                line.set('related_line_id', rel.id)
                txApp.save(line)
              }
            }
          })

          // Título a pagar da fatura
          if (total > 0) {
            const bill = new Record(txApp.findCollectionByNameOrId('fin_bills'))
            bill.set('church_id', churchId)
            bill.set('kind', 'PAGAR')
            bill.set(
              'description',
              ('Fatura do cartão ' + account.getString('name') + ' · vence ' + brDate(body.due_date)).slice(0, 200),
            )
            bill.set('amount_cents', total)
            bill.set('due_date', pbDay(body.due_date))
            if (isYmd(body.closing_date)) bill.set('issue_date', pbDay(body.closing_date))
            bill.set('account_id', account.getString('pay_account_id'))
            bill.set('document_type', 'FATURA')
            bill.set('status', 'ABERTO')
            bill.set('settled_cents', 0)
            bill.set('card_statement_id', st.id)
            bill.set('notes', 'Criado pela importação da fatura do cartão. A baixa é o pagamento da fatura na Conciliação bancária.')
            txApp.save(bill)
            st.set('bill_id', bill.id)
          }
          st.set('ai_status', counts.lines - counts.detailed - counts.suggested > 0 ? 'PENDENTE' : '')
          txApp.save(st)
        })
      } catch (err) {
        return e.json(400, { message: 'Não foi possível importar: ' + err.message })
      }
      if (Object.keys(unknown).length) {
        warnings.push(
          'Cartões sem cadastro (final ' +
            Object.keys(unknown).join(', ') +
            '): cadastre os portadores em Cadastros para saber de quem é cada compra.',
        )
      }
      const settled = settleNow(account.id)
      return e.json(200, {
        statement_id: statementId,
        counts: counts,
        warnings: warnings,
        settle_errors: settled.errors || [],
      })
    }

    // ================= ler o PDF com a IA =================
    if (action === 'parse_pdf') {
      const account = cardAccount(body.account_id)
      if (!account) return e.json(404, { message: 'Cartão não encontrado.' })
      if (!can(account, 'alterar')) return e.json(403, { message: 'Sem acesso.' })
      const b64 = String(body.pdf_b64 || '')
      if (!b64) return e.json(400, { message: 'Escolha o PDF da fatura.' })
      if (b64.length > 14 * 1024 * 1024) return e.json(400, { message: 'PDF grande demais (máximo 10 MB).' })
      const key = String($os.getenv('ANTHROPIC_API_KEY') || '').trim()
      if (!key) {
        return e.json(400, {
          message: 'A leitura do PDF pela IA não está ligada neste servidor (falta o segredo ANTHROPIC_API_KEY). Use OFX, CSV ou digite a fatura.',
        })
      }
      const model = String($os.getenv('LOUVORFLOW_AI_MODEL') || '').trim() || 'claude-opus-5-5'
      const url = String($os.getenv('LOUVORFLOW_AI_URL') || '').trim() || 'https://api.anthropic.com/v1/messages'
      const lineSchema = {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'description', 'amount_cents', 'last4', 'currency', 'amount_original_cents'],
        properties: {
          date: { type: 'string' },
          description: { type: 'string' },
          amount_cents: { type: 'integer' },
          last4: { type: 'string' },
          currency: { type: 'string' },
          amount_original_cents: { type: 'integer' },
        },
      }
      const schema = {
        type: 'object',
        additionalProperties: false,
        required: [
          'is_statement',
          'due_date',
          'closing_date',
          'period_start',
          'period_end',
          'previous_balance_cents',
          'total_cents',
          'minimum_cents',
          'lines',
          'notes',
        ],
        properties: {
          is_statement: { type: 'boolean' },
          due_date: { type: 'string' },
          closing_date: { type: 'string' },
          period_start: { type: 'string' },
          period_end: { type: 'string' },
          previous_balance_cents: { type: 'integer' },
          total_cents: { type: 'integer' },
          minimum_cents: { type: 'integer' },
          lines: { type: 'array', items: lineSchema },
          notes: { type: 'string' },
        },
      }
      const system =
        'Você lê faturas de cartão de crédito de bancos brasileiros (PDF) para a tesouraria de uma igreja. ' +
        'Copie os dados exatamente como estão na fatura e não invente nada.\n' +
        '- Valores em centavos (R$ 1.234,56 = 123456). Datas AAAA-MM-DD; quando a linha só tem dia e mês, use o ano do período da fatura.\n' +
        '- lines: TODAS as linhas de lançamento, de todos os cartões (titular, adicionais e virtuais), na ordem da fatura, incluindo pagamentos recebidos, estornos, créditos, anuidade, tarifas, juros, multa e IOF.\n' +
        '- amount_cents com sinal: positivo para compra, parcela, saque, tarifa, juros, IOF (aumenta a dívida); negativo para pagamento, estorno, crédito e cashback (diminui a dívida).\n' +
        '- description: o texto da linha como está, com a parcela (ex.: "LOJA X PARC 02/10").\n' +
        '- last4: os 4 últimos números do cartão da linha (o cabeçalho de cada bloco diz o final do cartão); vazio se não disser.\n' +
        '- currency e amount_original_cents: só para compra em moeda estrangeira (ex.: USD e o valor em dólar); senão "BRL" e 0.\n' +
        '- previous_balance_cents: saldo da fatura anterior; total_cents: total desta fatura; minimum_cents: pagamento mínimo.\n' +
        '- Confira: saldo anterior + soma das linhas deve dar o total. Se não der, diga em notes o que pode ter ficado de fora.\n' +
        '- is_statement: false se o arquivo não for uma fatura de cartão de crédito.'
      const payload = {
        model: model,
        max_tokens: 32000,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: schema } },
        system: system,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } },
              { type: 'text', text: 'Leia esta fatura do cartão.' },
            ],
          },
        ],
      }
      const headers = { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' }
      if (model === 'claude-opus-5-5') {
        payload.fallbacks = 'default'
        headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'
      }
      let res = null
      try {
        res = $http.send({ url: url, method: 'POST', headers: headers, body: JSON.stringify(payload), timeout: 240 })
      } catch (err) {
        return e.json(502, { message: 'A IA não respondeu: ' + String(err).slice(0, 200) })
      }
      const json = res.json || {}
      if (res.statusCode !== 200) {
        const m = (json.error && json.error.message) || ''
        return e.json(502, { message: 'A IA respondeu ' + res.statusCode + (m ? ': ' + m : '') })
      }
      if (json.stop_reason === 'refusal') return e.json(502, { message: 'A IA não quis ler este arquivo.' })
      const block = (json.content || []).find((b) => b.type === 'text')
      if (!block) return e.json(502, { message: 'A IA não devolveu a leitura.' })
      let out = null
      try {
        out = JSON.parse(block.text)
      } catch (_) {
        return e.json(502, { message: 'A leitura da IA veio incompleta. Tente de novo.' })
      }
      if (!out.is_statement) return e.json(400, { message: 'Este PDF não parece uma fatura de cartão de crédito.' })
      out.lines = (out.lines || []).map((l) => ({
        date: isYmd(l.date) ? l.date : '',
        description: String(l.description || '').slice(0, 300),
        amount_cents: parseInt(l.amount_cents, 10) || 0,
        last4: /^\d{4}$/.test(String(l.last4 || '')) ? String(l.last4) : '',
        currency: String(l.currency || 'BRL').toUpperCase().slice(0, 3),
        amount_original_cents: parseInt(l.amount_original_cents, 10) || 0,
      }))
      out.equation = rules.checkEquation(out.previous_balance_cents, out.lines, out.total_cents)
      return e.json(200, out)
    }

    // ================= compra lançada pelo portador =================
    if (action === 'capture') {
      const card = findOr('fin_cards', body.card_id)
      if (!card || !card.getBool('is_active')) return e.json(404, { message: 'Cartão não encontrado.' })
      const account = cardAccount(card.getString('account_id'))
      if (!account) return e.json(404, { message: 'Cartão não encontrado.' })
      const holder = card.getString('holder_user_id') === auth.id &&
        (isMaster(account.getString('church_id')) ||
          (memberOf(account.getString('church_id')) || { perms: [] }).perms.indexOf('financeiro.cartoes.portador') !== -1)
      if (!holder && !can(account, 'alterar')) return e.json(403, { message: 'Este cartão não está com você.' })
      const amount = parseInt(body.amount_cents, 10)
      if (!isYmd(body.date) || !Number.isInteger(amount) || amount <= 0) {
        return e.json(400, { message: 'Informe a data e o valor da compra.' })
      }
      const desc = String(body.description || '').trim()
      if (!desc) return e.json(400, { message: 'Diga o que foi comprado.' })
      let splits = null
      if (Array.isArray(body.splits) && body.splits.length) {
        const c = cleanSplits(account.getString('church_id'), amount, body.splits)
        if (c.error) return e.json(400, { message: c.error })
        splits = c.splits
      }
      let lineId = ''
      try {
        $app.runInTransaction((txApp) => {
          const l = new Record(txApp.findCollectionByNameOrId('fin_card_lines'))
          l.set('church_id', account.getString('church_id'))
          l.set('account_id', account.id)
          l.set('card_id', card.id)
          l.set('last4', card.getString('last4'))
          l.set('date', pbDay(body.date))
          l.set('description', desc.slice(0, 300))
          l.set('merchant_norm', rules.merchantOf(desc))
          l.set('amount_cents', amount)
          l.set('kind', 'COMPRA')
          l.set('status', 'AGUARDANDO')
          l.set('captured_by_name', userName)
          if (splits) l.set('suggestion', splits)
          l.set('suggest_source', splits ? 'COMPROVANTE' : '')
          try {
            const files = e.findUploadedFiles('file') || []
            if (files.length) {
              l.set('attachment', files[0])
              l.set('receipt_source', 'PORTADOR')
            }
          } catch (_) {}
          l.set('notes', String(body.notes || '').slice(0, 500))
          txApp.save(l)
          lineId = l.id
        })
      } catch (err) {
        return e.json(400, { message: 'Não foi possível lançar: ' + err.message })
      }
      return e.json(200, { line_id: lineId })
    }

    // ================= ações sobre uma fatura =================
    if (['review', 'reopen', 'discard', 'accept', 'ask_ai'].indexOf(action) !== -1) {
      const st = findOr('fin_card_statements', body.statement_id)
      if (!st) return e.json(404, { message: 'Fatura não encontrada.' })
      const account = cardAccount(st.getString('account_id'))
      const churchId = st.getString('church_id')
      if (action === 'reopen') {
        if (!isMaster(churchId)) return e.json(403, { message: 'Só o MASTER reabre uma fatura conferida.' })
        const reason = String(body.reason || '').trim()
        if (reason.length < 5) return e.json(400, { message: 'Diga por que a fatura vai ser reaberta.' })
        if (st.getString('status') !== 'CONFERIDA') return e.json(400, { message: 'A fatura não está conferida.' })
        st.set('status', 'CONFERINDO')
        st.set('reopen_reason', reason.slice(0, 500))
        st.set('reopened_by_name', userName)
        $app.save(st)
        return e.json(200, { ok: true })
      }
      if (!can(account, 'alterar')) return e.json(403, { message: 'Só quem cuida dos cartões.' })
      const lines = $app.findRecordsByFilter('fin_card_lines', 'statement_id = {:s}', 'seq', 0, 0, { s: st.id })

      if (action === 'discard') {
        if (lines.some((l) => l.getInt('paid_cents') > 0)) {
          return e.json(400, { message: 'Esta fatura já tem compras pagas: não dá para apagar. Peça ao MASTER para reabrir e corrija.' })
        }
        let later = []
        try {
          later = $app.findRecordsByFilter('fin_card_statements', 'account_id = {:a} && due_date > {:d}', '', 1, 0, {
            a: st.getString('account_id'),
            d: st.getString('due_date'),
          })
        } catch (_) {}
        if (later.length) return e.json(400, { message: 'Apague antes as faturas mais novas deste cartão.' })
        try {
          $app.runInTransaction((txApp) => {
            for (const l of lines) {
              for (const s of txApp.findRecordsByFilter('fin_card_splits', 'line_id = {:l}', '', 0, 0, { l: l.id })) {
                txApp.delete(s)
              }
              // Compra que veio do comprovante volta a esperar a fatura
              if (l.getString('captured_by_name')) {
                l.set('statement_id', '')
                l.set('status', 'AGUARDANDO')
                l.set('seq', 0)
                txApp.save(l)
              } else {
                l.set('related_line_id', '')
                txApp.saveNoValidate(l)
              }
            }
            for (const l of lines) {
              if (!l.getString('captured_by_name')) txApp.delete(txApp.findRecordById('fin_card_lines', l.id))
            }
            if (st.getString('bill_id')) {
              try {
                const b = txApp.findRecordById('fin_bills', st.getString('bill_id'))
                b.set('status', 'CANCELADO')
                b.set('notes', 'Fatura do cartão apagada por ' + userName + '.')
                txApp.saveNoValidate(b)
              } catch (_) {}
            }
            // Parcelamentos que andaram com esta fatura voltam uma parcela
            for (const l of lines) {
              if (!l.getString('plan_id')) continue
              try {
                const p = txApp.findRecordById('fin_card_plans', l.getString('plan_id'))
                if (l.getInt('installment') === 1 && p.getInt('last_installment') <= 1) {
                  txApp.delete(p)
                } else {
                  p.set('last_installment', Math.max(0, l.getInt('installment') - 1))
                  p.set('status', 'ATIVO')
                  txApp.save(p)
                }
              } catch (_) {}
            }
            txApp.delete(txApp.findRecordById('fin_card_statements', st.id))
          })
        } catch (err) {
          return e.json(400, { message: 'Não foi possível apagar: ' + err.message })
        }
        settleNow(st.getString('account_id'))
        return e.json(200, { ok: true })
      }

      if (st.getString('status') !== 'CONFERINDO') {
        return e.json(400, { message: 'A fatura já foi conferida. Peça ao MASTER para reabrir.' })
      }

      if (action === 'ask_ai') {
        st.set('ai_status', 'PENDENTE')
        $app.saveNoValidate(st)
        return e.json(200, { ok: true })
      }

      if (action === 'accept') {
        const only = Array.isArray(body.line_ids) ? body.line_ids.map(String) : null
        let done = 0
        const skipped = []
        try {
          $app.runInTransaction((txApp) => {
            for (const l of lines) {
              if (l.getString('status') !== 'PENDENTE') continue
              if (only && only.indexOf(l.id) === -1) continue
              let sug = null
              try {
                sug = JSON.parse(l.getString('suggestion') || 'null')
              } catch (_) {}
              if (!Array.isArray(sug) || !sug.length) continue
              const c = cleanSplits(churchId, l.getInt('amount_cents'), sug)
              if (c.error) {
                skipped.push(l.getString('description'))
                continue
              }
              writeSplits(txApp, l, c.splits)
              l.set('status', 'DETALHADA')
              l.set('detailed_by_name', userName)
              txApp.save(l)
              if (c.splits.length === 1 && l.getString('suggest_source') !== 'PLANO') learnRule(txApp, l, c.splits[0])
              done++
            }
          })
        } catch (err) {
          return e.json(400, { message: 'Não foi possível aceitar: ' + err.message })
        }
        settleNow(st.getString('account_id'))
        return e.json(200, { accepted: done, skipped: skipped })
      }

      // review
      const receiptAbove = account.getInt('receipt_required_above_cents')
      const approvalAbove = account.getInt('approval_above_cents')
      const problems = []
      for (const l of lines) {
        const s = l.getString('status')
        const label = '"' + l.getString('description') + '" (' + money(l.getInt('amount_cents')) + ')'
        if (s === 'PENDENTE') problems.push('Falta detalhar ' + label + '.')
        if (s !== 'DETALHADA') continue
        if (l.getBool('plan_pending')) problems.push('Confirme o parcelamento de ' + label + '.')
        const k = l.getString('kind')
        const needsReceipt =
          receiptAbove > 0 &&
          l.getInt('amount_cents') >= receiptAbove &&
          (k === 'COMPRA' || k === 'SAQUE' || (k === 'PARCELA' && l.getInt('installment') <= 1))
        if (needsReceipt && !l.getString('attachment') && !l.getString('no_receipt_reason')) {
          problems.push('Falta o comprovante (ou o motivo de não ter) de ' + label + '.')
        }
        const total = l.getInt('installments') > 1 ? l.getInt('amount_cents') * l.getInt('installments') : l.getInt('amount_cents')
        if (
          approvalAbove > 0 &&
          total >= approvalAbove &&
          (k === 'COMPRA' || k === 'SAQUE' || (k === 'PARCELA' && l.getInt('installment') <= 1)) &&
          !l.getString('approved_by_name')
        ) {
          problems.push('Falta a aprovação de ' + label + ' (acima de ' + money(approvalAbove) + ').')
        }
      }
      if (problems.length) {
        return e.json(400, {
          message: 'A fatura ainda não pode ser conferida: ' + problems.length + ' pendência(s).',
          problems: problems.slice(0, 100),
        })
      }
      st.set('status', 'CONFERIDA')
      st.set('reviewed_by_name', userName)
      st.set('reviewed_at', nowIso())
      $app.save(st)
      settleNow(st.getString('account_id'))
      return e.json(200, { ok: true })
    }

    if (action === 'plan_cancel') {
      const plan = findOr('fin_card_plans', body.plan_id)
      if (!plan) return e.json(404, { message: 'Parcelamento não encontrado.' })
      if (!can(cardAccount(plan.getString('account_id')), 'alterar')) return e.json(403, { message: 'Sem acesso.' })
      plan.set('status', 'CANCELADO')
      $app.save(plan)
      return e.json(200, { ok: true })
    }

    if (action === 'settle') {
      const account = cardAccount(body.account_id)
      if (!can(account, 'alterar')) return e.json(403, { message: 'Sem acesso.' })
      return e.json(200, settleNow(account.id))
    }

    // ================= saída antiga de fatura → pagamento da fatura =================
    if (action === 'convert_old') {
      const tx = findOr('fin_transactions', body.transaction_id)
      const card = cardAccount(body.card_account_id)
      if (!tx || !card || tx.getString('church_id') !== card.getString('church_id')) {
        return e.json(404, { message: 'Lançamento ou cartão não encontrado.' })
      }
      if (!can(card, 'alterar')) return e.json(403, { message: 'Sem acesso.' })
      if (tx.getString('type') !== 'SAIDA' || tx.getString('status') !== 'CONFIRMADO') {
        return e.json(400, { message: 'Escolha uma saída confirmada (o pagamento antigo da fatura).' })
      }
      if (tx.getString('card_split_id')) return e.json(400, { message: 'Este lançamento já é de uma compra no cartão.' })
      const bank = findOr('fin_accounts', tx.getString('account_id'))
      if (!bank || bank.getString('kind') === 'CARTAO') return e.json(400, { message: 'A saída precisa ser da conta do banco.' })
      const m = memberOf(card.getString('church_id'))
      const reconcileOk =
        m && (m.master || m.perms.indexOf('financeiro.conciliacao.alterar') !== -1)
      if (!reconcileOk) return e.json(403, { message: 'Precisa poder conciliar o banco.' })
      const locked = ledger.lockedUntil($app, tx.getString('church_id'))
      if (ledger.isLocked(locked, ymd(tx.getString('date')))) {
        return e.json(400, { message: 'O mês deste pagamento está fechado. Peça ao MASTER para reabrir antes.' })
      }
      const lineId = tx.getString('bank_line_id')
      // 1) estorna a saída antiga (o movimento do extrato volta a ficar pendente)
      try {
        tx.set('status', 'ESTORNADO')
        tx.set('void_reason', 'Convertido em pagamento da fatura do cartão ' + card.getString('name') + ' por ' + userName + '.')
        $app.save(tx)
      } catch (err) {
        return e.json(400, { message: 'Não foi possível estornar a saída antiga: ' + err })
      }
      // 2) cria a transferência banco → cartão e concilia o mesmo movimento
      let newId = ''
      try {
        $app.runInTransaction((txApp) => {
          const t = new Record(txApp.findCollectionByNameOrId('fin_transactions'))
          t.set('church_id', tx.getString('church_id'))
          t.set('type', 'TRANSFERENCIA')
          t.set('date', tx.getString('date'))
          t.set('amount_cents', tx.getInt('amount_cents'))
          t.set('description', ('Pagamento da fatura · ' + card.getString('name')).slice(0, 200))
          t.set('account_id', bank.id)
          t.set('to_account_id', card.id)
          t.set('payment_method', tx.getString('payment_method'))
          t.set('status', 'CONFIRMADO')
          t.set('created_by', auth.id)
          t.set('notes', 'Antes era a saída ' + tx.id + ' (fatura lançada como despesa).')
          txApp.save(t)
          newId = t.id
          if (lineId) {
            const l = txApp.findRecordById('fin_bank_lines', lineId)
            if (l.getString('status') === 'PENDENTE') {
              l.set('status', 'CONCILIADO')
              l.set('transaction_id', t.id)
              l.set('reconciled_at', nowIso())
              l.set('reconciled_by_name', userName)
              txApp.save(l)
              t.set('bank_line_id', l.id)
              txApp.save(t)
            }
          }
        })
      } catch (err) {
        return e.json(400, {
          message: 'A saída antiga foi estornada, mas a transferência não foi criada: ' + err.message + '. Concilie o movimento como pagamento da fatura.',
        })
      }
      settleNow(card.id)
      return e.json(200, { transaction_id: newId })
    }

    // ================= ações sobre uma linha =================
    const line = findOr('fin_card_lines', body.line_id)
    if (!line) return e.json(404, { message: 'Linha não encontrada.' })
    const account = cardAccount(line.getString('account_id'))
    const churchId = line.getString('church_id')
    const manager = can(account, 'alterar')
    const holder = isHolder(line)

    if (action === 'receipt' || action === 'justify') {
      if (!manager && !holder) return e.json(403, { message: 'Sem acesso a esta compra.' })
      if (action === 'receipt') {
        let files = []
        try {
          files = e.findUploadedFiles('file') || []
        } catch (_) {}
        if (!files.length) return e.json(400, { message: 'Escolha o arquivo do comprovante.' })
        line.set('attachment', files[0])
        line.set('receipt_source', holder ? 'PORTADOR' : 'TESOURARIA')
        line.set('no_receipt_reason', '')
      } else {
        const reason = String(body.reason || '').trim()
        if (reason.length < 5) return e.json(400, { message: 'Diga por que não há comprovante.' })
        line.set('no_receipt_reason', reason.slice(0, 300))
        line.set('no_receipt_by_name', userName)
      }
      $app.save(line)
      return e.json(200, { ok: true })
    }

    if (action === 'approve') {
      if (!can(account, 'aprovar')) return e.json(403, { message: 'Só quem aprova compras do cartão.' })
      if (holder) return e.json(400, { message: 'Quem usou o cartão não aprova a própria compra.' })
      if (line.getString('captured_by_name') && line.getString('captured_by_name') === userName) {
        return e.json(400, { message: 'Quem lançou a compra não aprova a própria compra.' })
      }
      line.set('approved_by_name', body.undo === true ? '' : userName)
      line.set('approved_at', body.undo === true ? '' : nowIso())
      $app.save(line)
      return e.json(200, { ok: true })
    }

    if (action === 'drop_capture') {
      if (line.getString('status') !== 'AGUARDANDO' || line.getString('statement_id')) {
        return e.json(400, { message: 'Esta compra já está numa fatura.' })
      }
      if (!manager && !holder) return e.json(403, { message: 'Sem acesso a esta compra.' })
      $app.delete(line)
      return e.json(200, { ok: true })
    }

    if (!manager) {
      // O portador detalha a compra que ele mesmo lançou, enquanto espera a fatura
      const ownCapture = holder && line.getString('status') === 'AGUARDANDO' && action === 'detail'
      if (!ownCapture) return e.json(403, { message: 'Só quem cuida dos cartões.' })
    }
    if (!statementOpen(line)) {
      return e.json(400, { message: 'A fatura já foi conferida. Peça ao MASTER para reabrir.' })
    }

    if (action === 'dispute') {
      if (body.undo === true) {
        if (line.getString('status') !== 'CONTESTADA') return e.json(400, { message: 'A compra não está contestada.' })
        line.set('status', 'PENDENTE')
      } else {
        if (line.getInt('paid_cents') > 0) return e.json(400, { message: 'Esta compra já foi paga e lançada.' })
        if (line.getString('status') === 'INFO') return e.json(400, { message: 'O pagamento da fatura não se contesta.' })
        const protocol = String(body.protocol || '').trim()
        if (!protocol) return e.json(400, { message: 'Informe o protocolo da contestação no banco.' })
        try {
          for (const s of $app.findRecordsByFilter('fin_card_splits', 'line_id = {:l}', '', 0, 0, { l: line.id })) {
            $app.delete(s)
          }
        } catch (_) {}
        line.set('status', 'CONTESTADA')
        line.set('dispute_protocol', protocol.slice(0, 100))
      }
      $app.save(line)
      settleNow(account.id)
      return e.json(200, { ok: true })
    }

    if (action === 'link_credit') {
      const rel = findOr('fin_card_lines', body.related_line_id)
      if (!rel || rel.getString('account_id') !== account.id) return e.json(404, { message: 'Compra não encontrada.' })
      if (line.getInt('amount_cents') >= 0 || rel.getInt('amount_cents') <= 0) {
        return e.json(400, { message: 'Ligue um crédito (estorno) a uma compra.' })
      }
      const relSplits = $app.findRecordsByFilter('fin_card_splits', 'line_id = {:l}', 'seq', 0, 0, { l: rel.id })
      if (!relSplits.length) return e.json(400, { message: 'Detalhe a compra antes de ligar o estorno.' })
      // O estorno herda as partes da compra, na mesma proporção
      const credit = line.getInt('amount_cents')
      const relTotal = rel.getInt('amount_cents')
      let used = 0
      const parts = relSplits.map((s, i) => {
        let v = Math.round((credit * s.getInt('amount_cents')) / relTotal)
        if (i === relSplits.length - 1) v = credit - used
        used += v
        return {
          category_id: s.getString('category_id'),
          cost_center_id: s.getString('cost_center_id'),
          campaign_id: s.getString('campaign_id'),
          supplier_id: s.getString('supplier_id'),
          description: 'Estorno · ' + (s.getString('description') || rel.getString('description')),
          amount_cents: v,
        }
      }).filter((p) => p.amount_cents !== 0)
      const c = cleanSplits(churchId, credit, parts)
      if (c.error) return e.json(400, { message: c.error })
      try {
        $app.runInTransaction((txApp) => {
          writeSplits(txApp, line, c.splits)
          line.set('related_line_id', rel.id)
          line.set('status', 'DETALHADA')
          line.set('detailed_by_name', userName)
          txApp.save(line)
        })
      } catch (err) {
        return e.json(400, { message: 'Não foi possível ligar: ' + err.message })
      }
      const r = settleNow(account.id)
      return e.json(200, { ok: true, settle_errors: r.errors || [] })
    }

    if (action !== 'detail') return e.json(404, { message: 'Ação desconhecida.' })
    if (line.getString('status') === 'INFO') return e.json(400, { message: 'O pagamento da fatura não se detalha.' })
    const c = cleanSplits(churchId, line.getInt('amount_cents'), body.splits)
    if (c.error) return e.json(400, { message: c.error })
    try {
      $app.runInTransaction((txApp) => {
        const fresh = txApp.findRecordById('fin_card_lines', line.id)
        writeSplits(txApp, fresh, c.splits)
        if (fresh.getString('status') !== 'AGUARDANDO') fresh.set('status', 'DETALHADA')
        fresh.set('detailed_by_name', userName)
        if (typeof body.is_asset === 'boolean') fresh.set('is_asset', body.is_asset)
        if (body.notes !== undefined) fresh.set('notes', String(body.notes || '').slice(0, 500))
        // Parcelamento: a primeira parcela vira o modelo das próximas
        if (fresh.getBool('plan_pending') && body.plan !== false && fresh.getInt('installments') > 1) {
          const p = new Record(txApp.findCollectionByNameOrId('fin_card_plans'))
          p.set('church_id', churchId)
          p.set('account_id', account.id)
          p.set('last4', fresh.getString('last4'))
          p.set('merchant_norm', fresh.getString('merchant_norm'))
          p.set('description', fresh.getString('description').slice(0, 200))
          p.set('purchase_date', fresh.getString('date'))
          p.set('installments', fresh.getInt('installments'))
          p.set('installment_cents', fresh.getInt('amount_cents'))
          p.set('total_cents', fresh.getInt('amount_cents') * fresh.getInt('installments'))
          p.set('last_installment', fresh.getInt('installment'))
          p.set('template', c.splits)
          p.set('is_asset', fresh.getBool('is_asset'))
          p.set('status', fresh.getInt('installment') >= fresh.getInt('installments') ? 'TERMINADO' : 'ATIVO')
          p.set('created_by_name', userName)
          txApp.save(p)
          fresh.set('plan_id', p.id)
          fresh.set('plan_pending', false)
        } else if (fresh.getBool('plan_pending') && body.plan === false) {
          fresh.set('plan_pending', false)
        }
        txApp.save(fresh)
        if (c.splits.length === 1 && body.save_rule !== false && fresh.getString('statement_id')) {
          learnRule(txApp, fresh, c.splits[0])
        }
      })
    } catch (err) {
      return e.json(400, { message: 'Não foi possível detalhar: ' + err.message })
    }
    const r = settleNow(account.id)
    return e.json(200, { ok: true, settle_errors: r.errors || [] })
  },
  $apis.requireAuth(),
)

// Todo lançamento que mexe numa conta de cartão (pagamento da fatura, estorno dele, saldo
// inicial) refaz as contas do cartão. Os lançamentos das compras (card_split_id) são o
// próprio resultado e não disparam de novo.
onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/lib/card_trigger.js`).run(e.app, e.record, null)
  e.next()
}, 'fin_transactions')
onRecordAfterUpdateSuccess((e) => {
  require(`${__hooks}/lib/card_trigger.js`).run(e.app, e.record, e.record.original())
  e.next()
}, 'fin_transactions')
onRecordAfterDeleteSuccess((e) => {
  require(`${__hooks}/lib/card_trigger.js`).run(e.app, e.record, null)
  e.next()
}, 'fin_transactions')

// Sugestões da IA para as linhas que nenhuma regra, plano ou comprovante explicou
cronAdd('finance_cards_ai', '*/2 * * * *', () => {
  require(`${__hooks}/lib/card_ai.js`).tick($app)
})
