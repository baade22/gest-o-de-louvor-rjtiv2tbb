// Tipos do módulo Financeiro. Valores sempre em centavos (inteiros).

import type { Person as MemberPerson } from './index'
import type { CardLineKind } from '@/lib/cardStatement'

export type FinDirection = 'ENTRADA' | 'SAIDA'
/** Transferência tira de uma conta e põe em outra; não é entrada nem saída. */
export type FinTransactionType = FinDirection | 'TRANSFERENCIA'
export type FinAccountKind = 'CAIXA' | 'BANCO' | 'APLICACAO' | 'CARTAO' | 'PLATAFORMA' | 'OUTRA'
export type FinPaymentMethod =
  | 'DINHEIRO'
  | 'PIX'
  | 'CARTAO'
  | 'TRANSFERENCIA'
  | 'BOLETO'
  | 'CHEQUE'
  | 'OUTRO'
export type FinTransactionStatus = 'CONFIRMADO' | 'ESTORNADO'

interface BaseRecord {
  id: string
  church_id: string
  created: string
  updated: string
}

/** Pessoa da igreja: a mesma ficha da Membresia; o Financeiro usa o CPF e o arquivamento. */
export type Person = MemberPerson & { document?: string; is_active: boolean }

export interface FinAccount extends BaseRecord {
  name: string
  kind: FinAccountKind
  bank_name?: string
  agency?: string
  account_number?: string
  /** Dígito da conta. */
  account_digit?: string
  /** Código reduzido (atalho de digitação, como no Eklesia). */
  short_code?: string
  /** Chaves PIX da conta, uma por linha. */
  pix_keys?: string
  opening_balance_cents: number
  opening_date?: string
  /** Limite de crédito do banco (cheque especial): até quanto a conta pode ficar negativa. */
  credit_limit_cents?: number
  /** Congregação dona da conta (ex.: Aldeia); vazio = da igreja toda. */
  congregation?: string
  /** Conta no plano do contador, para a exportação contábil. */
  accounting_code?: string
  /** Saldo mínimo que a tesouraria quer manter; o fluxo de caixa avisa abaixo dele. */
  min_balance_cents?: number
  // ---- Cartão de crédito (kind CARTAO, migração 0120) ----
  card_brand?: string
  closing_day?: number
  due_day?: number
  /** Conta do banco que paga a fatura. */
  pay_account_id?: string
  autodebit?: boolean
  /** Compra a partir deste valor precisa de comprovante (ou motivo). 0 = não pede. */
  receipt_required_above_cents?: number
  /** Compra a partir deste valor precisa de aprovação. 0 = não pede. */
  approval_above_cents?: number
  card_fee_category_id?: string
  card_interest_category_id?: string
  card_iof_category_id?: string
  card_cashback_category_id?: string
  is_active: boolean
}

export interface FinCategory extends BaseRecord {
  name: string
  direction: FinDirection
  /** Grupo do plano de contas (sempre um grupo totalizador). */
  parent_id?: string
  /** Grupo totalizador: só soma as categorias de dentro; não recebe lançamento. */
  is_group?: boolean
  /** Código reduzido (atalho de digitação, como no Eklesia). */
  short_code?: string
  is_contribution: boolean
  /** Conta no plano do contador, para a exportação contábil. */
  accounting_code?: string
  is_active: boolean
}

export interface FinCostCenter extends BaseRecord {
  name: string
  is_active: boolean
}

export interface FinSupplier extends BaseRecord {
  name: string
  document?: string
  pix_key?: string
  phone?: string
  notes?: string
  is_active: boolean
}

