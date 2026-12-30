// Fatura do cartão de crédito no site (migração 0120). As regras que decidem de verdade
// ficam no servidor (pocketbase/hooks/lib/card_statement.js); aqui estão a leitura dos
// arquivos (OFX e CSV), a conferência "fecha no centavo" antes de mandar e as mesmas regras
// de texto para mostrar na tela. cardStatement.test.ts confere que as duas cópias concordam.
//
// Sinal: positivo = a dívida cresce (compra, parcela, encargo); negativo = cai (pagamento,
// estorno, crédito).

import { parseOfx } from './ofx'
import { parseMoneyToCents } from './money'

export type CardLineKind =
  | 'COMPRA'
  | 'PARCELA'
  | 'ESTORNO'
  | 'PAGAMENTO'
  | 'ANUIDADE'
  | 'TARIFA'
  | 'JUROS'
  | 'MULTA'
  | 'IOF'
  | 'CASHBACK'
  | 'SAQUE'
  | 'AJUSTE'

export interface CardImportLine {
  date: string // AAAA-MM-DD
  description: string
  amount_cents: number
  last4?: string
  currency?: string
  amount_original_cents?: number
  fx_rate?: number
}

export const KIND_LABEL: Record<CardLineKind, string> = {
  COMPRA: 'Compra',
  PARCELA: 'Parcela',
  ESTORNO: 'Estorno',
  PAGAMENTO: 'Pagamento',
  ANUIDADE: 'Anuidade',
  TARIFA: 'Tarifa',
  JUROS: 'Juros',
  MULTA: 'Multa',
  IOF: 'IOF',
  CASHBACK: 'Cashback',
  SAQUE: 'Saque',
  AJUSTE: 'Ajuste',
}

export const CHARGE_KINDS: CardLineKind[] = ['ANUIDADE', 'TARIFA', 'JUROS', 'MULTA', 'IOF']

const stripAccents = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export function installmentOf(desc: string): { n: number; of: number } | null {
  const d = stripAccents(desc).toUpperCase()
  const m =
    d.match(/PARC(?:ELA)?\.?\s*(\d{1,2})\s*(?:\/|DE)\s*(\d{1,2})/) ||
    d.match(/(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|$)/) ||
    d.match(/(?:^|\s)(\d{1,2})\s+DE\s+(\d{1,2})(?:\s|$)/)
  if (!m) return null
  const n = parseInt(m[1], 10)
  const of = parseInt(m[2], 10)
  if (!(of >= 2 && of <= 48 && n >= 1 && n <= of)) return null
  return { n, of }
}

export function merchantOf(desc: string): string {
  let d = stripAccents(desc).toUpperCase()
  d = d.replace(/PARC(?:ELA)?\.?\s*\d{1,2}\s*(?:\/|DE)\s*\d{1,2}/g, ' ')
  d = d.replace(/(?:^|\s)\d{1,2}\s*\/\s*\d{1,2}(?=\s|$)/g, ' ')
  d = d.replace(/^(?:PG|PAG|MP|PP|EC|IZ|SUMUP|STONE|CIELO|PICPAY|PAGSEGURO)\s*\*\s*/, '')
  d = d.replace(/\*/g, ' ')
  d = d.replace(/[^A-Z0-9 ]/g, ' ')
  d = d.replace(/\b\d+\b/g, ' ')
  d = d.replace(/\s+/g, ' ').trim()
  d = d.replace(/\s(?:BR|BRA)$/, '')
  return d.slice(0, 120)
}

