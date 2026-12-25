import React from 'react'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/skeleton'
import type { EventsHomeData } from './useEventsHome'
import { MiniDate, Panel } from './parts'
import { BlockStack } from './FinanceSection'

export default function EventsSection({
  data,
  blocks,
}: {
  data: EventsHomeData
  blocks: string[]
}) {
  const parts: Record<string, React.ReactNode> = {
    'eventos.open': data.canView ? (
      <Panel
        title="Próximos eventos da igreja"
        link={{ to: '/membros/eventos', label: 'Ver eventos' }}
      >
        {data.loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : data.upcoming.length === 0 ? (
          <p className="px-5 py-6 text-center text-sm text-slate-500">
            Nenhum evento marcado.
            {data.canNew && (
              <>
                {' '}
                <Link
                  to="/membros/eventos/novo"
                  className="font-semibold text-teal-700 hover:underline"
                >
                  Criar evento
                </Link>
              </>
            )}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.upcoming.slice(0, 5).map(({ event, summary }) => {
              const cap = event.capacity || 0
              return (
                <li key={event.id}>
                  <Link
                    to={`/membros/eventos/${event.id}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-5"
                  >
                    <MiniDate date={event.starts_on} tone="text-violet-700" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {event.title}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {event.registration_open ? 'Inscrições abertas' : 'Inscrições fechadas'}
                        {event.location ? ` · ${event.location}` : ''}
                      </div>
                      {data.canRegs && cap > 0 && (
                        <div className="mt-1.5 h-1.5 max-w-xs overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-violet-500"
                            style={{ width: `${Math.min(100, (summary.total / cap) * 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                    {data.canRegs && (
                      <div className="shrink-0 text-right text-xs text-slate-500">
                        <div className="text-sm font-bold text-slate-900">
                          {summary.total}
                          {cap ? ` / ${cap}` : ''}
                        </div>
                        {summary.pending > 0 ? `${summary.pending} sem pagar` : 'inscritos'}
                      </div>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
    ) : null,
  }
  return <BlockStack parts={parts} blocks={blocks} />
}
