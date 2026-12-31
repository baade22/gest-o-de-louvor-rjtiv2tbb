import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { MoneyEcho } from '@/components/MoneyEcho'
import { Money } from '@/components/ui/money'
import { StatusBadge as UiStatusBadge } from '@/components/ui/status-badge'
import { useReauth, withReauth } from '@/components/ReauthDialog'
import { FieldError, fieldErrorRing } from '@/components/ui/field-error'
import { fieldErrorsPt } from '@/lib/pocketbase/errors'
import { useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ListChecks,
  Loader2,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Repeat,
  Search,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { formatCents, centsToInput, parseMoneyToCents } from '@/lib/money'
import { getLocalTodayYMD } from '@/lib/dateUtils'
import {
  cancelBill,
  createBills,
  listBills,
  openBillAttachment,
  saveRegistry,
  settleBill,
  updateBill,
  listBillPayments,
  listLedger,
  splitInstallments,
  voidTransaction,
  type BillInput,
  type BillRepeat,
} from '@/services/finance'
import type {
  FinAccountKind,
  FinBill,
  FinBillKind,
  FinPaymentMethod,
  FinSupplier,
  FinTransaction,
  Person,
} from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { accountBalances, billRemaining, billTotals, daysBetween } from '@/lib/financeSummary'
import { realizedFilter } from '@/lib/realizedBalance'
import { useReconcileStarts } from './useReconcileStarts'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useConfirm } from '@/components/ConfirmDialog'
import type { FinanceLookups } from './TransactionSheet'
import { useFinanceLookups } from './useFinanceLookups'
import FinanceTransactions from './FinanceTransactions'
import {
  DOCUMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PageHeader,
  ReadOnlyNotice,
  SearchPicker,
  cardClass,
  errorMessage,
  primaryButtonClass,
  shortDate,
  useFinanceAccess,
} from './shared'

const NONE = '__none__'

/** TODOS: todas as entradas ou saídas do mês, com ou sem título (contagens, conciliação...). */
type StatusFilter = 'ABERTO' | 'PAGO' | 'CANCELADO' | 'TODOS'

const words = (kind: FinBillKind) =>
  kind === 'PAGAR'
    ? {
        tab: 'A pagar',
        noun: 'conta a pagar',
        pay: 'Pagar',
        paid: 'Paga',
        paidPlural: 'Pagas',
        paidMonth: 'Pagas no mês',
        who: 'Fornecedor',
      }
    : {
        tab: 'A receber',
        noun: 'conta a receber',
        pay: 'Receber',
        paid: 'Recebida',
        paidPlural: 'Recebidas',
        paidMonth: 'Recebidas no mês',
        who: 'De quem',
      }

/** "Venceu há 3 dias", "Vence hoje", "Vence em 5 dias" */
function dueLabel(due: string, today: string) {
  const days = daysBetween(today, due)
  if (days < 0) return { text: `Venceu há ${-days} ${days === -1 ? 'dia' : 'dias'}`, late: true }
  if (days === 0) return { text: 'Vence hoje', late: false, soon: true }
  if (days === 1) return { text: 'Vence amanhã', late: false, soon: true }
  return { text: `Vence em ${days} dias`, late: false, soon: days <= 7 }
}

const counterpartOf = (bill: FinBill) =>
  bill.expand?.supplier_id?.name || bill.expand?.person_id?.name || bill.description

function Stat({
  icon: Icon,
  tone,
  label,
  cents,
  count,
}: {
  icon: LucideIcon
  tone: string
  label: string
  cents: number
  count: number
}) {
  return (
    <div className={cn(cardClass, 'min-w-0 p-4')}>
      <div className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
        <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', tone)}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="leading-tight">{label}</span>
      </div>
      <div className="mt-3 text-[20px] font-bold tabular-nums tracking-tight text-slate-900 sm:text-[22px]">
        {formatCents(cents)}
      </div>
      <div className="mt-0.5 text-xs text-slate-500">
        {count} {count === 1 ? 'conta' : 'contas'}
      </div>
    </div>
  )
}

