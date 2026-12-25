import React from 'react'
import { Link } from 'react-router-dom'
import { Cake, FileSignature, Heart, QrCode, UserPlus, Users } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { PersonAvatar, usePhotoToken } from '@/pages/membership/shared'
import { PERSON_STATUS_LABELS } from '@/lib/membership'
import type { MembershipHomeData } from './useMembershipHome'
import { Kpi, KpiRow, Panel, QuickLinks } from './parts'
import { BlockStack } from './FinanceSection'

export default function MembershipSection({
  data,
  blocks,
}: {
  data: MembershipHomeData
  blocks: string[]
}) {
  const photoToken = usePhotoToken(data.hasPeople)
  const maxFunnel = Math.max(1, ...data.funnel.map((f) => f.count))

  const loadingList = (
    <div className="space-y-3 p-5">
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-10 w-full rounded-lg" />
    </div>
  )

  const parts: Record<string, React.ReactNode> = {
    'membresia.kpis':
      data.hasPeople || data.loading ? (
        <KpiRow>
          <Kpi
            label="Membros"
            value={data.members}
            loading={data.loading}
            to={data.canPeople ? '/membros' : undefined}
          />
          <Kpi label="Congregados" value={data.congregados} loading={data.loading} />
          <Kpi
            label="Visitantes no mês"
            value={data.visitorsMonth}
            hint={data.stale ? `${data.stale} parados no acompanhamento` : undefined}
            loading={data.loading}
            to={data.canFollow ? '/membros/acompanhamento' : undefined}
          />
          <Kpi
            label="Fichas completas"
            value={
              data.activeCount
                ? `${Math.round(((data.activeCount - data.incompleteCount) / data.activeCount) * 100)}%`
                : '—'
            }
            hint={
              data.incompleteCount
                ? `${data.incompleteCount} faltando dados`
                : 'nenhuma faltando dados'
            }
            loading={data.loading}
            to={data.canPanel ? '/membros/painel' : undefined}
          />
        </KpiRow>
      ) : null,
    'membresia.funnel': data.canFollow ? (
      <Panel
        title="Caminho dos visitantes"
        link={{ to: '/membros/acompanhamento', label: 'Acompanhamento' }}
      >
        {data.loading ? (
          loadingList
        ) : (
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4 sm:p-5">
            {data.funnel.map((f) => (
              <div
                key={f.id}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <div className="text-[22px] font-bold text-slate-900">{f.count}</div>
                <div className="text-xs text-slate-500">{f.label}</div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-teal-600"
                    style={{ width: `${(f.count / maxFunnel) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    ) : null,
    'membresia.birthdays': data.canPanel ? (
      <Panel
        title="Aniversariantes da semana"
        link={{ to: '/membros/aniversarios', label: 'Ver todos' }}
      >
        {data.loading ? (
          loadingList
        ) : data.birthdays.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-slate-500">
            Nenhum aniversário nos próximos 7 dias.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.birthdays.slice(0, 6).map((c) => (
              <li
                key={`${c.person.id}-${c.kind}`}
                className="flex items-center gap-3 px-4 py-2.5 sm:px-5"
              >
                <PersonAvatar person={c.person} token={photoToken} size="sm" />
                <Link
                  to={`/membros/${c.person.id}`}
                  className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 hover:text-teal-800"
                >
                  {c.person.name}
                </Link>
                <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                  {c.kind === 'NASCIMENTO' ? (
                    <Cake className="h-3 w-3 text-pink-500" />
                  ) : (
                    <Heart className="h-3 w-3 text-rose-500" />
                  )}
                  {c.inDays === 0
                    ? 'hoje'
                    : `${String(c.day).padStart(2, '0')}/${String(c.month).padStart(2, '0')}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ) : null,
    'membresia.recent': data.canPeople ? (
      <Panel
        title="Cadastros recentes"
        sub="últimos 30 dias"
        link={{ to: '/membros', label: 'Membros' }}
      >
        {data.loading ? (
          loadingList
        ) : data.recent.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-slate-500">
            Ninguém cadastrado nos últimos 30 dias.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.recent.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <PersonAvatar person={p} token={photoToken} size="sm" />
                <Link
                  to={`/membros/${p.id}`}
                  className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 hover:text-teal-800"
                >
                  {p.name}
                </Link>
                <span className="shrink-0 text-xs text-slate-500">
                  {PERSON_STATUS_LABELS[p.status] || p.status} · {p.created.slice(8, 10)}/
                  {p.created.slice(5, 7)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ) : null,
    'membresia.quick': (
      <QuickLinks
        items={[
          {
            to: '/membros/novo',
            label: 'Nova pessoa',
            icon: UserPlus,
            tone: 'bg-teal-50 text-teal-700',
            show: data.canNewPerson,
          },
          {
            to: '/membros/cadastros',
            label: 'Cadastros pelo QR',
            icon: QrCode,
            tone: 'bg-sky-50 text-sky-700',
            show: data.canSignups,
          },
          {
            to: '/membros/acompanhamento',
            label: 'Visitantes',
            icon: Users,
            tone: 'bg-amber-50 text-amber-700',
            show: data.canFollow,
          },
          {
            to: '/membros/carteirinhas',
            label: 'Documentos e carteirinhas',
            icon: FileSignature,
            tone: 'bg-violet-50 text-violet-700',
            show: data.canDocs,
          },
        ]}
      />
    ),
  }

  return (
    <BlockStack parts={parts} blocks={blocks} pair={['membresia.funnel', 'membresia.birthdays']} />
  )
}
