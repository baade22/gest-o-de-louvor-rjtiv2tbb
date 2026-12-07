// Envios automáticos de relatórios do Financeiro (migração 0116, hook finance_report_rules.js)
import pb from '@/lib/pocketbase/client'

export type ReportRuleKind = 'SEMANAL' | 'MES_FECHADO' | 'LEMBRETE_FECHAMENTO'
export type ReportSendStatus = 'AGUARDANDO_MASTER' | 'GERANDO' | 'ENVIADO' | 'ERRO' | 'CANCELADO'

export interface ReportRule {
  id: string
  church_id: string
  name: string
  kind: ReportRuleKind
  report: string
  weekday: number
  hour: number
  month_day: number
  congregation: string
  recipients: string[]
  options: { levels?: string; detail?: string } | null
  is_active: boolean
  created_by_name: string
}

export interface ReportSendRecipient {
  member_id: string
  name: string
  channel: '' | 'WHATSAPP' | 'EMAIL'
  status: 'NA_FILA' | 'ENVIADO' | 'FORA' | 'ERRO'
  reason: string
}

export interface ReportSend {
  id: string
  collectionId: string
  collectionName: string
  rule_id: string
  rule_name: string
  kind: ReportRuleKind
  title: string
  period_from: string
  period_to: string
  congregation: string
  status: ReportSendStatus
  version: number
  is_test: boolean
  pdf: string
  summary: string
  message: string
  recipients_result: ReportSendRecipient[] | null
  error: string
  closed_by_name: string
  confirmed_by_name: string
  sent_at: string
  created: string
}

export interface MemberOption {
  id: string
  display_name: string
  role: string
  phone: string
  permissions: string[] | null
  cong_financeiro: string[] | null
}

export const listReportRules = (churchId: string) =>
  pb.collection('fin_report_rules').getFullList<ReportRule>({
    filter: pb.filter('church_id = {:churchId}', { churchId }),
    sort: 'created',
  })

export const saveReportRule = (data: Partial<ReportRule> & { church_id: string }) =>
  data.id
    ? pb.collection('fin_report_rules').update<ReportRule>(data.id, data)
    : pb.collection('fin_report_rules').create<ReportRule>(data)

export const deleteReportRule = (id: string) => pb.collection('fin_report_rules').delete(id)

export const listReportSends = (churchId: string) =>
  pb.collection('fin_report_sends').getList<ReportSend>(1, 40, {
    filter: pb.filter('church_id = {:churchId}', { churchId }),
    sort: '-created',
  })

export const testReportRule = (ruleId: string) =>
  pb.send<{ id: string }>('/backend/v1/finance/report-rules/test', {
    method: 'POST',
    body: { rule_id: ruleId },
  })

export const decideReportSend = (sendId: string, action: 'confirm' | 'cancel') =>
  pb.send<{ status: ReportSendStatus }>('/backend/v1/finance/report-sends/decide', {
    method: 'POST',
    body: { send_id: sendId, action },
  })

export const listChurchMembersForReports = (churchId: string) =>
  pb.collection('church_members').getFullList<MemberOption>({
    filter: pb.filter('church_id = {:churchId} && is_active = true', { churchId }),
    fields: 'id,display_name,role,phone,permissions,cong_financeiro',
    sort: 'display_name',
  })

/** Link do PDF de um envio (arquivo protegido: pede um token curto). */
export async function reportSendPdfUrl(send: ReportSend) {
  const token = await pb.files.getToken()
  return pb.files.getURL(send, send.pdf, { token })
}

/**
 * Por que a pessoa não recebe (igual ao servidor, que confere de novo na hora do envio).
 * '' = recebe.
 */
export function receiveBlock(m: MemberOption, kind: ReportRuleKind, congregation: string) {
  if (m.role === 'MASTER') return ''
  const perms = m.permissions || []
  const keys =
    kind === 'LEMBRETE_FECHAMENTO'
      ? ['financeiro.fechamento.ver', 'financeiro.fechamento.fechar']
      : ['financeiro.relatorios.ver']
  if (!keys.some((k) => perms.includes(k))) {
    return kind === 'LEMBRETE_FECHAMENTO' ? 'sem acesso ao Fechamento' : 'sem acesso a Relatórios'
  }
  const cong = m.cong_financeiro || []
  if (cong.includes('*') || (congregation && cong.includes(congregation))) return ''
  return congregation
    ? `sem acesso à congregação ${congregation}`
    : 'sem acesso a todas as congregações'
}