export interface FinTransaction extends BaseRecord {
  type: FinTransactionType
  date: string
  amount_cents: number
  description?: string
  account_id: string
  /** Conta de destino, só em transferências. */
  to_account_id?: string
  /** Contagem do culto que gerou o lançamento. */
  count_id?: string
  /** Conta a pagar ou a receber que o lançamento quitou. */
  bill_id?: string
  /** Desconto e juros/multa da baixa de um título. */
  discount_cents?: number
  interest_cents?: number
  /** Movimento do extrato com que o lançamento foi conciliado. */
  bank_line_id?: string
  /** Transferência: movimento do extrato da conta de destino */
  to_bank_line_id?: string
  /** CPF/CNPJ (só dígitos) de quem pagou, vindo do extrato */
  payer_doc?: string
  /** Nome de quem pagou, como o banco mandou */
  payer_name?: string
  category_id?: string
  cost_center_id?: string
  /** Campanha para a qual a entrada (ou saída) conta. */
  campaign_id?: string
  payment_method?: FinPaymentMethod | ''
  person_id?: string
  is_anonymous: boolean
  supplier_id?: string
  event_id?: string
  attachment?: string
  notes?: string
  status: FinTransactionStatus
  void_reason?: string
  created_by: string
  /** Quem lançou e quem alterou por último (gravados pelo servidor, migração 0121). */
  created_by_name?: string
  updated_by_name?: string
  /** Compra no cartão: linha da fatura e parte dela (criado pelo servidor, migração 0120). */
  card_line_id?: string
  card_split_id?: string
  /** Data da compra no cartão (a data do lançamento é a do pagamento da fatura). */
  purchase_date?: string
  /** Estorno de compra: entrada que desconta a despesa da mesma categoria. */
  is_refund?: boolean
  expand?: {
    account_id?: FinAccount
    to_account_id?: FinAccount
    category_id?: FinCategory
    cost_center_id?: FinCostCenter
    person_id?: Person
    supplier_id?: FinSupplier
    event_id?: { id: string; title: string; date: string }
    campaign_id?: FinCampaign
    bank_line_id?: FinBankLine
  }
}

export type FinCountStatus = 'CONTADO' | 'APROVADO' | 'CANCELADO'

export interface FinCountEnvelope {
  /** Vazio = envelope sem nome (anônimo). */
  person_id?: string
  category_id: string
  amount_cents: number
}

/** Contagem do culto: uma pessoa conta, outra confere e aprova. */
export interface FinCount extends BaseRecord {
  date: string
  event_id?: string
  account_id: string
  cash_cents: number
  offering_category_id: string
  envelopes: FinCountEnvelope[] | null
  notes?: string
  difference_note?: string
  status: FinCountStatus
  counted_by: string
  approved_by?: string
  approved_at?: string
  counted_by_name?: string
  approved_by_name?: string
  expand?: {
    account_id?: FinAccount
    event_id?: { id: string; title: string; date: string }
  }
}

export type FinBillKind = 'PAGAR' | 'RECEBER'
export type FinBillStatus = 'ABERTO' | 'PAGO' | 'CANCELADO'
export type FinBillDocumentType =
  | 'BOLETO'
  | 'NOTA_FISCAL'
  | 'RECIBO'
  | 'FATURA'
  | 'CONTRATO'
  | 'OUTRO'

/** Conta a pagar (fornecedor) ou a receber (pessoa), com vencimento. A baixa gera o lançamento. */
export interface FinBill extends BaseRecord {
  kind: FinBillKind
  description: string
  amount_cents: number
  due_date: string
  issue_date?: string
  category_id?: string
  cost_center_id?: string
  supplier_id?: string
  person_id?: string
  campaign_id?: string
  /** Conta prevista para pagar ou receber. */
  account_id?: string
  document_type?: FinBillDocumentType | ''
  document_number?: string
  attachment?: string
  notes?: string
  /** Contas criadas juntas pela repetição mensal dividem o mesmo grupo. */
  recurrence_group?: string
  installment?: number
  installments?: number
  status: FinBillStatus
  paid_at?: string
  /** Quanto já entrou ou saiu da conta nas baixas (com juros, sem desconto). */
  paid_amount_cents?: number
  /** Quanto do valor do título já foi quitado; com baixa parcial, falta o resto. */
  settled_cents?: number
  paid_account_id?: string
  /** Lançamento da última baixa. */
  transaction_id?: string
  expand?: {
    category_id?: FinCategory
    supplier_id?: FinSupplier
    person_id?: Person
    account_id?: FinAccount
    paid_account_id?: FinAccount
  }
}

