// Regras puras da fatura do cartão de crédito (migração 0120). Sem acesso ao banco de dados:
// usadas por finance_cards.js e testadas em src/lib/cardStatement.test.ts (que importa este
// arquivo). Fica em lib/ (sem .pb.js) para o PocketBase não carregar como hook.
//
// Sinal dos valores: positivo = a dívida no cartão cresce (compra, parcela, encargo, saque);
// negativo = a dívida cai (pagamento da fatura, estorno, cashback, crédito).

const stripAccents = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** Parcela no texto da linha: "PARC 02/10", "02/10", "2 DE 10". */
function installmentOf(desc) {
  const d = stripAccents(desc).toUpperCase()
  const m =
    d.match(/PARC(?:ELA)?\.?\s*(\d{1,2})\s*(?:\/|DE)\s*(\d{1,2})/) ||
    d.match(/(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|$)/) ||
    d.match(/(?:^|\s)(\d{1,2})\s+DE\s+(\d{1,2})(?:\s|$)/)
  if (!m) return null
  const n = parseInt(m[1], 10)
  const of = parseInt(m[2], 10)
  if (!(of >= 2 && of <= 48 && n >= 1 && n <= of)) return null
  return { n: n, of: of }
}

/** Nome do estabelecimento sem parcela, cidade, números e prefixos de maquininha. */
function merchantOf(desc) {
  let d = stripAccents(desc).toUpperCase()
  d = d.replace(/PARC(?:ELA)?\.?\s*\d{1,2}\s*(?:\/|DE)\s*\d{1,2}/g, ' ')
  d = d.replace(/(?:^|\s)\d{1,2}\s*\/\s*\d{1,2}(?=\s|$)/g, ' ')
  d = d.replace(/^(?:PG|PAG|MP|PP|EC|IZ|SUMUP|STONE|CIELO|PICPAY|PAGSEGURO)\s*\*\s*/, '')
  d = d.replace(/\*/g, ' ')
  d = d.replace(/[^A-Z0-9 ]/g, ' ')
  d = d.replace(/\b\d+\b/g, ' ')
  d = d.replace(/\s+/g, ' ').trim()
  // Cidade no fim ("... RECIFE", "... SAO PAULO BR"): fica, porque ajuda a separar lojas;
  // só tira "BR" e "BRA" soltos
  d = d.replace(/\s(?:BR|BRA)$/, '')
  return d.slice(0, 120)
}

/** Tipo da linha pelo texto e pelo sinal. */
function kindOf(desc, amountCents) {
  const d = stripAccents(desc).toUpperCase()
  const credit = amountCents < 0
  if (credit) {
    if (/PAGAMENTO|PAGTO|PGTO|PAG\s+FATURA|DEB(?:ITO)?\s+AUTOM/.test(d)) return 'PAGAMENTO'
    if (/CASH\s*BACK|CASHBACK|PONTOS|BONUS/.test(d)) return 'CASHBACK'
    if (/ESTORNO|DEVOLU|CANCELAMENTO|CHARGEBACK|REEMBOLSO/.test(d)) return 'ESTORNO'
    if (/IOF/.test(d)) return 'ESTORNO'
    return 'AJUSTE'
  }
  if (/\bIOF\b/.test(d)) return 'IOF'
  if (/ANUIDADE/.test(d)) return 'ANUIDADE'
  if (/JUROS|ENCARGOS?\s+(?:DE\s+)?(?:ROTATIVO|FINANC)|ROTATIVO/.test(d)) return 'JUROS'
  if (/MULTA|MORA/.test(d)) return 'MULTA'
  if (/TARIFA|SEGURO\s+(?:CARTAO|FATURA)|AVALIACAO\s+EMERG/.test(d)) return 'TARIFA'
  if (/SAQUE/.test(d)) return 'SAQUE'
  if (installmentOf(desc)) return 'PARCELA'
  return 'COMPRA'
}

/** Linha que é encargo do banco (vai para as categorias de encargo do cartão). */
const CHARGE_KINDS = ['ANUIDADE', 'TARIFA', 'JUROS', 'MULTA', 'IOF']