export function kindOf(desc: string, amountCents: number): CardLineKind {
  const d = stripAccents(desc).toUpperCase()
  if (amountCents < 0) {
    if (/PAGAMENTO|PAGTO|PGTO|PAG\s+FATURA|DEB(?:ITO)?\s+AUTOM/.test(d)) return 'PAGAMENTO'
    if (/CASH\s*BACK|CASHBACK|PONTOS|BONUS/.test(d)) return 'CASHBACK'
    if (/ESTORNO|DEVOLU|CANCELAMENTO|CHARGEBACK|REEMBOLSO/.test(d)) return 'ESTORNO'
    if (/IOF/.test(d)) return 'ESTORNO'
    return 'AJUSTE'
  }
  if (/\bIOF\b/.test(d)) return 'IOF'
  if (/ANUIDADE/.test(d)) return 'ANUIDADE'
  if (/JUROS|ENCARGOS?\s+(?:DE\s+)?(?:ROTATIVO|FINANC)|ROTATIVO/.test(d)) return 'JUROS'
  if (/MULTA|MORA/.test(d)) return 'MULTA'
  if (/TARIFA|SEGURO\s+(?:CARTAO|FATURA)|AVALIACAO\s+EMERG/.test(d)) return 'TARIFA'
  if (/SAQUE/.test(d)) return 'SAQUE'
  if (installmentOf(desc)) return 'PARCELA'
  return 'COMPRA'
}

export interface CardEquation {
  payments_cents: number
  purchases_cents: number
  credits_cents: number
  charges_cents: number
  expected_total_cents: number
  diff_cents: number
}

/** Saldo anterior + soma das linhas = total? diff_cents = 0 quando fecha no centavo. */
export function checkEquation(
  previousCents: number,
  lines: Pick<CardImportLine, 'description' | 'amount_cents'>[],
  totalCents: number,
): CardEquation {
  const sum = { payments: 0, purchases: 0, credits: 0, charges: 0 }
  let all = 0
  for (const l of lines) {
    const v = Math.trunc(l.amount_cents) || 0
    const k = kindOf(l.description, v)
    all += v
    if (k === 'PAGAMENTO') sum.payments += -v
    else if (CHARGE_KINDS.includes(k)) sum.charges += v
    else if (v < 0) sum.credits += -v
    else sum.purchases += v
  }
  const expected = (Math.trunc(previousCents) || 0) + all
  return {
    payments_cents: sum.payments,
    purchases_cents: sum.purchases,
    credits_cents: sum.credits,
    charges_cents: sum.charges,
    expected_total_cents: expected,
    diff_cents: (Math.trunc(totalCents) || 0) - expected,
  }
}

/** O débito no extrato do banco parece o pagamento de fatura de cartão? */
export function looksLikeCardBill(desc: string): boolean {
  const d = stripAccents(desc).toUpperCase()
  return (
    /FATURA/.test(d) ||
    /CART(?:AO|\.)?\s*(?:DE\s*)?CRED/.test(d) ||
    /PAG(?:TO|AMENTO)?\s*(?:DE\s*)?CART(?:AO)?/.test(d) ||
    /DEB(?:ITO)?\s*AUT(?:OMATICO)?\.?\s*(?:FAT|CART)/.test(d)
  )
}

/** As partes somam a linha, com o mesmo sinal, e cada uma tem categoria? '' = tudo certo. */
export function checkSplits(
  lineCents: number,
  splits: { amount_cents: number; category_id: string }[],
): string {
  if (!splits.length) return 'Detalhe a linha em pelo menos uma parte.'
  let sum = 0
  for (const s of splits) {
    if (!Number.isInteger(s.amount_cents) || s.amount_cents === 0)
      return 'Toda parte precisa de um valor.'
    if (lineCents > 0 ? s.amount_cents < 0 : s.amount_cents > 0)
      return 'As partes têm o mesmo sinal da linha.'
    if (!s.category_id) return 'Toda parte precisa de uma categoria.'
    sum += s.amount_cents
  }
  if (sum !== lineCents) return `Falta distribuir ${lineCents - sum} centavos.`
  return ''
}

/** Reparte um valor em partes iguais (o centavo que sobra fica na última). */
export function splitEvenly(totalCents: number, parts: number): number[] {
  const n = Math.max(1, Math.trunc(parts))
  const base = Math.trunc(totalCents / n)
  const out = Array.from({ length: n }, () => base)
  out[n - 1] += totalCents - base * n
  return out
}

