/* Agenda única da igreja (revisão de design, etapa 5): cultos e eventos com inscrição no
   mesmo calendário. Cada parte só aparece para quem pode ver aquela tela. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Music2,
  Plus,
  Ticket,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import type { ChurchEvent, EventItem } from '@/types'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getLocalTodayYMD, formatCalendarDateDisplay } from '@/lib/dateUtils'
import {
  type AgendaItem,
  type AgendaKind,
  fromChurchEvent,
  fromCulto,
  groupByDay,
  monthGrid,
  monthRange,
  occursOn,
  shiftMonth,
  spanText,
} from '@/lib/agenda'
import { cn } from '@/lib/utils'

const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const WEEKDAYS_LONG = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const KIND: Record<AgendaKind, { label: string; dot: string; bar: string; icon: typeof Music2 }> = {
  culto: { label: 'Culto', dot: 'bg-teal-600', bar: 'border-l-teal-600', icon: Music2 },
  evento: { label: 'Evento', dot: 'bg-violet-500', bar: 'border-l-violet-500', icon: Ticket },
}

type Filter = 'tudo' | AgendaKind

export default function ChurchAgenda() {
  const { currentChurch, can } = useAuth()
  const seeCultos = can('louvor.cultos.ver')
  const seeEventos = can('eventos.eventos.ver')
  const today = getLocalTodayYMD()
  const [ym, setYm] = useState(() => ({
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
  }))
  const [filter, setFilter] = useState<Filter>('tudo')
  const [items, setItems] = useState<AgendaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const { from, to } = monthRange(ym.year, ym.month)

  useEffect(() => {
    if (!currentChurch) return
    let alive = true
    setLoading(true)
    const c = currentChurch.id
    const end = `${to} 23:59:59`
    const cultos = seeCultos
      ? pb
          .collection('events')
          .getFullList<EventItem>({
            filter: pb.filter('church_id = {:c} && date >= {:f} && date <= {:t}', {
              c,
              f: from,
              t: end,
            }),
            fields: 'id,title,date,start_time,end_time,status',
          })
          .then((r) => ({ ok: true, items: r.map(fromCulto) }))
          .catch(() => ({ ok: false, items: [] }))
      : Promise.resolve({ ok: true, items: [] })
    const eventos = seeEventos
      ? pb
          .collection('church_events')
          .getFullList<ChurchEvent>({
            filter: pb.filter(
              'church_id = {:c} && starts_on <= {:t} && (starts_on >= {:f} || ends_on >= {:f})',
              { c, f: from, t: end },
            ),
            fields: 'id,title,starts_on,ends_on,start_time,location',
          })
          .then((r) => ({ ok: true, items: r.map(fromChurchEvent) }))
          .catch(() => ({ ok: false, items: [] }))
      : Promise.resolve({ ok: true, items: [] })
    Promise.all([cultos, eventos]).then(([a, b]) => {
      if (!alive) return
      setItems([...a.items, ...b.items].filter((x): x is AgendaItem => x !== null))
      setFailed([!a.ok && 'cultos', !b.ok && 'eventos'].filter(Boolean) as string[])
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [currentChurch, from, to, seeCultos, seeEventos])

  const shown = useMemo(
    () => (filter === 'tudo' ? items : items.filter((i) => i.kind === filter)),
    [items, filter],
  )
  const groups = useMemo(() => groupByDay(shown, from, to), [shown, from, to])
  const grid = monthGrid(ym.year, ym.month)

  const go = (delta: number) => {
    setPicked(null)
    setYm(({ year, month }) => shiftMonth(year, month, delta))
  }
  const pick = (day: string) => {
    setPicked(day)
    const el = listRef.current?.querySelector(`[data-day="${day}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const counts = {
    culto: items.filter((i) => i.kind === 'culto' && !i.cancelled).length,
    evento: items.filter((i) => i.kind === 'evento').length,
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Agenda da igreja
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {seeCultos && seeEventos
              ? 'Cultos e eventos no mesmo calendário.'
              : seeCultos
                ? 'Os cultos do mês.'
                : 'Os eventos do mês.'}
          </p>
        </div>
        <div className="flex gap-2">
          {can('louvor.cultos.novo') && (
            <Button asChild variant="outline" className="gap-1.5 rounded-lg">
              <Link to="/events/new">
                <Plus className="h-4 w-4" />
                Culto
              </Link>
            </Button>
          )}
          {can('eventos.eventos.novo') && (
            <Button asChild variant="outline" className="gap-1.5 rounded-lg">
              <Link to="/membros/eventos/novo">
                <Plus className="h-4 w-4" />
                Evento
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => go(-1)}
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span
            className="min-w-[9.5rem] text-center text-sm font-bold text-slate-900"
            aria-live="polite"
          >
            {MONTHS[ym.month - 1]} de {ym.year}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={() => go(1)}
            aria-label="Próximo mês"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-9"
          onClick={() => {
            setYm({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })
            setPicked(today)
          }}
        >
          Hoje
        </Button>
        {seeCultos && seeEventos && (
          <div
            role="group"
            aria-label="Mostrar"
            className="ml-auto flex gap-1 rounded-xl bg-slate-100 p-1"
          >
            {(
              [
                ['tudo', 'Tudo'],
                ['culto', `Cultos (${counts.culto})`],
                ['evento', `Eventos (${counts.evento})`],
              ] as [Filter, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
                  filter === value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {failed.length > 0 && (
        <p
          role="alert"
          className="rounded-xl border border-danger/20 bg-danger-soft px-4 py-2.5 text-sm text-danger-soft-foreground"
        >
          Não consegui carregar {failed.join(' e ')}. Recarregue a página para tentar de novo.
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[22rem_1fr]">
        {/* Calendário do mês */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs lg:sticky lg:top-4">
          <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-slate-500">
            {WEEKDAYS.map((d, i) => (
              <div key={i} className="py-1" aria-hidden>
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {grid.map((day, i) => {
              if (!day) return <div key={i} />
              const here = shown.filter((it) => occursOn(it, day) && !it.cancelled)
              const kinds = [...new Set(here.map((h) => h.kind))]
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => pick(day)}
                  aria-label={`${formatCalendarDateDisplay(day, 'full')}: ${
                    here.length ? `${here.length} na agenda` : 'nada marcado'
                  }`}
                  className={cn(
                    'flex h-11 flex-col items-center justify-center rounded-lg text-sm transition-colors',
                    day === picked ? 'bg-teal-50 ring-1 ring-teal-300' : 'hover:bg-slate-50',
                    here.length ? 'font-bold text-slate-900' : 'text-slate-500',
                  )}
                >
                  <span
                    className={cn(
                      'grid h-6 w-6 place-items-center rounded-full',
                      day === today && 'bg-teal-700 text-white',
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                  <span className="flex h-1.5 gap-0.5" aria-hidden>
                    {kinds.map((k) => (
                      <span key={k} className={cn('h-1.5 w-1.5 rounded-full', KIND[k].dot)} />
                    ))}
                  </span>
                </button>
              )
            })}
          </div>
          {seeCultos && seeEventos && (
            <div className="mt-3 flex gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
              {(['culto', 'evento'] as AgendaKind[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className={cn('h-2 w-2 rounded-full', KIND[k].dot)} />
                  {KIND[k].label}s
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Lista do mês, por dia */}
        <div ref={listRef} className="space-y-4">
          {loading ? (
            [1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)
          ) : groups.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-10 text-center">
              <CalendarDays className="mx-auto mb-3 h-10 w-10 text-slate-400" aria-hidden />
              <p className="font-bold text-slate-800">
                Nada marcado em {MONTHS[ym.month - 1].toLowerCase()}
              </p>
              <p className="mt-1 text-xs text-slate-500">Use as setas para ver outros meses.</p>
            </div>
          ) : (
            groups.map(([day, list]) => {
              const [y, m, d] = day.split('-').map(Number)
              const wd = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()
              return (
                <section
                  key={day}
                  data-day={day}
                  className={cn(
                    'scroll-mt-20 rounded-2xl border bg-white shadow-xs',
                    day === picked ? 'border-teal-300' : 'border-slate-200',
                  )}
                >
                  <h2 className="flex items-baseline gap-2 border-b border-slate-100 px-4 py-2.5">
                    <span className="text-lg font-extrabold text-slate-900">{d}</span>
                    <span className="text-sm font-semibold text-slate-600">
                      {WEEKDAYS_LONG[wd]}
                      {day === today && <span className="ml-2 text-teal-700">Hoje</span>}
                    </span>
                  </h2>
                  <ul className="divide-y divide-slate-100">
                    {list.map((it) => {
                      const k = KIND[it.kind]
                      const Icon = k.icon
                      const span = spanText(it)
                      return (
                        <li key={it.key}>
                          <Link
                            to={it.href}
                            className={cn(
                              'flex items-start gap-3 border-l-4 px-4 py-3 transition-colors hover:bg-slate-50',
                              k.bar,
                              it.cancelled && 'opacity-60',
                            )}
                          >
                            <span className="w-12 shrink-0 pt-0.5 text-sm font-bold tabular-nums text-slate-900">
                              {it.time?.slice(0, 5) || '—'}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  'block truncate font-semibold text-slate-900',
                                  it.cancelled && 'line-through',
                                )}
                              >
                                {it.title}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1">
                                  <Icon className="h-3.5 w-3.5" aria-hidden />
                                  {it.cancelled ? `${k.label} cancelado` : k.label}
                                </span>
                                {it.time && it.endTime && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5" aria-hidden />
                                    até {it.endTime.slice(0, 5)}
                                  </span>
                                )}
                                {span && <span>{span}</span>}
                                {it.place && (
                                  <span className="inline-flex min-w-0 items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                    <span className="truncate">{it.place}</span>
                                  </span>
                                )}
                              </span>
                            </span>
                            <ChevronRight
                              className="mt-1 h-4 w-4 shrink-0 text-slate-400"
                              aria-hidden
                            />
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
