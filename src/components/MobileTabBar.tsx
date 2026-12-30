/* Barra de abas embaixo, só no celular e tablet (revisão de design 30/12/2026).
   Cada aba só aparece para quem tem acesso à tela; "Mais" abre o menu completo. */
import { NavLink } from 'react-router-dom'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface TabItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

export function MobileTabBar({ tabs, onMore }: { tabs: TabItem[]; onMore: () => void }) {
  const item =
    'flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700'
  return (
    <nav
      aria-label="Atalhos"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur supports-[backdrop-filter]:bg-white/90 lg:hidden print:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch gap-1 px-2 py-1.5">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(item, isActive ? 'text-teal-800' : 'text-slate-600 hover:text-slate-900')
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex h-7 w-12 items-center justify-center rounded-full',
                    isActive && 'bg-teal-50',
                  )}
                >
                  <t.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="truncate">{t.label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={onMore} className={cn(item, 'text-slate-600 hover:text-slate-900')}>
          <span className="flex h-7 w-12 items-center justify-center rounded-full">
            <Ellipsis className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>Mais</span>
        </button>
      </div>
    </nav>
  )
}

/** Espaço no fim da página para o conteúdo não ficar atrás da barra. */
export function MobileTabBarSpacer() {
  return <div aria-hidden="true" className="h-[calc(4.5rem+env(safe-area-inset-bottom))] lg:hidden print:hidden" />
}
