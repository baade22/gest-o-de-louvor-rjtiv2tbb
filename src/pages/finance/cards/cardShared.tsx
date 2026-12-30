// Peças das telas do cartão de crédito (migração 0120)

import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'
import { KIND_LABEL, PAYMENT_LABEL, SOURCE_LABEL, STATUS_LABEL } from '@/lib/cardStatement'
import type { CardSplitDraft, FinCardLine } from '@/types/finance'
import type { FinanceLookups } from '../TransactionSheet'

/** Mensagem que o servidor mandou (as rotas do cartão explicam o que falta). */
export function serverError(err: unknown, fallback = 'Tente de novo.') {
  const e = err as { response?: { message?: string; problems?: string[] }; message?: string }
  const msg = e?.response?.message || ''
  if (msg && !/^Something went wrong/i.test(msg)) return msg
  return fallback
}

export function serverProblems(err: unknown): string[] {
  const e = err as { response?: { problems?: string[] } }
  return Array.isArray(e?.response?.problems) ? e.response.problems : []
}

const pill = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold'

export function PaymentBadge({ status }: { status?: string }) {
  if (!status) return null
  return (
    <span
      className={cn(
        pill,
        status === 'PAGA'
          ? 'bg-emerald-50 text-emerald-700'
          : status === 'PARCIAL'
            ? 'bg-amber-50 text-amber-700'
            : 'bg-slate-100 text-slate-600',
      )}
    >
      {PAYMENT_LABEL[status] || status}
    </span>
  )
}

export function ReviewBadge({ status }: { status?: string }) {
  return (
    <span
      className={cn(
        pill,
        status === 'CONFERIDA' ? 'bg-teal-50 text-teal-700' : 'bg-sky-50 text-sky-700',
      )}
    >
      {status === 'CONFERIDA' ? 'Conferida' : 'Em conferência'}
    </span>
  )
}

export function LineStatusBadge({ line }: { line: FinCardLine }) {
  const s = line.status
  return (
    <span
      className={cn(
        pill,
        s === 'DETALHADA'
          ? 'bg-emerald-50 text-emerald-700'
          : s === 'PENDENTE'
            ? 'bg-amber-50 text-amber-800'
            : s === 'CONTESTADA'
              ? 'bg-rose-50 text-rose-700'
              : 'bg-slate-100 text-slate-600',
      )}
    >
      {STATUS_LABEL[s] || s}
    </span>
  )
}

export function KindBadge({ line }: { line: FinCardLine }) {
  if (line.kind === 'COMPRA' || line.status === 'INFO') return null
  return (
    <span className={cn(pill, 'bg-slate-100 text-slate-600')}>
      {line.kind === 'PARCELA' && line.installments
        ? `Parcela ${line.installment}/${line.installments}`
        : KIND_LABEL[line.kind]}
    </span>
  )
}

export function SourceChip({ source }: { source?: string }) {
  if (!source) return null
  return (
    <span
      className={cn(
        pill,
        source === 'IA_DUVIDA' ? 'bg-amber-50 text-amber-700' : 'bg-violet-50 text-violet-700',
      )}
    >
      {SOURCE_LABEL[source] || source}
    </span>
  )
}

export const categoryName = (lookups: FinanceLookups, id?: string) =>
  (id && lookups.categories.find((c) => c.id === id)?.name) || 'Sem categoria'

/** "Alimentação · Material de limpeza (2 partes)" */
export function splitsLabel(lookups: FinanceLookups, parts: { category_id?: string }[]) {
  if (!parts.length) return ''
  const names = [...new Set(parts.map((p) => categoryName(lookups, p.category_id)))]
  return names.slice(0, 2).join(' · ') + (parts.length > 1 ? ` (${parts.length} partes)` : '')
}

export function suggestionOf(line: FinCardLine): CardSplitDraft[] {
  return Array.isArray(line.suggestion) ? line.suggestion : []
}

/** Valor na fatura: compra fica neutra; crédito (valor negativo, a favor da igreja) fica verde e
 * diz "crédito", em vez de um "-R$" verde que parecia saída. */
export function Money({ cents, className }: { cents: number; className?: string }) {
  if (cents < 0)
    return (
      <span className={cn('whitespace-nowrap tabular-nums text-money-in', className)}>
        {formatCents(-cents)} <span className="text-xs font-medium">crédito</span>
      </span>
    )
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{formatCents(cents)}</span>
}

/** A compra precisa de comprovante pela política do cartão? */
export function needsReceipt(line: FinCardLine, thresholdCents?: number) {
  const t = thresholdCents || 0
  if (!t || line.amount_cents < t) return false
  return (
    line.kind === 'COMPRA' ||
    line.kind === 'SAQUE' ||
    (line.kind === 'PARCELA' && (line.installment || 0) <= 1)
  )
}

export function needsApproval(line: FinCardLine, thresholdCents?: number) {
  const t = thresholdCents || 0
  if (!t) return false
  const total =
    (line.installments || 0) > 1 ? line.amount_cents * (line.installments || 1) : line.amount_cents
  return (
    total >= t &&
    (line.kind === 'COMPRA' ||
      line.kind === 'SAQUE' ||
      (line.kind === 'PARCELA' && (line.installment || 0) <= 1))
  )
}
