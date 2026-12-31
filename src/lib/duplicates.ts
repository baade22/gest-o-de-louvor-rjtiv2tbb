/**
 * Fichas repetidas em Membros (revisão de design, etapa 6).
 *
 * Duas fichas parecem a mesma pessoa quando têm o mesmo CPF, o mesmo e-mail, o mesmo
 * celular com o primeiro nome igual, ou o mesmo nome com a mesma data de nascimento.
 * Nome igual sozinho também aparece, mas como "talvez".
 */
export interface PersonLike {
  id: string
  name: string
  document?: string
  email?: string
  phone?: string
  birth_date?: string
  status?: string
  user_id?: string
  created?: string
}

export type DupReason = 'cpf' | 'email' | 'celular' | 'nome_nascimento' | 'nome'

export const REASON_LABEL: Record<DupReason, string> = {
  cpf: 'mesmo CPF',
  email: 'mesmo e-mail',
  celular: 'mesmo celular',
  nome_nascimento: 'mesmo nome e nascimento',
  nome: 'mesmo nome',
}

const STRONG: DupReason[] = ['cpf', 'email', 'celular', 'nome_nascimento']

const digits = (s?: string) => String(s || '').replace(/\D+/g, '')

export function normName(s?: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['de', 'da', 'do', 'das', 'dos', 'e'].includes(w))
    .join(' ')
}

/** CPF ou CNPJ só com números; vazio se não tiver o tamanho certo ou for tudo igual. */
export function normDoc(s?: string): string {
  const d = digits(s)
  if (d.length !== 11 && d.length !== 14) return ''
  if (/^(\d)\1+$/.test(d)) return ''
  return d
}

/** Celular sem país: os 8 últimos números mais o DDD, quando houver. */
export function normPhone(s?: string): string {
  let d = digits(s)
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2)
  if (d.length < 8) return ''
  const last8 = d.slice(-8)
  const ddd = d.length >= 10 ? d.slice(0, 2) : ''
  return ddd + last8
}

const normEmail = (s?: string) => {
  const v = String(s || '')
    .trim()
    .toLowerCase()
  return v.includes('@') && !v.endsWith('@membros.invalid') ? v : ''
}

const firstName = (s?: string) => normName(s).split(' ')[0] || ''
const day = (s?: string) => String(s || '').slice(0, 10)

/** Por que `a` e `b` parecem a mesma pessoa (vazio = não parecem). */
export function dupReasons(a: PersonLike, b: PersonLike): DupReason[] {
  const out: DupReason[] = []
  const da = normDoc(a.document)
  if (da && da === normDoc(b.document)) out.push('cpf')
  const ea = normEmail(a.email)
  if (ea && ea === normEmail(b.email)) out.push('email')
  const pa = normPhone(a.phone)
  const pb = normPhone(b.phone)
  if (
    pa &&
    pb &&
    pa.slice(-8) === pb.slice(-8) &&
    (pa.length < 10 || pb.length < 10 || pa === pb)
  ) {
    if (firstName(a.name) && firstName(a.name) === firstName(b.name)) out.push('celular')
  }
  const na = normName(a.name)
  const sameName = na !== '' && na === normName(b.name)
  if (sameName && day(a.birth_date) && day(a.birth_date) === day(b.birth_date))
    out.push('nome_nascimento')
  else if (sameName) out.push('nome')
  // CPFs diferentes: são pessoas diferentes, mesmo com nome igual
  const db = normDoc(b.document)
  if (da && db && da !== db) return []
  return out
}

export const isStrong = (r: DupReason[]) => r.some((x) => STRONG.includes(x))

export interface DupPair {
  a: PersonLike
  b: PersonLike
  reasons: DupReason[]
  strong: boolean
}

/** Pares de fichas parecidas; os mais certos primeiro. */
export function findDuplicatePairs(people: PersonLike[]): DupPair[] {
  // Agrupa por chaves para não comparar todo mundo com todo mundo
  const buckets = new Map<string, PersonLike[]>()
  const put = (k: string, p: PersonLike) => {
    if (!k) return
    const list = buckets.get(k) || []
    list.push(p)
    buckets.set(k, list)
  }
  for (const p of people) {
    put('d:' + normDoc(p.document), p)
    put('e:' + normEmail(p.email), p)
    const ph = normPhone(p.phone)
    if (ph) put('p:' + ph.slice(-8), p)
    put('n:' + normName(p.name), p)
  }
  const seen = new Set<string>()
  const pairs: DupPair[] = []
  for (const [k, list] of buckets) {
    if (k.endsWith(':') || list.length < 2 || list.length > 30) continue
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]].sort((x, y) => x.id.localeCompare(y.id))
        const key = a.id + '|' + b.id
        if (seen.has(key)) continue
        seen.add(key)
        const reasons = dupReasons(a, b)
        if (reasons.length) pairs.push({ a, b, reasons, strong: isStrong(reasons) })
      }
    }
  }
  return pairs.sort(
    (x, y) => Number(y.strong) - Number(x.strong) || x.a.name.localeCompare(y.a.name),
  )
}

/** Fichas parecidas com a que está sendo preenchida (o formulário avisa). */
export function matchesFor(draft: PersonLike, people: PersonLike[]): DupPair[] {
  return people
    .filter((p) => p.id !== draft.id)
    .map((p) => ({ a: draft, b: p, reasons: dupReasons(draft, p) }))
    .filter((m) => m.reasons.length > 0)
    .map((m) => ({ ...m, strong: isStrong(m.reasons) }))
    .sort((x, y) => Number(y.strong) - Number(x.strong))
}

/** Qual ficha fica: a que tem conta de acesso, depois a mais completa, depois a mais antiga. */
export function suggestKeep(a: PersonLike, b: PersonLike): PersonLike {
  const score = (p: PersonLike) =>
    (p.user_id ? 100 : 0) +
    [p.document, p.email, p.phone, p.birth_date].filter((v) => String(v || '').trim()).length
  const sa = score(a)
  const sb = score(b)
  if (sa !== sb) return sa > sb ? a : b
  return String(a.created || '') <= String(b.created || '') ? a : b
}
