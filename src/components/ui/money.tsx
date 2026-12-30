/* Valor em dinheiro: o mesmo jeito em todas as telas (revisão de design 30/12/2026).
   "R$ 1.234,56" com algarismos de largura fixa; sinal "−" de verdade além da cor, para
   quem não distingue vermelho e verde; estornado riscado em cinza. */
import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'

export type MoneyTone = 'auto' | 'in' | 'out' | 'neutral' | 'pending'

const TONE: Record<Exclude<MoneyTone, 'auto'>, string> = {
  in: 'text-money-in',
  out: 'text-money-out',
  neutral: 'text-money-neutral',
  pending: 'text-money-pending',
}

/** Texto do valor com sinal: −R$ 12,50 / +R$ 12,50 / R$ 12,50 */
export function moneyText(cents: number, sign: 'auto' | 'always' | 'never' = 'auto') {
  const abs = formatCents(Math.abs(cents || 0))
  if (sign === 'never') return abs
  if (cents < 0) return `−${abs}`
  if (sign === 'always' && cents > 0) return `+${abs}`
  return abs
}

export function Money({
  cents,
  tone = 'neutral',
  sign = 'auto',
  voided = false,
  className,
}: {
  cents: number
  /** auto: negativo vermelho, positivo verde. Padrão: neutro (só o sinal). */
  tone?: MoneyTone
  sign?: 'auto' | 'always' | 'never'
  /** Lançamento estornado: riscado e cinza, fora dos totais. */
  voided?: boolean
  className?: string
}) {
  const resolved: Exclude<MoneyTone, 'auto'> =
    tone === 'auto' ? (cents < 0 ? 'out' : cents > 0 ? 'in' : 'neutral') : tone
  return (
    <span
      className={cn(
        'whitespace-nowrap tabular-nums',
        voided ? 'text-subtle-foreground line-through' : TONE[resolved],
        className,
      )}
    >
      {moneyText(cents, sign)}
    </span>
  )
}
