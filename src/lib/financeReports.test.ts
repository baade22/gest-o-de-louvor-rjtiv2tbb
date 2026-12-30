import { describe, expect, it } from 'vitest'
import {
  accountMovements,
  accountingExport,
  availabilityReport,
  billsReport,
  categoryLedger,
  contributionsReport,
  dreReport,
  revenueReport,
} from './financeReports'
import type { FinBill } from '@/types/finance'

const d = (ymd: string) => `${ymd} 12:00:00.000Z`
const accounts = [
  {
    id: 'cx',
    name: 'Caixa',
    opening_balance_cents: 1000,
    kind: 'CAIXA' as const,
    accounting_code: '1.1.1',
  },
  {
    id: 'bb',
    name: 'Banco',
    opening_balance_cents: 0,
    kind: 'BANCO' as const,
    congregation: 'Aldeia',
  },
]
const categories = [
  {
    id: 'diz',
    name: 'Dízimo',
    direction: 'ENTRADA' as const,
    is_contribution: true,
    accounting_code: '3.1',
  },
  { id: 'ofe', name: 'Oferta', direction: 'ENTRADA' as const, is_contribution: true },
  { id: 'ene', name: 'Energia', direction: 'SAIDA' as const, accounting_code: '4.2' },
]
const people = [{ id: 'p1', name: 'Maria' }]
const base = { status: 'CONFIRMADO' as const }
const txs = [
  {
    ...base,
    type: 'ENTRADA' as const,
    date: d('2026-08-30'),
    amount_cents: 500,
    account_id: 'cx',
    category_id: 'diz',
  },
  {
    ...base,
    type: 'ENTRADA' as const,
    date: d('2026-09-02'),
    amount_cents: 3000,
    account_id: 'bb',
    category_id: 'diz',
    person_id: 'p1',
    payment_method: 'PIX' as const,
  },
  {
    ...base,
    type: 'ENTRADA' as const,
    date: d('2026-09-05'),
    amount_cents: 1000,
    account_id: 'cx',
    category_id: 'ofe',
    is_anonymous: true,
    payment_method: 'DINHEIRO' as const,
  },
  {
    ...base,
    type: 'SAIDA' as const,
    date: d('2026-09-10'),
    amount_cents: 700,
    account_id: 'bb',
    category_id: 'ene',
    description: 'Enel',
  },
  {
    ...base,
    type: 'TRANSFERENCIA' as const,
    date: d('2026-09-15'),
    amount_cents: 800,
    account_id: 'cx',
    to_account_id: 'bb',
  },
  {
    status: 'ESTORNADO' as const,
    type: 'SAIDA' as const,
    date: d('2026-09-20'),
    amount_cents: 9999,
    account_id: 'bb',
    category_id: 'ene',
  },
  {
    ...base,
    type: 'SAIDA' as const,
    date: d('2026-10-01'),
    amount_cents: 100,
    account_id: 'cx',
    category_id: 'ene',
  },
]

describe('dreReport', () => {
  it('soma por categoria no período, sem transferência nem estorno', () => {
    const r = dreReport(txs, categories, '2026-09-01', '2026-09-30')
    expect(r.totalIncome).toBe(4000)
    expect(r.totalExpense).toBe(700)
    expect(r.result).toBe(3300)
    expect(r.income.map((x) => [x.label, x.cents, Math.round(x.pct)])).toEqual([
      ['Dízimo', 3000, 75],
      ['Oferta', 1000, 25],
    ])
  })
  it('filtra pelas contas da congregação', () => {
    const r = dreReport(txs, categories, '2026-09-01', '2026-09-30', new Set(['bb']))
    expect(r.totalIncome).toBe(3000)
  })
})