/** Linha que não se detalha: o pagamento da fatura só aparece para conferência. */
const isInfo = (kind) => kind === 'PAGAMENTO'

/**
 * Identidade da linha para não importar duas vezes: cartão, data, valor, texto e parcela.
 * `nth` separa duas linhas iguais na mesma fatura (duas compras de R$ 10 no mesmo dia).
 */
function fingerprint(l, nth) {
  const inst = installmentOf(l.description)
  return [
    String(l.last4 || ''),
    String(l.date || '').slice(0, 10),
    String(l.amount_cents),
    merchantOf(l.description),
    inst ? inst.n + '/' + inst.of : '',
    String(nth || 0),
  ]
    .join('|')
    .slice(0, 300)
}

/**
 * Confere a fatura: saldo anterior + soma das linhas = total. Devolve o resumo por grupo e a
 * diferença (0 = fecha no centavo).
 */
function checkEquation(previousCents, lines, totalCents) {
  const sum = { payments: 0, purchases: 0, credits: 0, charges: 0 }
  let all = 0
  for (const l of lines) {
    const v = parseInt(l.amount_cents, 10) || 0
    const k = l.kind || kindOf(l.description, v)
    all += v
    if (k === 'PAGAMENTO') sum.payments += -v
    else if (CHARGE_KINDS.indexOf(k) !== -1) sum.charges += v
    else if (v < 0) sum.credits += -v
    else sum.purchases += v
  }
  const expected = (parseInt(previousCents, 10) || 0) + all
  return {
    payments_cents: sum.payments,
    purchases_cents: sum.purchases,
    credits_cents: sum.credits,
    charges_cents: sum.charges,
    expected_total_cents: expected,
    diff_cents: (parseInt(totalCents, 10) || 0) - expected,
  }
}

/**
 * Situação do pagamento de cada fatura, do jeito cumulativo: tudo o que foi pago para o cartão
 * (transferências) cobre a dívida na ordem em que ela nasceu: primeiro o saldo anterior da
 * primeira fatura, depois o que cada fatura trouxe de novo (as linhas, sem os pagamentos).
 * A fatura está paga quando o pago cobre toda a dívida até ela.
 *
 * statements: [{ id, new_cents, total_cents }] em ordem de vencimento
 * Devolve { [id]: { status: EM_ABERTO|PARCIAL|PAGA, paid_cents, open_cents } }.
 */
function paymentStatus(openingDebtCents, paidCents, statements) {
  const out = {}
  const paid = parseInt(paidCents, 10) || 0
  let owed = Math.max(0, parseInt(openingDebtCents, 10) || 0)
  for (const s of statements) {
    owed += parseInt(s.new_cents, 10) || 0
    const total = Math.max(0, parseInt(s.total_cents, 10) || 0)
    const open = Math.min(total, Math.max(0, owed - paid))
    out[s.id] = {
      status: open <= 0 ? 'PAGA' : open >= total ? 'EM_ABERTO' : 'PARCIAL',
      paid_cents: total - open,
      open_cents: open,
    }
  }
  return out
}

/**
 * Quanto de cada parte vira lançamento, com o dinheiro disponível no cartão.
 *
 * available: dinheiro que entrou no cartão e ainda não foi usado (centavos; negativo = falta)
 * parts: partes detalhadas [{ id, amount_cents (com sinal), paid_cents, date, seq }]
 * materialized: lançamentos de partes já criados [{ id, split_id, amount_cents, kind:
 *   'SAIDA'|'ENTRADA', date, created }]
 *
 * Os créditos (estorno, cashback) entram primeiro e somam ao disponível. Depois as compras,
 * da mais antiga para a mais nova, inteiras ou em parte. Faltando dinheiro (um pagamento foi
 * estornado), os lançamentos de compra mais novos são desfeitos primeiro.
 *
 * Devolve { voids: [txId], creates: [{ split_id, amount_cents, kind }] }.
 */
