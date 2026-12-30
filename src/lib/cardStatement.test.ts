import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  checkEquation,
  checkSplits,
  installmentOf,
  kindOf,
  looksLikeCardBill,
  merchantOf,
  parseCardCsv,
  splitEvenly,
} from './cardStatement'

// As regras do servidor (o que vale de verdade) e as do site precisam concordar
// O arquivo do servidor é CommonJS (module.exports), como o PocketBase carrega
const loadServer = () => {
  const src = readFileSync('pocketbase/hooks/lib/card_statement.js', 'utf8')
  const mod = { exports: {} as Record<string, (...a: never[]) => never> }
  new Function('module', 'exports', src)(mod, mod.exports)
  // oxlint-disable-next-line typescript/no-explicit-any
  return mod.exports as any
}
const server = loadServer()

const SAMPLES: [string, number][] = [
  ['MERCADO BOM PRECO RECIFE', 15000],
  ['LOJA FERRAGENS PARC 02/10', 30000],
  ['PG *MAQUININHA PADARIA 3/6', 5000],
  ['ANUIDADE DIFERENCIADA 01/12', 3000],
  ['IOF COMPRA EXTERIOR', 420],
  ['ADOBE *CREATIVE CLOUD', 12000],
  ['PAGAMENTO RECEBIDO', -55420],
  ['ESTORNO COMPRA MERCADO', -5000],
  ['CASHBACK', -120],
  ['JUROS DE ROTATIVO', 990],
  ['MULTA POR ATRASO', 200],
  ['SAQUE CREDITO', 10000],
  ['AJUSTE A CREDITO', -300],
  ['Uber *Trip', 2350],
]

describe('regras da fatura do cartão', () => {
  it('o site e o servidor classificam igual', () => {
    for (const [d, v] of SAMPLES) {
      expect(kindOf(d, v)).toBe(server.kindOf(d, v))
      expect(merchantOf(d)).toBe(server.merchantOf(d))
      expect(installmentOf(d)).toEqual(server.installmentOf(d))
      expect(looksLikeCardBill(d)).toBe(server.looksLikeCardBill(d))
    }
  })

  it('classifica compra, parcela, encargo e crédito', () => {
    expect(kindOf('LOJA FERRAGENS PARC 02/10', 30000)).toBe('PARCELA')
    expect(installmentOf('LOJA FERRAGENS PARC 02/10')).toEqual({ n: 2, of: 10 })
    expect(kindOf('ANUIDADE DIFERENCIADA 01/12', 3000)).toBe('ANUIDADE')
    expect(kindOf('IOF COMPRA EXTERIOR', 420)).toBe('IOF')
    expect(kindOf('PAGAMENTO RECEBIDO', -55420)).toBe('PAGAMENTO')
    expect(kindOf('ESTORNO COMPRA MERCADO', -5000)).toBe('ESTORNO')
    expect(merchantOf('LOJA FERRAGENS PARC 02/10')).toBe('LOJA FERRAGENS')
    expect(merchantOf('PG *MAQUININHA PADARIA 3/6')).toBe('MAQUININHA PADARIA')
  })

  it('a fatura fecha no centavo', () => {
    const lines = [
      { description: 'PAGAMENTO RECEBIDO', amount_cents: -100000 },
      { description: 'MERCADO', amount_cents: 15000 },
      { description: 'ESTORNO MERCADO', amount_cents: -5000 },
      { description: 'ANUIDADE', amount_cents: 3000 },
    ]
    const eq = checkEquation(100000, lines, 13000)
    expect(eq).toMatchObject({
      payments_cents: 100000,
      purchases_cents: 15000,
      credits_cents: 5000,
      charges_cents: 3000,
      diff_cents: 0,
    })
    expect(server.checkEquation(100000, lines, 13000)).toEqual(eq)
    expect(checkEquation(100000, lines, 13001).diff_cents).toBe(1)
  })

  it('o detalhamento soma a linha', () => {
    expect(checkSplits(15000, [{ amount_cents: 10000, category_id: 'a' }, { amount_cents: 5000, category_id: 'b' }])).toBe('')
    expect(checkSplits(15000, [{ amount_cents: 10000, category_id: 'a' }])).toMatch(/Falta/)
    expect(checkSplits(-500, [{ amount_cents: 500, category_id: 'a' }])).toMatch(/sinal/)
    expect(server.checkSplits(15000, [{ amount_cents: 15000, category_id: '' }])).toMatch(/categoria/)
    expect(splitEvenly(1000, 3)).toEqual([333, 333, 334])
  })

  it('reconhece o débito da fatura no extrato do banco', () => {
    expect(looksLikeCardBill('PAGTO FATURA CARTAO VISA')).toBe(true)
    expect(looksLikeCardBill('DEB AUT FAT CARTAO')).toBe(true)
    expect(looksLikeCardBill('PAGTO CARTAO DE CREDITO')).toBe(true)
    expect(looksLikeCardBill('PIX ENVIADO JOAO')).toBe(false)
    expect(looksLikeCardBill('CONTA DE LUZ CELPE')).toBe(false)
  })

  it('lê o CSV da fatura', () => {
    const csv = 'date,title,amount\n2026-12-05,Mercado Bom Preço,150.00\n2026-12-08,Estorno Mercado,-50.00\n'
    expect(parseCardCsv(csv).lines).toEqual([
      { date: '2026-12-05', description: 'Mercado Bom Preço', amount_cents: 15000 },
      { date: '2026-12-08', description: 'Estorno Mercado', amount_cents: -5000 },
    ])
    const br = 'Data;Lançamento;Cartão;Valor\n05/12/2026;MERCADO;**** 1234;-150,00\n06/12/2026;PADARIA;**** 1234;-20,00\n07/12/2026;ESTORNO;**** 1234;5,00\n'
    const r = parseCardCsv(br)
    expect(r.lines.map((l) => [l.amount_cents, l.last4])).toEqual([
      [15000, '1234'],
      [2000, '1234'],
      [-500, '1234'],
    ])
  })
})