describe('contributionsReport', () => {
  it('separa nominal e anônimo, por pessoa e por forma', () => {
    const r = contributionsReport(txs, categories, people, '2026-09-01', '2026-09-30')
    expect(r).toMatchObject({ total: 4000, nominal: 3000, anonymous: 1000, contributors: 1 })
    expect(r.byPerson[0]).toMatchObject({ label: 'Maria', cents: 3000, count: 1 })
    expect(r.byMethod.map((m) => m.label)).toEqual(['PIX', 'Dinheiro'])
  })
})

describe('accountMovements', () => {
  it('saldo inicial do período inclui o que veio antes', () => {
    const rows = accountMovements(accounts, txs, '2026-09-01', '2026-09-30')
    expect(rows.find((r) => r.id === 'cx')).toMatchObject({
      opening: 1500,
      income: 1000,
      expense: 0,
      transfersOut: 800,
      closing: 1700,
    })
    expect(rows.find((r) => r.id === 'bb')).toMatchObject({
      opening: 0,
      income: 3000,
      expense: 700,
      transfersIn: 800,
      closing: 3100,
    })
  })
})

describe('availabilityReport', () => {
  it('agrupa por congregação, igreja toda primeiro', () => {
    const r = availabilityReport(accounts, txs, '2026-09-30')
    expect(r.groups.map((g) => [g.label, g.total])).toEqual([
      ['Igreja toda', 1700],
      ['Aldeia', 3100],
    ])
    expect(r.total).toBe(4800)
  })
})

describe('categoryLedger', () => {
  it('lista com acumulado', () => {
    const r = categoryLedger(txs, 'diz', '2026-08-01', '2026-09-30')
    expect(r.rows.map((x) => x.running)).toEqual([500, 3500])
    expect(r.total).toBe(3500)
  })
})

describe('billsReport', () => {
  const bills = [
    {
      id: 'a',
      kind: 'PAGAR',
      status: 'PAGO',
      amount_cents: 100,
      paid_amount_cents: 110,
      settled_cents: 100,
      paid_at: d('2026-09-03'),
      due_date: d('2026-09-01'),
    },
    { id: 'b', kind: 'PAGAR', status: 'ABERTO', amount_cents: 50, due_date: d('2026-09-20') },
    { id: 'c', kind: 'RECEBER', status: 'ABERTO', amount_cents: 70, due_date: d('2026-11-20') },
    // Pago em duas vezes: 60 em setembro (parcial) e 40 em outubro
    {
      id: 'p',
      kind: 'PAGAR',
      status: 'PAGO',
      amount_cents: 100,
      paid_amount_cents: 100,
      settled_cents: 100,
      paid_at: d('2026-10-05'),
      due_date: d('2026-09-10'),
    },
    // Ainda em aberto com 60 já pagos
    {
      id: 'q',
      kind: 'PAGAR',
      status: 'ABERTO',
      amount_cents: 100,
      paid_amount_cents: 60,
      settled_cents: 60,
      paid_at: d('2026-09-12'),
      due_date: d('2026-09-15'),
    },
  ] as FinBill[]
  const pay = (id: string, bill: string, date: string, cents: number, status = 'CONFIRMADO') => ({
    id,
    type: 'SAIDA' as const,
    date: d(date),
    amount_cents: cents,
    account_id: 'bb',
    status: status as 'CONFIRMADO',
    bill_id: bill,
  })
  const baixas = [
    pay('t1', 'a', '2026-09-03', 110),
    pay('t2', 'p', '2026-09-08', 60),
    pay('t3', 'p', '2026-10-05', 40),
    pay('t4', 'q', '2026-09-12', 60),
    pay('t5', 'q', '2026-09-13', 999, 'ESTORNADO'),
  ]

  it('pagas pelas baixas do período, com juros, e em aberto pelo que falta', () => {
    const r = billsReport(bills, baixas, '2026-09-01', '2026-09-30')
    expect(r.paid.map((p) => [p.id, p.cents, p.partial])).toEqual([
      ['t1', 110, false],
      ['t2', 60, true],
      ['t4', 60, true],
    ])
    expect(r.paidOut).toBe(230)
    expect(r.open.map((o) => [o.bill.id, o.cents])).toEqual([
      ['q', 40],
      ['b', 50],
    ])
    expect(r.openOut).toBe(90)
  })

  it('o título pago em dois meses aparece em cada mês só com a sua baixa', () => {
    const r = billsReport(bills, baixas, '2026-10-01', '2026-10-31')
    expect(r.paid.map((p) => [p.id, p.cents, p.partial])).toEqual([['t3', 40, false]])
  })
})

