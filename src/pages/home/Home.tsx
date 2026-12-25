import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarHeart,
  Contact,
  Landmark,
  LayoutGrid,
  Music2,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { cn } from '@/lib/utils'
import { formatCents } from '@/lib/money'
import { formatCalendarDateDisplay, getLocalTodayYMD } from '@/lib/dateUtils'
import {
  AREA_LABELS,
  homeAreas,
  initialTab,
  loadPrefs,
  louvorTodos,
  savePrefs,
  sortTodos,
  visibleBlocks,
  type HomeArea,
  type HomePrefs,
  type HomeTab,
} from '@/lib/home'
import { Button } from '@/components/ui/button'
import LouvorSection, { useLouvorHome } from './LouvorSection'
import FinanceSection from './FinanceSection'
import MembershipSection from './MembershipSection'
import EventsSection from './EventsSection'
import CustomizeSheet from './CustomizeSheet'
import { useFinanceHome } from './useFinanceHome'
import { useMembershipHome } from './useMembershipHome'
import { useEventsHome } from './useEventsHome'
import { AreaCard, TodoList } from './parts'

const AREA_ICONS: Record<HomeArea, LucideIcon> = {
  louvor: Music2,
  membresia: Contact,
  eventos: CalendarHeart,
  financeiro: Landmark,
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 12) return 'Bom dia'
  if (h < 18) return 'Boa tarde'
  return 'Boa noite'
}

/**
 * Início por área de acesso: "o que eu preciso fazer hoje" das áreas que o perfil libera.
 * Quem tem mais de uma área vê abas (Tudo + uma por área); quem tem uma vai direto nela.
 */
