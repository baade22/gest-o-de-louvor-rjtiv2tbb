import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { getLocalTodayYMD } from '@/lib/dateUtils'
import { boardColumns, effectiveStage, isStale, FOLLOWUP_STAGES } from '@/lib/followup'
import { membershipTodos } from '@/lib/home'
import {
  isActiveStatus,
  missingEssentials,
  recentlyAdded,
  upcomingCelebrations,
} from '@/lib/membership'
import { listPeople } from '@/services/people'
import { listSignups } from '@/services/signups'
import type { Person, PersonSignup } from '@/types'

export type MembershipHomeData = ReturnType<typeof useMembershipHome>

/** Dados da Membresia no Início: cadastros do QR, visitantes, fichas e aniversariantes. */
export function useMembershipHome(enabled: boolean) {
  const { currentChurch, can } = useAuth()
  const churchId = enabled ? currentChurch?.id : undefined
  const today = getLocalTodayYMD()

  const canPeople = can('membresia.pessoas.ver')
  const canPanel = can('membresia.painel.ver')
  const canFollow = can('membresia.acompanhamento.ver')
  const canSignups = can('membresia.cadastros.ver')
  const readPeople = canPeople || canPanel || canFollow

  const [loading, setLoading] = useState(true)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [signups, setSignups] = useState<PersonSignup[] | null>(null)

  useEffect(() => {
    if (!churchId) return
    let alive = true
    setLoading(true)
    Promise.all([
      readPeople ? listPeople(churchId).catch(() => null) : Promise.resolve(null),
      canSignups ? listSignups(churchId, 'PENDENTE').catch(() => null) : Promise.resolve(null),
    ])
      .then(([p, s]) => {
        if (!alive) return
        setPeople(p)
        setSignups(s)
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [churchId, readPeople, canSignups])

  const all = useMemo(() => people || [], [people])
  const active = useMemo(() => all.filter((p) => isActiveStatus(p.status)), [all])
  const members = all.filter((p) => p.status === 'MEMBRO').length
  const congregados = all.filter((p) => p.status === 'CONGREGADO').length
  const visitorsMonth = all.filter(
    (p) => p.status === 'VISITANTE' && (p.created || '').slice(0, 7) === today.slice(0, 7),
  ).length
  const incomplete = useMemo(() => active.filter((p) => missingEssentials(p).length > 0), [active])
  const birthdays = useMemo(() => upcomingCelebrations(all, today, 7), [all, today])
  const recent = useMemo(
    () =>
      recentlyAdded(all, today, 30).sort((a, b) =>
        (b.created || '').localeCompare(a.created || ''),
      ),
    [all, today],
  )
  const board = useMemo(() => boardColumns(all, today), [all, today])
  const funnel = FOLLOWUP_STAGES.map((s) => ({
    id: s.id,
    label: s.label,
    count: board[s.id].length,
  }))
  const inFollowup = FOLLOWUP_STAGES.flatMap((s) => board[s.id]).filter(
    (p) => effectiveStage(p) !== 'INTEGRADO',
  )
  const stale = inFollowup.filter((p) => isStale(p, today)).length
  const withoutOwner = inFollowup.filter((p) => !p.followup_owner).length

  const todos = useMemo(
    () =>
      membershipTodos({
        today,
        signups: signups ? signups.map((s) => ({ created: s.created })) : null,
        staleVisitors: people && canFollow ? stale : null,
        visitorsWithoutOwner: people && canFollow ? withoutOwner : null,
        incomplete: people && canPanel ? incomplete.length : null,
        birthdaysToday:
          people && canPanel
            ? birthdays
                .filter((c) => c.inDays === 0 && c.kind === 'NASCIMENTO')
                .map((c) => c.person.name.split(' ')[0])
            : null,
      }),
    [today, signups, people, canFollow, canPanel, stale, withoutOwner, incomplete, birthdays],
  )

  return {
    loading: enabled && loading,
    hasPeople: people !== null,
    canPeople,
    canPanel,
    canFollow,
    canSignups,
    canNewPerson: can('membresia.pessoas.novo'),
    canDocs: can('membresia.documentos.ver'),
    members,
    congregados,
    visitorsMonth,
    activeCount: active.length,
    incompleteCount: incomplete.length,
    pendingSignups: signups?.length ?? 0,
    birthdays,
    recent,
    funnel,
    stale,
    todos,
  }
}
