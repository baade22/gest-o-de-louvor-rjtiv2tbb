/* Etiqueta de situação única (revisão de design 30/12/2026): sempre texto, com ícone opcional,
   e só as cores com nome do tema. Use no lugar de spans/Badges pintados à mão. */
import * as React from 'react'
import { cn } from '@/lib/utils'

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'primary'

const TONES: Record<StatusTone, string> = {
  success: 'bg-success-soft text-success-soft-foreground ring-success/20',
  warning: 'bg-warning-soft text-warning-soft-foreground ring-warning/25',
  danger: 'bg-danger-soft text-danger-soft-foreground ring-danger/20',
  info: 'bg-info-soft text-info-soft-foreground ring-info/20',
  neutral: 'bg-slate-100 text-slate-700 ring-slate-300/60',
  primary: 'bg-primary-soft text-primary-soft-foreground ring-primary/20',
}

export function StatusBadge({
  tone = 'neutral',
  icon: Icon,
  children,
  className,
}: {
  tone?: StatusTone
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset',
        TONES[tone],
        className,
      )}
    >
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      {children}
    </span>
  )
}
