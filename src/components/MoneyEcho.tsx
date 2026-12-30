import { formatCents, parseMoneyToCents } from '@/lib/money'
import { cn } from '@/lib/utils'

/**
 * Mostra embaixo do campo de valor como o número foi entendido
 * ("1.500" → "= R$ 1.500,00"; "1.50" → "= R$ 1,50"), para ninguém lançar
 * um valor errado sem perceber.
 */
export function MoneyEcho({ value, className }: { value: string; className?: string }) {
  const text = (value || '').trim()
  if (!text) return null
  const cents = parseMoneyToCents(text)
  return (
    <p
      aria-live="polite"
      className={cn(
        'text-xs tabular-nums',
        cents === null ? 'text-red-700' : 'text-slate-600',
        className,
      )}
    >
      {cents === null ? 'Valor não entendido. Use, por exemplo, 1.500,00' : `= ${formatCents(cents)}`}
    </p>
  )
}