describe('pagamento das faturas e lançamento das compras (servidor)', () => {
  it('a fatura fica paga quando o pago cobre a dívida até ela', () => {
    const st = [
      { id: 'a', new_cents: 50000, total_cents: 50000 },
      { id: 'b', new_cents: 30000, total_cents: 30000 },
    ]
    expect(server.paymentStatus(0, 0, st).a.status).toBe('EM_ABERTO')
    const half = server.paymentStatus(0, 60000, st)
    expect(half.a).toEqual({ status: 'PAGA', paid_cents: 50000, open_cents: 0 })
    expect(half.b).toEqual({ status: 'PARCIAL', paid_cents: 10000, open_cents: 20000 })
    // Saldo anterior da primeira fatura é pago primeiro
    const first = server.paymentStatus(100000, 100000, [{ id: 'a', new_cents: 50000, total_cents: 50000 }])
    expect(first.a.status).toBe('EM_ABERTO')
  })

  it('lança as compras da mais antiga para a mais nova, e desfaz as mais novas', () => {
    const parts = [
      { id: 'p1', amount_cents: 10000, paid_cents: 0, date: '2026-12-05', seq: 0 },
      { id: 'p2', amount_cents: 20000, paid_cents: 0, date: '2026-12-01', seq: 1 },
      { id: 'c1', amount_cents: -3000, paid_cents: 0, date: '2026-12-09', seq: 2 },
    ]
    const r = server.allocate(15000, parts, [])
    expect(r.creates).toEqual([
      { split_id: 'c1', amount_cents: 3000, kind: 'ENTRADA' },
      { split_id: 'p2', amount_cents: 18000, kind: 'SAIDA' },
    ])
    const back = server.allocate(-5000, parts, [
      { id: 't1', split_id: 'p2', amount_cents: 18000, kind: 'SAIDA', date: '2027-01-10', created: '1' },
      { id: 't0', split_id: 'p1', amount_cents: 2000, kind: 'SAIDA', date: '2027-01-12', created: '2' },
    ])
    expect(back.voids[0]).toBe('t0')
  })
})

describe('estorno de compra no cartão nos relatórios', () => {
  it('desconta a despesa da categoria em vez de virar receita', async () => {
    const { periodTotals } = await import('./financeSummary')
    const { realizedByCategory } = await import('./budget')
    const { treeTotals } = await import('./treeReports')
    const base = { account_id: 'card', status: 'CONFIRMADO' as const, date: '2027-01-10' }
    const txs = [
      { ...base, id: '1', type: 'SAIDA' as const, amount_cents: 15000, category_id: 'food' },
      { ...base, id: '2', type: 'ENTRADA' as const, amount_cents: 5000, category_id: 'food', is_refund: true },
    ]
    expect(periodTotals(txs)).toMatchObject({ income: 0, expense: 10000 })
    expect(realizedByCategory(txs, 2027, [{ id: 'card' }], null).get('food')).toBe(10000)
    const tree = treeTotals([{ id: 'food', name: 'Alimentação', direction: 'SAIDA' }], txs, {
      from: '2027-01-01',
      to: '2027-01-31',
      columns: 1,
      column: () => 0,
    })
    expect(tree.expenseValues[0]).toBe(10000)
    expect(tree.incomeValues[0]).toBe(0)
    expect(tree.expense[0].values[0]).toBe(10000)
  })
})
