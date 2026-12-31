/**
 * Conflitos de escala (revisão de design, etapa 5).
 *
 * Mostra ao líder, na hora de escalar, quando a mesma pessoa já está em outro lugar:
 * - "mesmo_culto": em outra equipe deste mesmo culto (ex.: violão e mesa de som);
 * - "mesmo_horario": em outro culto ou ensaio cujo horário se cruza com este;
 * - "mesmo_dia": em outro culto do mesmo dia, sem cruzar o horário (ex.: 10h e 17h).
 *
 * É só aviso: o líder decide. Escalas recusadas e cultos cancelados não contam.
 */
import { toCalendarYMD } from './dateUtils'

export type ConflictKind = 'mesmo_culto' | 'mesmo_horario' | 'mesmo_dia'

export interface SlotEvent {
  id: string
  title: string
  date: string
  start_time?: string
  end_time?: string
  status?: string
}

export interface Assignment {
  id: string
  event_id: string
  member_id: string
  team_area?: string
  status: string
  event?: SlotEvent
}

export interface ScaleConflict {
  kind: ConflictKind
  assignment: Assignment
  event?: SlotEvent
}

/** "HH:MM" → minutos do dia. Vazio ou inválido → null. */
export function timeToMinutes(t?: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/**
 * Faixa do culto em minutos do dia. Sem hora de início: o dia inteiro. Sem fim: duas horas.
 * Fim antes do início (ex.: 21h às 00h30) passa da meia-noite.
 */
export function eventRange(ev: SlotEvent): [number, number] {
  const start = timeToMinutes(ev.start_time)
  if (start === null) return [0, 24 * 60]
  let end = timeToMinutes(ev.end_time)
  if (end === null) end = start + 120
  else if (end <= start) end += 24 * 60
  return [start, end]
}

export function sameDay(a: SlotEvent, b: SlotEvent): boolean {
  const da = toCalendarYMD(a.date)
  return da !== '' && da === toCalendarYMD(b.date)
}

export function timesOverlap(a: SlotEvent, b: SlotEvent): boolean {
  if (!sameDay(a, b)) return false
  const [as, ae] = eventRange(a)
  const [bs, be] = eventRange(b)
  return as < be && bs < ae
}

const counts = (a: Assignment) => a.status !== 'RECUSADO' && a.event?.status !== 'Cancelado'

/**
 * Onde mais a pessoa está escalada, vista a partir de uma escala (ou de uma escala nova
 * em `event`/`teamArea`). `others` pode trazer escalas de qualquer culto; o que não for do
 * mesmo dia é ignorado. Ordem: mesmo culto, mesmo horário, mesmo dia.
 */
export function conflictsFor(
  memberId: string,
  event: SlotEvent,
  others: Assignment[],
  opts: { selfId?: string; teamArea?: string } = {},
): ScaleConflict[] {
  if (event.status === 'Cancelado') return []
  const out: ScaleConflict[] = []
  for (const a of others) {
    if (a.member_id !== memberId || a.id === opts.selfId || !counts(a)) continue
    if (a.event_id === event.id) {
      if (opts.teamArea && a.team_area === opts.teamArea) continue
      out.push({ kind: 'mesmo_culto', assignment: a, event })
      continue
    }
    const ev = a.event
    if (!ev || !sameDay(ev, event)) continue
    out.push({
      kind: timesOverlap(ev, event) ? 'mesmo_horario' : 'mesmo_dia',
      assignment: a,
      event: ev,
    })
  }
  const order: Record<ConflictKind, number> = { mesmo_culto: 0, mesmo_horario: 1, mesmo_dia: 2 }
  return out.sort((x, y) => order[x.kind] - order[y.kind])
}

/** O conflito mais sério decide a cor: mesmo horário é vermelho; o resto, amarelo. */
export function conflictTone(list: ScaleConflict[]): 'danger' | 'warn' | null {
  if (list.length === 0) return null
  return list.some((c) => c.kind === 'mesmo_horario') ? 'danger' : 'warn'
}

function when(ev?: SlotEvent): string {
  if (!ev?.start_time) return ''
  return ` às ${ev.start_time.slice(0, 5).replace(':00', 'h').replace(':', 'h')}`
}

/** Frase curta para a lista. `areaLabel` traduz a área (LOUVOR → Louvor). */
export function conflictText(c: ScaleConflict, areaLabel: (a?: string) => string): string {
  if (c.kind === 'mesmo_culto') return `Também em ${areaLabel(c.assignment.team_area)} neste culto`
  const title = c.event?.title || 'outro culto'
  if (c.kind === 'mesmo_horario') return `No mesmo horário: ${title}${when(c.event)}`
  return `Também no ${title}${when(c.event)}`
}

/**
 * Escalas pendentes que dá para confirmar de uma vez: de hoje em diante, culto não
 * cancelado. As que batem horário com outra escala ficam de fora (`withConflict`), para a
 * pessoa olhar uma por uma.
 */
export function pendingToConfirm(
  mine: Assignment[],
  todayYMD: string,
): { ok: Assignment[]; withConflict: Assignment[] } {
  const ok: Assignment[] = []
  const withConflict: Assignment[] = []
  for (const a of mine) {
    if (a.status !== 'PENDENTE' || !a.event || a.event.status === 'Cancelado') continue
    if (toCalendarYMD(a.event.date) < todayYMD) continue
    const clash = conflictsFor(a.member_id, a.event, mine, { selfId: a.id }).some(
      (c) => c.kind === 'mesmo_horario' || c.kind === 'mesmo_culto',
    )
    ;(clash ? withConflict : ok).push(a)
  }
  const byDate = (x: Assignment, y: Assignment) =>
    toCalendarYMD(x.event?.date).localeCompare(toCalendarYMD(y.event?.date)) ||
    String(x.event?.start_time || '').localeCompare(String(y.event?.start_time || ''))
  return { ok: ok.sort(byDate), withConflict: withConflict.sort(byDate) }
}
