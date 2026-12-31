import React, { useEffect, useState } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { NotificationsBell } from '@/components/NotificationsBell'
import { CompleteProfileGate } from '@/components/CompleteProfileGate'
import {
  LayoutDashboard,
  Users,
  Music2,
  CalendarDays,
  CalendarRange,
  CalendarCheck2,
  Guitar,
  UserCircle,
  Settings,
  Plug,
  SlidersHorizontal,
  MonitorPlay,
  Images,
  Megaphone,
  LampCeiling,
  ListChecks,
  LogOut,
  Menu,
  X,
  ChevronsUpDown,
  ChevronsLeft,
  ChevronsRight,
  AudioLines,
  Wallet,
  ArrowLeftRight,
  FolderCog,
  HandCoins,
  CalendarClock,
  Coins,
  Landmark,
  ReceiptText,
  LockKeyhole,
  Contact,
  Cake,
  PieChart,
  Footprints,
  FileBarChart,
  Ticket,
  QrCode,
  UsersRound,
  TrendingUp,
  TrendingDown,
  Percent,
  ShieldCheck,
  Flag,
  Target,
  KeyRound,
  type LucideIcon,
  Globe,
  HandHeart,
  Gavel,
  Send,
  CreditCard,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MobileTabBar, MobileTabBarSpacer, type TabItem } from '@/components/MobileTabBar'
import { QuickSearch } from '@/components/QuickSearch'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  allowed: boolean
  end?: boolean
}

interface NavSection {
  label?: string
  items: NavItem[]
}

const ROLE_LABELS: Record<string, string> = {
  MASTER: 'Master',
  ADMIN: 'Administrador',
  LIDER: 'Líder de louvor',
  MUSICO: 'Músico',
}

