import React, { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import type { EventMember } from '@/types'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCheck,
  Clock,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { formatCalendarDateDisplay, getLocalTodayYMD } from '@/lib/dateUtils'
import { conflictText, conflictsFor, pendingToConfirm, type Assignment } from '@/lib/scaleConflicts'
import { areaLabel } from '@/pages/event-center/shared'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { UNDO_MS, undoAction } from '@/components/UndoAction'
import { cn } from '@/lib/utils'

export default function MyScales() {
  const { currentMember, currentChurch } = useAuth()
  const { toast } = useToast()

  const [scales, setScales] = useState<EventMember[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState<
    'TODAS' | 'PENDENTES' | 'CONFIRMADAS' | 'RECUSADAS'
  >('TODAS')

  // Modal recusa
  const [declineModalOpen, setDeclineModalOpen] = useState(false)
  const [selectedScale, setSelectedScale] = useState<EventMember | null>(null)
  const [declineReason, setDeclineReason] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)

  const fetchMyScales = async () => {
    if (!currentMember || !currentChurch) return
    setIsLoading(true)
    try {
      const records = await pb.collection('event_members').getFullList<EventMember>({
        filter: `church_id = "${currentChurch.id}" && member_id = "${currentMember.id}"`,
        expand: 'event_id,role_id',
        sort: '-created',
      })
      setScales(records)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao buscar escalas',
        description: 'Não foi possível carregar suas escalas.',
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchMyScales()
  }, [currentMember, currentChurch])

  const handleConfirm = async (scaleId: string) => {
    try {
      setIsUpdating(true)
      await pb.collection('event_members').update(scaleId, {
        status: 'CONFIRMADO',
        response_at: new Date().toISOString(),
      })
      toast({
        title: 'Escala confirmada!',
        description: 'Sua presença no louvor foi confirmada.',
      })
      fetchMyScales()
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro',
        description: 'Não foi possível atualizar a escala.',
        variant: 'destructive',
      })
    } finally {
      setIsUpdating(false)
    }
  }

  // Conflitos entre as minhas escalas e o "Confirmar tudo"
  const mine = useMemo<Assignment[]>(
    () => scales.map((s) => ({ ...s, event: s.expand?.event_id })),
    [scales],
  )
  const bulk = useMemo(() => pendingToConfirm(mine, getLocalTodayYMD()), [mine])
  const [bulkOpen, setBulkOpen] = useState(false)

  const confirmAll = async () => {
    const ids = bulk.ok.map((a) => a.id)
    const done: string[] = []
    const now = new Date().toISOString()
    try {
      for (const id of ids) {
        await pb.collection('event_members').update(id, { status: 'CONFIRMADO', response_at: now })
        done.push(id)
      }
    } catch (err) {
      console.error(err)
      toast({
        title: `Confirmei ${done.length} de ${ids.length}`,
        description: 'Uma das escalas não pôde ser confirmada. Tente de novo.',
        variant: 'destructive',
      })
      await fetchMyScales()
      return
    }
    toast({
      title: done.length === 1 ? '1 escala confirmada' : `${done.length} escalas confirmadas`,
      description: bulk.withConflict.length
        ? 'As que batem horário com outra ficaram para você ver uma por uma.'
        : 'A liderança já vê a sua confirmação.',
      duration: UNDO_MS,
      action: undoAction(async () => {
        for (const id of done) {
          await pb.collection('event_members').update(id, { status: 'PENDENTE', response_at: null })
        }
        toast({ title: 'Confirmações desfeitas' })
        await fetchMyScales()
      }),
    })
    await fetchMyScales()
  }

  const handleOpenDecline = (scale: EventMember) => {
    setSelectedScale(scale)
    setDeclineReason('')
    setDeclineModalOpen(true)
  }

  const handleDeclineConfirm = async () => {
    if (!selectedScale) return
    try {
      setIsUpdating(true)
      await pb.collection('event_members').update(selectedScale.id, {
        status: 'RECUSADO',
        response_at: new Date().toISOString(),
        decline_reason: declineReason || 'Sem motivo informado',
      })
      toast({
        title: 'Escala recusada',
        description: 'A liderança foi notificada com sua justificativa.',
      })
      setDeclineModalOpen(false)
      fetchMyScales()
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro',
        description: 'Não foi possível salvar a recusa.',
        variant: 'destructive',
      })
    } finally {
      setIsUpdating(false)
    }
  }

  const filteredScales = scales.filter((scale) => {
    if (activeFilter === 'PENDENTES') return scale.status === 'PENDENTE'
    if (activeFilter === 'CONFIRMADAS') return scale.status === 'CONFIRMADO'
    if (activeFilter === 'RECUSADAS') return scale.status === 'RECUSADO'
    return true
  })

  const formatDateDisplay = (dateStr: string) => {
    return formatCalendarDateDisplay(dateStr, 'short')
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Minhas Escalas
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Acompanhe suas convocações, confirme sua participação e consulte os repertórios.
        </p>
      </div>

      {bulk.ok.length > 1 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-teal-200 bg-teal-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-slate-900">
              {bulk.ok.length} escalas esperando a sua resposta
            </p>
            <p className="text-xs text-slate-600">
              Pode confirmar todas de uma vez.
              {bulk.withConflict.length > 0 &&
                ` ${bulk.withConflict.length === 1 ? '1 bate' : `${bulk.withConflict.length} batem`} horário com outra e fica${bulk.withConflict.length === 1 ? '' : 'm'} de fora.`}
            </p>
          </div>
          <Button
            onClick={() => setBulkOpen(true)}
            disabled={isUpdating}
            className="h-10 shrink-0 gap-1.5 rounded-xl bg-teal-700 font-semibold text-white hover:bg-teal-800"
          >
            <CheckCheck className="h-4 w-4" />
            Confirmar todas ({bulk.ok.length})
          </Button>
        </div>
      )}

      {/* Tabs Filter */}
      <Tabs
        value={activeFilter}
        onValueChange={(v) =>
          setActiveFilter(v as 'TODAS' | 'PENDENTES' | 'CONFIRMADAS' | 'RECUSADAS')
        }
      >
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:h-11 sm:grid-cols-4">
          <TabsTrigger value="TODAS" className="rounded-lg px-2 py-2 text-xs font-bold sm:py-1.5">
            Todas ({scales.length})
          </TabsTrigger>
          <TabsTrigger
            value="PENDENTES"
            className="rounded-lg px-2 py-2 text-xs font-bold sm:py-1.5"
          >
            Pendentes ({scales.filter((s) => s.status === 'PENDENTE').length})
          </TabsTrigger>
          <TabsTrigger
            value="CONFIRMADAS"
            className="rounded-lg px-2 py-2 text-xs font-bold sm:py-1.5"
          >
            Confirmadas ({scales.filter((s) => s.status === 'CONFIRMADO').length})
          </TabsTrigger>
          <TabsTrigger
            value="RECUSADAS"
            className="rounded-lg px-2 py-2 text-xs font-bold sm:py-1.5"
          >
            Recusadas ({scales.filter((s) => s.status === 'RECUSADO').length})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Scales List */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : filteredScales.length === 0 ? (
        <div className="bg-white rounded-2xl border-dashed border-2 border-slate-200 p-12 text-center">
          <CalendarCheck2 className="mx-auto h-12 w-12 text-slate-500 mb-3" />
          <h3 className="text-base font-bold text-slate-800">
            Nenhuma escala encontrada nesta categoria
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Assim que a liderança escalar você para um culto ou ensaio, os convites aparecerão aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredScales.map((scale) => {
            const ev = scale.expand?.event_id
            const role = scale.expand?.role_id
            const clashes =
              ev && scale.status !== 'RECUSADO'
                ? conflictsFor(scale.member_id, ev, mine, {
                    selfId: scale.id,
                    teamArea: scale.team_area,
                  })
                : []

            return (
              <div
                key={scale.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs hover:border-teal-200 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {ev?.title || 'Culto de Louvor'}
                    </h3>
                    {role && (
                      <Badge
                        style={{
                          backgroundColor: role.color ? `${role.color}15` : undefined,
                          borderColor: role.color ? `${role.color}40` : undefined,
                          color: role.color || undefined,
                        }}
                        className="text-xs font-semibold"
                      >
                        {role.name}
                      </Badge>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 flex flex-wrap items-center gap-3">
                    {ev?.date && (
                      <span className="flex items-center gap-1 font-semibold text-slate-700">
                        <Calendar className="h-3.5 w-3.5 text-teal-700" />
                        {formatDateDisplay(ev.date)}
                      </span>
                    )}
                    {ev?.start_time && (
                      <span className="flex items-center gap-1 text-slate-600">
                        <Clock className="h-3.5 w-3.5 text-slate-500" />
                        {ev.start_time}
                        {ev.end_time ? ` às ${ev.end_time}` : ''}
                      </span>
                    )}
                  </p>

                  {scale.notes && (
                    <p className="text-xs text-slate-500 italic mt-1">Obs: {scale.notes}</p>
                  )}

                  {clashes.map((c) => (
                    <p
                      key={c.assignment.id}
                      className={cn(
                        'mt-1 flex items-center gap-1 text-xs font-medium',
                        c.kind === 'mesmo_horario' ? 'text-danger' : 'text-warning-soft-foreground',
                      )}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {conflictText(c, areaLabel)}
                    </p>
                  ))}

                  {scale.status === 'RECUSADO' && scale.decline_reason && (
                    <p className="text-xs text-red-600 italic mt-1">
                      Justificativa: "{scale.decline_reason}"
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-end sm:self-center shrink-0">
                  {scale.status === 'PENDENTE' ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => handleConfirm(scale.id)}
                        disabled={isUpdating}
                        className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs gap-1.5 h-9 px-3"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Confirmar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenDecline(scale)}
                        disabled={isUpdating}
                        className="rounded-xl border-red-200 text-red-600 hover:bg-red-50 font-semibold text-xs gap-1.5 h-9 px-3"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Recusar
                      </Button>
                    </>
                  ) : scale.status === 'CONFIRMADO' ? (
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-xs px-2.5 py-1">
                      Confirmado
                    </Badge>
                  ) : (
                    <Badge className="bg-red-100 text-red-800 border-red-200 text-xs px-2.5 py-1">
                      Recusado
                    </Badge>
                  )}

                  {ev && (
                    <Link to={`/events/${ev.id}/escala`}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-xl border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 gap-1 h-9"
                      >
                        <span>Repertório</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title={`Confirmar ${bulk.ok.length} escalas?`}
        description="Você avisa a liderança que vai a todos estes cultos. Dá para desfazer logo depois."
        confirmLabel="Confirmar todas"
        onConfirm={confirmAll}
      >
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-3 text-sm">
          {bulk.ok.map((a) => (
            <li key={a.id} className="flex justify-between gap-3">
              <span className="truncate font-medium text-slate-800">{a.event?.title}</span>
              <span className="shrink-0 text-slate-500">
                {formatDateDisplay(a.event?.date || '')}
                {a.event?.start_time ? ` · ${a.event.start_time}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      {/* MODAL: Justificativa de Recusa */}
      <Dialog open={declineModalOpen} onOpenChange={setDeclineModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">Recusar Escala</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Informe a justificativa da ausência para que o líder do ministério possa buscar um
              substituto.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label htmlFor="my-reason" className="text-xs font-semibold text-slate-700">
              Motivo do Não Comparecimento
            </Label>
            <Textarea
              id="my-reason"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Ex: Viagem, compromisso pessoal, motivo de saúde..."
              className="rounded-xl border-slate-200 min-h-[90px]"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeclineModalOpen(false)}
              className="rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleDeclineConfirm}
              disabled={isUpdating}
              className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              Confirmar Recusa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
