// Cartão de crédito (migração 0120): faturas, linhas, partes e portadores. As regras ficam
// no servidor (pocketbase/hooks/finance_cards.js); aqui só as consultas e as chamadas.

import pb from '@/lib/pocketbase/client'
import type { CardImportLine } from '@/lib/cardStatement'
import type {
  CardSplitDraft,
  CardSummary,
  FinCard,
  FinCardLine,
  FinCardPlan,
  FinCardSplit,
  FinCardStatement,
} from '@/types/finance'

const call = <T = { ok: boolean }>(action: string, body: Record<string, unknown> | FormData) =>
  pb.send<T>(`/backend/v1/finance/cards/${action}`, { method: 'POST', body })

/** Com arquivo: os dados vão em "payload" (JSON) e o arquivo em "file". */
const withFile = (data: Record<string, unknown>, file?: File | null) => {
  if (!file) return data
  const fd = new FormData()
  fd.append('payload', JSON.stringify(data))
  fd.append('file', file)
  return fd
}

export const cardSummary = (churchId: string) =>
  call<{ cards: CardSummary[] }>('summary', { church_id: churchId }).then((r) => r.cards)

export const listCards = (churchId: string) =>
  pb.collection('fin_cards').getFullList<FinCard>({
    filter: pb.filter('church_id = {:c}', { c: churchId }),
    sort: 'account_id,kind,last4',
  })

export const saveCard = (churchId: string, data: Partial<FinCard> & { id?: string }) => {
  const { id, ...rest } = data
  return id
    ? pb.collection('fin_cards').update<FinCard>(id, rest)
    : pb.collection('fin_cards').create<FinCard>({ ...rest, church_id: churchId })
}

export const listStatements = (accountId: string) =>
  pb.collection('fin_card_statements').getFullList<FinCardStatement>({
    filter: pb.filter('account_id = {:a}', { a: accountId }),
    sort: '-due_date',
  })

export const getStatement = (id: string) =>
  pb.collection('fin_card_statements').getOne<FinCardStatement>(id)

export const listStatementLines = (statementId: string) =>
  pb.collection('fin_card_lines').getFullList<FinCardLine>({
    filter: pb.filter('statement_id = {:s}', { s: statementId }),
    sort: 'seq',
  })

export const listWaitingLines = (churchId: string, accountId?: string) =>
  pb.collection('fin_card_lines').getFullList<FinCardLine>({
    filter: accountId
      ? pb.filter("account_id = {:a} && status = 'AGUARDANDO'", { a: accountId })
      : pb.filter("church_id = {:c} && status = 'AGUARDANDO'", { c: churchId }),
    sort: '-date',
  })

/** Compras dos cartões que estão com a pessoa (portador). */
export const listMyCardLines = (userId: string) =>
  pb.collection('fin_card_lines').getFullList<FinCardLine>({
    filter: pb.filter('card_id.holder_user_id = {:u}', { u: userId }),
    sort: '-date',
  })

export const listSplitsOfStatement = (statementId: string) =>
  pb.collection('fin_card_splits').getFullList<FinCardSplit>({
    filter: pb.filter('line_id.statement_id = {:s}', { s: statementId }),
    sort: 'seq',
  })

export const listSplitsOfLine = (lineId: string) =>
  pb.collection('fin_card_splits').getFullList<FinCardSplit>({
    filter: pb.filter('line_id = {:l}', { l: lineId }),
    sort: 'seq',
  })

export const listPlans = (accountId: string) =>
  pb.collection('fin_card_plans').getFullList<FinCardPlan>({
    filter: pb.filter('account_id = {:a}', { a: accountId }),
    sort: '-created',
  })

export interface StatementImport {
  account_id: string
  source: 'PDF' | 'OFX' | 'CSV' | 'DIGITADA'
  file_name?: string
  due_date: string
  closing_date?: string
  period_start?: string
  period_end?: string
  previous_balance_cents: number
  total_cents: number
  minimum_cents?: number
  previous_settled_old?: boolean
  lines: CardImportLine[]
}

