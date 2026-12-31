import { ClientResponseError } from 'pocketbase'

export type FieldErrors = Record<string, string>

export function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const errors: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (
      detail &&
      typeof detail === 'object' &&
      'message' in detail &&
      typeof (detail as { message: unknown }).message === 'string'
    ) {
      errors[field] = (detail as { message: string }).message
    }
  }
  return errors
}

/** Códigos de validação do PocketBase em português, para mostrar embaixo do campo. */
const CODE_MESSAGES: Record<string, string> = {
  validation_required: 'Preencha este campo.',
  validation_invalid_email: 'E-mail inválido.',
  validation_invalid_url: 'Endereço inválido.',
  validation_invalid_number: 'Número inválido.',
  validation_invalid_date: 'Data inválida.',
  validation_min_text_constraint: 'Texto curto demais.',
  validation_max_text_constraint: 'Texto longo demais.',
  validation_min_greater_equal_than_required: 'Valor pequeno demais.',
  validation_max_less_equal_than_required: 'Valor grande demais.',
  validation_missing_rel_records: 'Escolha uma opção da lista.',
  validation_invalid_value: 'Valor inválido.',
  validation_not_unique: 'Já existe um cadastro com este valor.',
  validation_values_mismatch: 'Os valores não conferem.',
  validation_file_size_limit: 'Arquivo grande demais.',
  validation_invalid_mime_type: 'Tipo de arquivo não aceito.',
}

/** Erros por campo, já em português (o que o hook escreveu em português passa como está). */
export function fieldErrorsPt(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const out: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (!detail || typeof detail !== 'object') continue
    const d = detail as { code?: unknown; message?: unknown }
    const msg = typeof d.message === 'string' ? d.message : ''
    const code = typeof d.code === 'string' ? d.code : ''
    out[field] =
      (/[áéíóúãõçê]/i.test(msg) ? msg : '') ||
      CODE_MESSAGES[code] ||
      'Confira este campo.'
  }
  return out
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ClientResponseError)) {
    return (
      portugueseServerMessage(error instanceof Error ? error.message : '') ||
      'Algo deu errado. Tente de novo.'
    )
  }
  const msgs = Object.values(extractFieldErrors(error))
  if (msgs.length > 0) {
    const pt = msgs.map(portugueseServerMessage).filter(Boolean)
    return pt.length ? pt.join(' ') : 'Confira os campos e tente de novo.'
  }
  return portugueseServerMessage(error.message) || 'Algo deu errado. Tente de novo.'
}

/** Mensagens padrão do PocketBase (em inglês) e como mostrar para a igreja. */
const PB_MESSAGES: [RegExp, string][] = [
  [/failed to authenticate/i, 'E-mail ou senha incorretos.'],
  [/requested resource wasn.t found|not found/i, 'Não encontramos esse registro. Ele pode ter sido apagado.'],
  [/only (admins|superusers)|not allowed|forbidden|requires valid record authorization/i, 'Você não tem permissão para fazer isso.'],
  [/failed to (create|update|delete) record|validation/i, 'Não foi possível salvar. Confira os campos e tente de novo.'],
  [/too many requests/i, 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'],
  [/something went wrong|unexpected error|internal/i, 'Algo deu errado no servidor. Nada foi alterado; tente de novo.'],
  [/failed to fetch|network|load failed|abort/i, 'Sem conexão com o servidor. Confira a internet e tente de novo.'],
]

/**
 * Deixa uma mensagem do servidor pronta para o usuário: as do PocketBase em inglês
 * viram português; as escritas pelos hooks do LouvorFlow (já em português) passam.
 * Devolve '' quando a mensagem é técnica demais para mostrar.
 */
export function portugueseServerMessage(message?: string): string {
  const m = (message || '').trim()
  if (!m) return ''
  for (const [re, text] of PB_MESSAGES) if (re.test(m) && !/[áéíóúãõçê]/i.test(m)) return text
  // Inglês sem tradução conhecida: melhor a mensagem genérica de quem chamou
  if (!/[áéíóúãõçê]/i.test(m) && /\b(the|is|are|failed|invalid|missing|cannot|must)\b/i.test(m)) return ''
  return m
}
