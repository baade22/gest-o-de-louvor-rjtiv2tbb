/**
 * Agenda única da igreja (revisão de design, etapa 5): cultos (louvor) e eventos com
 * inscrição numa lista só, por dia. Cada parte só entra para quem pode ver aquela tela.
 */
import { toCalendarYMD } from './dateUtils'

export type AgendaKind = 'culto' | 'evento'

export interface AgendaItem {
  key: string
  kind: AgendaKind
  id: string
  title: string
  /** Primeiro dia (YYYY-MM-DD). */
  start: string
  /** Último dia (YYYY-MM-DD); igual a `start` se for de um dia só. */
  end: string
  time?: string
  endTime?: string
  place?: string
  cancelled: boolean
  href: string
}

export interface CultoLike {
  id: string
  title: string
  date: string
  start_time?: string
  end_time?: string
  status?: string
}

export interface ChurchEventLike {
  id: string
  title: string
  starts_on: string
  ends_on?: string
  start_time?: string
  location?: string
}

export function fromCulto(e: CultoLike): AgendaItem | null {
  const day = toCalendarYMD(e.date)
  if (!day) return null
  return {
    key: `culto:${e.id}`,
    kind: 'culto',
    id: e.id,
    title: e.title || 'Culto',
    start: day,
    end: day,
    time: e.start_time || undefined,
    endTime: e.end_time || undefined,
    cancelled: e.status === 'Cancelado',
    href: `/events/${e.id}`,
  }
}

export function fromChurchEvent(e: ChurchEventLike): AgendaItem | null {
  const start = toCalendarYMD(e.starts_on)
  if (!start) return null
  const last = toCalendarYMD(e.ends_on)
  return {
    key: `evento:${e.id}`,
    kind: 'evento',
    id: e.id,
    title: e.title || 'Evento',
    start,
    end: last && last > start ? last : start,
    time: e.start_time || undefined,
    place: e.location || undefined,
    cancelled: false,
    href: `/membros/eventos/${e.id}`,
  }
}

/** Ordem do dia: primeiro o que começa mais cedo; sem hora vai ao fim. */
export function sortAgenda(items: AgendaItem[]): AgendaItem[] {
  return [...items].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      (a.time || '99').localeCompare(b.time || '99') ||
      a.title.localeCompare(b.title),
  )
}

/** Dias YYYY-MM-DD de um mês (month 1..12). */
export function monthDays(year: number, month: number): string[] {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, '0')
  return Array.from({ length: last }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, '0')}`)
}

/** Primeiro e último dia do mês, para filtrar no servidor. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const days = monthDays(year, month)
  return { from: days[0], to: days[days.length - 1] }
}

/** O item acontece neste dia? (eventos de vários dias aparecem em todos). */
export function occursOn(item: AgendaItem, day: string): boolean {
  return item.start <= day && day <= item.end
}

/** Itens agrupados pelo dia em que começam (ou pelo 1º dia do mês, se começaram antes). */
export function groupByDay(items: AgendaItem[], from: string, to: string) {
  const groups = new Map<string, AgendaItem[]>()
  for (const it of sortAgenda(items)) {
    if (it.end < from || it.start > to) continue
    const day = it.start < from ? from : it.start
    const list = groups.get(day) || []
    list.push(it)
    groups.set(day, list)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/** Grade do mês, começando no domingo; null = casa vazia antes do dia 1. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const days = monthDays(year, month)
  const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const cells: (string | null)[] = [...Array(lead).fill(null), ...days]
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

export function shiftMonth(year: number, month: number, delta: number) {
  const idx = year * 12 + (month - 1) + delta
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 }
}

/** "18 a 22 de jan." para eventos de vários dias. */
export function spanText(item: AgendaItem): string {
  if (item.start === item.end) return ''
  const [, sm, sd] = item.start.split('-').map(Number)
  const [, em, ed] = item.end.split('-').map(Number)
  const mon = (m: number) =>
    [
      'jan.',
      'fev.',
      'mar.',
      'abr.',
      'mai.',
      'jun.',
      'jul.',
      'ago.',
      'set.',
      'out.',
      'nov.',
      'dez.',
    ][m - 1]
  return sm === em ? `${sd} a ${ed} de ${mon(em)}` : `${sd} de ${mon(sm)} a ${ed} de ${mon(em)}`
}
