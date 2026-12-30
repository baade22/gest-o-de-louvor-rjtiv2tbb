import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { getLocalTodayYMD } from '@/lib/dateUtils'
import {
  accountBalances,
  billRemaining,
  monthOf,
  periodTotals,
  shiftMonth,
} from '@/lib/financeSummary'
import { isRealized, realizedFilter } from '@/lib/realizedBalance'
import { financeTodos } from '@/lib/home'
import pb from '@/lib/pocketbase/client'
import {
  listAccounts,
  listCategories,
  listClosings,
  listLedger,
  listOpenBills,
  listOpenObjections,
  listPendingLines,
  listReceipts,
  lockedUntil,
} from '@/services/finance'
import type { FinAccount, FinBill, FinCategory, FinTransaction } from '@/types/finance'
import { useReconcileStarts } from '@/pages/finance/useReconcileStarts'

export type FinanceHomeData = ReturnType<typeof useFinanceHome>

/**
 * Dados do Financeiro no Início. Cada parte só é buscada por quem tem a chave da tela
 * (as regras do servidor conferem as mesmas chaves) e uma parte que falha não derruba as outras.
 * Saldo e totais do mês: só o que já vale no saldo (conciliado).
 */
export function useFinanceHome(enabled: boolean) {
  const { currentChurch, can } = useAuth()
  const churchId = enabled ? currentChurch?.id : undefined
  const today = getLocalTodayYMD()

  const canPanel = can('financeiro.painel.ver')
  const canBills = can('financeiro.contas_pagar.ver')
  const canApproveCount = can('financeiro.contagem.aprovar')
  const canReconcile = can('financeiro.conciliacao.ver')
  const canReply = can('financeiro.auditoria.responder')
  const canClose = can('financeiro.fechamento.fechar')

  const [loading, setLoading] = useState(true)
  const [accounts, setAccounts] = useState<FinAccount[]>([])
  const [categories, setCategories] = useState<FinCategory[]>([])
  const [ledger, setLedger] = useState<FinTransaction[]>([])
  const [bills, setBills] = useState<FinBill[] | null>(null)
  const [counts, setCounts] = useState<{ date: string }[] | null>(null)
  const [pending, setPending] = useState<{ account_id: string }[] | null>(null)
  const [receipts, setReceipts] = useState<number | null>(null)
  const [objections, setObjections] = useState<string[] | null>(null)
  const [locked, setLocked] = useState<string | null>(null)

  useEffect(() => {
    if (!churchId) return
    let alive = true
    setLoading(true)
    const none = <T>() => Promise.resolve(null as T | null)
    const safe = <T>(p: Promise<T>) => p.catch(() => null as T | null)
    Promise.all([
      canPanel || canReconcile ? safe(listAccounts(churchId)) : none<FinAccount[]>(),
      canPanel ? safe(listCategories(churchId)) : none<FinCategory[]>(),
      canPanel ? safe(listLedger(churchId)) : none<FinTransaction[]>(),
      canBills ? safe(listOpenBills(churchId)) : none<FinBill[]>(),
      canApproveCount
        ? safe(
            pb.collection('fin_counts').getFullList<{ date: string }>({
              filter: pb.filter("church_id = {:churchId} && status = 'CONTADO'", { churchId }),
              fields: 'id,date',
            }),
          )
        : none<{ date: string }[]>(),
      canReconcile ? safe(listPendingLines(churchId)) : none<{ account_id: string }[]>(),
      canReconcile
        ? safe(
            listReceipts(churchId, 'conferir').then((r) =>
              r.has_more ? Math.max(r.items.length, 21) : r.items.length,
            ),
          )
        : none<number>(),
      canReply ? safe(listOpenObjections(churchId)) : none<{ month: string }[]>(),
      canClose && canPanel
        ? safe(listClosings(churchId))
        : none<Parameters<typeof lockedUntil>[0]>(),
    ])
      .then(([a, c, l, b, cnt, p, r, o, cl]) => {
        if (!alive) return
        setAccounts(a || [])
        setCategories(c || [])
        setLedger(l || [])
        setBills(b)
        setCounts(cnt)
        setPending(p)
        setReceipts(r)
        setObjections(o ? o.map((x) => x.month) : null)
        setLocked(cl ? lockedUntil(cl) : null)
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [churchId, canPanel, canBills, canApproveCount, canReconcile, canReply, canClose])

  const starts = useReconcileStarts(churchId, accounts)
  const balances = useMemo(
    () => accountBalances(accounts, ledger, realizedFilter(starts)),
    [accounts, ledger, starts],
  )
  // Cartão de crédito não é dinheiro da igreja
  const total = accounts
    .filter((a) => a.kind !== 'CARTAO')
    .reduce((s, a) => s + (balances[a.id] || 0), 0)
  const month = today.slice(0, 7)
  // Totais do mês só com o que já vale no saldo de cada conta
  const monthTotals = useMemo(
    () =>
      periodTotals(
        ledger.filter((tx) => monthOf(tx.date) === month && isRealized(tx, tx.account_id, starts)),
        categories,
      ),
    [ledger, categories, month, starts],
  )
  const visibleAccounts = accounts.filter((a) => a.is_active || balances[a.id])

  const payBills = useMemo(
    () =>
      (bills || [])
        .filter((b) => b.kind === 'PAGAR' && b.status === 'ABERTO')
        .sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [bills],
  )

  // Mês passado (ou anterior) com lançamentos e ainda sem fechamento
  const lastMonth = shiftMonth(month, -1)
  const unclosed =
    locked !== null && locked < lastMonth
      ? ledger
          .map((tx) => monthOf(tx.date))
          .filter((m) => m > locked && m <= lastMonth)
          .sort()[0]
      : undefined

  const accountName = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts])
  const pendingByName = useMemo(() => {
    if (!pending) return null
    const out: Record<string, number> = {}
    for (const line of pending) {
      const name = accountName.get(line.account_id) || 'Banco'
      out[name] = (out[name] || 0) + 1
    }
    return out
  }, [pending, accountName])

  const todos = useMemo(
    () =>
      financeTodos({
        today,
        bills: bills
          ? payBills.map((b) => ({
              description: b.description,
              due_date: b.due_date,
              left_cents: billRemaining(b),
            }))
          : null,
        countsToApprove: counts,
        pendingLines: pendingByName,
        receipts,
        objections,
        unclosed,
      }),
    [today, bills, payBills, counts, pendingByName, receipts, objections, unclosed],
  )

  const pendingTotal = pending?.length ?? 0

  return {
    loading: enabled && loading,
    canPanel,
    canBills,
    canEdit: can('financeiro.lancamentos.novo'),
    canCount: can('financeiro.contagem.novo'),
    canNewBill: can('financeiro.contas_pagar.novo'),
    canReports: can('financeiro.relatorios.ver'),
    total,
    monthTotals,
    visibleAccounts,
    balances,
    payBills,
    pendingTotal,
    unclosed,
    todos,
  }
}