// EXTRATO: movimento só para consulta (conta "só para ver o extrato"), fora da conciliação
export type FinBankLineStatus = 'PENDENTE' | 'CONCILIADO' | 'IGNORADO' | 'EXTRATO'

/** Movimento do extrato bancário importado (OFX). Valor positivo entrou, negativo saiu. */
export interface FinBankLine extends BaseRecord {
  account_id: string
  import_id?: string
  fitid: string
  date: string
  amount_cents: number
  description?: string
  status: FinBankLineStatus
  transaction_id?: string
  reconciled_at?: string
  reconciled_by_name?: string
  /** O que identifica o tipo de movimento (código do banco ou começo da descrição) */
  match_code?: string
  /** Quem pagou ou recebeu, quando o extrato diz */
  counterparty?: string
  /** CPF (11 dígitos) ou CNPJ (14) de quem pagou ou recebeu, quando o banco manda */
  counterparty_doc?: string
  counterparty_name?: string
  expand?: {
    transaction_id?: FinTransaction
  }
}

/** Regra aprendida na conciliação: o que a igreja faz com um tipo de movimento. */
export interface FinReconcileRule {
  id: string
  account_id: string
  direction: FinDirection
  match_code: string
  counterparty: string
  action: 'LANCAR' | 'TRANSFERENCIA' | 'IGNORAR'
  category_id: string
  cost_center_id: string
  campaign_id: string
  person_id: string
  is_anonymous: boolean
  supplier_id: string
  transfer_account_id: string
  payment_method: string
  example: string
  hits: number
  /** Concilia sozinho (alguém ligou) */
  auto: boolean
  auto_count: number
  auto_by_name: string
  last_used_at: string
}

/** Arquivo de extrato importado. */
export interface FinBankImport extends BaseRecord {
  account_id: string
  file_name?: string
  start_date?: string
  end_date?: string
  balance_cents?: number
  balance_date?: string
  has_balance?: boolean
  lines_created?: number
  lines_skipped?: number
  imported_by_name?: string
}

export type FinBankProvider = 'CORA' | 'BRADESCO'
export type FinBankEnvironment = 'PRODUCAO' | 'TESTE'

/** Conta ligada à API do banco. As credenciais ficam no conector bancário, não aqui. */
export interface FinBankConnection extends BaseRecord {
  account_id: string
  provider: FinBankProvider
  environment: FinBankEnvironment
  branch?: string
  account_number?: string
  account_type?: 'CC' | 'CP' | ''
  credential_key?: string
  enabled: boolean
  auto_reconcile: boolean
  initial_days?: number
  // CONCILIAR (padrão) ou VISUALIZAR: só mostra o extrato, sem levar à conciliação
  purpose?: 'CONCILIAR' | 'VISUALIZAR' | ''
  // Movimentos antes desta data ficam só no extrato
  reconcile_from?: string
  // Histórico pedido: desde uma data ou o máximo que o banco devolver
  history_from?: string
  history_max?: boolean
  // Situação, gravada só pelo servidor
  history_loaded_from?: string
  history_done_for?: string
  last_sync_at?: string
  last_status?: 'OK' | 'ERRO' | ''
  last_error?: string
  balance_cents?: number
  available_cents?: number
  // Aplicações do banco (ex.: Invest Fácil), fora do saldo da conta-corrente
  invested_cents?: number
  // Conta do financeiro que recebe as aplicações (fundo do Bradesco, ex.: Fundo Max DI)
  invest_account_id?: string
  balance_at?: string
  has_balance?: boolean
  last_created?: number
  last_auto_reconciled?: number
  sync_requested_at?: string
}

export type FinClosingStatus = 'FECHADO' | 'REABERTO'

export interface FinClosingAccount {
  id: string
  name: string
  kind: FinAccountKind
  congregation?: string
  opening_cents: number
  income_cents: number
  expense_cents: number
  closing_cents: number
}

