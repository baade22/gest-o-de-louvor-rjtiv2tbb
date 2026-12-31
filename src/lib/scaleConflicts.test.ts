import { describe, expect, it } from 'vitest'
import {
  conflictText,
  conflictTone,
  conflictsFor,
  eventRange,
  pendingToConfirm,
  timesOverlap,
  type Assignment,
  type SlotEvent,
} from './scaleConflicts'
import { fromChurchEvent, fromCulto, groupByDay, monthGrid, shiftMonth, spanText } from './agenda'

const manha: SlotEvent = {
  id: 'm',
  title: 'Culto da manhã',
  date: '2027-01-03 12:00:00.000Z',
  start_time: '10:00',
  end_time: '12:00',
}
const noite: SlotEvent = {
  id: 'n',
  title: 'Culto da noite',
  date: '2027-01-03 12:00:00.000Z',
  start_time: '17:00',
  end_time: '19:00',
}
const ensaio: SlotEvent = { id: 'e', title: 'Ensaio', date: '2027-01-03', start_time: '11:30' }
const outroDia: SlotEvent = {
  id: 'o',
  title: 'Culto de oração',
  date: '2027-01-06',
  start_time: '10:00',
}
const virada: SlotEvent = {
  id: 'v',
  title: 'Virada',
  date: '2027-01-03',
  start_time: '21:00',
  end_time: '00:30',
}

const a = (id: string, ev: SlotEvent, extra: Partial<Assignment> = {}): Assignment => ({
  id,
  event_id: ev.id,
  member_id: 'p1',
  team_area: 'LOUVOR',
  status: 'PENDENTE',
  event: ev,
  ...extra,
})

const area = (x?: string) => (x === 'SOM' ? 'Som' : 'Louvor')

describe('conflitos de escala', () => {
  it('faixa de horário: sem fim são 2 h; passa da meia-noite', () => {
    expect(eventRange(ensaio)).toEqual([690, 810])
    expect(eventRange(virada)).toEqual([1260, 1470])
    expect(eventRange({ id: 'x', title: '', date: '2027-01-03' })).toEqual([0, 1440])
  })

  it('cruza horário só no mesmo dia', () => {
    expect(timesOverlap(manha, ensaio)).toBe(true)
    expect(timesOverlap(manha, noite)).toBe(false)
    expect(timesOverlap(manha, outroDia)).toBe(false)
  })

  it('separa mesmo culto, mesmo horário e mesmo dia', () => {
    const others = [
      a('1', manha, { team_area: 'SOM' }),
      a('2', ensaio),
      a('3', noite),
      a('4', outroDia),
    ]
    const list = conflictsFor('p1', manha, others, { teamArea: 'LOUVOR' })
    expect(list.map((c) => c.kind)).toEqual(['mesmo_culto', 'mesmo_horario', 'mesmo_dia'])
    expect(conflictTone(list)).toBe('danger')
    expect(conflictText(list[0], area)).toBe('Também em Som neste culto')
    expect(conflictText(list[1], area)).toBe('No mesmo horário: Ensaio às 11h30')
    expect(conflictText(list[2], area)).toBe('Também no Culto da noite às 17h')
  })

  it('ignora a própria escala, recusas, cancelados e outras pessoas', () => {
    const others = [
      a('self', manha),
      a('r', noite, { status: 'RECUSADO' }),
      a('c', { ...ensaio, status: 'Cancelado' }),
      a('x', noite, { member_id: 'p2' }),
    ]
    expect(conflictsFor('p1', manha, others, { selfId: 'self' })).toEqual([])
    expect(conflictTone([])).toBeNull()
  })

  it('confirmar tudo pula passado, cancelado e choque de horário', () => {
    const mine = [
      a('ok', noite),
      a('choque1', manha),
      a('choque2', ensaio),
      a('passado', { ...outroDia, date: '2026-12-01' }),
      a('feito', outroDia, { status: 'CONFIRMADO' }),
      a('cancel', { ...outroDia, id: 'z', status: 'Cancelado' }),
    ]
    const r = pendingToConfirm(mine, '2027-01-01')
    expect(r.ok.map((x) => x.id)).toEqual(['ok'])
    expect(r.withConflict.map((x) => x.id)).toEqual(['choque1', 'choque2'])
  })
})

describe('agenda única', () => {
  const cultos = [
    fromCulto({ id: 'c1', title: 'Culto', date: '2027-01-03 12:00:00.000Z', start_time: '18:00' })!,
    fromCulto({
      id: 'c2',
      title: 'Oração',
      date: '2027-01-03',
      start_time: '08:00',
      status: 'Cancelado',
    })!,
  ]
  const evs = [
    fromChurchEvent({
      id: 'e1',
      title: 'EBF',
      starts_on: '2027-01-18 12:00:00.000Z',
      ends_on: '2027-01-22 12:00:00.000Z',
    })!,
    fromChurchEvent({ id: 'e2', title: 'Retiro', starts_on: '2026-12-30', ends_on: '2027-01-02' })!,
  ]

  it('converte e liga cada item à tela certa', () => {
    expect(cultos[0]).toMatchObject({ start: '2027-01-03', href: '/events/c1', cancelled: false })
    expect(cultos[1].cancelled).toBe(true)
    expect(evs[0]).toMatchObject({
      start: '2027-01-18',
      end: '2027-01-22',
      href: '/membros/eventos/e1',
    })
    expect(spanText(evs[0])).toBe('18 a 22 de jan.')
    expect(spanText(evs[1])).toBe('30 de dez. a 2 de jan.')
  })

  it('agrupa por dia, em ordem de hora, e puxa o que começou no mês anterior', () => {
    const g = groupByDay([...cultos, ...evs], '2027-01-01', '2027-01-31')
    expect(g.map(([d]) => d)).toEqual(['2027-01-01', '2027-01-03', '2027-01-18'])
    expect(g[1][1].map((i) => i.id)).toEqual(['c2', 'c1'])
  })

  it('grade começa no domingo e vira o ano', () => {
    const grid = monthGrid(2027, 1)
    expect(grid.slice(0, 6)).toEqual([null, null, null, null, null, '2027-01-01'])
    expect(grid.length % 7).toBe(0)
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 })
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
  })
})