function allocate(available, parts, materialized) {
  let avail = parseInt(available, 10) || 0
  const voids = []
  const creates = []
  const paid = {}
  for (const p of parts) paid[p.id] = Math.max(0, parseInt(p.paid_cents, 10) || 0)

  // Créditos ainda não lançados: sempre entram
  for (const p of parts) {
    const v = parseInt(p.amount_cents, 10) || 0
    if (v >= 0) continue
    const left = -v - paid[p.id]
    if (left > 0) {
      creates.push({ split_id: p.id, amount_cents: left, kind: 'ENTRADA' })
      paid[p.id] += left
      avail += left
    }
  }

  // Falta dinheiro: desfaz as compras lançadas mais novas
  if (avail < 0) {
    const out = materialized
      .filter((m) => m.kind === 'SAIDA')
      .slice()
      .sort((a, b) =>
        a.date === b.date
          ? String(b.created || '').localeCompare(String(a.created || ''))
          : String(b.date).localeCompare(String(a.date)),
      )
    for (const m of out) {
      if (avail >= 0) break
      voids.push(m.id)
      avail += m.amount_cents
      if (paid[m.split_id] !== undefined) paid[m.split_id] -= m.amount_cents
    }
  }

  // Sobra dinheiro: lança as compras detalhadas, da mais antiga para a mais nova
  if (avail > 0) {
    const buys = parts
      .filter((p) => (parseInt(p.amount_cents, 10) || 0) > 0)
      .slice()
      .sort((a, b) =>
        a.date === b.date
          ? (parseInt(a.seq, 10) || 0) - (parseInt(b.seq, 10) || 0)
          : String(a.date).localeCompare(String(b.date)),
      )
    for (const p of buys) {
      if (avail <= 0) break
      const left = p.amount_cents - paid[p.id]
      if (left <= 0) continue
      const take = Math.min(left, avail)
      creates.push({ split_id: p.id, amount_cents: take, kind: 'SAIDA' })
      paid[p.id] += take
      avail -= take
    }
  }
  return { voids: voids, creates: creates, paid: paid, left_cents: avail }
}

/** As partes somam o valor da linha (com o sinal) e cada uma tem categoria. */
function checkSplits(lineCents, splits) {
  if (!Array.isArray(splits) || splits.length === 0) return 'Detalhe a linha em pelo menos uma parte.'
  if (splits.length > 30) return 'No máximo 30 partes por linha.'
  let sum = 0
  for (const s of splits) {
    const v = parseInt(s.amount_cents, 10)
    if (!Number.isInteger(v) || v === 0) return 'Toda parte precisa de um valor.'
    if (lineCents > 0 ? v < 0 : v > 0) return 'As partes têm o mesmo sinal da linha.'
    if (!s.category_id) return 'Toda parte precisa de uma categoria.'
    sum += v
  }
  if (sum !== lineCents) {
    return 'As partes somam ' + sum + ' centavos e a linha tem ' + lineCents + '.'
  }
  return ''
}

/** Mês de referência (AAAA-MM) pelo vencimento. */
const referenceMonth = (dueYmd) => String(dueYmd || '').slice(0, 7)

/** Parece o pagamento de fatura de cartão no extrato do banco? */
function looksLikeCardBill(desc) {
  const d = stripAccents(desc).toUpperCase()
  return (
    /FATURA/.test(d) ||
    /CART(?:AO|\.)?\s*(?:DE\s*)?CRED/.test(d) ||
    /PAG(?:TO|AMENTO)?\s*(?:DE\s*)?CART(?:AO)?/.test(d) ||
    /DEB(?:ITO)?\s*AUT(?:OMATICO)?\.?\s*(?:FAT|CART)/.test(d)
  )
}

module.exports = {
  installmentOf: installmentOf,
  merchantOf: merchantOf,
  kindOf: kindOf,
  CHARGE_KINDS: CHARGE_KINDS,
  isInfo: isInfo,
  fingerprint: fingerprint,
  checkEquation: checkEquation,
  paymentStatus: paymentStatus,
  allocate: allocate,
  checkSplits: checkSplits,
  referenceMonth: referenceMonth,
  looksLikeCardBill: looksLikeCardBill,
}
