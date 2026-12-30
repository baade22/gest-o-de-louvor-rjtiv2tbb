/**
 * Tela de Início por área de acesso.
 *
 * O Início mostra "o que eu preciso fazer hoje" só das áreas que o perfil de acesso da pessoa
 * libera (chaves `modulo.tela.acao` de accessCatalog.ts). Cada área contribui com pendências
 * (a lista "Para resolver", a mais urgente primeiro) e com blocos (números, listas curtas).
 * A pessoa pode esconder e reordenar blocos e escolher a aba em que o Início abre; isso fica
 * guardado no aparelho.
 *
 * Financeiro: só valores que já valem no saldo (conciliados). Nada de "previsto".
 */

export type HomeArea = 'louvor' | 'membresia' | 'eventos' | 'financeiro'
export type HomeTab = 'tudo' | HomeArea

export const AREA_LABELS: Record<HomeArea, string> = {
  louvor: 'Louvor',
  membresia: 'Membresia',
  eventos: 'Eventos',
  financeiro: 'Financeiro',
}

const AREA_ORDER: HomeArea[] = ['louvor', 'membresia', 'eventos', 'financeiro']

/** Áreas do Início que a pessoa enxerga, na ordem das abas. */
export function homeAreas(canAny: (prefix: string) => boolean): HomeArea[] {
  return AREA_ORDER.filter((area) =>
    area === 'louvor' ? canAny('louvor') || canAny('culto') : canAny(area),
  )
}

// ---- Pendências ("Para resolver") ----

export type TodoLevel = 'danger' | 'warn' | 'info'

/** Nome do ícone (o componente mapeia para o ícone do lucide). */
export type TodoIcon =
  | 'bill'
  | 'count'
  | 'reconcile'
  | 'receipt'
  | 'audit'
  | 'closing'
  | 'signup'
  | 'visitor'
  | 'incomplete'
  | 'birthday'
  | 'scale'
  | 'event'
  | 'payment'

export interface HomeTodo {
  id: string
  area: HomeArea
  level: TodoLevel
  icon: TodoIcon
  title: string
  detail?: string
  /** Texto curto de prazo ("vence hoje", "há 5 dias"), com a cor do nível. */
  when?: string
  action: string
  to: string
}

const LEVEL_RANK: Record<TodoLevel, number> = { danger: 0, warn: 1, info: 2 }