/** Arquivo OFX do cartão: no OFX a compra vem negativa (saiu do cartão); aqui fica positiva. */
export function parseCardOfx(text: string): {
  lines: CardImportLine[]
  balanceCents: number | null
  endDate: string
  startDate: string
} {
  const st = parseOfx(text)
  return {
    lines: st.lines.map((l) => ({
      date: l.date,
      description: l.description,
      amount_cents: -l.amount_cents,
    })),
    // Saldo do cartão negativo no OFX = dívida
    balanceCents: st.balanceCents === null ? null : -st.balanceCents,
    endDate: st.endDate,
    startDate: st.startDate,
  }
}

const splitCsvLine = (line: string, sep: string) => {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"'
        i++
      } else quoted = !quoted
    } else if (ch === sep && !quoted) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

const csvDate = (raw: string): string => {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return ''
}

/**
 * CSV da fatura (Nubank, Inter, C6, planilha do banco): acha as colunas de data, descrição e
 * valor pelo cabeçalho. Compra positiva. Se o arquivo traz compra negativa (mais compras que
 * créditos negativos), inverte o sinal. Coluna de final do cartão é aproveitada se existir.
 */
export function parseCardCsv(text: string): { lines: CardImportLine[]; errors: string[] } {
  const rows = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((r) => r.trim())
  if (rows.length < 2) return { lines: [], errors: ['O arquivo não tem linhas.'] }
  const sep = (rows[0].match(/;/g) || []).length >= (rows[0].match(/,/g) || []).length ? ';' : ','
  const head = splitCsvLine(rows[0], sep).map((h) => stripAccents(h).toLowerCase())
  const find = (re: RegExp) => head.findIndex((h) => re.test(h))
  const iDate = find(/^data|date/)
  const iDesc = find(/descri|lancamento|estabelecimento|title|historico|titulo/)
  const iAmount = find(/valor|amount|r\$/)
  const iCard = find(/cartao|final|card/)
  if (iDate < 0 || iDesc < 0 || iAmount < 0) {
    return {
      lines: [],
      errors: ['Não achei as colunas de data, descrição e valor no cabeçalho do arquivo.'],
    }
  }
  const lines: CardImportLine[] = []
  const errors: string[] = []
  rows.slice(1).forEach((r, i) => {
    const c = splitCsvLine(r, sep)
    const date = csvDate(c[iDate] || '')
    const raw = (c[iAmount] || '').replace(/\s/g, '')
    // "1.234,56", "-R$ 12,30" ou "1234.56"
    const cents = parseMoneyToCents(raw)
    if (!date || cents === null || cents === 0) {
      errors.push(`Linha ${i + 2} ignorada: ${r.slice(0, 60)}`)
      return
    }
    const card = iCard >= 0 ? (c[iCard] || '').replace(/\D/g, '').slice(-4) : ''
    lines.push({
      date,
      description: c[iDesc] || 'Sem descrição',
      amount_cents: cents,
      ...(card.length === 4 ? { last4: card } : {}),
    })
  })
  const neg = lines.filter((l) => l.amount_cents < 0).length
  if (neg > lines.length / 2) for (const l of lines) l.amount_cents = -l.amount_cents
  return { lines, errors }
}

export const STATUS_LABEL: Record<string, string> = {
  AGUARDANDO: 'Esperando a fatura',
  PENDENTE: 'A detalhar',
  DETALHADA: 'Detalhada',
  CONTESTADA: 'Contestada',
  INFO: 'Pagamento da fatura (só conferência)',
}

export const PAYMENT_LABEL: Record<string, string> = {
  EM_ABERTO: 'Em aberto',
  PARCIAL: 'Paga em parte',
  PAGA: 'Paga',
}

export const SOURCE_LABEL: Record<string, string> = {
  REGRA: 'Regra',
  IA: 'IA',
  IA_DUVIDA: 'IA (em dúvida)',
  PLANO: 'Parcelamento',
  COMPROVANTE: 'Comprovante',
  ENCARGO: 'Encargo',
}