export default function FinanceBills() {
  const { currentChurch } = useAuth()
  const { canEdit } = useFinanceAccess('contas_pagar')
  const { toast } = useToast()
  const { confirm, dialog } = useConfirm()
  const [params, setParams] = useSearchParams()
  const churchId = currentChurch?.id
  const kind: FinBillKind = params.get('tipo') === 'receber' ? 'RECEBER' : 'PAGAR'
  const w = words(kind)
  const today = getLocalTodayYMD()

  const [bills, setBills] = useState<FinBill[]>([])
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState<StatusFilter>(() =>
    params.get('status') === 'todos' ? 'TODOS' : 'ABERTO',
  )
  const [search, setSearch] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<FinBill | null>(null)
  const [settling, setSettling] = useState<FinBill | null>(null)
  const { lookups, reload: reloadLookups } = useFinanceLookups(churchId)

  const load = useCallback(async () => {
    if (!churchId) return
    setLoading(true)
    try {
      setBills(await listBills(churchId))
    } catch (err) {
      console.error(err)
      toast({ title: 'Erro ao carregar as contas', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [churchId, toast])

  useEffect(() => {
    load()
  }, [load])

  // Atalho vindo do painel: /financeiro/contas?novo=1
  useEffect(() => {
    if (params.get('novo') && canEdit) {
      setEditing(null)
      setSheetOpen(true)
      params.delete('novo')
      setParams(params, { replace: true })
    }
  }, [params, setParams, canEdit])

  const setKind = (next: FinBillKind) => {
    if (next === kind) return
    if (next === 'RECEBER') params.set('tipo', 'receber')
    else params.delete('tipo')
    setParams(params, { replace: true })
  }

  const ofKind = useMemo(() => bills.filter((b) => b.kind === kind), [bills, kind])
  const totals = useMemo(() => billTotals(ofKind, today), [ofKind, today])
  const openCount = (k: FinBillKind) =>
    bills.filter((b) => b.kind === k && b.status === 'ABERTO').length

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    const list = ofKind.filter((b) => {
      if (b.status !== status) return false
      if (!term) return true
      return `${counterpartOf(b)} ${b.description} ${b.expand?.category_id?.name || ''} ${b.document_number || ''}`
        .toLowerCase()
        .includes(term)
    })
    // Pagas: as mais recentes primeiro; em aberto: pelo vencimento
    if (status === 'PAGO')
      return [...list].sort((a, b) => (b.paid_at || '').localeCompare(a.paid_at || ''))
    if (status === 'CANCELADO')
      return [...list].sort((a, b) => b.due_date.localeCompare(a.due_date))
    return list
  }, [ofKind, status, search])

  const handleCancel = (bill: FinBill) =>
    confirm({
      title: `Cancelar esta ${w.noun}?`,
      description: 'Ela sai das pendências e fica no histórico como cancelada.',
      confirmLabel: 'Cancelar conta',
      destructive: true,
      onConfirm: async () => {
        await cancelBill(bill.id)
        toast({ title: 'Conta cancelada' })
        load()
      },
    })

  const statusChips: { value: StatusFilter; label: string }[] = [
    { value: 'ABERTO', label: 'Em aberto' },
    { value: 'PAGO', label: w.paidPlural },
    { value: 'CANCELADO', label: 'Canceladas' },
    { value: 'TODOS', label: kind === 'PAGAR' ? 'Todas as saídas' : 'Todas as entradas' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        title="Contas a pagar e receber"
        subtitle="Vencimentos, baixas e contas que se repetem todo mês"
      >
        {canEdit && (
          <Button
            onClick={() => {
              setEditing(null)
              setSheetOpen(true)
            }}
            className={primaryButtonClass}
          >
            <Plus className="h-4 w-4" />
            Nova {w.noun}
          </Button>
        )}
      </PageHeader>

      {!canEdit && <ReadOnlyNotice />}

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 sm:w-80">
        {(['PAGAR', 'RECEBER'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-md py-2 text-[13px] font-semibold transition-colors',
              kind === k
                ? cn('bg-white shadow-xs', k === 'PAGAR' ? 'text-rose-700' : 'text-emerald-700')
                : 'text-slate-500',
            )}
          >
            {words(k).tab}
            {!loading && openCount(k) > 0 && (
              <span className="rounded-full bg-slate-200 px-1.5 text-[11px] text-slate-700">
                {openCount(k)}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat
            icon={AlertTriangle}
            tone="bg-rose-50 text-rose-700"
            label="Vencidas"
            {...totals.overdue}
          />
          <Stat
            icon={CalendarClock}
            tone="bg-amber-50 text-amber-700"
            label="Próximos 7 dias"
            {...totals.next7}
          />
          <Stat
            icon={CalendarDays}
            tone="bg-slate-100 text-slate-600"
            label="Em aberto no mês"
            {...totals.openMonth}
          />
          <Stat
            icon={CalendarCheck}
            tone="bg-emerald-50 text-emerald-700"
            label={w.paidMonth}
            {...totals.paidMonth}
          />
        </div>
      )}

      <div className={cardClass}>
        <div className="flex flex-col gap-3 border-b border-slate-200 p-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-1.5">
            {statusChips.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatus(f.value)}
                className={cn(
                  'h-8 rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
                  status === f.value
                    ? 'border-teal-200 bg-teal-50 text-teal-800'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className={cn('relative sm:ml-auto sm:w-64', status === 'TODOS' && 'hidden')}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={kind === 'PAGAR' ? 'Buscar fornecedor, conta…' : 'Buscar pessoa, conta…'}
              className="h-9 rounded-lg pl-9"
            />
          </div>
        </div>

        {status === 'TODOS' ? (
          <p className="px-4 py-3 text-xs text-slate-500">
            Tudo o que {kind === 'PAGAR' ? 'saiu' : 'entrou'} no mês, com ou sem título: baixas,
            contagens do culto, lançamentos da conciliação e importados.
          </p>
        ) : loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="font-semibold text-slate-800">
              {status === 'ABERTO'
                ? `Nenhuma ${w.noun} em aberto`
                : status === 'PAGO'
                  ? `Nenhuma conta ${w.paid.toLowerCase()} ainda`
                  : 'Nenhuma conta cancelada'}
            </p>
            {status === 'ABERTO' && canEdit && (
              <p className="mt-1 text-sm text-slate-500">
                {kind === 'PAGAR'
                  ? 'Cadastre boletos, aluguel, luz e água para não perder o vencimento.'
                  : 'Cadastre o que a igreja tem para receber, como aluguel do salão.'}
              </p>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((bill) => {
              const open = bill.status === 'ABERTO'
              const due = dueLabel(bill.due_date, today)
              const sub = [
                counterpartOf(bill) !== bill.description ? bill.description : '',
                bill.expand?.category_id?.name,
                bill.installments ? `${bill.installment}/${bill.installments}` : '',
                bill.document_type
                  ? `${DOCUMENT_TYPE_LABELS[bill.document_type]}${bill.document_number ? ` ${bill.document_number}` : ''}`
                  : '',
              ].filter(Boolean)
              return (
                <li
                  key={bill.id}
                  className={cn(
                    'flex items-center gap-3 px-4 py-3',
                    bill.status === 'CANCELADO' && 'opacity-60',
                  )}
                >
                  <div
                    className={cn(
                      'grid h-11 w-11 shrink-0 place-items-center rounded-lg text-center leading-none',
                      !open
                        ? 'bg-slate-100 text-slate-500'
                        : due.late
                          ? 'bg-rose-50 text-rose-700'
                          : due.soon
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-slate-100 text-slate-700',
                    )}
                  >
                    <div>
                      <div className="text-[15px] font-bold tabular-nums">
                        {bill.due_date.slice(8, 10)}
                      </div>
                      <div className="mt-0.5 text-[10px] font-semibold uppercase">
                        {shortDate(bill.due_date).slice(3)}
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <span
                        className={cn('truncate', bill.status === 'CANCELADO' && 'line-through')}
                      >
                        {counterpartOf(bill)}
                      </span>
                      {bill.status === 'PAGO' ? (
                        <UiStatusBadge tone="success" icon={CheckCircle2} className="shrink-0 px-2 py-0 text-[11px]">
                          {w.paidPlural.replace(/s$/, '')}
                        </UiStatusBadge>
                      ) : bill.status === 'CANCELADO' ? (
                        <UiStatusBadge tone="neutral" className="shrink-0 px-2 py-0 text-[11px]">
                          Cancelada
                        </UiStatusBadge>
                      ) : due.late ? (
                        <UiStatusBadge tone="danger" icon={AlertTriangle} className="shrink-0 px-2 py-0 text-[11px]">
                          Vencida
                        </UiStatusBadge>
                      ) : (bill.settled_cents || 0) > 0 ? (
                        <UiStatusBadge tone="warning" className="shrink-0 px-2 py-0 text-[11px]">
                          Em parte
                        </UiStatusBadge>
                      ) : null}
                      {bill.recurrence_group && (
                        <Repeat className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                      {bill.attachment && (
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {open ? (
                        <span
                          className={cn(
                            'font-semibold',
                            due.late ? 'text-rose-700' : due.soon ? 'text-amber-700' : '',
                          )}
                        >
                          {due.text}
                          {(bill.settled_cents || 0) > 0 &&
                            ` · ${w.paid.toLowerCase()} ${formatCents(bill.settled_cents || 0)} de ${formatCents(bill.amount_cents)}`}
                        </span>
                      ) : bill.status === 'PAGO' ? (
                        <span className="font-semibold text-emerald-700">
                          {w.paid} em {shortDate(bill.paid_at || '')}
                          {bill.expand?.paid_account_id
                            ? ` · ${bill.expand.paid_account_id.name}`
                            : ''}
                        </span>
                      ) : (
                        'Cancelada'
                      )}
                      {sub.length > 0 && ` · ${sub.join(' · ')}`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-semibold text-slate-900 sm:w-28">
                    <Money
                      cents={
                        bill.status === 'PAGO'
                          ? bill.paid_amount_cents || bill.amount_cents
                          : bill.status === 'ABERTO'
                            ? billRemaining(bill)
                            : bill.amount_cents
                      }
                      tone="neutral"
                      voided={bill.status === 'CANCELADO'}
                    />
                  </div>
                  {canEdit && open && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSettling(bill)}
                      className="hidden h-8 rounded-lg font-semibold sm:inline-flex"
                    >
                      {w.pay}
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        aria-label="Ações"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canEdit && open && (
                        <>
                          <DropdownMenuItem onClick={() => setSettling(bill)}>
                            <CheckCircle2 className="mr-2 h-4 w-4" /> {w.pay}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setEditing(bill)
                              setSheetOpen(true)
                            }}
                          >
                            <Pencil className="mr-2 h-4 w-4" /> Editar
                          </DropdownMenuItem>
                        </>
                      )}
                      {bill.attachment && (
                        <DropdownMenuItem onClick={() => openBillAttachment(bill)}>
                          <Paperclip className="mr-2 h-4 w-4" /> Ver documento
                        </DropdownMenuItem>
                      )}
                      {canEdit && open && (
                        <DropdownMenuItem
                          className="text-rose-700"
                          onClick={() => handleCancel(bill)}
                        >
                          <XCircle className="mr-2 h-4 w-4" /> Cancelar
                        </DropdownMenuItem>
                      )}
                      {(bill.paid_amount_cents || 0) > 0 && (
                        <DropdownMenuItem onClick={() => setSettling(bill)}>
                          <ListChecks className="mr-2 h-4 w-4" />
                          {kind === 'PAGAR' ? 'Pagamentos realizados' : 'Recebimentos realizados'}
                        </DropdownMenuItem>
                      )}
                      {!bill.attachment && !(canEdit && open) && !bill.paid_amount_cents && (
                        <DropdownMenuItem disabled>Sem ações disponíveis</DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              )
            })}
          </ul>
        )}

        {!loading && status === 'ABERTO' && visible.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span className="text-slate-500">Total em aberto</span>
            <span className="font-bold tabular-nums text-slate-900">
              {formatCents(visible.reduce((s, b) => s + billRemaining(b), 0))}
            </span>
          </div>
        )}
      </div>

      {status === 'TODOS' && (
        <FinanceTransactions key={kind} only={kind === 'PAGAR' ? 'SAIDA' : 'ENTRADA'} embedded />
      )}

      {churchId && (
        <BillSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          churchId={churchId}
          kind={editing?.kind || kind}
          lookups={lookups}
          editing={editing}
          onSaved={load}
          onLookupsChanged={reloadLookups}
          onCreated={(bill) =>
            confirm({
              title: 'Atenção!',
              description: `Deseja registrar o ${bill.kind === 'PAGAR' ? 'pagamento' : 'recebimento'} desse título?`,
              confirmLabel: 'Sim, registrar',
              onConfirm: () => setSettling(bill),
            })
          }
        />
      )}

      <SettleDialog
        bill={settling}
        churchId={churchId}
        canEdit={canEdit}
        lookups={lookups}
        onClose={() => setSettling(null)}
        onSettled={load}
      />

      {dialog}
    </div>
  )
}

// ---- Cadastro da conta ----

const emptyForm = () => ({
  description: '',
  amount: '',
  due_date: getLocalTodayYMD(),
  issue_date: '',
  category_id: '',
  cost_center_id: '',
  campaign_id: '',
  /** Nome: "s:<id>" (fornecedor) ou "p:<id>" (pessoa). */
  who: '',
  account_id: '',
  document_type: '',
  document_number: '',
  notes: '',
  repeat: 'UNICA' as BillRepeat,
  times: '12',
})

function BillSheet({
  open,
  onOpenChange,
  churchId,
  kind,
  lookups,
  editing,
  onSaved,
  onLookupsChanged,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  churchId: string
  kind: FinBillKind
  lookups: FinanceLookups
  editing: FinBill | null
  onSaved: () => void
  onLookupsChanged: () => void
  /** Título novo salvo: a tela pergunta se já registra o pagamento. */
  onCreated?: (bill: FinBill) => void
}) {
  const { toast } = useToast()
  const [form, setForm] = useState(emptyForm())
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const w = words(kind)
  const isPay = kind === 'PAGAR'
  // Erros por campo, embaixo de cada um (revisão de design etapa 4)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }))
    setErrors((prev) => {
      const keys = Object.keys(patch)
      if (!keys.some((k) => prev[k])) return prev
      const next = { ...prev }
      for (const k of keys) delete next[k]
      return next
    })
  }

  useEffect(() => {
    if (!open) return
    setErrors({})
    setFile(null)
    if (editing) {
      setForm({
        description: editing.description,
        amount: centsToInput(editing.amount_cents),
        due_date: editing.due_date.slice(0, 10),
        issue_date: (editing.issue_date || '').slice(0, 10),
        category_id: editing.category_id || '',
        cost_center_id: editing.cost_center_id || '',
        campaign_id: editing.campaign_id || '',
        who: editing.supplier_id
          ? `s:${editing.supplier_id}`
          : editing.person_id
            ? `p:${editing.person_id}`
            : '',
        account_id: editing.account_id || '',
        document_type: editing.document_type || '',
        document_number: editing.document_number || '',
        notes: editing.notes || '',
        repeat: 'UNICA',
        times: '12',
      })
    } else {
      setForm({ ...emptyForm(), document_type: isPay ? 'BOLETO' : '' })
    }
    // Só reinicia ao abrir: recarregar cadastros não pode apagar o que foi digitado.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  const direction = isPay ? 'SAIDA' : 'ENTRADA'
  const categories = lookups.categories.filter(
    (c) => c.direction === direction && (c.is_active || c.id === form.category_id),
  )
  const accounts = lookups.accounts.filter((a) => a.is_active || a.id === form.account_id)
  const costCenters = lookups.costCenters.filter((c) => c.is_active || c.id === form.cost_center_id)
  const openCampaigns = (lookups.campaigns || []).filter(
    (c) => c.status === 'ATIVA' || c.id === form.campaign_id,
  )
  const cents = parseMoneyToCents(form.amount) || 0
  const times = Math.max(2, Math.min(60, Number(form.times) || 0))
  const repeating = !editing && form.repeat !== 'UNICA'
  const parts = form.repeat === 'PARCELADA' && cents > 0 ? splitInstallments(cents, times) : []

  // Nome: pessoas e fornecedores numa busca só, como no Eklesia
  const whoOptions = [
    ...lookups.people
      .filter((p) => p.is_active || `p:${p.id}` === form.who)
      .map((p) => ({ id: `p:${p.id}`, label: p.name, hint: 'Pessoa' })),
    ...lookups.suppliers
      .filter((s) => s.is_active || `s:${s.id}` === form.who)
      .map((s) => ({ id: `s:${s.id}`, label: s.name, hint: 'Fornecedor' })),
  ].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  const whoName = whoOptions.find((o) => o.id === form.who)?.label || ''

  const createWho = async (name: string) => {
    if (isPay) {
      const s = await saveRegistry<FinSupplier>('fin_suppliers', churchId, { name })
      onLookupsChanged()
      return `s:${s.id}`
    }
    const p = await saveRegistry<Person>('people', churchId, { name })
    onLookupsChanged()
    return `p:${p.id}`
  }

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    const description =
      form.description.trim() ||
      whoName ||
      lookups.categories.find((c) => c.id === form.category_id)?.name ||
      ''
    const found: Record<string, string> = {}
    if (!description) found.description = 'Informe o histórico (ex.: Conta de luz) ou escolha o fornecedor.'
    if (!cents || cents <= 0) found.amount = 'Informe o valor. Ex.: 150,00'
    if (!form.due_date) found.due_date = 'Informe o vencimento.'
    if (Object.keys(found).length) {
      setErrors(found)
      const ids: Record<string, string> = { description: 'bill-desc', amount: 'bill-amount', due_date: 'bill-due' }
      const first = document.getElementById(ids[Object.keys(found)[0]])
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      first?.focus()
      return
    }
    setErrors({})
    const input: BillInput = {
      kind,
      description,
      amount_cents: cents,
      due_date: form.due_date,
      issue_date: form.issue_date,
      category_id: form.category_id,
      cost_center_id: form.cost_center_id,
      campaign_id: form.campaign_id,
      supplier_id: form.who.startsWith('s:') ? form.who.slice(2) : '',
      person_id: form.who.startsWith('p:') ? form.who.slice(2) : '',
      account_id: form.account_id,
      document_type: form.document_type,
      document_number: form.document_number.trim(),
      notes: form.notes.trim(),
      attachment: file,
    }
    setSaving(true)
    try {
      if (editing) {
        await updateBill(editing.id, input)
        toast({ title: 'Conta atualizada' })
      } else {
        const created = await createBills(
          churchId,
          input,
          repeating ? times : 1,
          form.repeat === 'PARCELADA' ? 'PARCELADA' : 'RECORRENTE',
        )
        toast({
          title: created.length > 1 ? `${created.length} títulos criados` : 'Título salvo',
          description:
            created.length > 1
              ? `Um por mês, até ${shortDate(created[created.length - 1].due_date, true)}.`
              : undefined,
        })
        onCreated?.(created[0])
      }
      onSaved()
      onOpenChange(false)
    } catch (err) {
      console.error(err)
      const server = fieldErrorsPt(err)
      const mapped: Record<string, string> = {}
      for (const [k, v] of Object.entries(server)) mapped[k === 'amount_cents' ? 'amount' : k] = v
      if (Object.keys(mapped).length) setErrors(mapped)
      toast({
        title: 'Não foi possível salvar',
        description: errorMessage(err, 'Tente de novo em instantes.'),
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const fieldLabel = 'text-xs font-semibold text-slate-600'

  return (
    <Sheet open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{editing ? `Editar ${w.noun}` : `Nova ${w.noun}`}</SheetTitle>
          <SheetDescription>
            {editing?.installments
              ? `Parcela ${editing.installment} de ${editing.installments}. A mudança vale só para esta.`
              : isPay
                ? 'Boleto, aluguel, luz, água: o que a igreja precisa pagar.'
                : 'O que a igreja tem para receber.'}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Nome</Label>
            <SearchPicker
              value={form.who}
              onChange={(id) => set({ who: id })}
              placeholder={isPay ? 'Para quem vai pagar' : 'De quem vai receber'}
              options={whoOptions}
              onCreate={createWho}
              createLabel={isPay ? 'Cadastrar fornecedor' : 'Cadastrar pessoa'}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bill-desc" className={fieldLabel}>
              Histórico (opcional)
            </Label>
            <Input
              id="bill-desc"
              maxLength={200}
              placeholder={isPay ? 'Ex.: Conta de luz de outubro' : 'Ex.: Aluguel do salão'}
              value={form.description}
              onChange={(e) => set({ description: e.target.value })}
              aria-invalid={!!errors.description}
              className={cn('h-10 rounded-lg', fieldErrorRing(errors.description))}
            />
            <FieldError id="bill-desc" message={errors.description} />
          </div>

          <div className="grid grid-cols-[1fr_150px] gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bill-amount" className={fieldLabel}>
                Valor (R$)
              </Label>
              <Input
                id="bill-amount"
                inputMode="decimal"
                placeholder="0,00"
                value={form.amount}
                onChange={(e) => set({ amount: e.target.value })}
                aria-invalid={!!errors.amount}
                className={cn('h-12 rounded-lg text-xl font-bold', fieldErrorRing(errors.amount))}
              />
              <MoneyEcho value={form.amount} />
              <FieldError id="bill-amount" message={errors.amount} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-due" className={fieldLabel}>
                Vencimento
              </Label>
              <Input
                id="bill-due"
                type="date"
                value={form.due_date}
                onChange={(e) => set({ due_date: e.target.value })}
                aria-invalid={!!errors.due_date}
                className={cn('h-12 rounded-lg', fieldErrorRing(errors.due_date))}
              />
              <FieldError id="bill-due" message={errors.due_date} />
            </div>
          </div>

          {!editing && (
            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="grid grid-cols-[1fr_96px] gap-3">
                <div className="space-y-1.5">
                  <Label className={fieldLabel}>Repetição</Label>
                  <Select
                    value={form.repeat}
                    onValueChange={(v) => set({ repeat: v as BillRepeat })}
                  >
                    <SelectTrigger className="h-10 rounded-lg">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UNICA">Única</SelectItem>
                      <SelectItem value="RECORRENTE">Recorrente</SelectItem>
                      <SelectItem value="PARCELADA">Parcelada</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.repeat !== 'UNICA' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="bill-times" className={fieldLabel}>
                      {form.repeat === 'PARCELADA' ? 'Parcelas' : 'Meses'}
                    </Label>
                    <Input
                      id="bill-times"
                      inputMode="numeric"
                      value={form.times}
                      onChange={(e) =>
                        set({ times: e.target.value.replace(/\D/g, '').slice(0, 2) })
                      }
                      className="h-10 rounded-lg text-center"
                    />
                  </div>
                )}
              </div>
              <p className="flex items-start gap-1.5 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
                <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {form.repeat === 'UNICA'
                  ? 'Título único.'
                  : form.repeat === 'RECORRENTE'
                    ? `${times} títulos de ${cents > 0 ? formatCents(cents) : 'mesmo valor'}, um por mês, no mesmo dia${cents > 0 ? ` (total ${formatCents(cents * times)})` : ''}.`
                    : `${formatCents(cents)} em ${times} parcelas mensais${parts.length ? ` de ${formatCents(parts[parts.length - 1])}${parts[0] !== parts[parts.length - 1] ? ` (a primeira de ${formatCents(parts[0])})` : ''}` : ''}.`}
              </p>
            </div>
          )}

          <div className={cn('grid gap-3', costCenters.length > 1 && 'grid-cols-2')}>
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Categoria</Label>
              <Select
                value={form.category_id || NONE}
                onValueChange={(v) => set({ category_id: v === NONE ? '' : v })}
              >
                <SelectTrigger className="h-10 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Escolher depois</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {costCenters.length > 1 && (
              <div className="space-y-1.5">
                <Label className={fieldLabel}>Centro de custo</Label>
                <Select
                  value={form.cost_center_id || NONE}
                  onValueChange={(v) => set({ cost_center_id: v === NONE ? '' : v })}
                >
                  <SelectTrigger className="h-10 rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Geral</SelectItem>
                    {costCenters.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {openCampaigns.length > 0 && (
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Campanha (opcional)</Label>
              <Select
                value={form.campaign_id || NONE}
                onValueChange={(v) => set({ campaign_id: v === NONE ? '' : v })}
              >
                <SelectTrigger className="h-10 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nenhuma</SelectItem>
                  {openCampaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className={fieldLabel}>
              {isPay ? 'Pagar pela conta (opcional)' : 'Receber na conta (opcional)'}
            </Label>
            <Select
              value={form.account_id || NONE}
              onValueChange={(v) => set({ account_id: v === NONE ? '' : v })}
            >
              <SelectTrigger className="h-10 rounded-lg">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Escolher na hora</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Documento</Label>
              <Select
                value={form.document_type || NONE}
                onValueChange={(v) => set({ document_type: v === NONE ? '' : v })}
              >
                <SelectTrigger className="h-10 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nenhum</SelectItem>
                  {Object.entries(DOCUMENT_TYPE_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-doc" className={fieldLabel}>
                Número (opcional)
              </Label>
              <Input
                id="bill-doc"
                maxLength={60}
                value={form.document_number}
                onChange={(e) => set({ document_number: e.target.value })}
                className="h-10 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bill-issue" className={fieldLabel}>
              Emissão (opcional)
            </Label>
            <Input
              id="bill-issue"
              type="date"
              value={form.issue_date}
              onChange={(e) => set({ issue_date: e.target.value })}
              className="h-10 rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <Label className={fieldLabel}>Boleto ou documento (opcional)</Label>
            {file ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <Paperclip className="h-4 w-4 text-slate-500" />
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="ml-auto text-slate-500"
                  aria-label="Tirar anexo"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2.5 text-sm text-slate-500 hover:border-slate-400">
                <Paperclip className="h-4 w-4" />
                {editing?.attachment ? 'Trocar documento anexado' : 'Anexar foto ou PDF'}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
              </label>
            )}
            {form.repeat && file && (
              <p className="text-xs text-slate-500">O anexo fica só na primeira conta.</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bill-notes" className={fieldLabel}>
              Observações (opcional)
            </Label>
            <Textarea
              id="bill-notes"
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
              className="rounded-lg"
            />
          </div>

          <Button
            type="submit"
            disabled={saving}
            className="h-10 w-full gap-2 rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {repeating ? `Criar ${times} títulos` : 'Salvar'}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  )
}

// ---- Baixa ----

/** Tipo de acerto conforme a conta: no caixa, dinheiro ou cheque; no banco, os meios eletrônicos. */
export function methodsForAccount(kind?: FinAccountKind): FinPaymentMethod[] {
  if (!kind) return []
  if (kind === 'CAIXA') return ['DINHEIRO', 'CHEQUE']
  return ['PIX', 'TRANSFERENCIA', 'BOLETO', 'CARTAO', 'CHEQUE', 'OUTRO']
}

const ACERTO_LABELS: Partial<Record<FinPaymentMethod, string>> = {
  TRANSFERENCIA: 'Depósito/transferência',
}

function SettleDialog({
  bill,
  churchId,
  canEdit,
  lookups,
  onClose,
  onSettled,
}: {
  bill: FinBill | null
  churchId?: string
  canEdit: boolean
  lookups: FinanceLookups
  onClose: () => void
  onSettled: () => void
}) {
  const { toast } = useToast()
  const { confirm, dialog } = useConfirm()
  const { ensure: ensureReauth, dialog: reauthDialog } = useReauth()
  const [date, setDate] = useState(getLocalTodayYMD())
  const [accountId, setAccountId] = useState('')
  const [discount, setDiscount] = useState('')
  const [interest, setInterest] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('')
  const [busy, setBusy] = useState(false)
  const [payments, setPayments] = useState<FinTransaction[]>([])
  const [ledger, setLedger] = useState<FinTransaction[]>([])
  const isPay = bill?.kind === 'PAGAR'
  const open = bill?.status === 'ABERTO' && canEdit
  const starts = useReconcileStarts(churchId, lookups.accounts)

  const loadPayments = useCallback(async () => {
    if (!bill) return
    try {
      setPayments(await listBillPayments(bill.id))
    } catch (err) {
      console.error(err)
    }
  }, [bill])

  useEffect(() => {
    if (!bill) return
    setDate(getLocalTodayYMD())
    const preferred = lookups.accounts.find((a) => a.id === bill.account_id && a.is_active)
    const bank = lookups.accounts.find((a) => a.is_active && a.kind === 'BANCO')
    const acc = preferred || bank || lookups.accounts.find((a) => a.is_active)
    setAccountId(acc?.id || '')
    setDiscount('')
    setInterest('')
    setAmount(centsToInput(billRemaining(bill)))
    const options = methodsForAccount(acc?.kind)
    const wanted: FinPaymentMethod = bill.document_type === 'BOLETO' ? 'BOLETO' : 'PIX'
    setMethod(options.includes(wanted) ? wanted : options[0] || '')
    setPayments([])
    loadPayments()
  }, [bill, lookups.accounts, loadPayments])

  useEffect(() => {
    if (!bill || !churchId) return
    listLedger(churchId)
      .then(setLedger)
      .catch((err) => console.error(err))
  }, [bill, churchId])

  const remaining = bill ? billRemaining(bill) : 0
  const discountCents = parseMoneyToCents(discount || '0') || 0
  const interestCents = parseMoneyToCents(interest || '0') || 0
  const cents = parseMoneyToCents(amount) || 0
  const principal = cents + discountCents - interestCents
  const account = lookups.accounts.find((a) => a.id === accountId)
  const methods = methodsForAccount(account?.kind)
  const balances = useMemo(
    () => accountBalances(lookups.accounts, ledger, realizedFilter(starts)),
    [lookups.accounts, ledger, starts],
  )
  const done = payments.filter((p) => p.status !== 'ESTORNADO')
  const sum = (f: (p: FinTransaction) => number) => done.reduce((s, p) => s + f(p), 0)

  // Desconto e juros mudam o valor pago (o que sai da conta), como no Eklesia
  const recalc = (d: string, i: string) => {
    const dc = parseMoneyToCents(d || '0') || 0
    const ic = parseMoneyToCents(i || '0') || 0
    setAmount(centsToInput(Math.max(0, remaining - dc + ic)))
  }

  const changeAccount = (id: string) => {
    setAccountId(id)
    const options = methodsForAccount(lookups.accounts.find((a) => a.id === id)?.kind)
    if (!options.includes(method as FinPaymentMethod)) setMethod(options[0] || '')
  }

  const handleSettle = async () => {
    if (!bill) return
    if (!cents || cents <= 0) {
      toast({ title: 'Informe o valor', variant: 'destructive' })
      return
    }
    if (!accountId) {
      toast({ title: 'Escolha a conta', variant: 'destructive' })
      return
    }
    if (!method) {
      toast({ title: 'Escolha o tipo de acerto', variant: 'destructive' })
      return
    }
    if (principal > remaining) {
      toast({
        title: 'Valor maior que o saldo do título',
        description: `Falta ${formatCents(remaining)}. O que passar disso entra em juros ou multa.`,
        variant: 'destructive',
      })
      return
    }
    if (principal <= 0) {
      toast({ title: 'O valor não quita nada do título', variant: 'destructive' })
      return
    }
    setBusy(true)
    try {
      await settleBill(bill.id, {
        date,
        account_id: accountId,
        amount_cents: cents,
        payment_method: method,
        discount_cents: discountCents,
        interest_cents: interestCents,
      })
      const partial = principal < remaining
      toast({
        title: partial
          ? `Baixa parcial: falta ${formatCents(remaining - principal)}`
          : isPay
            ? 'Título pago'
            : 'Título recebido',
        description:
          account?.kind === 'CAIXA'
            ? 'Já entrou no saldo do caixa.'
            : 'Entra no saldo quando bater com o extrato na Conciliação.',
      })
      onSettled()
      onClose()
    } catch (err) {
      console.error(err)
      const message = (err as { response?: { message?: string } })?.response?.message
      toast({
        title: 'Não foi possível dar baixa',
        description: message || errorMessage(err, 'Tente de novo em instantes.'),
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleVoid = (tx: FinTransaction) =>
    confirm({
      title: `Estornar ${isPay ? 'este pagamento' : 'este recebimento'}?`,
      description: `${formatCents(tx.amount_cents)} em ${shortDate(tx.date, true)}. O título volta a ter esse valor em aberto${
        tx.bank_line_id ? ' e o movimento do extrato volta para conciliar' : ''
      }.`,
      confirmLabel: 'Estornar',
      destructive: true,
      onConfirm: async () => {
        const done = await withReauth(ensureReauth, 'estornar', () =>
          voidTransaction(tx.id, 'Baixa estornada no título'),
        )
        if (!done) return
        toast({ title: 'Baixa estornada' })
        onSettled()
        onClose()
      },
    })

  const fieldLabel = 'text-xs font-semibold text-slate-600'
  const word = isPay ? 'Pago' : 'Recebido'

  return (
    <Dialog open={Boolean(bill)} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {open
              ? isPay
                ? 'Registrar pagamento'
                : 'Registrar recebimento'
              : isPay
                ? 'Pagamentos realizados'
                : 'Recebimentos realizados'}
          </DialogTitle>
          <DialogDescription>
            {bill &&
              `${counterpartOf(bill)} · vence ${shortDate(bill.due_date, true)}${
                bill.installments ? ` · parcela ${bill.installment}/${bill.installments}` : ''
              }`}
          </DialogDescription>
        </DialogHeader>

        {bill && (
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 p-3 text-center sm:grid-cols-5">
            {[
              { label: 'Total', cents: bill.amount_cents, tone: 'text-slate-900' },
              { label: 'Juros', cents: sum((p) => p.interest_cents || 0), tone: 'text-rose-700' },
              {
                label: 'Descontos',
                cents: sum((p) => p.discount_cents || 0),
                tone: 'text-emerald-700',
              },
              { label: word, cents: sum((p) => p.amount_cents), tone: 'text-sky-700' },
              {
                label: isPay ? 'Saldo a pagar' : 'Saldo a receber',
                cents: remaining,
                tone: 'text-amber-700',
              },
            ].map((x) => (
              <div key={x.label} className="min-w-0">
                <div className="text-sm font-bold tabular-nums text-slate-900">
                  {formatCents(x.cents)}
                </div>
                <div className={cn('text-[11px] font-semibold', x.tone)}>{x.label}</div>
              </div>
            ))}
          </div>
        )}

        {open && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="settle-date" className={fieldLabel}>
                  Data {isPay ? 'do pagamento' : 'do recebimento'}
                </Label>
                <Input
                  id="settle-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-10 rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label className={fieldLabel}>Conta corrente</Label>
                <Select value={accountId} onValueChange={changeAccount}>
                  <SelectTrigger className="h-10 rounded-lg">
                    <SelectValue placeholder="Conta" />
                  </SelectTrigger>
                  <SelectContent>
                    {lookups.accounts
                      .filter((a) => a.is_active)
                      .map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                          {a.short_code ? ` (${a.short_code})` : ''}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {account && ledger.length > 0 && (
                  <p className="text-right text-xs text-slate-500">
                    Saldo:{' '}
                    <span className="font-semibold text-sky-700">
                      {formatCents(balances[account.id] || 0)}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className={fieldLabel}>Tipo de acerto</Label>
              <Select value={method || NONE} onValueChange={(v) => setMethod(v === NONE ? '' : v)}>
                <SelectTrigger className="h-10 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE} disabled>
                    Escolha
                  </SelectItem>
                  {methods.map((m) => (
                    <SelectItem key={m} value={m}>
                      {ACERTO_LABELS[m] || PAYMENT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200 p-3">
              {[
                {
                  id: 'settle-left',
                  label: isPay ? 'Valor a pagar' : 'Valor a receber',
                  value: centsToInput(remaining),
                  readOnly: true,
                },
                {
                  id: 'settle-discount',
                  label: '(-) Desconto',
                  value: discount,
                  onChange: (v: string) => {
                    setDiscount(v)
                    recalc(v, interest)
                  },
                },
                {
                  id: 'settle-interest',
                  label: '(+) Juros/multa',
                  value: interest,
                  onChange: (v: string) => {
                    setInterest(v)
                    recalc(discount, v)
                  },
                },
                {
                  id: 'settle-amount',
                  label: `Valor ${isPay ? 'pago' : 'recebido'}`,
                  value: amount,
                  onChange: setAmount,
                  strong: true,
                },
              ].map((f) => (
                <div key={f.id} className="grid grid-cols-[1fr_150px] items-center gap-3">
                  <Label htmlFor={f.id} className="text-sm text-slate-700">
                    {f.label}
                  </Label>
                  <Input
                    id={f.id}
                    inputMode="decimal"
                    placeholder="0,00"
                    readOnly={f.readOnly}
                    value={f.value}
                    onChange={(e) => f.onChange?.(e.target.value)}
                    className={cn(
                      'h-10 rounded-lg text-right tabular-nums',
                      f.readOnly && 'bg-slate-50',
                      f.strong && 'font-bold',
                    )}
                  />
                </div>
              ))}
              {cents > 0 && principal > 0 && principal < remaining && (
                <p className="text-xs font-medium text-amber-700">
                  Baixa parcial: o título continua em aberto com{' '}
                  {formatCents(remaining - principal)}.
                </p>
              )}
              {principal > remaining && (
                <p className="text-xs font-medium text-rose-700">
                  Passa do saldo do título em {formatCents(principal - remaining)}: informe a
                  diferença em juros/multa.
                </p>
              )}
            </div>
            {account && (
              <p className="text-xs text-slate-500">
                {account.kind === 'CAIXA'
                  ? 'No caixa, a baixa entra no saldo na hora.'
                  : 'Na conta de banco, a baixa entra no saldo quando bater com o extrato na Conciliação.'}
              </p>
            )}
          </div>
        )}

        {payments.length > 0 && (
          <div className="rounded-lg border border-slate-200">
            <div className="border-b border-slate-200 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              {isPay ? 'Pagamentos realizados' : 'Recebimentos realizados'}
            </div>
            <ul className="divide-y divide-slate-100">
              {payments.map((p) => {
                const voided = p.status === 'ESTORNADO'
                return (
                  <li
                    key={p.id}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-sm',
                      voided && 'opacity-60',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate font-semibold', voided && 'line-through')}>
                        {p.expand?.account_id?.name || 'Conta'}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {shortDate(p.date, true)}
                        {p.payment_method ? ` · ${PAYMENT_METHOD_LABELS[p.payment_method]}` : ''}
                        {voided
                          ? ' · estornado'
                          : p.bank_line_id || p.to_bank_line_id
                            ? ' · conciliado'
                            : ''}
                        {p.discount_cents ? ` · desconto ${formatCents(p.discount_cents)}` : ''}
                        {p.interest_cents ? ` · juros ${formatCents(p.interest_cents)}` : ''}
                      </div>
                    </div>
                    <div className="font-semibold tabular-nums">{formatCents(p.amount_cents)}</div>
                    {canEdit && !voided && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 text-rose-700"
                        onClick={() => handleVoid(p)}
                      >
                        Estornar
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" disabled={busy} onClick={onClose} className="rounded-lg">
            Voltar
          </Button>
          {open && (
            <Button
              onClick={handleSettle}
              disabled={busy}
              className="gap-2 rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {isPay ? 'Baixar título' : 'Baixar título'}
            </Button>
          )}
        </DialogFooter>
        {dialog}
        {reauthDialog}
      </DialogContent>
    </Dialog>
  )
}