describe('accountingExport', () => {
  it('débito e crédito com códigos, avisa os que faltam', () => {
    const r = accountingExport(txs, accounts, categories, '2026-09-01', '2026-09-30', {
      separator: ';',
      dateFormat: 'DD/MM/AAAA',
      decimal: ',',
      header: true,
    })
    const lines = r.csv.replace('﻿', '').split('\n')
    expect(lines[0]).toBe('Data;Débito;Crédito;Valor;Histórico')
    expect(lines[1]).toBe('02/09/2026;Banco;3.1;30,00;Dízimo')
    expect(lines[3]).toBe('10/09/2026;4.2;Banco;7,00;Enel')
    expect(lines[4]).toBe('15/09/2026;Banco;1.1.1;8,00;Transferência entre contas')
    expect(r.lines).toBe(4)
    expect(r.missing).toEqual(['Categoria: Oferta', 'Conta: Banco'])
  })
})

describe('revenueReport', () => {
  it('soma as entradas por mês, separa contribuições e ignora transferências e estornos', () => {
    const cats = [
      { id: 'diz', name: 'Dízimos', direction: 'ENTRADA', is_contribution: true },
      { id: 'alu', name: 'Aluguel do salão', direction: 'ENTRADA' },
    ] as never
    const t = (
      date: string,
      type: string,
      cents: number,
      category_id = '',
      status = 'CONFIRMADO',
    ) =>
      ({
        date: `${date} 12:00:00.000Z`,
        type,
        amount_cents: cents,
        account_id: 'A',
        category_id,
        status,
      }) as never
    const r = revenueReport(
      [
        t('2026-01-05', 'ENTRADA', 1000, 'diz'),
        t('2026-01-20', 'ENTRADA', 300, 'alu'),
        t('2026-03-02', 'ENTRADA', 500, 'diz'),
        t('2026-03-03', 'TRANSFERENCIA', 9999),
        t('2026-03-04', 'SAIDA', 200),
        t('2026-03-05', 'ENTRADA', 700, 'diz', 'ESTORNADO'),
        t('2025-12-31', 'ENTRADA', 50, 'diz'),
      ],
      cats,
      '2026-01-01',
      '2026-03-31',
    )
    expect(r.months.map((x) => [x.month, x.contributions, x.other, x.total])).toEqual([
      ['2026-01', 1000, 300, 1300],
      ['2026-02', 0, 0, 0],
      ['2026-03', 500, 0, 500],
    ])
    expect(r.total).toBe(1800)
    expect(r.average).toBe(600)
  })
})

describe('availabilityReport com a regra do conciliado', () => {
  it('na conta bancária só soma o que foi conciliado', () => {
    const r = availabilityReport(
      [{ id: 'B', name: 'Banco', opening_balance_cents: 100 }],
      [
        {
          type: 'ENTRADA',
          date: '2026-01-02',
          amount_cents: 50,
          account_id: 'B',
          status: 'CONFIRMADO',
          bank_line_id: 'x',
        },
        {
          type: 'SAIDA',
          date: '2026-01-03',
          amount_cents: 999,
          account_id: 'B',
          status: 'CONFIRMADO',
        },
      ],
      '2026-01-31',
      (tx) => !!tx.bank_line_id,
    )
    expect(r.total).toBe(150)
  })
})