export const importCardStatement = (data: StatementImport, file?: File | null) =>
  call<{
    statement_id: string
    counts: { lines: number; detailed: number; suggested: number; captured: number; plans: number }
    warnings: string[]
  }>('import', withFile({ ...data }, file))

export interface ParsedPdf {
  due_date: string
  closing_date: string
  period_start: string
  period_end: string
  previous_balance_cents: number
  total_cents: number
  minimum_cents: number
  lines: (CardImportLine & { currency: string; amount_original_cents: number })[]
  notes: string
}

export const parseStatementPdf = (accountId: string, pdfB64: string) =>
  call<ParsedPdf>('parse_pdf', { account_id: accountId, pdf_b64: pdfB64 })

export const detailLine = (
  lineId: string,
  splits: CardSplitDraft[],
  opts: { is_asset?: boolean; save_rule?: boolean; plan?: boolean; notes?: string } = {},
) => call('detail', { line_id: lineId, splits, ...opts })

export const acceptSuggestions = (statementId: string, lineIds?: string[]) =>
  call<{ accepted: number; skipped: string[] }>('accept', {
    statement_id: statementId,
    ...(lineIds ? { line_ids: lineIds } : {}),
  })

export const askAi = (statementId: string) => call('ask_ai', { statement_id: statementId })
export const linkCredit = (lineId: string, relatedLineId: string) =>
  call('link_credit', { line_id: lineId, related_line_id: relatedLineId })
export const disputeLine = (lineId: string, protocol: string, undo = false) =>
  call('dispute', { line_id: lineId, protocol, undo })
export const attachReceipt = (lineId: string, file: File) =>
  call('receipt', withFile({ line_id: lineId }, file))
export const justifyNoReceipt = (lineId: string, reason: string) =>
  call('justify', { line_id: lineId, reason })
export const approveLine = (lineId: string, undo = false) =>
  call('approve', { line_id: lineId, undo })
export const reviewStatement = (statementId: string) =>
  call('review', { statement_id: statementId })
export const reopenStatement = (statementId: string, reason: string) =>
  call('reopen', { statement_id: statementId, reason })
export const discardStatement = (statementId: string) =>
  call('discard', { statement_id: statementId })
export const capturePurchase = (
  data: {
    card_id: string
    date: string
    amount_cents: number
    description: string
    splits?: CardSplitDraft[]
    notes?: string
  },
  file?: File | null,
) => call<{ line_id: string }>('capture', withFile({ ...data }, file))
export const dropCapture = (lineId: string) => call('drop_capture', { line_id: lineId })
export const cancelPlan = (planId: string) => call('plan_cancel', { plan_id: planId })
export const convertOldPayment = (transactionId: string, cardAccountId: string) =>
  call<{ transaction_id: string }>('convert_old', {
    transaction_id: transactionId,
    card_account_id: cardAccountId,
  })
export const resettleCard = (accountId: string) => call('settle', { account_id: accountId })

export const cardFileUrl = (
  rec: { id: string; collectionId?: string; collectionName?: string },
  file: string,
  token: string,
) => pb.files.getURL(rec as never, file, { token })

/** Abre o arquivo protegido (comprovante ou PDF da fatura) numa aba nova. */
export async function openCardFile(
  rec: { id: string; collectionId?: string; collectionName?: string },
  file?: string,
) {
  if (!file) return
  const token = await pb.files.getToken()
  window.open(cardFileUrl(rec, file, token), '_blank', 'noopener')
}

/** Lê o arquivo como base64 (sem o prefixo data:) para a IA ler o PDF. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

export interface CardMemberOption {
  id: string
  user_id: string
  display_name?: string
}

/** Pessoas com acesso ao sistema, para escolher quem usa cada cartão. */
export const listMembersForCards = (churchId: string) =>
  pb.collection('church_members').getFullList<CardMemberOption>({
    filter: pb.filter('church_id = {:c} && is_active = true', { c: churchId }),
    fields: 'id,user_id,display_name',
    sort: 'display_name',
  })