export interface FinClosingSummary {
  accounts: FinClosingAccount[]
  totals: { opening: number; income: number; expense: number; closing: number }
}

/** Item da conferência do fechamento: blocking impede fechar; warning só avisa. */
export interface FinClosingItem {
  key: string
  level: 'ok' | 'warning' | 'blocking' | 'info'
  title: string
  detail: string
  count: number
  link?: string
  /** O que o item contou, um por linha (o servidor manda até 100). */
  rows?: FinClosingRow[]
}

export interface FinClosingRow {
  id: string
  /** AAAA-MM-DD */
  date: string
  account_id: string
  /** Conta onde falta o movimento (ou a conta do lançamento). */
  account: string
  description: string
  kind: string
  /** Entrada positiva, saída negativa; na diferença de saldo, banco menos LouvorFlow. */
  cents: number
}

export interface FinClosing extends BaseRecord {
  month: string
  status: FinClosingStatus
  notes?: string
  summary?: FinClosingSummary
  checklist?: FinClosingItem[]
  closed_by?: string
  closed_by_name?: string
  closed_at?: string
  reopened_by_name?: string
  reopened_at?: string
  reopen_reason?: string
}

export interface FinClosingCheck {
  month: string
  /** Primeiro mês conferido (o seguinte ao último fechado); vazio = desde o início. */
  from_month: string
  /** Último mês fechado; vazio = nenhum. */
  locked_until: string
  can_close: boolean
  problems: string[]
  items: FinClosingItem[]
  summary: FinClosingSummary
}

/** Quem assina os relatórios (ex.: Tesoureira, Pastor presidente). */
export interface FinSigner extends BaseRecord {
  name: string
  title?: string
  document?: string
  is_active: boolean
}

export type FinAuditStatus = 'APROVADO' | 'RESSALVA' | 'RESPONDIDA'

/** Auditoria de um lançamento pelo conselho fiscal (gravada só pelo hook finance_audit.js). */
export interface FinAudit extends BaseRecord {
  transaction_id: string
  month: string
  status: FinAuditStatus
  approved_by?: string
  approved_by_name?: string
  approved_at?: string
  /** "updated" do lançamento na aprovação; se mudou depois, a aprovação não vale mais. */
  tx_updated?: string
}

export interface FinAuditComment extends BaseRecord {
  audit_id: string
  month: string
  kind: 'RESSALVA' | 'RESPOSTA' | 'APROVACAO'
  text: string
  author_id: string
  author_name: string
  author_role: string
}

/** Dados da igreja que saem no informe anual de contribuições (um registro por igreja). */
export interface FinSettings extends BaseRecord {
  legal_name?: string
  cnpj?: string
  address?: string
  city?: string
  /** Texto do rodapé do informe. */
  statement_note?: string
  /** PIX da igreja, para o QR das campanhas e o cartaz. */
  pix_key_type?: 'CPF_CNPJ' | 'TELEFONE' | 'EMAIL' | 'ALEATORIA' | ''
  pix_key?: string
  /** Nome de quem recebe, como o banco mostra (até 25 letras). */
  pix_name?: string
  pix_city?: string
}

export type FinCampaignStatus = 'ATIVA' | 'ENCERRADA'
export type FinCampaignColor = 'TEAL' | 'INDIGO' | 'ORANGE' | 'ROSE' | 'SKY' | 'AMBER'

/** Campanha: arrecadação com meta e prazo (reforma, missões, congresso). */
export interface FinCampaign extends BaseRecord {
  name: string
  description?: string
  goal_cents?: number
  start_date?: string
  end_date?: string
  /** Vazio = a igreja toda. */
  congregation?: string
  color?: FinCampaignColor | ''
  status: FinCampaignStatus
  /** Tem página de doação aberta (sem login) com o QR do PIX. */
  is_public?: boolean
}

