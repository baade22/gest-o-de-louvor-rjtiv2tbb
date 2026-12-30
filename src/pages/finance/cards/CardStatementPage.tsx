// Fatura do cartão: conferência linha a linha. Cada compra é detalhada (categoria, rateio),
import { Money as UiMoney } from '@/components/ui/money'
// com comprovante e aprovação quando a política do cartão pede. Quando tudo está certo, a
// fatura fica "conferida". O pagamento (débito no banco, na Conciliação bancária) é o que faz
// as compras virarem lançamento.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  FileText,
  Link2,
  Loader2,
  MoreHorizontal,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'
import {
  acceptSuggestions,
  approveLine,
  askAi,
  attachReceipt,
  discardStatement,
  disputeLine,
  getStatement,
  justifyNoReceipt,
  linkCredit,
  listSplitsOfStatement,
  listStatementLines,
  openCardFile,
  reopenStatement,
  reviewStatement,
} from '@/services/financeCards'
import type { FinCardLine, FinCardSplit, FinCardStatement } from '@/types/finance'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PageHeader, cardClass, primaryButtonClass, shortDate, useFinanceAccess } from '../shared'
import { useFinanceLookups } from '../useFinanceLookups'
import CardLineDialog from './CardLineDialog'
import {
  KindBadge,
  LineStatusBadge,
  Money,
  PaymentBadge,
  ReviewBadge,
  SourceChip,
  needsApproval,
  needsReceipt,
  serverError,
  serverProblems,
  splitsLabel,
  suggestionOf,
} from './cardShared'

type Filter = 'TODAS' | 'PENDENTE' | 'DETALHADA' | 'COMPROVANTE' | 'APROVACAO' | 'CONTESTADA'