export default function Home() {
  const { user, currentChurch, canAny, can, canManageContent, accessProfiles, isMaster } = useAuth()
  const areas = useMemo(() => homeAreas(canAny), [canAny])
  const has = (a: HomeArea) => areas.includes(a)
  const hasLouvor = areas.includes('louvor')

  const [prefs, setPrefs] = useState<HomePrefs>(() => loadPrefs(user?.id))
  const [tab, setTab] = useState<HomeTab>(() => initialTab(areas, loadPrefs(user?.id)))
  const [customizing, setCustomizing] = useState(false)

  // Perfil carregou depois da tela (ou mudou de igreja): a aba precisa existir
  const areaKey = areas.join(',')
  useEffect(() => {
    const list = areaKey ? (areaKey.split(',') as HomeArea[]) : []
    const p = loadPrefs(user?.id)
    setPrefs(p)
    setTab((cur) => (cur !== 'tudo' && list.includes(cur) ? cur : initialTab(list, p)))
  }, [user?.id, areaKey])

  const changePrefs = (next: HomePrefs) => {
    setPrefs(next)
    savePrefs(user?.id, next)
  }

  const louvor = useLouvorHome(has('louvor'))
  const finance = useFinanceHome(has('financeiro'))
  const membership = useMembershipHome(has('membresia'))
  const events = useEventsHome(has('eventos'))

  const today = getLocalTodayYMD()
  const louvorTodoList = useMemo(
    () =>
      hasLouvor
        ? louvorTodos({
            today,
            myPending: louvor.myUpcomingScales
              .filter((s) => s.status === 'PENDENTE')
              .map((s) => ({
                id: s.id,
                title: s.expand?.event_id?.title || 'Culto',
                date: s.expand?.event_id?.date || today,
                role: s.expand?.role_id?.name,
              })),
            upcoming: canManageContent
              ? louvor.upcomingEvents.map((e) => ({
                  id: e.event.id,
                  title: e.event.title,
                  date: e.event.date,
                  totalMembers: e.totalMembers,
                  declined: e.declined,
                  songs: e.songsCount,
                }))
              : null,
          })
        : [],
    [louvor.myUpcomingScales, louvor.upcomingEvents, canManageContent, today, hasLouvor],
  )

  const byArea = {
    louvor: { todos: louvorTodoList, loading: louvor.isLoading },
    membresia: { todos: membership.todos, loading: membership.loading },
    eventos: { todos: events.todos, loading: events.loading },
    financeiro: { todos: finance.todos, loading: finance.loading },
  }
  const inTab = tab === 'tudo' ? areas : areas.filter((a) => a === tab)
  const todos = sortTodos(inTab.flatMap((a) => byArea[a].todos))
  const todosLoading = inTab.some((a) => byArea[a].loading) && todos.length === 0
  const countOf = (a: HomeArea) => byArea[a].todos.length

  const profileLabel = isMaster
    ? 'Master · todas as áreas'
    : accessProfiles.map((p) => p.name).join(' · ') || ''
  const firstName = user?.name?.split(' ')[0] || ''
  const dateLabel = formatCalendarDateDisplay(today, 'full')

  const next = louvor.upcomingEvents[0]

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
            <span>
              {dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
              {currentChurch?.name ? ` · ${currentChurch.name}` : ''}
            </span>
            {profileLabel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                {profileLabel}
              </span>
            )}
          </p>
        </div>
        {areas.length > 0 && (
          <Button
            variant="ghost"
            onClick={() => setCustomizing(true)}
            className="h-9 gap-2 self-start font-semibold text-slate-600 sm:ml-auto sm:self-auto"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Personalizar
          </Button>
        )}
      </div>

      {areas.length > 1 && (
        <div
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          role="tablist"
          aria-label="Áreas"
        >
          {(['tudo', ...areas] as HomeTab[]).map((t) => {
            const Icon = t === 'tudo' ? LayoutGrid : AREA_ICONS[t]
            const n = t === 'tudo' ? areas.reduce((s, a) => s + countOf(a), 0) : countOf(t)
            const on = tab === t
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t)}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors',
                  on
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                )}
              >
                <Icon className="h-4 w-4" />
                {t === 'tudo' ? 'Tudo' : AREA_LABELS[t]}
                {n > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[11px] leading-[18px] text-white',
                      on ? 'bg-red-400' : 'bg-red-500',
                    )}
                  >
                    {n}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {areas.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-xs">
          Seu acesso ainda não inclui nenhuma área com painel. Use o menu para abrir as telas
          liberadas para você
          {can('admin.pessoas.ver') ? (
            <>
              {' '}
              ou veja os{' '}
              <Link to="/usuarios" className="font-semibold text-teal-700 hover:underline">
                usuários
              </Link>
            </>
          ) : null}
          .
        </div>
      ) : (
        <TodoList
          todos={todos}
          loading={todosLoading}
          showArea={tab === 'tudo' && areas.length > 1}
          title={tab === 'tudo' && areas.length > 1 ? 'Para resolver hoje' : 'Para resolver'}
        />
      )}

      {tab === 'tudo' && areas.length > 1 && (
        <div
          className={cn(
            'grid grid-cols-1 gap-4 sm:grid-cols-2',
            areas.length >= 4 ? 'xl:grid-cols-4' : areas.length === 3 ? 'xl:grid-cols-3' : '',
          )}
        >
          {has('louvor') && (
            <AreaCard
              icon={Music2}
              tone="text-teal-700"
              title="Louvor"
              loading={louvor.isLoading}
              onOpen={() => setTab('louvor')}
              caption={
                next
                  ? `Próximo culto · ${next.event.date.slice(8, 10)}/${next.event.date.slice(5, 7)}`
                  : 'Próximo culto'
              }
              value={next ? `${next.readiness}% pronto` : 'Nada agendado'}
              progress={next ? next.readiness : undefined}
              lines={
                next
                  ? [
                      {
                        label: 'Confirmados',
                        value: `${next.confirmedMembers} de ${next.totalMembers}`,
                      },
                      {
                        label: 'Repertório',
                        value: `${next.songsCount} ${next.songsCount === 1 ? 'música' : 'músicas'}`,
                      },
                    ]
                  : []
              }
            />
          )}
          {has('membresia') && (
            <AreaCard
              icon={Contact}
              tone="text-sky-700"
              title="Membresia"
              loading={membership.loading}
              onOpen={() => setTab('membresia')}
              caption="Membros"
              value={membership.hasPeople ? membership.members : '—'}
              lines={[
                { label: 'Visitantes no mês', value: membership.visitorsMonth },
                ...(membership.canFollow
                  ? [
                      {
                        label: 'Parados no acompanhamento',
                        value: membership.stale,
                        tone: membership.stale ? 'text-amber-700' : '',
                      },
                    ]
                  : []),
                ...(membership.canSignups
                  ? [
                      {
                        label: 'Cadastros do QR',
                        value: membership.pendingSignups,
                        tone: membership.pendingSignups ? 'text-red-600' : '',
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {has('eventos') && (
            <AreaCard
              icon={CalendarHeart}
              tone="text-violet-700"
              title="Eventos"
              loading={events.loading}
              onOpen={() => setTab('eventos')}
              caption={events.upcoming[0]?.event.title || 'Próximo evento'}
              value={
                events.upcoming[0]
                  ? events.canRegs
                    ? `${events.upcoming[0].summary.total}${events.upcoming[0].event.capacity ? ` / ${events.upcoming[0].event.capacity}` : ''} inscritos`
                    : events.upcoming[0].event.starts_on.slice(8, 10) +
                      '/' +
                      events.upcoming[0].event.starts_on.slice(5, 7)
                  : 'Nada marcado'
              }
              lines={[
                { label: 'Eventos por vir', value: events.upcoming.length },
                ...(events.canRegs && events.upcoming[0]
                  ? [{ label: 'Sem pagar', value: events.upcoming[0].summary.pending }]
                  : []),
              ]}
            />
          )}
          {has('financeiro') && (
            <AreaCard
              icon={Landmark}
              tone="text-emerald-700"
              title="Financeiro"
              loading={finance.loading}
              onOpen={() => setTab('financeiro')}
              caption={finance.canPanel ? 'Saldo conciliado' : 'Contas a pagar'}
              value={
                finance.canPanel
                  ? formatCents(finance.total)
                  : `${finance.payBills.length} em aberto`
              }
              lines={[
                ...(finance.canPanel
                  ? [
                      {
                        label: 'Resultado do mês',
                        value: formatCents(finance.monthTotals.result),
                        tone:
                          finance.monthTotals.result >= 0 ? 'text-emerald-700' : 'text-rose-700',
                      },
                    ]
                  : []),
                { label: 'Para conciliar', value: finance.pendingTotal },
              ]}
            />
          )}
        </div>
      )}

      {tab !== 'tudo' && has(tab) && (
        <>
          {tab === 'louvor' && (
            <LouvorSection data={louvor} blocks={visibleBlocks('louvor', prefs)} />
          )}
          {tab === 'financeiro' && (
            <FinanceSection data={finance} blocks={visibleBlocks('financeiro', prefs)} />
          )}
          {tab === 'membresia' && (
            <MembershipSection data={membership} blocks={visibleBlocks('membresia', prefs)} />
          )}
          {tab === 'eventos' && (
            <EventsSection data={events} blocks={visibleBlocks('eventos', prefs)} />
          )}
        </>
      )}

      <CustomizeSheet
        open={customizing}
        onOpenChange={setCustomizing}
        areas={areas}
        prefs={prefs}
        onChange={changePrefs}
      />
    </div>
  )
}
