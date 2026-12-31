/* Fichas repetidas (revisão de design, etapa 6): pares de fichas que parecem a mesma pessoa,
   para revisar e juntar. Juntar é no servidor, numa transação, e pede a senha. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, CopyCheck, Loader2, Merge, UserRound } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useReauth, withReauth } from '@/components/ReauthDialog'
import { useToast } from '@/hooks/use-toast'
import {
  REASON_LABEL,
  findDuplicatePairs,
  suggestKeep,
  type DupPair,
  type PersonLike,
} from '@/lib/duplicates'
import { maskCpf } from '@/lib/privacy'
import { PERSON_STATUS_LABELS } from '@/lib/membership'
import { formatCalendarDateDisplay } from '@/lib/dateUtils'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { cn } from '@/lib/utils'
import type { PersonStatus } from '@/types'

const IGNORED_KEY = 'louvorflow.fichas-repetidas.ignoradas'
const pairKey = (p: DupPair) => `${p.a.id}|${p.b.id}`

function readIgnored(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(IGNORED_KEY) || '[]'))
  } catch {
    return new Set()
  }
}

function PersonCard({
  person,
  chosen,
  onChoose,
  name,
}: {
  person: PersonLike
  chosen: boolean
  onChoose: () => void
  name: string
}) {
  const rows: [string, string][] = [
    ['Situação', PERSON_STATUS_LABELS[person.status as PersonStatus] || '—'],
    ['CPF', maskCpf(person.document) || '—'],
    ['Celular', person.phone || '—'],
    ['E-mail', person.email || '—'],
    [
      'Nascimento',
      person.birth_date ? formatCalendarDateDisplay(person.birth_date, 'numeric') : '—',
    ],
    ['Cadastrada em', person.created ? formatCalendarDateDisplay(person.created, 'numeric') : '—'],
  ]
  return (
    <label
      className={cn(
        'relative flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors',
        chosen
          ? 'border-teal-500 bg-teal-50/50 ring-1 ring-teal-500'
          : 'border-slate-200 hover:border-slate-300',
      )}
    >
      <input type="radio" name={name} checked={chosen} onChange={onChoose} className="sr-only" />
      <span className="flex items-start justify-between gap-2">
        <Link
          to={`/membros/${person.id}`}
          target="_blank"
          className="font-bold text-slate-900 hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {person.name}
        </Link>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold',
            chosen ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600',
          )}
        >
          {chosen ? <Check className="h-3 w-3" aria-hidden /> : null}
          {chosen ? 'Fica' : 'Sai'}
        </span>
      </span>
      {person.user_id && (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800">
          <UserRound className="h-3.5 w-3.5" aria-hidden />
          Tem conta de acesso
        </span>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="truncate font-medium text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
    </label>
  )
}

export default function DuplicatePeople() {
  const { currentChurch, can, currentMember } = useAuth()
  const { toast } = useToast()
  const { ensure, dialog: reauthDialog } = useReauth()
  const [people, setPeople] = useState<PersonLike[]>([])
  const [loading, setLoading] = useState(true)
  const [ignored, setIgnored] = useState<Set<string>>(readIgnored)
  const [keepOf, setKeepOf] = useState<Record<string, string>>({})
  const [toMerge, setToMerge] = useState<DupPair | null>(null)
  const [busy, setBusy] = useState(false)
  const [showMaybe, setShowMaybe] = useState(false)

  const canMerge =
    currentMember?.role === 'MASTER' ||
    (can('membresia.pessoas.alterar') && can('membresia.pessoas.excluir'))

  const load = useCallback(async () => {
    if (!currentChurch) return
    setLoading(true)
    try {
      const rows = await pb.collection('people').getFullList<PersonLike>({
        filter: pb.filter('church_id = {:c}', { c: currentChurch.id }),
        fields: 'id,name,document,email,phone,birth_date,status,user_id,created',
        sort: 'name',
      })
      setPeople(rows)
    } catch (err) {
      toast({
        title: 'Não deu para carregar as fichas',
        description: getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [currentChurch, toast])

  useEffect(() => {
    load()
  }, [load])

  const pairs = useMemo(
    () => findDuplicatePairs(people).filter((p) => !ignored.has(pairKey(p))),
    [people, ignored],
  )
  const strong = pairs.filter((p) => p.strong)
  const maybe = pairs.filter((p) => !p.strong)
  const shown = showMaybe ? pairs : strong

  const keepFor = (p: DupPair) => keepOf[pairKey(p)] || suggestKeep(p.a, p.b).id

  const ignore = (p: DupPair) => {
    const next = new Set(ignored)
    next.add(pairKey(p))
    setIgnored(next)
    localStorage.setItem(IGNORED_KEY, JSON.stringify([...next]))
    toast({
      title: 'Par marcado como pessoas diferentes',
      description: 'Ele não aparece mais aqui neste aparelho.',
    })
  }

  const merge = async () => {
    if (!toMerge || !currentChurch) return
    const keepId = keepFor(toMerge)
    const drop = toMerge.a.id === keepId ? toMerge.a : toMerge.b
    const keep = toMerge.a.id === keepId ? toMerge.a : toMerge.b
    setBusy(true)
    try {
      const ok = await withReauth(ensure, 'juntar_fichas', () =>
        pb.send('/backend/v1/people/merge', {
          method: 'POST',
          body: { church_id: currentChurch.id, keep_id: keep.id, drop_id: drop.id },
        }),
      )
      if (!ok) return
      toast({
        title: 'Fichas juntadas',
        description: `Tudo de "${drop.name}" agora está na ficha de ${keep.name}.`,
      })
      setToMerge(null)
      await load()
    } catch (err) {
      toast({
        title: 'Não deu para juntar',
        description: getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  const mergeKeep = toMerge ? (toMerge.a.id === keepFor(toMerge) ? toMerge.a : toMerge.b) : null
  const mergeDrop = toMerge ? (toMerge.a.id === keepFor(toMerge) ? toMerge.b : toMerge.a) : null

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      <Link
        to="/membros"
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" />
        Membros
      </Link>
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Fichas repetidas
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Fichas que parecem a mesma pessoa. Escolha a que fica e junte: grupos, família, inscrições
          e contribuições passam para ela, e a outra é apagada.
        </p>
      </div>

      {loading ? (
        [1, 2].map((i) => <Skeleton key={i} className="h-48 w-full rounded-2xl" />)
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-10 text-center">
          <CopyCheck className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden />
          <p className="font-bold text-slate-800">Nenhuma ficha repetida</p>
          <p className="mt-1 text-xs text-slate-500">
            {maybe.length > 0
              ? `Há ${maybe.length} ${maybe.length === 1 ? 'par' : 'pares'} só com o nome igual.`
              : 'Conferi CPF, e-mail, celular e nome com nascimento.'}
          </p>
          {maybe.length > 0 && (
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setShowMaybe(true)}>
              Ver os de nome igual
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm font-semibold text-slate-700">
            {strong.length} {strong.length === 1 ? 'par certo' : 'pares certos'}
            {maybe.length > 0 && (
              <>
                {' · '}
                <button
                  type="button"
                  className="font-semibold text-teal-700 underline"
                  onClick={() => setShowMaybe((v) => !v)}
                >
                  {showMaybe ? 'esconder' : 'mostrar'} {maybe.length} só com o nome igual
                </button>
              </>
            )}
          </p>
          {shown.map((p) => {
            const key = pairKey(p)
            const keepId = keepFor(p)
            return (
              <section
                key={key}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
              >
                <p className="mb-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                  {p.reasons.map((r) => (
                    <span
                      key={r}
                      className={cn(
                        'rounded-full px-2 py-0.5',
                        r === 'nome'
                          ? 'bg-slate-100 text-slate-600'
                          : 'bg-warning-soft text-warning-soft-foreground',
                      )}
                    >
                      {REASON_LABEL[r]}
                    </span>
                  ))}
                </p>
                <fieldset className="grid gap-3 sm:grid-cols-2">
                  <legend className="sr-only">Qual ficha fica</legend>
                  {[p.a, p.b].map((x) => (
                    <PersonCard
                      key={x.id}
                      person={x}
                      name={key}
                      chosen={x.id === keepId}
                      onChoose={() => setKeepOf((prev) => ({ ...prev, [key]: x.id }))}
                    />
                  ))}
                </fieldset>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => ignore(p)}>
                    São pessoas diferentes
                  </Button>
                  {canMerge && (
                    <Button size="sm" className="gap-1.5" onClick={() => setToMerge(p)}>
                      <Merge className="h-4 w-4" aria-hidden />
                      Juntar fichas
                    </Button>
                  )}
                </div>
              </section>
            )
          })}
          {!canMerge && (
            <p className="text-xs text-slate-500">
              Para juntar, o seu perfil precisa poder alterar e excluir fichas. Peça ao MASTER.
            </p>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(toMerge)}
        onOpenChange={(open) => !open && !busy && setToMerge(null)}
        title="Juntar as duas fichas?"
        description={
          mergeKeep && mergeDrop ? (
            <>
              Fica a ficha de <b>{mergeKeep.name}</b>. Tudo da ficha de <b>{mergeDrop.name}</b>{' '}
              passa para ela, e o que estiver vazio é completado. Depois a ficha repetida é apagada.
              <b> Não dá para desfazer.</b>
            </>
          ) : (
            ''
          )
        }
        confirmLabel={busy ? 'Juntando…' : 'Juntar fichas'}
        destructive
        onConfirm={merge}
      >
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Valores do Financeiro não mudam: só o nome de quem contribuiu.
        </p>
      </ConfirmDialog>
      {reauthDialog}
    </div>
  )
}