export default function CardStatementPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { currentChurch, currentMember, can } = useAuth()
  const churchId = currentChurch?.id || ''
  const { canEdit } = useFinanceAccess('cartoes')
  const canApprove = can('financeiro.cartoes.aprovar')
  const isMaster = currentMember?.role === 'MASTER'
  const { toast } = useToast()
  const { confirm, dialog } = useConfirm()
  const { lookups, reload: reloadLookups } = useFinanceLookups(churchId)

  const [st, setSt] = useState<FinCardStatement | null>(null)
  const [lines, setLines] = useState<FinCardLine[]>([])
  const [splits, setSplits] = useState<FinCardSplit[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [filter, setFilter] = useState<Filter>('TODAS')
  const [editing, setEditing] = useState<FinCardLine | null>(null)
  const [asking, setAsking] = useState<{
    kind: 'justify' | 'dispute' | 'reopen' | 'credit'
    line?: FinCardLine
  } | null>(null)
  const [answer, setAnswer] = useState('')
  const [problems, setProblems] = useState<string[]>([])

  const account = lookups.accounts.find((a) => a.id === st?.account_id)

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [s, ls, sp] = await Promise.all([
        getStatement(id),
        listStatementLines(id),
        listSplitsOfStatement(id),
      ])
      setSt(s)
      setLines(ls)
      setSplits(sp)
    } catch (err) {
      toast({ title: 'Não foi possível abrir a fatura', description: serverError(err), variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    load()
  }, [load])

  // Sugestões da IA chegam alguns minutos depois da importação
  useEffect(() => {
    if (st?.ai_status !== 'PENDENTE') return
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [st?.ai_status, load])

  const splitsBy = useMemo(() => {
    const m = new Map<string, FinCardSplit[]>()
    for (const s of splits) m.set(s.line_id, [...(m.get(s.line_id) || []), s])
    return m
  }, [splits])

  const receiptT = account?.receipt_required_above_cents || 0
  const approvalT = account?.approval_above_cents || 0
  const counted = (l: FinCardLine) => l.status === 'DETALHADA' || l.status === 'PENDENTE'
  const missingReceipt = (l: FinCardLine) =>
    counted(l) && needsReceipt(l, receiptT) && !l.attachment && !l.no_receipt_reason
  const missingApproval = (l: FinCardLine) =>
    counted(l) && needsApproval(l, approvalT) && !l.approved_by_name

  const counts = {
    TODAS: lines.length,
    PENDENTE: lines.filter((l) => l.status === 'PENDENTE').length,
    DETALHADA: lines.filter((l) => l.status === 'DETALHADA').length,
    COMPROVANTE: lines.filter(missingReceipt).length,
    APROVACAO: lines.filter(missingApproval).length,
    CONTESTADA: lines.filter((l) => l.status === 'CONTESTADA').length,
  }
  const shown = lines.filter((l) =>
    filter === 'TODAS'
      ? true
      : filter === 'COMPROVANTE'
        ? missingReceipt(l)
        : filter === 'APROVACAO'
          ? missingApproval(l)
          : l.status === filter,
  )
  const withSuggestion = lines.filter((l) => l.status === 'PENDENTE' && suggestionOf(l).length)
  const open = st?.status === 'CONFERINDO'
  const editable = open && canEdit
  const nothingPaid = lines.every((l) => !l.paid_cents)

  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    try {
      await fn()
      if (done) toast({ title: done })
      await load()
    } catch (err) {
      const p = serverProblems(err)
      if (p.length) setProblems(p)
      toast({ title: 'Não deu certo', description: serverError(err), variant: 'destructive' })
    } finally {
      setBusy('')
    }
  }

  const pickReceipt = (line: FinCardLine) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*,application/pdf'
    input.onchange = () => {
      const f = input.files?.[0]
      if (f) run(line.id, () => attachReceipt(line.id, f), 'Comprovante anexado')
    }
    input.click()
  }

  const submitAnswer = async () => {
    if (!asking) return
    const { kind, line } = asking
    const text = answer.trim()
    setAsking(null)
    setAnswer('')
    if (kind === 'justify' && line) await run(line.id, () => justifyNoReceipt(line.id, text), 'Motivo guardado')
    if (kind === 'dispute' && line) await run(line.id, () => disputeLine(line.id, text), 'Compra contestada')
    if (kind === 'credit' && line) await run(line.id, () => linkCredit(line.id, text), 'Estorno ligado à compra')
    if (kind === 'reopen' && st) await run('reopen', () => reopenStatement(st.id, text), 'Fatura reaberta')
  }

  if (loading) {
    return (
      <div className="space-y-4 p-4 md:p-6">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }
  if (!st) {
    return (
      <div className="p-6 text-sm text-slate-500">
        Fatura não encontrada. <Link to="/financeiro/cartoes" className="text-teal-700 underline">Voltar aos cartões</Link>
      </div>
    )
  }

  const purchases = lines.filter((l) => l.amount_cents > 0 && l.status !== 'INFO')
  const credits = lines.filter((l) => l.amount_cents < 0 && l.status !== 'INFO')

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      {dialog}
      <Button variant="ghost" size="sm" className="-ml-2 gap-1.5 text-slate-600" onClick={() => navigate('/financeiro/cartoes')}>
        <ArrowLeft className="h-4 w-4" /> Cartões
      </Button>
      <PageHeader
        title={`Fatura ${st.reference_month.slice(5, 7)}/${st.reference_month.slice(0, 4)} · ${account?.name || 'Cartão'}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            Vence {shortDate(st.due_date, true)}
            <ReviewBadge status={st.status} />
            <PaymentBadge status={st.payment_status} />
            {st.reviewed_by_name && st.status === 'CONFERIDA' && (
              <span className="text-xs text-slate-500">conferida por {st.reviewed_by_name}</span>
            )}
          </span>
        }
      >
        {st.file && (
          <Button variant="outline" className="gap-2" onClick={() => openCardFile(st, st.file)}>
            <FileText className="h-4 w-4" /> Arquivo da fatura
          </Button>
        )}
        {editable && withSuggestion.length > 0 && (
          <Button
            variant="outline"
            className="gap-2"
            disabled={!!busy}
            onClick={() => run('accept', () => acceptSuggestions(st.id), `${withSuggestion.length} sugestões aceitas`)}
          >
            <CheckCheck className="h-4 w-4" /> Aceitar {withSuggestion.length} sugestões
          </Button>
        )}
        {editable && (
          <Button
            className={primaryButtonClass}
            disabled={!!busy}
            onClick={() => {
              setProblems([])
              run('review', () => reviewStatement(st.id), 'Fatura conferida')
            }}
          >
            {busy === 'review' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            Conferir fatura
          </Button>
        )}
        {(isMaster || (editable && nothingPaid)) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Mais ações">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {editable && (
                <DropdownMenuItem onClick={() => run('ai', () => askAi(st.id), 'A IA vai sugerir de novo em alguns minutos')}>
                  <Sparkles className="mr-2 h-4 w-4" /> Pedir sugestões da IA de novo
                </DropdownMenuItem>
              )}
              {isMaster && st.status === 'CONFERIDA' && (
                <DropdownMenuItem onClick={() => setAsking({ kind: 'reopen' })}>
                  <RotateCcw className="mr-2 h-4 w-4" /> Reabrir a conferência
                </DropdownMenuItem>
              )}
              {canEdit && nothingPaid && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-rose-700"
                    onClick={() =>
                      confirm({
                        title: 'Apagar esta fatura importada?',
                        description:
                          'Use quando a fatura foi importada errada. As linhas e o título a pagar dela saem; compras lançadas pelo comprovante voltam a esperar a fatura.',
                        confirmLabel: 'Apagar fatura',
                        destructive: true,
                        onConfirm: async () => {
                          await discardStatement(st.id)
                          toast({ title: 'Fatura apagada' })
                          navigate('/financeiro/cartoes')
                        },
                      })
                    }
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Apagar fatura importada
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </PageHeader>

      <div className={cn(cardClass, 'grid gap-3 p-4 text-sm sm:grid-cols-7')}>
        {[
          ['Saldo anterior', st.previous_balance_cents],
          ['Pagamentos', -st.payments_cents],
          ['Compras', st.purchases_cents],
          ['Estornos e créditos', -st.credits_cents],
          ['Encargos', st.charges_cents],
          ['Total da fatura', st.total_cents],
          ['Pago', st.paid_cents],
        ].map(([label, v], i) => (
          <div key={i} className={i === 5 ? 'font-semibold' : ''}>
            <div className="text-xs text-slate-500">{label}</div>
            <UiMoney cents={v as number} />
          </div>
        ))}
        <p className="text-xs text-slate-500 sm:col-span-7">
          {purchases.length} compras e encargos, {credits.length} créditos. As compras viram
          lançamento na conta do cartão conforme a fatura é paga (débito no banco conciliado como
          pagamento da fatura); pagamento parcial lança da compra mais antiga para a mais nova.
          {st.ai_status === 'PENDENTE' && ' A IA está preparando sugestões para as linhas sem regra.'}
          {st.ai_status === 'SEM_IA' && ' A IA não está ligada neste servidor: as sugestões vêm das regras e dos comprovantes.'}
        </p>
        {st.notes && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:col-span-7">{st.notes}</p>}
        {st.reopen_reason && st.status === 'CONFERINDO' && (
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800 sm:col-span-7">
            Reaberta por {st.reopened_by_name}: {st.reopen_reason}
          </p>
        )}
      </div>

      {problems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="mb-1 font-semibold">Para conferir a fatura falta:</div>
          <ul className="list-disc space-y-0.5 pl-5">
            {problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['TODAS', 'Todas'],
            ['PENDENTE', 'A detalhar'],
            ['DETALHADA', 'Detalhadas'],
            ['COMPROVANTE', 'Sem comprovante'],
            ['APROVACAO', 'Sem aprovação'],
            ['CONTESTADA', 'Contestadas'],
          ] as [Filter, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={cn(
              'h-8 rounded-full border px-3 text-xs font-semibold',
              filter === k ? 'border-teal-200 bg-teal-50 text-teal-800' : 'border-slate-200 text-slate-600',
            )}
          >
            {label} <span className="opacity-60">{counts[k]}</span>
          </button>
        ))}
      </div>

      <div className={cn(cardClass, 'divide-y divide-slate-100')}>
        {shown.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nada aqui.</p>}
        {shown.map((l) => {
          const parts = splitsBy.get(l.id) || []
          const sug = suggestionOf(l)
          const credit = l.amount_cents < 0
          return (
            <div key={l.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <div className="w-20 shrink-0 text-xs text-slate-500">
                {shortDate(l.date)}
                {l.last4 && <div>final {l.last4}</div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-medium text-slate-900">{l.description}</span>
                  <KindBadge line={l} />
                  {l.currency && (
                    <span className="text-xs text-slate-500">
                      {l.currency} {formatCents(l.amount_original_cents || 0).replace('R$', '').trim()}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  <LineStatusBadge line={l} />
                  {l.status === 'DETALHADA' && <span>{splitsLabel(lookups, parts)}</span>}
                  {l.status === 'PENDENTE' && sug.length > 0 && (
                    <>
                      <SourceChip source={l.suggest_source} />
                      <span>sugestão: {splitsLabel(lookups, sug)}</span>
                    </>
                  )}
                  {l.plan_pending && <span className="text-amber-700">parcelamento a confirmar</span>}
                  {l.status === 'CONTESTADA' && <span>protocolo {l.dispute_protocol}</span>}
                  {l.attachment && (
                    <button className="inline-flex items-center gap-0.5 text-teal-700" onClick={() => openCardFile(l, l.attachment)}>
                      <Paperclip className="h-3 w-3" /> comprovante
                    </button>
                  )}
                  {!l.attachment && l.no_receipt_reason && <span>sem comprovante: {l.no_receipt_reason}</span>}
                  {missingReceipt(l) && <span className="font-semibold text-amber-700">falta comprovante</span>}
                  {l.approved_by_name && (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700">
                      <Check className="h-3 w-3" /> aprovada por {l.approved_by_name}
                    </span>
                  )}
                  {missingApproval(l) && (
                    <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                      <ShieldAlert className="h-3 w-3" /> falta aprovação
                    </span>
                  )}
                  {l.paid_cents > 0 && l.paid_cents < Math.abs(l.amount_cents) && (
                    <span>lançado {formatCents(l.paid_cents)}</span>
                  )}
                  {l.paid_cents > 0 && l.paid_cents >= Math.abs(l.amount_cents) && <span>lançado</span>}
                </div>
              </div>
              <div className="flex items-center gap-2 sm:w-56 sm:justify-end">
                <Money cents={l.amount_cents} className="font-semibold" />
                {l.status !== 'INFO' && (
                  <>
                    {editable && l.status === 'PENDENTE' && sug.length > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        disabled={busy === l.id}
                        onClick={() => run(l.id, () => acceptSuggestions(st.id, [l.id]), 'Sugestão aceita')}
                      >
                        Aceitar
                      </Button>
                    )}
                    {editable && l.status !== 'CONTESTADA' && (
                      <Button size="sm" variant={l.status === 'PENDENTE' ? 'default' : 'ghost'} className="h-8" onClick={() => setEditing(l)}>
                        {l.status === 'PENDENTE' ? 'Detalhar' : 'Editar'}
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Ações da linha">
                          {busy === l.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canEdit && (
                          <DropdownMenuItem onClick={() => pickReceipt(l)}>
                            <Paperclip className="mr-2 h-4 w-4" /> {l.attachment ? 'Trocar comprovante' : 'Anexar comprovante'}
                          </DropdownMenuItem>
                        )}
                        {canEdit && !l.attachment && (
                          <DropdownMenuItem onClick={() => setAsking({ kind: 'justify', line: l })}>
                            <Ban className="mr-2 h-4 w-4" /> Não tem comprovante (dizer o motivo)
                          </DropdownMenuItem>
                        )}
                        {canApprove && needsApproval(l, approvalT) && (
                          <DropdownMenuItem onClick={() => run(l.id, () => approveLine(l.id, !!l.approved_by_name), l.approved_by_name ? 'Aprovação tirada' : 'Compra aprovada')}>
                            <ShieldCheck className="mr-2 h-4 w-4" /> {l.approved_by_name ? 'Tirar aprovação' : 'Aprovar compra'}
                          </DropdownMenuItem>
                        )}
                        {editable && credit && (
                          <DropdownMenuItem onClick={() => setAsking({ kind: 'credit', line: l })}>
                            <Link2 className="mr-2 h-4 w-4" /> É estorno de uma compra
                          </DropdownMenuItem>
                        )}
                        {editable && !credit && l.status !== 'CONTESTADA' && !l.paid_cents && (
                          <DropdownMenuItem onClick={() => setAsking({ kind: 'dispute', line: l })}>
                            <ShieldAlert className="mr-2 h-4 w-4" /> Ninguém reconhece (contestar)
                          </DropdownMenuItem>
                        )}
                        {editable && l.status === 'CONTESTADA' && (
                          <DropdownMenuItem onClick={() => run(l.id, () => disputeLine(l.id, '', true), 'Contestação desfeita')}>
                            <RotateCcw className="mr-2 h-4 w-4" /> Desfazer contestação
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <CardLineDialog
        line={editing}
        churchId={churchId}
        lookups={lookups}
        onLookupsChanged={reloadLookups}
        onClose={() => setEditing(null)}
        onSaved={load}
      />

      <Dialog open={Boolean(asking)} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent className="rounded-xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {asking?.kind === 'justify' && 'Por que não há comprovante?'}
              {asking?.kind === 'dispute' && 'Contestar a compra'}
              {asking?.kind === 'reopen' && 'Reabrir a conferência'}
              {asking?.kind === 'credit' && 'Este crédito é estorno de qual compra?'}
            </DialogTitle>
            <DialogDescription>
              {asking?.kind === 'justify' && 'Fica registrado com o seu nome para o conselho fiscal.'}
              {asking?.kind === 'dispute' &&
                'Use quando ninguém da igreja reconhece a compra. Contestou no banco? Informe o protocolo. A compra não vira despesa.'}
              {asking?.kind === 'reopen' && 'A fatura volta para conferência. O motivo fica registrado.'}
              {asking?.kind === 'credit' && 'O estorno herda a classificação da compra e desconta a despesa dela.'}
            </DialogDescription>
          </DialogHeader>
          {asking?.kind === 'credit' ? (
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {lines
                .filter((x) => x.amount_cents > 0 && x.status === 'DETALHADA')
                .map((x) => (
                  <button
                    key={x.id}
                    onClick={() => setAnswer(x.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm',
                      answer === x.id ? 'border-teal-300 bg-teal-50' : 'border-slate-200',
                    )}
                  >
                    <span className="truncate">
                      {shortDate(x.date)} · {x.description}
                    </span>
                    <Money cents={x.amount_cents} />
                  </button>
                ))}
            </div>
          ) : (
            <Input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder={asking?.kind === 'dispute' ? 'Protocolo no banco' : 'Motivo'}
              autoFocus
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(null)}>
              Cancelar
            </Button>
            <Button className={primaryButtonClass} disabled={!answer.trim()} onClick={submitAnswer}>
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