function initials(name?: string) {
  if (!name) return 'U'
  const parts = name.trim().split(/\s+/)
  return (
    (parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')
  ).toUpperCase()
}

export default function Layout() {
  const {
    user,
    currentChurch,
    userChurches,
    role,
    isMaster,
    can,
    canAny,
    accessProfiles,
    switchChurch,
    logout,
    isAuthenticated,
  } = useAuth()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  // Menu do celular aberto: Esc fecha e a página de trás não rola
  useEffect(() => {
    if (!mobileDrawerOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileDrawerOpen(false)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [mobileDrawerOpen])

  if (!isAuthenticated && location.pathname === '/login') {
    return (
      <main className="min-h-screen bg-slate-50">
        <Outlet />
      </main>
    )
  }

  // O menu segue as chaves dos perfis de acesso (modulo.tela.acao): cada item aparece para
  // quem pode consultar aquela tela. As regras do servidor conferem as mesmas chaves.
  const fin = (screen: string) => can(`financeiro.${screen}.ver`)
  const mem = (screen: string) => can(`membresia.${screen}.ver`)
  // Grupos por assunto da igreja (revisão de design de 30/12/2026). Mesmas rotas e chaves.
  const sections: NavSection[] = [
    {
      items: [
        { to: '/dashboard', label: 'Início', icon: LayoutDashboard, allowed: true },
        {
          to: '/minhas-escalas',
          label: 'Minhas escalas',
          icon: CalendarCheck2,
          allowed: can('louvor.minhas_escalas.ver') || canAny('louvor') || canAny('culto'),
        },
        {
          to: '/financeiro/meus-cartoes',
          label: 'Minhas compras no cartão',
          icon: CreditCard,
          allowed: !fin('cartoes') && can('financeiro.cartoes.portador'),
        },
      ],
    },
    {
      label: 'Cultos e agenda',
      items: [
        {
          to: '/agenda',
          label: 'Agenda da igreja',
          icon: CalendarRange,
          allowed: can('louvor.cultos.ver') || can('eventos.eventos.ver'),
        },
        {
          to: '/events',
          label: 'Agenda de cultos',
          icon: CalendarDays,
          allowed: can('louvor.cultos.ver'),
        },
        {
          to: '/membros/eventos',
          label: 'Eventos com inscrição',
          icon: Ticket,
          allowed: can('eventos.eventos.ver'),
        },
        { to: '/songs', label: 'Músicas', icon: Music2, allowed: can('louvor.musicas.ver') },
      ],
    },
    {
      label: 'Equipes do culto',
      items: [
        { to: '/som', label: 'Som', icon: SlidersHorizontal, allowed: can('culto.som.ver') },
        {
          to: '/projecao',
          label: 'Projeção',
          icon: MonitorPlay,
          allowed: can('culto.projecao.ver'),
        },
        { to: '/midias', label: 'Mídias', icon: Images, allowed: can('culto.midias.ver') },
        {
          to: '/iluminacao',
          label: 'Iluminação',
          icon: LampCeiling,
          allowed: can('culto.iluminacao.ver'),
        },
        { to: '/tarefas', label: 'Tarefas', icon: ListChecks, allowed: can('louvor.tarefas.ver') },
      ],
    },
    {
      label: 'Pessoas',
      items: [
        {
          to: '/membros/painel',
          label: 'Painel de membros',
          icon: PieChart,
          allowed: mem('painel'),
        },
        { to: '/membros', label: 'Membros', icon: Contact, allowed: mem('pessoas'), end: true },
        {
          to: '/membros/acompanhamento',
          label: 'Visitantes',
          icon: Footprints,
          allowed: mem('acompanhamento'),
        },
        {
          to: '/membros/grupos',
          label: 'Grupos e ministérios',
          icon: UsersRound,
          allowed: mem('grupos'),
        },
        {
          to: '/membros/aniversarios',
          label: 'Aniversariantes',
          icon: Cake,
          allowed: mem('painel'),
        },
        {
          to: '/membros/cadastros',
          label: 'Fichas recebidas (QR)',
          icon: QrCode,
          allowed: mem('cadastros'),
        },
      ],
    },
    {
      label: 'Secretaria',
      items: [
        {
          to: '/membros/assembleias',
          label: 'Assembleias',
          icon: Gavel,
          allowed: mem('assembleias'),
        },
        {
          to: '/membros/relatorios',
          label: 'Relatórios de membros',
          icon: FileBarChart,
          allowed: mem('relatorios'),
        },
      ],
    },
    {
      label: 'Comunicação',
      items: [
        {
          to: '/avisos',
          label: 'Avisos (WhatsApp)',
          icon: Megaphone,
          allowed: can('culto.avisos.ver'),
        },
        {
          to: '/site',
          label: 'Site e app',
          icon: Globe,
          allowed: can('admin.site.ver'),
          end: true,
        },
        {
          to: '/site/pedidos',
          label: 'Pedidos de oração',
          icon: HandHeart,
          allowed: can('admin.oracao.ver'),
        },
      ],
    },
    {
      label: 'Financeiro · Dia a dia',
      items: [
        {
          to: '/financeiro',
          label: 'Painel financeiro',
          icon: Wallet,
          allowed: fin('painel'),
          end: true,
        },
        {
          to: '/financeiro/contagem',
          label: 'Contagem do culto',
          icon: HandCoins,
          allowed: fin('contagem'),
        },
        {
          to: '/financeiro/contas',
          label: 'Contas a pagar e receber',
          icon: CalendarClock,
          allowed: fin('contas_pagar'),
        },
        {
          to: '/financeiro/transferencias',
          label: 'Transferências entre contas',
          icon: ArrowLeftRight,
          allowed: fin('lancamentos'),
        },
        {
          to: '/financeiro/comprovantes',
          label: 'Comprovantes',
          icon: ReceiptText,
          allowed: fin('conciliacao'),
        },
      ],
    },
    {
      label: 'Financeiro · Banco e cartões',
      items: [
        {
          to: '/financeiro/conciliacao',
          label: 'Conciliação bancária',
          icon: Landmark,
          allowed: fin('conciliacao'),
        },
        {
          to: '/financeiro/saldos',
          label: 'Saldos e extratos',
          icon: Coins,
          allowed: fin('conciliacao'),
        },
        {
          to: '/financeiro/cartoes',
          label: 'Cartões de crédito',
          icon: CreditCard,
          allowed: fin('cartoes'),
        },
        {
          to: '/financeiro/rendimentos',
          label: 'Rendimentos bancários',
          icon: Percent,
          allowed: fin('conciliacao'),
        },
        {
          to: '/financeiro/despesas-bancarias',
          label: 'Tarifas bancárias',
          icon: TrendingDown,
          allowed: fin('conciliacao'),
        },
      ],
    },
    {
      label: 'Financeiro · Prestar contas',
      items: [
        {
          to: '/financeiro/fechamento',
          label: 'Fechamento do mês',
          icon: LockKeyhole,
          allowed: fin('fechamento'),
        },
        {
          to: '/financeiro/auditoria',
          label: 'Auditoria',
          icon: ShieldCheck,
          allowed: fin('auditoria'),
        },
        {
          to: '/financeiro/relatorios',
          label: 'Relatórios financeiros',
          icon: FileBarChart,
          allowed: fin('relatorios'),
        },
        {
          to: '/financeiro/fluxo-de-caixa',
          label: 'Fluxo de caixa',
          icon: TrendingUp,
          allowed: fin('fluxo'),
        },
        {
          to: '/financeiro/orcamento',
          label: 'Orçamento',
          icon: Target,
          allowed: fin('orcamento'),
        },
        {
          to: '/financeiro/campanhas',
          label: 'Campanhas',
          icon: Flag,
          allowed: fin('campanhas'),
        },
      ],
    },
    {
      label: 'Financeiro · Ajustes',
      items: [
        {
          to: '/financeiro/cadastros',
          label: 'Cadastros financeiros',
          icon: FolderCog,
          allowed: fin('cadastros'),
        },
        {
          to: '/financeiro/envios',
          label: 'Envios automáticos',
          icon: Send,
          allowed: isMaster,
        },
      ],
    },
    {
      label: 'Administração',
      items: [
        {
          to: '/musicians',
          label: 'Usuários e convites',
          icon: Users,
          allowed: can('admin.pessoas.ver'),
        },
        {
          to: '/perfis-acesso',
          label: 'Perfis de acesso',
          icon: KeyRound,
          allowed: can('admin.pessoas.ver'),
        },
        {
          to: '/roles',
          label: 'Funções e instrumentos',
          icon: Guitar,
          allowed: can('admin.funcoes.ver'),
        },
        {
          to: '/configuracoes/integracoes',
          label: 'Integrações',
          icon: Plug,
          allowed: can('admin.integracoes.ver'),
        },
        {
          to: '/configuracoes',
          label: 'Configurações',
          icon: Settings,
          allowed: can('admin.configuracoes.ver'),
          end: true,
        },
      ],
    },
  ]
    .map((section) => ({ ...section, items: section.items.filter((item) => item.allowed) }))
    .filter((section) => section.items.length > 0)

  // Barra de abas do celular: até 4 atalhos pelo acesso da pessoa + "Mais" (menu completo)
  const allowedItems = sections.flatMap((section) => section.items)
  const firstOf = (...paths: string[]) =>
    paths.map((path) => allowedItems.find((item) => item.to === path)).find(Boolean)
  const tabs: TabItem[] = [
    { to: '/dashboard', label: 'Início', icon: LayoutDashboard, end: true },
    ...[
      (() => {
        const t = firstOf('/agenda', '/minhas-escalas')
        return t && { to: t.to, label: 'Agenda', icon: CalendarDays }
      })(),
      (() => {
        const t = firstOf('/membros', '/membros/painel')
        return t && { to: t.to, label: 'Membros', icon: Contact }
      })(),
      (() => {
        const t = allowedItems.find((item) => item.to.startsWith('/financeiro'))
        return t && { to: t.to, label: 'Financeiro', icon: Wallet }
      })(),
    ].filter((t): t is TabItem => Boolean(t)),
  ]

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  // Abaixo do nome aparece o perfil de acesso (ou "Master")
  const roleLabel = isMaster
    ? ROLE_LABELS.MASTER
    : accessProfiles.length > 0
      ? accessProfiles[0].name + (accessProfiles.length > 1 ? ` +${accessProfiles.length - 1}` : '')
      : role
        ? ROLE_LABELS[role] || role
        : ''
  const userInitials = initials(user?.name)
  const churchInitials = initials(currentChurch?.name)

  const renderNav = (isCollapsed: boolean, onNavigate?: () => void) => (
    <nav aria-label="Menu principal" className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
      {sections.map((section, idx) => (
        <div key={section.label || idx} className="space-y-0.5">
          {section.label && !isCollapsed && (
            <p className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
              {section.label}
            </p>
          )}
          {section.label && isCollapsed && <div className="mx-3 mb-2 h-px bg-white/10" />}
          {section.items.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                title={isCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors ${
                    isActive
                      ? 'bg-white/10 text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  } ${isCollapsed ? 'justify-center' : ''}`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${
                        isActive ? 'text-teal-300' : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            )
          })}
        </div>
      ))}
    </nav>
  )

  const churchSwitcher = (isCollapsed: boolean) => {
    const trigger = (
      <button
        type="button"
        className={`flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-left text-[13px] font-semibold text-slate-100 transition-colors hover:bg-white/10 ${
          isCollapsed ? 'justify-center px-0' : ''
        }`}
        title={currentChurch?.name}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-teal-400/15 text-[10.5px] font-bold text-teal-200">
          {churchInitials}
        </span>
        {!isCollapsed && (
          <>
            <span className="flex-1 truncate">{currentChurch?.name || 'Minha igreja'}</span>
            {userChurches.length > 1 && <ChevronsUpDown className="h-4 w-4 text-slate-400" />}
          </>
        )}
      </button>
    )
    if (userChurches.length <= 1) return trigger
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-xs text-slate-500">
            Igrejas que você participa
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {userChurches.map((church) => (
            <DropdownMenuItem
              key={church.id}
              onClick={() => switchChurch(church.id)}
              className="flex cursor-pointer items-center justify-between text-sm"
            >
              <span className="truncate">{church.name}</span>
              {church.id === currentChurch?.id && (
                <span className="h-2 w-2 rounded-full bg-teal-600" />
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const userMenu = (isCollapsed: boolean) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-white/5 ${
            isCollapsed ? 'justify-center' : ''
          }`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-400/15 text-xs font-bold text-teal-200">
            {userInitials}
          </span>
          {!isCollapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-white">
                {user?.name || 'Usuário'}
              </span>
              <span className="block truncate text-[11.5px] text-slate-400">{roleLabel}</span>
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-semibold text-slate-900">{user?.name}</p>
          <p className="truncate text-xs text-slate-500">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate('/perfil')} className="cursor-pointer gap-2">
          <UserCircle className="h-4 w-4" /> Meu perfil
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/seguranca')} className="cursor-pointer gap-2">
          <ShieldCheck className="h-4 w-4" /> Segurança da conta
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleLogout}
          className="cursor-pointer gap-2 text-red-600 focus:text-red-700"
        >
          <LogOut className="h-4 w-4" /> Sair da conta
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const brand = (isCollapsed: boolean) => (
    <div className={`flex items-center gap-2.5 ${isCollapsed ? 'justify-center' : ''}`}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-teal-400 to-teal-700 text-white shadow-sm">
        <AudioLines className="h-5 w-5" />
      </div>
      {!isCollapsed && (
        <div className="min-w-0">
          <p className="text-[15.5px] font-bold leading-tight tracking-tight text-white">
            LouvorFlow
          </p>
          <p className="text-xs text-slate-300">Gestão da igreja</p>
        </div>
      )}
    </div>
  )

  return (
    <div className="flex min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-900 focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>
      {/* BARRA LATERAL (≥ 1024px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col gap-4 bg-navy py-4 transition-[width] duration-200 lg:flex print:!hidden ${
          collapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div className="px-4">{brand(collapsed)}</div>
        <div className="px-3">{churchSwitcher(collapsed)}</div>
        {renderNav(collapsed)}
        <div className="space-y-1 border-t border-white/10 px-3 pt-3">
          {userMenu(collapsed)}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-300 ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronsLeft className="h-4 w-4" /> Recolher menu
              </>
            )}
          </button>
        </div>
      </aside>

      {/* BARRA SUPERIOR NO CELULAR (< 1024px) */}
      <header className="pt-safe fixed inset-x-0 top-0 z-30 border-b border-slate-200 bg-white lg:hidden print:hidden">
        <div className="flex h-14 items-center justify-between pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Abrir menu de navegação"
              className="h-10 w-10 rounded-lg text-slate-700"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="min-w-0">
              <p className="text-[15px] font-bold leading-tight text-slate-900">LouvorFlow</p>
              <p className="max-w-[180px] truncate text-[11px] text-slate-500">
                {currentChurch?.name}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSearchOpen(true)}
              aria-label="Buscar tela"
              className="h-10 w-10 rounded-lg text-slate-700"
            >
              <Search className="h-5 w-5" />
            </Button>
            <NotificationsBell />
            <NavLink
              to="/perfil"
              aria-label="Meu perfil"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-xs font-bold text-teal-800"
            >
              {userInitials}
            </NavLink>
          </div>
        </div>
      </header>

      {/* MENU LATERAL NO CELULAR */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navegação"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-4/5 max-w-xs animate-slide-right flex-col gap-4 bg-navy pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl">
            <div className="flex items-center justify-between px-4">
              {brand(false)}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Fechar menu"
                className="h-11 w-11 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <div className="px-3">{churchSwitcher(false)}</div>
            {renderNav(false, () => setMobileDrawerOpen(false))}
            <div className="border-t border-white/10 px-3 pt-3">{userMenu(false)}</div>
          </div>
        </div>
      )}

      {/* ÁREA PRINCIPAL */}
      <div
        className={`flex min-h-screen min-w-0 flex-1 flex-col pt-[calc(3.5rem+env(safe-area-inset-top))] transition-[margin] duration-200 lg:pt-0 print:!ml-0 print:!pt-0 ${
          collapsed ? 'lg:ml-[76px]' : 'lg:ml-64'
        }`}
      >
        <header className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/80 px-8 backdrop-blur lg:flex print:!hidden">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span className="flex-1 text-left">Buscar tela…</span>
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-500">
              Ctrl K
            </kbd>
          </button>
          <NotificationsBell />
        </header>
        <main
          id="conteudo"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 animate-fade-in focus:outline-none p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:p-6 lg:p-8"
        >
          <CompleteProfileGate>
            <Outlet />
          </CompleteProfileGate>
          <MobileTabBarSpacer />
        </main>
        <MobileTabBar tabs={tabs} onMore={() => setMobileDrawerOpen(true)} />
        <QuickSearch
          open={searchOpen}
          onOpenChange={setSearchOpen}
          sections={[
            ...sections,
            {
              label: 'Sua conta',
              items: [
                { to: '/perfil', label: 'Meu perfil', icon: UserCircle },
                { to: '/seguranca', label: 'Segurança da conta', icon: ShieldCheck },
              ],
            },
          ]}
        />
      </div>
    </div>
  )
}