/** O que a página pública de doação recebe (hook finance_public.js). */
export interface PublicCampaign {
  id: string
  name: string
  description: string
  goal_cents: number
  raised_cents: number
  participants: number
  end_date: string
  color: FinCampaignColor | ''
  church_name: string
  pix: { key: string; key_type: FinSettings['pix_key_type']; name: string; city: string } | null
}

/** Linha do orçamento anual: previsto de uma categoria no ano (gravada só pelo hook). */
export interface FinBudget extends BaseRecord {
  year: number
  /** Vazio = igreja toda. */
  congregation?: string
  category_id: string
  amount_cents: number
}

/** Conjunto de credenciais de um banco cadastrado em Integrações (só o resumo). */
export interface BankSecretSet {
  id: string
  kind: FinBankProvider
  environment: FinBankEnvironment
  credential_key: string
  summary: {
    client_id?: string
    has_secret?: boolean
    /** Client ID da API Pix (Bradesco), mascarado; vazio quando não cadastrado. */
    pix_client_id?: string
    has_cert?: boolean
    has_key?: boolean
    cert_fingerprint?: string
  }
  updated: string
  updated_by_name: string
}

export interface BankSecretsInfo {
  /** O servidor tem LOUVORFLOW_CREDENTIALS_KEY: sem ela nada é salvo. */
  encryption_ready: boolean
  /** O servidor tem BANK_SYNC_TOKEN (chave antiga, por variável de ambiente). */
  server_token: boolean
  /** O servidor tem BANK_SYNC_GITHUB_TOKEN e BANK_SYNC_GITHUB_REPO. */
  server_github: boolean
  sets: BankSecretSet[]
  /** Registro de segurança: mudanças, entregas ao conector e senhas erradas (mais novo antes). */
  audit?: BankAuditEntry[]
  connector: {
    has_key: boolean
    key_prefix?: string
    key_created_at?: string
    github_repo: string
    has_github_token: boolean
    updated_by_name?: string
  }
}

export interface BankAuditEntry {
  id: string
  event:
    | 'CREDENCIAL_SALVA'
    | 'CREDENCIAL_APAGADA'
    | 'CHAVE_NOVA'
    | 'GITHUB'
    | 'CONECTOR_LEU'
    | 'CHAVE_INVALIDA'
    | 'SENHA_ERRADA'
  detail: string
  ip: string
  user_name: string
  created: string
}

export interface BankSecretInput {
  kind: FinBankProvider
  environment: FinBankEnvironment
  credential_key?: string
  client_id?: string
  client_secret?: string
  cert?: string
  key?: string
  pix_client_id?: string
  pix_client_secret?: string
}

/** Comprovante de pagamento mandado pelo WhatsApp da igreja (lido pela IA). */
export type FinReceiptStatus =
  | 'RECEBIDO'
  | 'LENDO'
  | 'AGUARDANDO'
  | 'ANALISE'
  | 'CONFIRMANDO'
  | 'CONCILIADO'
  | 'DESCARTADO'

export interface FinReceiptData {
  is_receipt: boolean
  amount_cents: number
  date: string
  method: 'PIX' | 'BOLETO' | 'CARTAO' | 'TRANSFERENCIA' | 'OUTRO'
  payee_name: string
  payee_document: string
  payer_name: string
  transaction_code: string
  description: string
  category_id: string
  notes: string
}

export interface FinReceiptLine {
  id: string
  date: string
  description: string
  amount_cents: number
  status: FinBankLineStatus
  account_name: string
}

export interface FinReceipt {
  id: string
  created: string
  sender_name: string
  sender_phone: string
  caption: string
  mime: string
  has_file: boolean
  status: FinReceiptStatus
  reason: string
  data: FinReceiptData | null
  line: FinReceiptLine | null
  candidates: FinReceiptLine[]
  transaction_id: string
  bill_id: string
  done_by_name: string
  can_retry: boolean
}

export interface FinReceiptSender {
  id: string
  name: string
  phone: string
  is_active: boolean
}

