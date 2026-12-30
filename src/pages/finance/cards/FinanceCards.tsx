// Cartões de crédito da igreja (migração 0120): a dívida de cada cartão, as faturas, as
// compras lançadas pelo portador que esperam a fatura, os parcelamentos e o cadastro
// (portadores, dias de fechamento e vencimento, política de comprovante e aprovação).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeftRight,
  CreditCard,
  Loader2,
  Plus,
  Settings2,
  Upload,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'
import { looksLikeCardBill } from '@/lib/cardStatement'
import {
  cancelPlan,
  cardSummary,
  convertOldPayment,
  listCards,
  listPlans,
  listStatements,
  listWaitingLines,
} from '@/services/financeCards'
import type {
  CardSummary,
  FinAccount,
  FinCard,
  FinCardLine,
  FinCardPlan,
  FinCardStatement,
  FinTransaction,
} from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader, ReadOnlyNotice, cardClass, primaryButtonClass, shortDate, useFinanceAccess } from '../shared'
import { useFinanceLookups } from '../useFinanceLookups'
import CardImportDialog from './CardImportDialog'
import CardSettingsDialog from './CardSettingsDialog'
import { Money, PaymentBadge, ReviewBadge, serverError } from './cardShared'

export default function FinanceCards() {
  const { currentChurch } = useAuth()
  const churchId = currentChurch?.id || ''
  const navigate = useNavigate()
  const { canView, canEdit } = useFinanceAccess('cartoes')
  const { can } = useAuth()
  const canRegistry = can('financeiro.cadastros.alterar') || can('financeiro.cadastros.novo')
  const { toast } = useToast()
  const { confirm, dialog } = useConfirm()
  const { lookups, reload: reloadLookups, loading: lookupsLoading } = useFinanceLookups(churchId)

  const cardAccounts = useMemo(
    () => lookups.accounts.filter((a) => a.kind === 'CARTAO'),
    [lookups.accounts],
  )
  const [selected, setSelected] = useState('')
  const [summary, setSummary] = useState<CardSummary[]>([])
  const [statements, setStatements] = useState<FinCardStatement[]>([])
  const [waiting, setWaiting] = useState<FinCardLine[]>([])
  const [plans, setPlans] = useState<FinCardPlan[]>([])
  const [cards, setCards] = useState<FinCard[]>([])
  const [oldPayments, setOldPayments] = useState<FinTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [settings, setSettings] = useState<FinAccount | null | 'new'>(null)
  const [busy, setBusy] = useState('')

  const account = cardAccounts.find((a) => a.id === selected)

  useEffect(() => {
    if (!selected && cardAccounts.length) setSelected(cardAccounts[0].id)
  }, [cardAccounts, selected])

  const loadSummary = useCallback(async () => {
    if (!churchId) return
    try {
      const [s, c] = await Promise.all([cardSummary(churchId), listCards(churchId)])
      setSummary(s)
      setCards(c)
    } catch (err) {
      toast({ title: 'Não foi possível carregar os cartões', description: serverError(err), variant: 'destructive' })
    }
  }, [churchId, toast])

  const loadCard = useCallback(async () => {
    if (!selected) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const acc = lookups.accounts.find((a) => a.id === selected)
      const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10)
      const [st, w, p, old] = await Promise.all([
        listStatements(selected),
        listWaitingLines(churchId, selected),
        listPlans(selected),
        acc?.pay_account_id
          ? pb.collection('fin_transactions').getFullList<FinTransaction>({
              filter: pb.filter(
                "account_id = {:a} && type = 'SAIDA' && status = 'CONFIRMADO' && date >= {:d}",
                { a: acc.pay_account_id, d: `${since} 00:00:00.000Z` },
              ),
              sort: '-date',
              fields: 'id,date,amount_cents,description,category_id,account_id,bank_line_id',
            })
          : Promise.resolve([] as FinTransaction[]),
      ])
      setStatements(st)
      setWaiting(w)
      setPlans(p)
      setOldPayments(old.filter((t) => looksLikeCardBill(t.description || '')))
    } catch (err) {
      toast({ title: 'Não foi possível carregar o cartão', description: serverError(err), variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [selected, churchId, lookups.accounts, toast])

  useEffect(() => {
    loadSummary()
  }, [loadSummary])
  useEffect(() => {
    loadCard()
  }, [loadCard])

  const sum = (id: string) => summary.find((s) => s.account_id === id)
  const totalDebt = summary.reduce((a, s) => a + Math.max(0, s.debt_cents), 0)

  if (!canView) return <div className="p-6"><ReadOnlyNotice /></div>

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      {dialog}
      <PageHeader
        title="Cartões de crédito"
        subtitle={
          <>
            Cada compra da fatura com a sua categoria. Dívida nos cartões hoje:{' '}
            <strong className="text-slate-800">{formatCents(totalDebt)}</strong>
          </>
        }
      >
        <Button variant="outline" className="gap-2" onClick={() => navigate('/financeiro/meus-cartoes')}>
          <CreditCard className="h-4 w-4" /> Minhas compras
        </Button>
        {canRegistry && (
          <Button variant="outline" className="gap-2" onClick={() => setSettings('new')}>
            <Plus className="h-4 w-4" /> Novo cartão
          </Button>
        )}
        {canEdit && account && (
          <Button className={primaryButtonClass} onClick={() => setImporting(true)}>
            <Upload className="h-4 w-4" /> Importar fatura
          </Button>
        )}
      </PageHeader>
      {!canEdit && <ReadOnlyNotice />}

      {lookupsLoading ? (
        <Skeleton className="h-28 w-full" />
      ) : cardAccounts.length === 0 ? (
        <div className={cn(cardClass, 'p-8 text-center text-sm text-slate-500')}>
          Nenhum cartão de crédito cadastrado.{' '}
          {canRegistry ? 'Use “Novo cartão” para começar.' : 'Peça ao tesoureiro para cadastrar.'}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cardAccounts.map((a) => {
            const s = sum(a.id)
            const holders = cards.filter((c) => c.account_id === a.id && c.is_active)
            return (
              <button
                key={a.id}
                onClick={() => setSelected(a.id)}
                className={cn(
                  cardClass,
                  'space-y-2 p-4 text-left transition',
                  selected === a.id ? 'ring-2 ring-teal-600' : 'hover:border-slate-300',
                  !a.is_active && 'opacity-60',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <CreditCard className="h-4 w-4 text-slate-500" /> {a.name}
                  </span>
                  {a.card_brand && <span className="text-xs text-slate-500">{a.card_brand}</span>}
                </div>
                <div>
                  <div className="text-xs text-slate-500">Dívida no cartão</div>
                  <div className="text-xl font-bold tabular-nums text-slate-900">
                    {formatCents(Math.max(0, s?.debt_cents || 0))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs text-slate-500">
                  {s?.last_statement ? (
                    <>
                      <span>Fatura {shortDate(s.last_statement.due_date)}</span>
                      <ReviewBadge status={s.last_statement.status} />
                      <PaymentBadge status={s.last_statement.payment_status} />
                    </>
                  ) : (
                    <span>Nenhuma fatura importada</span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  {holders.length
                    ? holders.map((c) => `${c.holder_name || 'Cartão'} ·${c.last4}`).join(', ')
                    : 'Sem portadores cadastrados'}
                  {(s?.pending_lines || 0) > 0 && (
                    <span className="ml-1 font-semibold text-amber-700">· {s?.pending_lines} a detalhar</span>
                  )}
                  {(s?.waiting_lines || 0) > 0 && <span className="ml-1">· {s?.waiting_lines} esperando a fatura</span>}
                </div>
              </button>
            )
          })}
        </div>
      )}

      {account && (
        <Tabs defaultValue="faturas" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="faturas">Faturas</TabsTrigger>
              <TabsTrigger value="aguardando">Esperando a fatura {waiting.length ? `(${waiting.length})` : ''}</TabsTrigger>
              <TabsTrigger value="parcelados">Parcelados {plans.filter((p) => p.status === 'ATIVO').length || ''}</TabsTrigger>
              {oldPayments.length > 0 && <TabsTrigger value="antigos">Pagamentos antigos ({oldPayments.length})</TabsTrigger>}
            </TabsList>
            {canRegistry && (
              <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setSettings(account)}>
                <Settings2 className="h-4 w-4" /> Configurar {account.name}
              </Button>
            )}
          </div>

          <TabsContent value="faturas">
            <div className={cn(cardClass, 'divide-y divide-slate-100')}>
              {loading && <Skeleton className="m-4 h-16" />}
              {!loading && statements.length === 0 && (
                <p className="p-6 text-center text-sm text-slate-500">
                  Nenhuma fatura ainda. Use “Importar fatura” com o PDF, OFX ou CSV do banco.
                </p>
              )}
              {statements.map((st) => (
                <Link
                  key={st.id}
                  to={`/financeiro/cartoes/fatura/${st.id}`}
                  className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-slate-50"
                >
                  <div className="w-28 font-semibold text-slate-900">
                    {st.reference_month.slice(5, 7)}/{st.reference_month.slice(0, 4)}
                  </div>
                  <div className="text-sm text-slate-500">vence {shortDate(st.due_date, true)}</div>
                  <ReviewBadge status={st.status} />
                  <PaymentBadge status={st.payment_status} />
                  <div className="ml-auto text-right">
                    <Money cents={st.total_cents} className="font-semibold" />
                    {st.payment_status === 'PARCIAL' && (
                      <div className="text-xs text-slate-500">pago {formatCents(st.paid_cents)}</div>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="aguardando">
            <div className={cn(cardClass, 'divide-y divide-slate-100')}>
              <p className="px-4 py-3 text-xs text-slate-500">
                Compras que o portador lançou na hora (com a foto do comprovante). Quando a fatura
                chega, cada uma se liga sozinha à linha de mesmo valor (até 3 dias de diferença).
              </p>
              {waiting.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nenhuma compra esperando.</p>}
              {waiting.map((l) => (
                <div key={l.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span className="w-20 text-xs text-slate-500">{shortDate(l.date)}</span>
                  <span className="flex-1 truncate">
                    {l.description}
                    <span className="ml-1 text-xs text-slate-500">· {l.captured_by_name} · final {l.last4}</span>
                  </span>
                  <Money cents={l.amount_cents} className="font-semibold" />
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="parcelados">
            <div className={cn(cardClass, 'divide-y divide-slate-100')}>
              {plans.length === 0 && (
                <p className="p-6 text-center text-sm text-slate-500">
                  Nenhum parcelamento. Ao detalhar a parcela 1, as próximas entram já detalhadas.
                </p>
              )}
              {plans.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <span className="flex-1 truncate font-medium">{p.description || p.merchant_norm}</span>
                  <span className="text-xs text-slate-500">
                    {p.last_installment}/{p.installments} parcelas de {formatCents(p.installment_cents)}
                  </span>
                  <span className="text-xs text-slate-500">
                    falta {formatCents(Math.max(0, p.installments - p.last_installment) * p.installment_cents)}
                  </span>
                  <span className="text-xs font-semibold text-slate-600">
                    {p.status === 'ATIVO' ? 'Em andamento' : p.status === 'TERMINADO' ? 'Terminado' : 'Cancelado'}
                  </span>
                  {canEdit && p.status === 'ATIVO' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy === p.id}
                      onClick={() =>
                        confirm({
                          title: 'Encerrar este parcelamento?',
                          description:
                            'Use quando a compra foi quitada antes ou cancelada. As próximas parcelas que aparecerem vão pedir detalhamento.',
                          confirmLabel: 'Encerrar',
                          onConfirm: async () => {
                            setBusy(p.id)
                            try {
                              await cancelPlan(p.id)
                              await loadCard()
                            } finally {
                              setBusy('')
                            }
                          },
                        })
                      }
                    >
                      Encerrar
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="antigos">
            <div className={cn(cardClass, 'divide-y divide-slate-100')}>
              <p className="px-4 py-3 text-xs text-slate-500">
                Saídas da conta que paga o cartão que parecem pagamento de fatura e foram lançadas
                como despesa (do jeito antigo). Converta uma a uma em pagamento da fatura, para que
                as compras detalhadas da fatura tomem o lugar delas. A saída antiga é estornada (fica
                no histórico) e o mesmo movimento do extrato fica conciliado com a transferência.
              </p>
              {oldPayments.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <span className="w-20 text-xs text-slate-500">{shortDate(t.date, true)}</span>
                  <span className="flex-1 truncate">{t.description}</span>
                  <Money cents={t.amount_cents} className="font-semibold" />
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={busy === t.id}
                      onClick={() =>
                        confirm({
                          title: `Converter em pagamento da fatura do ${account.name}?`,
                          description: `A saída de ${formatCents(t.amount_cents)} de ${shortDate(t.date, true)} é estornada e vira transferência para o cartão. Faça isso só depois de importar e detalhar a fatura que ela pagou, senão a despesa some dos relatórios até lá.`,
                          confirmLabel: 'Converter',
                          onConfirm: async () => {
                            setBusy(t.id)
                            try {
                              await convertOldPayment(t.id, account.id)
                              toast({ title: 'Convertido em pagamento da fatura' })
                              await Promise.all([loadCard(), loadSummary()])
                            } catch (err) {
                              toast({ title: 'Não deu certo', description: serverError(err), variant: 'destructive' })
                            } finally {
                              setBusy('')
                            }
                          },
                        })
                      }
                    >
                      {busy === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowLeftRight className="h-4 w-4" />}
                      Converter
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      )}

      <CardImportDialog
        account={account}
        lastStatement={statements[0]}
        open={importing}
        onClose={() => setImporting(false)}
        onImported={(id) => {
          loadSummary()
          navigate(`/financeiro/cartoes/fatura/${id}`)
        }}
      />
      <CardSettingsDialog
        churchId={churchId}
        account={settings === 'new' ? null : settings}
        open={settings !== null}
        lookups={lookups}
        cards={cards}
        onClose={() => setSettings(null)}
        onSaved={async (id) => {
          await reloadLookups()
          await loadSummary()
          if (id) setSelected(id)
        }}
      />
    </div>
  )
}
