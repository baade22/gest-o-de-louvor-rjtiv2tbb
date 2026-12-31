import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StatusBadge } from '@/components/ui/status-badge'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import type { EventItem } from '@/types'
import {
  CalendarDays,
  Plus,
  Clock,
  Calendar,
  ChevronRight,
  MoreVertical,
  Trash2,
  Edit,
  Users,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useToast } from '@/hooks/use-toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { formatCalendarDateDisplay, getLocalTodayYMD, toCalendarYMD } from '@/lib/dateUtils'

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
const WEEKDAYS_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const EVENT_STATUS: Record<
  string,
  { tone: 'neutral' | 'info' | 'success' | 'danger'; label: string }
> = {
  Planejado: { tone: 'info', label: 'Planejado' },
  Confirmado: { tone: 'success', label: 'Confirmado' },
  Realizado: { tone: 'neutral', label: 'Realizado' },
  Cancelado: { tone: 'danger', label: 'Cancelado' },
}

/** Folhinha do calendário: mês, dia e dia da semana (igual à Central do culto). */
function DateTile({ date }: { date: string }) {
  const ymd = toCalendarYMD(date)
  if (!ymd) return null
  const [y, m, d] = ymd.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()
  return (
    <div className="w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-center shadow-xs">
      <div className="bg-navy py-0.5 text-[10px] font-bold tracking-wide text-white">
        {MONTHS_SHORT[m - 1]}
      </div>
      <div className="text-xl font-extrabold leading-7 text-slate-900">{d}</div>
      <div className="pb-1 text-[10px] font-semibold text-slate-500">{WEEKDAYS_SHORT[wd]}</div>
    </div>
  )
}