export interface FinReceiptsStatus {
  ai: boolean
  whatsapp: 'SEM_SERVIDOR' | 'DESCONECTADO' | 'CONECTADO'
  webhook_error: string
  // Diagnóstico do recebimento: endereço entregue à Evolution e a última mensagem que chegou
  inbound_base?: string
  inbound_last_at?: string
  inbound_last_note?: string
  counts: Partial<Record<FinReceiptStatus, number>>
  can_edit: boolean
}

// ---- Cartão de crédito (migração 0120) ----

export interface FinCard extends BaseRecord {
  account_id: string
  /** Só os 4 últimos números. */
  last4: string
  kind: 'TITULAR' | 'ADICIONAL' | 'VIRTUAL'
  holder_name?: string
  holder_person_id?: string
  holder_user_id?: string
  own_limit_cents?: number
  notes?: string
  is_active: boolean
}

export type CardStatementStatus = 'CONFERINDO' | 'CONFERIDA'
export type CardPaymentStatus = 'EM_ABERTO' | 'PARCIAL' | 'PAGA'

export interface FinCardStatement extends BaseRecord {
  account_id: string
  reference_month: string
  period_start?: string
  period_end?: string
  closing_date?: string
  due_date: string
  previous_balance_cents: number
  previous_settled_old?: boolean
  payments_cents: number
  purchases_cents: number
  credits_cents: number
  charges_cents: number
  total_cents: number
  minimum_cents: number
  status: CardStatementStatus
  payment_status: CardPaymentStatus
  paid_cents: number
  paid_at?: string
  bill_id?: string
  source?: 'PDF' | 'OFX' | 'CSV' | 'DIGITADA'
  file?: string
  file_name?: string
  imported_by_name?: string
  reviewed_by_name?: string
  reviewed_at?: string
  reopen_reason?: string
  reopened_by_name?: string
  ai_status?: string
  notes?: string
}

export type CardLineStatus = 'AGUARDANDO' | 'PENDENTE' | 'DETALHADA' | 'CONTESTADA' | 'INFO'

export interface CardSplitDraft {
  category_id: string
  cost_center_id?: string
  campaign_id?: string
  supplier_id?: string
  description?: string
  amount_cents: number
}

export interface FinCardLine extends BaseRecord {
  account_id: string
  statement_id?: string
  card_id?: string
  last4?: string
  seq: number
  date: string
  description: string
  merchant_norm?: string
  amount_cents: number
  kind: CardLineKind
  installment?: number
  installments?: number
  plan_id?: string
  plan_pending?: boolean
  currency?: string
  amount_original_cents?: number
  fx_rate?: number
  related_line_id?: string
  status: CardLineStatus
  suggestion?: CardSplitDraft[] | null
  suggest_source?: string
  is_asset?: boolean
  attachment?: string
  receipt_source?: string
  no_receipt_reason?: string
  no_receipt_by_name?: string
  approved_by_name?: string
  approved_at?: string
  dispute_protocol?: string
  captured_by_name?: string
  detailed_by_name?: string
  paid_cents: number
  notes?: string
}

export interface FinCardSplit extends BaseRecord {
  account_id: string
  line_id: string
  seq: number
  category_id?: string
  cost_center_id?: string
  campaign_id?: string
  supplier_id?: string
  description?: string
  amount_cents: number
  paid_cents: number
  purchase_date?: string
}

export interface FinCardPlan extends BaseRecord {
  account_id: string
  last4?: string
  merchant_norm?: string
  description?: string
  purchase_date?: string
  installments: number
  installment_cents: number
  total_cents: number
  last_installment: number
  template?: CardSplitDraft[]
  is_asset?: boolean
  status: 'ATIVO' | 'TERMINADO' | 'CANCELADO'
  created_by_name?: string
}

export interface CardSummary {
  account_id: string
  debt_cents: number
  pending_lines: number
  waiting_lines: number
  disputed_lines: number
  last_statement: null | {
    id: string
    reference_month: string
    due_date: string
    total_cents: number
    status: CardStatementStatus
    payment_status: CardPaymentStatus
    paid_cents: number
  }
}
