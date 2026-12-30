// Contas do Financeiro feitas no navegador: saldos e totais a partir dos lançamentos.
// Lançamentos estornados nunca entram em saldo nem em total.

import type { FinAccount, FinCategory, FinDirection, FinTransaction } from '@/types/finance'

type TxLike = Pick<FinTransaction, 'type' | 'amount_cents' | 'account_id' | 'status' | 'date'> &
  Partial<
    Pick<FinTransaction, 'category_id' | 'is_anonymous' | 'person_id' | 'to_account_id' | 'is_refund'>
  >

/**
 * Estorno de compra no cartão (migração 0120): entra na conta do cartão como ENTRADA, mas nos
 * totais desconta a despesa (não é receita da igreja).
 */
export const isRefund = (tx: { type: string; is_refund?: boolean }) =>
  tx.type === 'ENTRADA' && !!tx.is_refund

const counts = (tx: TxLike) => tx.status !== 'ESTORNADO'
const signed = (tx: TxLike) => (tx.type === 'SAIDA' ? -tx.amount_cents : tx.amount_cents)

/**
 * Saldo de cada conta = saldo inicial + entradas - saídas ± transferências.
 * include: quando dado, diz se o lançamento entra no saldo daquela conta (ex.: só conciliados).
 */
export function accountBalances(
  accounts: Pick<FinAccount, 'id' | 'opening_balance_cents'>[],
  txs: TxLike[],
  include?: (tx: TxLike, accountId: string) => boolean,
): Record<string, number> {
  const balances: Record<string, number> = {}
  const ok = (tx: TxLike, id: string) => !include || include(tx, id)
  for (const a of accounts) balances[a.id] = a.opening_balance_cents || 0
  for (const tx of txs) {
    if (!counts(tx)) continue
    if (tx.type === 'TRANSFERENCIA') {
      if (tx.account_id in balances && ok(tx, tx.account_id))
        balances[tx.account_id] -= tx.amount_cents
      if (tx.to_account_id && tx.to_account_id in balances && ok(tx, tx.to_account_id))
        balances[tx.to_account_id] += tx.amount_cents
      continue
    }
    if (tx.account_id in balances && ok(tx, tx.account_id)) balances[tx.account_id] += signed(tx)
  }
  return balances
}

/** "2026-10-12 12:00:00.000Z" → "2026-10" */
export const monthOf = (date: string) => (date || '').slice(0, 7)

/** Primeiro dia do mês e primeiro dia do mês seguinte, para filtros de período. */
export function monthRange(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { start: `${ym}-01`, end: `${next}-01` }
}

/** Mês anterior ou seguinte: shiftMonth("2026-01", -1) → "2025-12" */
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const index = y * 12 + (m - 1) + delta
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

export interface PeriodTotals {
  income: number
  expense: number
  result: number
  contributions: number
  anonymous: number
}

/** Totais de um conjunto de lançamentos (normalmente os de um mês). */
export function periodTotals(
  txs: TxLike[],
  categories: Pick<FinCategory, 'id' | 'is_contribution'>[] = [],
): PeriodTotals {
  const contributionIds = new Set(categories.filter((c) => c.is_contribution).map((c) => c.id))
  const totals: PeriodTotals = { income: 0, expense: 0, result: 0, contributions: 0, anonymous: 0 }
  for (const tx of txs) {
    if (!counts(tx)) continue
    if (isRefund(tx)) {
      totals.expense -= tx.amount_cents
    } else if (tx.type === 'ENTRADA') {
      totals.income += tx.amount_cents
      if (tx.category_id && contributionIds.has(tx.category_id)) {
        totals.contributions += tx.amount_cents
        if (tx.is_anonymous) totals.anonymous += tx.amount_cents
      }
    } else if (tx.type === 'SAIDA') {
      totals.expense += tx.amount_cents
    }
  }
  totals.result = totals.income - totals.expense
  return totals
}

/** Entradas e saídas mês a mês, do mais antigo ao mais novo. */
export function monthlySeries(
  txs: TxLike[],
  lastMonth: string,
  months: number,
): { month: string; income: number; expense: number }[] {
  const series = Array.from({ length: months }, (_, i) => ({
    month: shiftMonth(lastMonth, i - months + 1),
    income: 0,
    expense: 0,
  }))
  const byMonth = new Map(series.map((s) => [s.month, s]))
  for (const tx of txs) {
    const bucket = counts(tx) ? byMonth.get(monthOf(tx.date)) : undefined
    if (!bucket) continue
    if (isRefund(tx)) bucket.expense -= tx.amount_cents
    else if (tx.type === 'ENTRADA') bucket.income += tx.amount_cents
    else if (tx.type === 'SAIDA') bucket.expense += tx.amount_cents
  }
  return series
}

/**
 * Contribuintes de um período: quantas pessoas diferentes contribuíram com nome e quantas
 * contribuições vieram sem nome (cada envelope ou oferta anônima conta uma vez).
 */
export function contributorStats(
  txs: TxLike[],
  categories: Pick<FinCategory, 'id' | 'is_contribution'>[],
): { named: number; anonymous: number } {
  const contributionIds = new Set(categories.filter((c) => c.is_contribution).map((c) => c.id))
  const people = new Set<string>()
  let anonymous = 0
  for (const tx of txs) {
    if (!counts(tx) || tx.type !== 'ENTRADA' || isRefund(tx)) continue
    if (!tx.category_id || !contributionIds.has(tx.category_id)) continue
    if (tx.person_id) people.add(tx.person_id)
    else if (tx.is_anonymous) anonymous++
  }
  return { named: people.size, anonymous }
}