export default function EventsList() {
  const { currentChurch, can } = useAuth()
  const navigate = useNavigate()
  const canCreate = can('louvor.cultos.novo')
  const canEdit = can('louvor.cultos.alterar')
  const canDelete = can('louvor.cultos.excluir')
  const { toast } = useToast()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [events, setEvents] = useState<EventItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [showPastEvents, setShowPastEvents] = useState(false)

  const fetchEvents = async () => {
    if (!currentChurch) return
    setIsLoading(true)
    try {
      const records = await pb.collection('events').getFullList<EventItem>({
        filter: `church_id = "${currentChurch.id}"`,
        sort: 'date',
      })
      setEvents(records)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar cultos',
        description: 'Não foi possível carregar a lista de eventos.',
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchEvents()
  }, [currentChurch])

  const handleDeleteEvent = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    confirm({
      title: 'Excluir este culto?',
      description:
        'A escala, o repertório, as tarefas e o roteiro dele também são apagados. Não dá para desfazer.',
      confirmLabel: 'Excluir culto',
      destructive: true,
      onConfirm: async () => {
        try {
          await pb.collection('events').delete(id)
          toast({
            title: 'Evento excluído',
            description: 'O evento e repertório foram removidos com sucesso.',
          })
          setEvents((prev) => prev.filter((ev) => ev.id !== id))
        } catch (err) {
          console.error(err)
          toast({
            title: 'Erro ao excluir',
            description: 'Não foi possível excluir o evento.',
            variant: 'destructive',
          })
        }
      },
    })
  }

  const [deletingPast, setDeletingPast] = useState(false)

  const handleDeletePast = () => {
    const ids = pastEvents.map((ev) => ev.id)
    if (ids.length === 0) return
    confirm({
      title: `Excluir ${ids.length} culto(s) anterior(es)?`,
      description:
        'A escala, o repertório, as mídias, as tarefas e o roteiro deles também são apagados, e a playlist desses cultos no Holyrics é limpa. Não dá para desfazer.',
      confirmLabel: 'Excluir cultos anteriores',
      destructive: true,
      onConfirm: async () => {
        setDeletingPast(true)
        let ok = 0
        for (const id of ids) {
          try {
            await pb.collection('events').delete(id)
            ok++
          } catch (err) {
            console.error('Erro ao excluir culto anterior:', err)
          }
        }
        setDeletingPast(false)
        toast({
          title: ok === ids.length ? 'Cultos anteriores excluídos' : 'Alguns cultos não saíram',
          description:
            ok === ids.length
              ? `${ok} culto(s) excluído(s).`
              : `${ok} de ${ids.length} culto(s) excluído(s). Tente de novo para os que faltaram.`,
          variant: ok === ids.length ? 'default' : 'destructive',
        })
        fetchEvents()
      },
    })
  }

  const upcomingEvents: EventItem[] = []
  const pastEvents: EventItem[] = []

  const todayYMD = getLocalTodayYMD()

  events.forEach((ev) => {
    const evYMD = toCalendarYMD(ev.date)
    // Se a data for anterior à de hoje, consideramos passado
    if ((evYMD && evYMD < todayYMD) || ev.status === 'Realizado') {
      pastEvents.push(ev)
    } else {
      upcomingEvents.push(ev)
    }
  })

  const formatDateDisplay = (dateStr: string) => {
    return formatCalendarDateDisplay(dateStr, 'short')
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Agenda de cultos
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cultos e ensaios, com a escala e o repertório de cada um.
          </p>
        </div>

        {canCreate && (
          <Link to="/events/new">
            <Button className="h-10 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold gap-2 shadow-sm">
              <Plus className="h-4 w-4" />
              Novo culto
            </Button>
          </Link>
        )}
      </div>

      {/* Próximos Eventos */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
          Próximos cultos e ensaios ({upcomingEvents.length})
        </h2>

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
        ) : upcomingEvents.length === 0 ? (
          <Card className="rounded-2xl border-dashed border-2 border-slate-200 bg-white/50 p-10 text-center">
            <CalendarDays className="mx-auto h-10 w-10 text-slate-500" />
            <h3 className="mt-3 text-base font-bold text-slate-800">
              Nenhum culto futuro agendado
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Crie o próximo culto dominical ou ensaio de louvor da igreja.
            </p>
            {canCreate && (
              <Link to="/events/new" className="mt-4 inline-block">
                <Button className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs">
                  Agendar culto
                </Button>
              </Link>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {upcomingEvents.map((ev) => (
              <div
                key={ev.id}
                onClick={() => navigate(`/events/${ev.id}/escala`)}
                className="group bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 hover:border-teal-300 hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
              >
                <div className="flex items-start sm:items-center gap-4 min-w-0">
                  <DateTile date={ev.date} />

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900 group-hover:text-teal-800 transition-colors truncate">
                        {ev.title}
                      </h3>
                      {ev.status && ev.status !== 'Planejado' && EVENT_STATUS[ev.status] && (
                        <StatusBadge tone={EVENT_STATUS[ev.status].tone}>
                          {EVENT_STATUS[ev.status].label}
                        </StatusBadge>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-3">
                      <span className="flex items-center gap-1 font-semibold text-slate-700">
                        <Calendar className="h-3.5 w-3.5 text-teal-700" />
                        {formatDateDisplay(ev.date)}
                      </span>
                      {ev.start_time && (
                        <span className="flex items-center gap-1 text-slate-600">
                          <Clock className="h-3.5 w-3.5 text-slate-500" />
                          {ev.start_time}
                          {ev.end_time ? ` às ${ev.end_time}` : ''}
                        </span>
                      )}
                    </p>

                    {ev.description && (
                      <p className="text-xs text-slate-500 line-clamp-1 mt-1">{ev.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <Link to={`/events/${ev.id}/escala`} onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-xl text-xs font-semibold gap-1.5"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Escala e repertório
                    </Button>
                  </Link>

                  {(canEdit || canDelete) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Opções do evento"
                          className="h-8 w-8 text-slate-500 hover:text-slate-600 rounded-lg"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canEdit && (
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/events/${ev.id}/edit`)
                            }}
                            className="gap-2 text-xs"
                          >
                            <Edit className="h-3.5 w-3.5" />
                            Editar
                          </DropdownMenuItem>
                        )}
                        {canDelete && (
                          <DropdownMenuItem
                            onClick={(e) => handleDeleteEvent(ev.id, e)}
                            className="gap-2 text-xs text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Excluir culto
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Eventos Anteriores (Colapsável) */}
      {pastEvents.length > 0 && (
        <div className="pt-4 border-t border-slate-200">
          <Button
            variant="ghost"
            onClick={() => setShowPastEvents(!showPastEvents)}
            className="w-full flex items-center justify-between text-slate-500 hover:text-slate-800 p-2 text-xs font-semibold"
          >
            <span>Cultos anteriores ({pastEvents.length})</span>
            {showPastEvents ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </Button>
          {canDelete && (
            <div className="mt-1 flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                disabled={deletingPast}
                onClick={handleDeletePast}
                className="h-8 gap-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingPast ? 'Excluindo…' : 'Excluir cultos anteriores'}
              </Button>
            </div>
          )}

          {showPastEvents && (
            <div className="grid grid-cols-1 gap-2.5 mt-3">
              {pastEvents.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => navigate(`/events/${ev.id}/escala`)}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-700 truncate">
                        {ev.title}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatDateDisplay(ev.date)} {ev.start_time ? `• ${ev.start_time}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {canDelete && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Excluir ${ev.title}`}
                        onClick={(e) => handleDeleteEvent(ev.id, e)}
                        className="h-8 w-8 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                    <ChevronRight className="h-4 w-4 text-slate-500" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {confirmDialog}
    </div>
  )
}
