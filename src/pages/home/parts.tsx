import React from 'react'
import { Link } from 'react-router-dom'
import {
  AlarmClock,
  Cake,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileWarning,
  GitCompareArrows,
  HandCoins,
  IdCard,
  ImageIcon,
  LockKeyholeOpen,
  MessageSquareWarning,
  QrCode,
  UserRoundSearch,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { AREA_LABELS, type HomeTodo, type TodoIcon } from '@/lib/home'

const TODO_ICONS: Record<TodoIcon, LucideIcon> = {
  bill: AlarmClock,
  count: HandCoins,
  reconcile: GitCompareArrows,
  receipt: ImageIcon,
  audit: MessageSquareWarning,
  closing: LockKeyholeOpen,
  signup: QrCode,
  visitor: UserRoundSearch,
  incomplete: IdCard,
  birthday: Cake,
  scale: CalendarCheck,
  event: FileWarning,
  payment: CreditCard,
}

const LEVEL_STYLE = {
  danger: { bar: 'border-l-red-500', icon: 'bg-red-50 text-red-600', when: 'text-red-600' },
  warn: { bar: 'border-l-amber-500', icon: 'bg-amber-50 text-amber-700', when: 'text-amber-700' },
  info: { bar: 'border-l-transparent', icon: 'bg-sky-50 text-sky-700', when: 'text-slate-500' },
}

export const cardClass = 'overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs'

/** Lista "Para resolver": o mais urgente primeiro, cada item com o botão que leva a resolver. */
export function TodoList({
  todos,
  loading,
  showArea,
  title = 'Para resolver',
  limit = 6,
}: {
  todos: HomeTodo[]
  loading: boolean
  showArea: boolean
  title?: string
  limit?: number
}) {
  const [expanded, setExpanded] = React.useState(false)
  const shown = expanded ? todos : todos.slice(0, limit)
  return (
    <section className={cardClass} aria-label={title}>
      <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <h2 className="text-[15px] font-bold text-slate-900">{title}</h2>
        {!loading && todos.length > 0 && (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-600">
            {todos.length}
          </span>
        )}
        {showArea && todos.length > 1 && (
          <span className="hidden text-xs text-slate-400 md:inline">
            de todas as suas áreas, o mais urgente primeiro
          </span>
        )}
      </div>
      {loading ? (
        <div className="space-y-3 p-5">
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      ) : todos.length === 0 ? (
        <div className="flex items-center gap-3 px-5 py-4 text-sm font-semibold text-emerald-700">
          <CheckCircle2 className="h-5 w-5" />
          Tudo em dia. Nada esperando por você agora.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {shown.map((t) => {
            const Icon = TODO_ICONS[t.icon]
            const style = LEVEL_STYLE[t.level]
            return (
              <li key={t.id} className={cn('border-l-[3px]', style.bar)}>
                <Link
                  to={t.to}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:gap-3.5 sm:px-5"
                >
                  <span
                    className={cn(
                      'grid h-9 w-9 shrink-0 place-items-center rounded-lg',
                      style.icon,
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {showArea && (
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                        {AREA_LABELS[t.area]}
                      </div>
                    )}
                    <div className="text-sm font-semibold text-slate-900">{t.title}</div>
                    {t.detail && (
                      <div className="line-clamp-2 text-xs text-slate-500 sm:truncate">
                        {t.detail}
                      </div>
                    )}
                  </div>
                  {t.when && (
                    <span
                      className={cn('hidden shrink-0 text-xs font-semibold sm:inline', style.when)}
                    >
                      {t.when}
                    </span>
                  )}
                  <span
                    className={cn(
                      'shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold',
                      t.level === 'danger'
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-300 bg-white text-slate-800',
                    )}
                  >
                    {t.action}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {!loading && todos.length > limit && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="w-full border-t border-slate-100 py-2.5 text-xs font-semibold text-teal-700 hover:bg-slate-50"
        >
          {expanded ? 'Mostrar menos' : `Ver mais ${todos.length - limit}`}
        </button>
      )}
    </section>
  )
}

export function Kpi({
  label,
  value,
  hint,
  tone,
  loading,
  to,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  tone?: 'ok' | 'danger'
  loading?: boolean
  to?: string
}) {
  const body = (
    <div
      className={cn(
        'h-full rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5',
        to && 'transition-colors hover:border-teal-300',
      )}
    >
      <div className="text-[13px] font-medium text-slate-600">{label}</div>
      <div
        className={cn(
          'mt-1.5 whitespace-nowrap text-lg font-bold tabular-nums tracking-tight sm:text-[24px]',
          tone === 'ok'
            ? 'text-emerald-700'
            : tone === 'danger'
              ? 'text-rose-700'
              : 'text-slate-900',
        )}
      >
        {loading ? <Skeleton className="h-7 w-24" /> : value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  )
  return to ? <Link to={to}>{body}</Link> : body
}

export function KpiRow({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{children}</div>
}

export function Panel({
  title,
  sub,
  link,
  children,
}: {
  title: string
  sub?: string
  link?: { to: string; label: string }
  children: React.ReactNode
}) {
  return (
    <section className={cn(cardClass, 'min-w-0')}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
        {sub && <span className="text-xs text-slate-400">{sub}</span>}
        {link && (
          <Link
            to={link.to}
            className="ml-auto flex items-center gap-0.5 text-xs font-semibold text-teal-700 hover:underline"
          >
            {link.label} <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

const MONTHS_SHORT = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
]

export function MiniDate({ date, tone = 'text-teal-700' }: { date: string; tone?: string }) {
  const m = +date.slice(5, 7)
  return (
    <div className="w-11 shrink-0 rounded-lg border border-slate-200 bg-slate-50 py-1 text-center">
      <div className={cn('text-[10px] font-bold', tone)}>{MONTHS_SHORT[m - 1] || '--'}</div>
      <div className="text-[17px] font-extrabold leading-tight text-slate-900">
        {date.slice(8, 10) || '--'}
      </div>
    </div>
  )
}

export function QuickLinks({
  items,
}: {
  items: { to: string; label: string; icon: LucideIcon; tone: string; show?: boolean }[]
}) {
  const visible = items.filter((i) => i.show !== false)
  if (!visible.length) return null
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {visible.map(({ to, label, icon: Icon, tone }) => (
        <Link
          key={to + label}
          to={to}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:border-teal-300"
        >
          <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', tone)}>
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0">{label}</span>
        </Link>
      ))}
    </div>
  )
}

/** Cartão-resumo de uma área na aba "Tudo"; o clique abre a aba da área. */
export function AreaCard({
  icon: Icon,
  tone,
  title,
  caption,
  value,
  lines,
  progress,
  loading,
  onOpen,
}: {
  icon: LucideIcon
  tone: string
  title: string
  caption: string
  value: React.ReactNode
  lines: { label: string; value: React.ReactNode; tone?: string }[]
  progress?: number
  loading: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-xs transition-colors hover:border-teal-300 sm:p-5"
    >
      <div className="flex w-full items-center gap-2">
        <Icon className={cn('h-[18px] w-[18px]', tone)} />
        <span className="font-semibold text-slate-900">{title}</span>
        <ChevronRight className="ml-auto h-4 w-4 text-slate-400" />
      </div>
      {loading ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : (
        <>
          <div className="text-xs text-slate-500">{caption}</div>
          <div className="text-[22px] font-bold tabular-nums tracking-tight text-slate-900">
            {value}
          </div>
          {progress !== undefined && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-600"
                style={{ width: `${Math.max(3, Math.min(100, progress))}%` }}
              />
            </div>
          )}
          <div className="w-full space-y-1">
            {lines.map((l) => (
              <div key={l.label} className="flex justify-between gap-2 text-[13px]">
                <span className="text-slate-500">{l.label}</span>
                <span className={cn('font-semibold text-slate-900', l.tone)}>{l.value}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </button>
  )
}