/** Mais urgente primeiro; no mesmo nível, mantém a ordem de cada área. */
export function sortTodos(todos: HomeTodo[]): HomeTodo[] {
  return todos
    .map((t, i) => ({ t, i }))
    .sort((a, b) => LEVEL_RANK[a.t.level] - LEVEL_RANK[b.t.level] || a.i - b.i)
    .map(({ t }) => t)
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function dayNumber(ymd: string): number {
  return Math.floor(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400000)
}

/** Dias de `from` até `to` (AAAA-MM-DD). */
export const daysFrom = (from: string, to: string) => dayNumber(to) - dayNumber(from)

export function agoLabel(days: number): string {
  if (days <= 0) return 'hoje'
  if (days === 1) return 'desde ontem'
  return `há ${days} dias`
}

export function dueLabel(days: number): string {
  if (days < -1) return `venceu há ${-days} dias`
  if (days === -1) return 'venceu ontem'
  if (days === 0) return 'vence hoje'
  if (days === 1) return 'vence amanhã'
  return `em ${days} dias`
}

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
export const monthName = (ym: string) => MONTHS[+ym.slice(5, 7) - 1] || ym

const listNames = (names: string[], max = 3) =>
  names.length <= max
    ? names.join(', ')
    : `${names.slice(0, max).join(', ')} e mais ${names.length - max}`

// Financeiro

export interface FinanceTodoInput {
  today: string
  /** Contas a PAGAR em aberto: descrição, vencimento e quanto falta. null = sem acesso. */
  bills: { description: string; due_date: string; left_cents: number }[] | null
  /** Contagens do culto esperando aprovação (null = sem acesso). */
  countsToApprove: { date: string }[] | null
  /** Movimentos do extrato a conciliar, por nome da conta (null = sem acesso). */
  pendingLines: Record<string, number> | null
  /** Comprovantes do WhatsApp para conferir (null = sem acesso). */
  receipts: number | null
  /** Meses com ressalva da auditoria esperando resposta (null = sem acesso). */
  objections: string[] | null
  /** Mês passado (ou anterior) ainda sem fechamento (undefined = nada a fechar). */
  unclosed?: string
}

export function financeTodos(input: FinanceTodoInput): HomeTodo[] {
  const out: HomeTodo[] = []
  const { today } = input
  if (input.bills) {
    const soon = input.bills
      .filter((b) => daysFrom(today, b.due_date) <= 1)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
    if (soon.length) {
      const first = daysFrom(today, soon[0].due_date)
      const overdue = soon.filter((b) => daysFrom(today, b.due_date) < 0).length
      const total = soon.reduce((s, b) => s + b.left_cents, 0)
      out.push({
        id: 'fin-bills',
        area: 'financeiro',
        level: first <= 0 ? 'danger' : 'warn',
        icon: 'bill',
        title:
          overdue === soon.length
            ? `${plural(soon.length, 'conta vencida', 'contas vencidas')} sem baixa`
            : `${plural(soon.length, 'conta vence', 'contas vencem')} até amanhã`,
        detail: `${listNames(soon.map((b) => b.description))} · ${brl(total)}`,
        when: dueLabel(first),
        action: 'Pagar',
        to: '/financeiro/contas',
      })
    }
  }
  if (input.countsToApprove?.length) {
    const oldest = [...input.countsToApprove].sort((a, b) => a.date.localeCompare(b.date))[0]
    const days = daysFrom(oldest.date.slice(0, 10), today)
    const n = input.countsToApprove.length
    out.push({
      id: 'fin-counts',
      area: 'financeiro',
      level: days >= 3 ? 'warn' : 'info',
      icon: 'count',
      title:
        n === 1
          ? `Contagem do culto de ${oldest.date.slice(8, 10)}/${oldest.date.slice(5, 7)} para aprovar`
          : `${n} contagens do culto para aprovar`,
      detail: 'A aprovação é sempre de outra pessoa, não de quem contou',
      when: days > 0 ? agoLabel(days) : undefined,
      action: 'Conferir',
      to: '/financeiro/contagem',
    })
  }
  if (input.pendingLines) {
    const entries = Object.entries(input.pendingLines).filter(([, n]) => n > 0)
    const total = entries.reduce((s, [, n]) => s + n, 0)
    if (total > 0) {
      out.push({
        id: 'fin-reconcile',
        area: 'financeiro',
        level: total >= 20 ? 'warn' : 'info',
        icon: 'reconcile',
        title: `${plural(total, 'movimento', 'movimentos')} do extrato para conciliar`,
        detail: `${entries
          .sort((a, b) => b[1] - a[1])
          .map(([name, n]) => `${name} ${n}`)
          .join(' · ')} · o saldo só conta depois de conciliar`,
        action: 'Conciliar',
        to: '/financeiro/conciliacao',
      })
    }
  }
  if (input.receipts) {
    out.push({
      id: 'fin-receipts',
      area: 'financeiro',
      level: 'info',
      icon: 'receipt',
      title: `${plural(input.receipts, 'comprovante chegou', 'comprovantes chegaram')} pelo WhatsApp`,
      detail: 'Esperando a tesouraria conferir',
      action: 'Conferir',
      to: '/financeiro/comprovantes',
    })
  }
  if (input.objections?.length) {
    const months = [...new Set(input.objections)].sort()
    out.push({
      id: 'fin-objections',
      area: 'financeiro',
      level: 'warn',
      icon: 'audit',
      title: `${plural(input.objections.length, 'ressalva', 'ressalvas')} da auditoria para responder`,
      detail: `Conselho fiscal · ${months.map(monthName).join(', ')}`,
      action: 'Responder',
      to: `/financeiro/auditoria?mes=${months[0]}`,
    })
  }
  if (input.unclosed) {
    out.push({
      id: 'fin-closing',
      area: 'financeiro',
      level: 'warn',
      icon: 'closing',
      title: `${capitalize(monthName(input.unclosed))} ainda não foi fechado`,
      detail: 'Confira os saldos com o banco e feche o mês',
      action: 'Fechar',
      to: '/financeiro/fechamento',
    })
  }
  return out
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// Membresia

export interface MembershipTodoInput {
  today: string
  /** Cadastros pelo QR esperando aprovação: quando chegaram (null = sem acesso). */
  signups: { created: string }[] | null
  /** Visitantes parados há 7 dias ou mais no acompanhamento (null = sem acesso). */
  staleVisitors: number | null
  /** Visitantes no acompanhamento sem ninguém responsável (null = sem acesso). */
  visitorsWithoutOwner: number | null
  /** Fichas ativas sem dado essencial (null = sem acesso). */
  incomplete: number | null
  /** Aniversariantes de hoje (nomes) e se a pessoa pode mandar parabéns. */
  birthdaysToday: string[] | null
}

export function membershipTodos(input: MembershipTodoInput): HomeTodo[] {
  const out: HomeTodo[] = []
  if (input.signups?.length) {
    const oldest = input.signups.map((s) => s.created.slice(0, 10)).sort()[0]
    const days = daysFrom(oldest, input.today)
    out.push({
      id: 'mem-signups',
      area: 'membresia',
      level: days >= 2 ? 'danger' : 'warn',
      icon: 'signup',
      title: `${plural(input.signups.length, 'cadastro', 'cadastros')} pelo QR esperando aprovação`,
      detail: 'Confira os dados e se a pessoa já tem ficha',
      when: agoLabel(days),
      action: 'Revisar',
      to: '/membros/cadastros',
    })
  }
  if (input.staleVisitors) {
    out.push({
      id: 'mem-stale',
      area: 'membresia',
      level: 'warn',
      icon: 'visitor',
      title: `${plural(input.staleVisitors, 'visitante parado', 'visitantes parados')} há 7 dias ou mais`,
      detail: 'Ninguém que visitou deve ficar sem contato',
      action: 'Acompanhar',
      to: '/membros/acompanhamento',
    })
  }
  if (input.visitorsWithoutOwner) {
    out.push({
      id: 'mem-owner',
      area: 'membresia',
      level: 'info',
      icon: 'visitor',
      title: `${plural(input.visitorsWithoutOwner, 'visitante', 'visitantes')} sem responsável pelo acompanhamento`,
      detail: 'Escolha quem vai falar com cada um',
      action: 'Escolher',
      to: '/membros/acompanhamento',
    })
  }
  if (input.incomplete) {
    out.push({
      id: 'mem-incomplete',
      area: 'membresia',
      level: 'info',
      icon: 'incomplete',
      title: `${plural(input.incomplete, 'ficha incompleta', 'fichas incompletas')}`,
      detail: 'Sem nascimento, telefone ou data de batismo',
      action: 'Completar',
      to: '/membros/painel',
    })
  }
  if (input.birthdaysToday?.length) {
    out.push({
      id: 'mem-birthdays',
      area: 'membresia',
      level: 'info',
      icon: 'birthday',
      title: `${plural(input.birthdaysToday.length, 'aniversariante', 'aniversariantes')} hoje`,
      detail: listNames(input.birthdaysToday),
      action: 'Ver',
      to: '/membros/aniversarios',
    })
  }
  return out
}

// Eventos da igreja

export interface EventTodoInput {
  today: string
  events: {
    id: string
    title: string
    starts_on: string
    registration_open: boolean
    price?: number
    /** Inscritos que ainda não pagaram (com valor a pagar). */
    unpaid: number
  }[]
}

export function eventTodos(input: EventTodoInput): HomeTodo[] {
  const out: HomeTodo[] = []
  for (const ev of input.events) {
    const days = daysFrom(input.today, ev.starts_on.slice(0, 10))
    if (days < 0 || ev.unpaid === 0) continue
    out.push({
      id: `ev-unpaid-${ev.id}`,
      area: 'eventos',
      level: days <= 7 ? 'warn' : 'info',
      icon: 'payment',
      title: `${plural(ev.unpaid, 'inscrição', 'inscrições')} sem pagamento: ${ev.title}`,
      detail: days === 0 ? 'O evento é hoje' : `O evento é em ${plural(days, 'dia', 'dias')}`,
      action: 'Ver inscritos',
      to: `/membros/eventos/${ev.id}`,
    })
  }
  return out
}

// Louvor

export interface LouvorTodoInput {
  today: string
  /** Minhas escalas ainda sem resposta. */
  myPending: { id: string; title: string; date: string; role?: string }[]
  /** Próximos cultos (só para quem monta escala e repertório). null = não monta. */
  upcoming:
    | {
        id: string
        title: string
        date: string
        totalMembers: number
        declined: number
        songs: number
      }[]
    | null
}

export function louvorTodos(input: LouvorTodoInput): HomeTodo[] {
  const out: HomeTodo[] = []
  for (const s of input.myPending) {
    const days = daysFrom(input.today, s.date.slice(0, 10))
    out.push({
      id: `louvor-scale-${s.id}`,
      area: 'louvor',
      level: days <= 3 ? 'danger' : 'warn',
      icon: 'scale',
      title: `Confirme sua escala: ${s.title}`,
      detail: `${s.date.slice(8, 10)}/${s.date.slice(5, 7)}${s.role ? ` · ${s.role}` : ''}`,
      when: days === 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`,
      action: 'Responder',
      to: '/minhas-escalas',
    })
  }
  for (const ev of input.upcoming || []) {
    const days = daysFrom(input.today, ev.date.slice(0, 10))
    if (days < 0 || days > 7) continue
    const problems: string[] = []
    if (ev.totalMembers === 0) problems.push('equipe não escalada')
    else if (ev.declined > 0)
      problems.push(`${plural(ev.declined, 'pessoa recusou', 'pessoas recusaram')}`)
    if (ev.songs === 0) problems.push('repertório vazio')
    if (!problems.length) continue
    out.push({
      id: `louvor-event-${ev.id}`,
      area: 'louvor',
      level: days <= 2 ? 'danger' : 'warn',
      icon: 'event',
      title: `${ev.title}: ${problems.join(' e ')}`,
      detail: `${ev.date.slice(8, 10)}/${ev.date.slice(5, 7)}`,
      when: days === 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`,
      action: 'Abrir',
      to: `/events/${ev.id}/escala`,
    })
  }
  return out
}

// ---- Blocos e preferências ----

export interface HomeBlock {
  id: string
  area: HomeArea
  label: string
}

/** Blocos de cada área, na ordem padrão. */
export const HOME_BLOCKS: HomeBlock[] = [
  { id: 'louvor.next', area: 'louvor', label: 'Próximo culto' },
  { id: 'louvor.myscales', area: 'louvor', label: 'Minhas escalas' },
  { id: 'louvor.upcoming', area: 'louvor', label: 'Próximos cultos' },
  { id: 'louvor.stats', area: 'louvor', label: 'Números do louvor' },
  { id: 'louvor.activity', area: 'louvor', label: 'Atividade recente da equipe' },
  { id: 'membresia.kpis', area: 'membresia', label: 'Números da membresia' },
  { id: 'membresia.funnel', area: 'membresia', label: 'Caminho dos visitantes' },
  { id: 'membresia.birthdays', area: 'membresia', label: 'Aniversariantes da semana' },
  { id: 'membresia.recent', area: 'membresia', label: 'Cadastros recentes' },
  { id: 'membresia.quick', area: 'membresia', label: 'Atalhos da membresia' },
  { id: 'eventos.open', area: 'eventos', label: 'Eventos com inscrição' },
  { id: 'financeiro.kpis', area: 'financeiro', label: 'Saldo conciliado e resultado do mês' },
  { id: 'financeiro.bills', area: 'financeiro', label: 'A pagar nos próximos 7 dias' },
  { id: 'financeiro.accounts', area: 'financeiro', label: 'Saldo por conta' },
  { id: 'financeiro.quick', area: 'financeiro', label: 'Atalhos do financeiro' },
]

export interface HomePrefs {
  /** Blocos escondidos. */
  hidden: string[]
  /** Ordem escolhida (ids); blocos fora da lista seguem a ordem padrão, no fim. */
  order: string[]
  /** Aba em que o Início abre ('' = Tudo, ou a única área). */
  startTab: HomeTab | ''
}

export const DEFAULT_PREFS: HomePrefs = { hidden: [], order: [], startTab: '' }

const prefsKey = (userId: string) => `louvorflow.inicio.${userId}`

export function loadPrefs(userId: string | undefined, storage: Storage = localStorage): HomePrefs {
  if (!userId) return DEFAULT_PREFS
  try {
    const raw = JSON.parse(storage.getItem(prefsKey(userId)) || 'null')
    if (!raw || typeof raw !== 'object') return DEFAULT_PREFS
    return {
      hidden: Array.isArray(raw.hidden)
        ? raw.hidden.filter((x: unknown) => typeof x === 'string')
        : [],
      order: Array.isArray(raw.order)
        ? raw.order.filter((x: unknown) => typeof x === 'string')
        : [],
      startTab: typeof raw.startTab === 'string' ? raw.startTab : '',
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function savePrefs(
  userId: string | undefined,
  prefs: HomePrefs,
  storage: Storage = localStorage,
) {
  if (!userId) return
  try {
    storage.setItem(prefsKey(userId), JSON.stringify(prefs))
  } catch {
    /* aparelho sem espaço ou em modo privado: segue sem guardar */
  }
}

/** Blocos de uma área na ordem da pessoa (escondidos incluídos, para a tela Personalizar). */
export function orderedBlocks(area: HomeArea, prefs: HomePrefs): HomeBlock[] {
  const blocks = HOME_BLOCKS.filter((b) => b.area === area)
  const pos = (id: string) => {
    const i = prefs.order.indexOf(id)
    return i < 0 ? 1000 + HOME_BLOCKS.findIndex((b) => b.id === id) : i
  }
  return [...blocks].sort((a, b) => pos(a.id) - pos(b.id))
}

/** Ids dos blocos visíveis de uma área, na ordem. */
export function visibleBlocks(area: HomeArea, prefs: HomePrefs): string[] {
  const hidden = new Set(prefs.hidden)
  return orderedBlocks(area, prefs)
    .filter((b) => !hidden.has(b.id))
    .map((b) => b.id)
}

/** Sobe (-1) ou desce (+1) um bloco dentro da área. */
export function moveBlock(prefs: HomePrefs, area: HomeArea, id: string, delta: -1 | 1): HomePrefs {
  const ids = orderedBlocks(area, prefs).map((b) => b.id)
  const i = ids.indexOf(id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= ids.length) return prefs
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  const others = prefs.order.filter((x) => !ids.includes(x))
  return { ...prefs, order: [...others, ...ids] }
}

export function toggleBlock(prefs: HomePrefs, id: string): HomePrefs {
  const hidden = prefs.hidden.includes(id)
    ? prefs.hidden.filter((x) => x !== id)
    : [...prefs.hidden, id]
  return { ...prefs, hidden }
}

/** Aba inicial válida para as áreas da pessoa. */
export function initialTab(areas: HomeArea[], prefs: HomePrefs): HomeTab {
  if (areas.length === 1) return areas[0]
  if (prefs.startTab && prefs.startTab !== 'tudo' && areas.includes(prefs.startTab))
    return prefs.startTab
  return 'tudo'
}
