import React from 'react'
import { FileBarChart, HandCoins, Plus, Receipt } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'
import { getLocalTodayYMD } from '@/lib/dateUtils'
import { billRemaining } from '@/lib/financeSummary'
import { daysFrom, dueLabel, monthName } from '@/lib/home'
import { Skeleton } from '@/components/ui/skeleton'
import type { FinanceHomeData } from './useFinanceHome'
import { Kpi, KpiRow, MiniDate, Panel, QuickLinks } from './parts'

/** Blocos do Financeiro no Início. Valores só do que já vale no saldo (conciliado). */
export default function FinanceSection({
  data,
  blocks,
}: {
  data: FinanceHomeData
  blocks: string[]
}) {
  const today = getLocalTodayYMD()
  const month = monthName(today.slice(0, 7))
  const t = data.monthTotals

  const parts: Record<string, React.ReactNode> = {
    'financeiro.kpis': data.canPanel ? (
      <KpiRow>
        <Kpi
          label="Saldo conciliado"
          value={formatCents(data.total)}
          hint={`${data.visibleAccounts.length} ${data.visibleAccounts.length === 1 ? 'conta' : 'contas'}${data.pendingTotal ? ` · ${data.pendingTotal} a conciliar` : ''}`}
          loading={data.loading}
          to="/financeiro"
        />
        <Kpi
          label={`Entradas em ${month}`}
          value={formatCents(t.income)}
          hint="só o que já foi conciliado"
          loading={data.loading}
        />
        <Kpi label={`Saídas em ${month}`} value={formatCents(t.expense)} loading={data.loading} />
        <Kpi
          label="Resultado do mês"
          value={`${t.result > 0 ? '+ ' : ''}${formatCents(t.result)}`}
          tone={t.result >= 0 ? 'ok' : 'danger'}
          hint={data.unclosed ? `${monthName(data.unclosed)} ainda não fechado` : undefined}
          loading={data.loading}
        />
      </KpiRow>
    ) : null,
    'financeiro.bills': data.canBills ? (
      <Panel
        title="A pagar nos próximos 7 dias"
        link={{ to: '/financeiro/contas', label: 'Ver contas' }}
      >
        {data.loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : (
          (() => {
            const list = data.payBills.filter((b) => daysFrom(today, b.due_date) <= 7).slice(0, 6)
            if (!list.length)
              return (
                <p className="px-5 py-6 text-center text-sm text-slate-500">
                  Nada vence nos próximos 7 dias.
                </p>
              )
            return (
              <ul className="divide-y divide-slate-100">
                {list.map((b) => {
                  const days = daysFrom(today, b.due_date)
                  return (
                    <li key={b.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                      <MiniDate date={b.due_date} />
                      <div className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
                        {b.description}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold tabular-nums text-slate-900">
                          {formatCents(billRemaining(b))}
                        </div>
                        <div
                          className={cn(
                            'text-xs font-semibold',
                            days <= 0
                              ? 'text-red-600'
                              : days === 1
                                ? 'text-amber-700'
                                : 'text-slate-400',
                          )}
                        >
                          {dueLabel(days)}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )
          })()
        )}
      </Panel>
    ) : null,
    'financeiro.accounts':
      data.canPanel && (data.loading || data.visibleAccounts.length > 0) ? (
        <Panel
          title="Saldo por conta"
          sub="conciliado"
          link={{ to: '/financeiro/saldos', label: 'Extratos' }}
        >
          {data.loading ? (
            <div className="p-5">
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.visibleAccounts.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                  <span className="min-w-0 flex-1 truncate text-slate-700">{a.name}</span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatCents(data.balances[a.id] || 0)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null,
    'financeiro.quick': (
      <QuickLinks
        items={[
          {
            to: '/financeiro/contas?novo=1',
            label: 'Nova conta a pagar',
            icon: Receipt,
            tone: 'bg-sky-50 text-sky-700',
            show: data.canNewBill,
          },
          {
            to: '/financeiro/contagem',
            label: 'Contagem do culto',
            icon: HandCoins,
            tone: 'bg-amber-50 text-amber-700',
            show: data.canCount,
          },
          {
            to: '/financeiro/conciliacao',
            label: 'Conciliar extrato',
            icon: Plus,
            tone: 'bg-teal-50 text-teal-700',
            show: data.canEdit,
          },
          {
            to: '/financeiro/relatorios',
            label: 'Relatórios',
            icon: FileBarChart,
            tone: 'bg-violet-50 text-violet-700',
            show: data.canReports,
          },
        ]}
      />
    ),
  }

  return (
    <BlockStack parts={parts} blocks={blocks} pair={['financeiro.bills', 'financeiro.accounts']} />
  )
}

/** Mostra os blocos na ordem; dois blocos "par" seguidos ficam lado a lado no computador. */
export function BlockStack({
  parts,
  blocks,
  pair,
}: {
  parts: Record<string, React.ReactNode>
  blocks: string[]
  pair?: [string, string]
}) {
  const rows: React.ReactNode[] = []
  const visible = blocks.filter((id) => parts[id])
  for (let i = 0; i < visible.length; i++) {
    const id = visible[i]
    const nextId = visible[i + 1]
    if (pair && pair.includes(id) && nextId && pair.includes(nextId)) {
      rows.push(
        <div key={id} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
          {parts[id]}
          {parts[nextId]}
        </div>,
      )
      i++
    } else {
      rows.push(<React.Fragment key={id}>{parts[id]}</React.Fragment>)
    }
  }
  return <div className="space-y-5">{rows}</div>
}
