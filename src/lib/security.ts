/* Regras puras da Central de segurança (revisão de design, etapa 3, 31/12/2026). */

export interface DeviceInfo {
  kind: 'celular' | 'tablet' | 'computador' | 'desconhecido'
  label: string
}

/** "iPhone · Safari", "Computador Windows · Chrome"… a partir do User-Agent do login. */
export function deviceFromUserAgent(ua: string): DeviceInfo {
  const s = String(ua || '')
  if (!s.trim()) return { kind: 'desconhecido', label: 'Aparelho não identificado' }
  let kind: DeviceInfo['kind'] = 'computador'
  let os = ''
  if (/iPhone/i.test(s)) {
    kind = 'celular'
    os = 'iPhone'
  } else if (/iPad/i.test(s)) {
    kind = 'tablet'
    os = 'iPad'
  } else if (/Android/i.test(s)) {
    kind = /Mobile/i.test(s) ? 'celular' : 'tablet'
    os = kind === 'celular' ? 'Celular Android' : 'Tablet Android'
  } else if (/Windows/i.test(s)) os = 'Computador Windows'
  else if (/Macintosh|Mac OS X/i.test(s)) os = 'Mac'
  else if (/CrOS/i.test(s)) os = 'Chromebook'
  else if (/Linux/i.test(s)) os = 'Computador Linux'
  else os = 'Computador'

  let browser = ''
  if (/Edg\//i.test(s)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera'
  else if (/Firefox|FxiOS/i.test(s)) browser = 'Firefox'
  else if (/SamsungBrowser/i.test(s)) browser = 'Samsung Internet'
  else if (/CriOS|Chrome/i.test(s)) browser = 'Chrome'
  else if (/Safari/i.test(s)) browser = 'Safari'
  else if (/iPhone|iPad/i.test(s)) browser = 'app na tela de início'

  return { kind, label: browser ? `${os} · ${browser}` : os }
}

export function loginMethodLabel(method: string) {
  if (method === 'password') return 'com senha'
  if (method === 'otp') return 'com código'
  if (method === 'mfa') return 'em duas etapas'
  return ''
}

/** "hoje às 08:47", "ontem às 21:10", "27/12/2026 às 21:10" (horário de Brasília). */
export function whenText(iso: string, now = Date.now()) {
  const t = Date.parse(String(iso || '').replace(' ', 'T'))
  if (Number.isNaN(t)) return ''
  const brt = (ms: number) => new Date(ms - 3 * 60 * 60 * 1000).toISOString()
  const d = brt(t)
  const today = brt(now).slice(0, 10)
  const yesterday = brt(now - 24 * 60 * 60 * 1000).slice(0, 10)
  const hour = d.slice(11, 16)
  if (d.slice(0, 10) === today) return `hoje às ${hour}`
  if (d.slice(0, 10) === yesterday) return `ontem às ${hour}`
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} às ${hour}`
}

/** "há 3 dias", "há 2 meses" */
export function agoText(iso: string, now = Date.now()) {
  const t = Date.parse(String(iso || '').replace(' ', 'T'))
  if (Number.isNaN(t)) return ''
  const days = Math.floor((now - t) / (24 * 60 * 60 * 1000))
  if (days <= 0) return 'hoje'
  if (days === 1) return 'ontem'
  if (days < 30) return `há ${days} dias`
  const months = Math.floor(days / 30)
  if (months < 12) return months === 1 ? 'há 1 mês' : `há ${months} meses`
  const years = Math.floor(months / 12)
  return years === 1 ? 'há 1 ano' : `há ${years} anos`
}

export interface AuditRow {
  action: string
  entity_type: string
  details?: Record<string, unknown> | null
}

const ENTITY: Record<string, string> = {
  people: 'a ficha',
  people_relations: 'um parentesco',
  people_events: 'um registro da ficha',
  people_signups: 'um cadastro recebido',
  songs: 'a música',
  events: 'o culto',
  event_songs: 'uma música do culto',
  church_events: 'o evento',
  church_event_registrations: 'uma inscrição',
  church_groups: 'o grupo',
  media_assets: 'uma mídia',
  church_members: 'o acesso de',
  access_profiles: 'o perfil de acesso',
  assemblies: 'a assembleia',
  site_pages: 'a página do site',
  site_highlights: 'um destaque do site',
  whatsapp_campaigns: 'um aviso',
  whatsapp_contacts: 'um contato',
  whatsapp_lists: 'uma lista de contatos',
  fin_bills: 'a conta a pagar',
  fin_categories: 'a categoria',
  fin_accounts: 'a conta',
  fin_campaigns: 'a campanha',
  event_tasks: 'a tarefa',
}

/** Ações que aparecem no registro de segurança da igreja */
export const SECURITY_ACTIONS = [
  'EXCLUIU',
  'ACESSO_ALTERADO',
  'PERFIL_CRIADO',
  'PERFIL_ALTERADO',
  'PERFIL_EXCLUIDO',
  'SENHA_ALTERADA',
  'SAIU_DOS_APARELHOS',
  'PAINEL_BANCO_LIBERADO',
  'PAINEL_BANCO_FECHADO',
  'PAINEL_BANCO_SENHA_ERRADA',
  'PIX_ALTERADO',
  'EXPORTOU_MEMBROS',
  'JUNTOU_FICHAS',
]

const list = (v: unknown) =>
  Array.isArray(v)
    ? v
        .map(String)
        .filter((s) => s)
        .join(', ')
    : ''

/** Frase do registro: quem fez (negrito na tela) e o resto. */
export function describeAudit(row: AuditRow): {
  who: string
  text: string
  tone: 'danger' | 'warning' | 'info'
} {
  const d = (row.details || {}) as Record<string, unknown>
  const who = String(d.by_name || 'Alguém')
  switch (row.action) {
    case 'EXCLUIU': {
      const what = ENTITY[row.entity_type] || 'um registro'
      const label = String(d.label || '').trim()
      return { who, text: `apagou ${what}${label ? ` "${label}"` : ''}`, tone: 'danger' }
    }
    case 'ACESSO_ALTERADO': {
      if (d.new_member) return { who, text: 'deu acesso a uma nova pessoa', tone: 'warning' }
      const parts: string[] = []
      if (d.master_after && !d.master_before) parts.push('tornou Master')
      if (d.master_before && !d.master_after) parts.push('tirou o Master')
      const add = list(d.added)
      const rem = list(d.removed)
      if (add) parts.push(`deu ${add}`)
      if (rem) parts.push(`tirou ${rem}`)
      return {
        who,
        text: `mudou o acesso de uma pessoa${parts.length ? `: ${parts.join('; ')}` : ''}`,
        tone: 'warning',
      }
    }
    case 'PERFIL_CRIADO':
      return { who, text: `criou o perfil de acesso "${String(d.name || '')}"`, tone: 'info' }
    case 'PERFIL_ALTERADO':
      return { who, text: `alterou o perfil de acesso "${String(d.name || '')}"`, tone: 'warning' }
    case 'PERFIL_EXCLUIDO':
      return { who, text: `apagou o perfil de acesso "${String(d.name || '')}"`, tone: 'danger' }
    case 'SENHA_ALTERADA':
      return {
        who,
        text: d.by_self === false ? 'teve a senha trocada' : 'trocou a própria senha',
        tone: 'info',
      }
    case 'SAIU_DOS_APARELHOS':
      return { who, text: 'tirou a conta de todos os outros aparelhos', tone: 'warning' }
    case 'PAINEL_BANCO_LIBERADO':
      return { who, text: 'liberou o painel do banco de dados por 60 minutos', tone: 'danger' }
    case 'PAINEL_BANCO_FECHADO':
      return { who, text: 'fechou o painel do banco de dados', tone: 'info' }
    case 'PAINEL_BANCO_SENHA_ERRADA':
      return {
        who,
        text: 'errou a senha ao tentar liberar o painel do banco de dados',
        tone: 'danger',
      }
    case 'PIX_ALTERADO':
      return {
        who,
        text: String(d.label || '').startsWith('…')
          ? `mudou a chave Pix da igreja (a nova termina em ${String(d.label).slice(1)})`
          : 'tirou a chave Pix da igreja',
        tone: 'danger',
      }
    case 'EXPORTOU_MEMBROS':
      return {
        who,
        text: `baixou uma lista de membros${d.label ? `: ${String(d.label)}` : ''}`,
        tone: 'warning',
      }
    case 'JUNTOU_FICHAS':
      return {
        who,
        text: `juntou duas fichas repetidas${d.label ? `: ${String(d.label)}` : ''}`,
        tone: 'warning',
      }
    default:
      return { who, text: row.action.toLowerCase().replace(/_/g, ' '), tone: 'info' }
  }
}
