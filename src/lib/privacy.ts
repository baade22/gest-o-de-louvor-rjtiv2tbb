import { ADMISSION_TYPE_LABELS, MARITAL_STATUS_LABELS, PERSON_STATUS_LABELS } from './membership'

/**
 * Privacidade (LGPD, revisão de design etapa 6): o CPF aparece mascarado nas telas, no
 * padrão usado pelo governo (•••.456.789-••). O número inteiro só aparece no formulário de
 * edição, para quem pode alterar a ficha, e nos documentos que precisam dele (informe, atas).
 */
export function maskCpf(doc?: string | null): string {
  const d = String(doc || '').replace(/\D+/g, '')
  if (d.length === 11) return `•••.${d.slice(3, 6)}.${d.slice(6, 9)}-••`
  // CNPJ é de empresa: não é dado pessoal, fica inteiro
  if (d.length === 14)
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  const t = String(doc || '').trim()
  if (!t || t.includes('•') || t.includes('*')) return t
  // Documento de fora: mostra só o fim
  return t.length > 4 ? `•••${t.slice(-4)}` : '••••'
}

export interface MyDataLike {
  church: string
  generated_at: string
  ficha: { label: string; value: string }[]
  family: { relation: string; name: string }[]
  groups: { name: string; role: string }[]
  timeline: { date: string; title: string; kind: string }[]
  registrations: { event: string; date: string; attended: boolean }[]
}

const br = (d: string) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '')

/** Texto simples, para a pessoa ler ou guardar, com tudo o que a igreja tem dela. */
export function myDataText(d: MyDataLike): string {
  const out: string[] = []
  out.push(`Meus dados em ${d.church || 'nossa igreja'}`)
  out.push(`Gerado em ${br(d.generated_at.slice(0, 10))}`)
  out.push('')
  out.push('FICHA')
  const CODES: Record<string, string> = {
    M: 'Masculino',
    F: 'Feminino',
    ...MARITAL_STATUS_LABELS,
    ...PERSON_STATUS_LABELS,
    ...ADMISSION_TYPE_LABELS,
  }
  for (const f of d.ficha) {
    const v = /^\d{4}-\d{2}-\d{2}$/.test(f.value) ? br(f.value) : CODES[f.value] || f.value
    out.push(`${f.label}: ${v || '—'}`)
  }
  const section = (title: string, lines: string[]) => {
    out.push('')
    out.push(title)
    out.push(...(lines.length ? lines : ['(nada)']))
  }
  section(
    'FAMÍLIA',
    d.family.map((f) => `${f.name}${f.relation ? ` (${f.relation.toLowerCase()})` : ''}`),
  )
  section(
    'GRUPOS',
    d.groups.map((g) => `${g.name}${g.role ? ` (${g.role.toLowerCase()})` : ''}`),
  )
  section(
    'LINHA DO TEMPO',
    d.timeline.map((t) => `${br(t.date)}  ${t.title}`),
  )
  section(
    'INSCRIÇÕES EM EVENTOS',
    d.registrations.map((r) => `${br(r.date)}  ${r.event}${r.attended ? ' (presente)' : ''}`),
  )
  out.push('')
  out.push('Suas contribuições estão em "Minhas contribuições", com o informe anual.')
  out.push('Para corrigir ou apagar algum dado, fale com a secretaria da igreja.')
  return out.join('\n')
}
