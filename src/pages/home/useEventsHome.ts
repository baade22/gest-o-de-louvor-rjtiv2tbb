import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { getLocalTodayYMD } from '@/lib/dateUtils'
import { summarizeRegistrations, type RegistrationSummary } from '@/lib/churchEvents'
import { eventTodos } from '@/lib/home'
import { listAllRegistrations, listChurchEvents } from '@/services/churchEvents'
import type { ChurchEvent, EventRegistration } from '@/types'

export type EventsHomeData = ReturnType<typeof useEventsHome>

export interface HomeEvent {
  event: ChurchEvent
  summary: RegistrationSummary
}

/** Eventos da igreja que ainda vão acontecer, com o resumo das inscrições. */
export function useEventsHome(enabled: boolean) {
  const { currentChurch, can } = useAuth()
  const churchId = enabled ? currentChurch?.id : undefined
  const today = getLocalTodayYMD()
  const canView = can('eventos.eventos.ver')
  const canRegs = can('eventos.inscricoes.ver') || can('eventos.pagamentos.ver')

  const [loading, setLoading] = useState(true)
  const [events, setEvents] = useState<ChurchEvent[]>([])
  const [regs, setRegs] = useState<EventRegistration[]>([])

  useEffect(() => {
    if (!churchId || !canView) {
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    Promise.all([
      listChurchEvents(churchId).catch(() => [] as ChurchEvent[]),
      canRegs ? listAllRegistrations(churchId).catch(() => []) : Promise.resolve([]),
    ])
      .then(([e, r]) => {
        if (!alive) return
        setEvents(e)
        setRegs(r as EventRegistration[])
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [churchId, canView, canRegs])

  const upcoming: HomeEvent[] = useMemo(
    () =>
      events
        .filter((e) => (e.ends_on || e.starts_on || '').slice(0, 10) >= today && !e.publish_only)
        .sort((a, b) => a.starts_on.localeCompare(b.starts_on))
        .map((event) => ({
          event,
          summary: summarizeRegistrations(
            event,
            regs.filter((r) => r.event_id === event.id),
          ),
        })),
    [events, regs, today],
  )

  const todos = useMemo(
    () =>
      canRegs
        ? eventTodos({
            today,
            events: upcoming.map(({ event, summary }) => ({
              id: event.id,
              title: event.title,
              starts_on: event.starts_on,
              registration_open: event.registration_open,
              price: event.price,
              unpaid: summary.pending,
            })),
          })
        : [],
    [upcoming, today, canRegs],
  )

  return {
    loading: enabled && loading,
    canView,
    canRegs,
    canNew: can('eventos.eventos.novo'),
    upcoming,
    todos,
  }
}