/**
 * Lançamentos que tocam as contas escolhidas (filtro por congregação). Transferência entre uma
 * conta de dentro e uma de fora continua, porque mexe no saldo da conta de dentro.
 */
export function onlyAccounts<T extends TxLike>(txs: T[], accountIds: Set<string> | null): T[] {
  if (!accountIds) return txs
  return txs.filter(
    (tx) =>
      accountIds.has(tx.account_id) || (!!tx.to_account_id && accountIds.has(tx.to_account_id)),
  )
}

/**
 * Mesma data N meses depois; quando o dia não existe no mês (31 em fevereiro), usa o último dia.
 * addMonthsToDate("2026-01-31", 1) → "2026-02-28"
 */
export function addMonthsToDate(ymd: string, months: number): string {
  const ym = shiftMonth(ymd.slice(0, 7), months)
  const [y, m] = ym.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const day = Math.min(Number(ymd.slice(8, 10)), lastDay)
  return `${ym}-${String(day).padStart(2, '0')}`
}

/** Diferença em dias entre duas datas de calendário (b − a). */
export function daysBetween(a: string, b: string): number {
  const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  return Math.round((toUtc(b.slice(0, 10)) - toUtc(a.slice(0, 10))) / 86400000)
}

interface BillLike {
  amount_cents: number
  due_date: string
  status: string
  paid_at?: string
  paid_amount_cents?: number
  settled_cents?: number
}

/** O que falta quitar de um título (com baixa parcial, menos que o valor). */
export const billRemaining = (b: { amount_cents: number; settled_cents?: number }) =>
  Math.max(0, b.amount_cents - (b.settled_cents || 0))

export interface BillTotals {
  overdue: { count: number; cents: number }
  next7: { count: number; cents: number }
  /** Em aberto que vencem no mês de `today` (inclui as vencidas deste mês). */
  openMonth: { count: number; cents: number }
  paidMonth: { count: number; cents: number }
}

/** Resumo das contas a pagar (ou a receber) para os cartões: vencidas, próximos 7 dias, mês. */
export function billTotals(bills: BillLike[], today: string): BillTotals {
  const zero = () => ({ count: 0, cents: 0 })
  const out: BillTotals = { overdue: zero(), next7: zero(), openMonth: zero(), paidMonth: zero() }
  const add = (b: { count: number; cents: number }, cents: number) => {
    b.count += 1
    b.cents += cents
  }
  const month = today.slice(0, 7)
  for (const bill of bills) {
    if (bill.status === 'ABERTO') {
      const days = daysBetween(today, bill.due_date)
      const left = billRemaining(bill)
      if (days < 0) add(out.overdue, left)
      else if (days <= 7) add(out.next7, left)
      if (monthOf(bill.due_date) === month) add(out.openMonth, left)
    } else if (bill.status === 'PAGO' && monthOf(bill.paid_at || '') === month) {
      add(out.paidMonth, bill.paid_amount_cents || bill.amount_cents)
    }
  }
  return out
}

/** Plano de contas sugerido para uma igreja que está começando. */
export const DEFAULT_CATEGORIES: {
  name: string
  direction: FinDirection
  is_contribution?: boolean
  /** Grupo totalizador onde a categoria fica no plano de contas. */
  group: string
}[] = [
  { name: 'Dízimo', direction: 'ENTRADA', is_contribution: true, group: 'Contribuições' },
  { name: 'Oferta', direction: 'ENTRADA', is_contribution: true, group: 'Contribuições' },
  {
    name: 'Oferta de missões',
    direction: 'ENTRADA',
    is_contribution: true,
    group: 'Contribuições',
  },
  { name: 'Campanha', direction: 'ENTRADA', is_contribution: true, group: 'Contribuições' },
  { name: 'Eventos e inscrições', direction: 'ENTRADA', group: 'Outras receitas' },
  { name: 'Outras entradas', direction: 'ENTRADA', group: 'Outras receitas' },
  { name: 'Aluguel', direction: 'SAIDA', group: 'Despesas fixas' },
  { name: 'Energia', direction: 'SAIDA', group: 'Despesas fixas' },
  { name: 'Água', direction: 'SAIDA', group: 'Despesas fixas' },
  { name: 'Internet e telefone', direction: 'SAIDA', group: 'Despesas fixas' },
  { name: 'Manutenção e limpeza', direction: 'SAIDA', group: 'Despesas administrativas' },
  { name: 'Material de escritório', direction: 'SAIDA', group: 'Despesas administrativas' },
  { name: 'Prebenda pastoral', direction: 'SAIDA', group: 'Despesas administrativas' },
  { name: 'Ministérios', direction: 'SAIDA', group: 'Ministérios e missões' },
  { name: 'Missões', direction: 'SAIDA', group: 'Ministérios e missões' },
  { name: 'Ação social', direction: 'SAIDA', group: 'Ministérios e missões' },
  { name: 'Tarifas bancárias', direction: 'SAIDA', group: 'Despesas bancárias' },
  { name: 'Outras saídas', direction: 'SAIDA', group: 'Outras despesas' },
]
