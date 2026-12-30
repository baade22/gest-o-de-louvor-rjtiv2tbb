// Envios automáticos de relatórios do Financeiro (pedido do Pedro, 07/12/2026)
//
// Regras (fin_report_rules, migração 0116), cada envio em fin_report_sends:
// - SEMANAL: no dia e hora escolhidos (Brasília), o relatório da última semana fechada
//   (segunda a domingo).
// - MES_FECHADO: quando o mês é fechado. Se quem fechou não foi o MASTER, o envio espera o
//   MASTER confirmar (status AGUARDANDO_MASTER). Mês reaberto e fechado de novo = "versão
//   corrigida".
// - LEMBRETE_FECHAMENTO: no dia escolhido, se o mês passado ainda não fechou, avisa o que
//   está travando (contagem sem 2ª conferência, extrato sem conciliar). Só texto.
//
// O PDF é a mesma folha do "Imprimir / PDF" da tela Relatórios: o serviço "relatorios" da
// VPS (deploy/whatsapp/relatorios) abre a página /imprimir/relatorio num Chromium sem tela e
// devolve o PDF e o resumo. A página entra com um código de uso único (vale 5 minutos) que
// ela troca por uma sessão curta de quem criou a regra (MASTER). Só conta o conciliado,
// igual à tela.
//
// Destinatários: na hora do envio o servidor confere de novo se cada pessoa ainda tem
// Relatórios (financeiro.relatorios.ver) e a congregação da regra. Quem não tem fica de fora,
// anotado no envio. Canal: WhatsApp (fila normal); sem celular ou com o WhatsApp
// desconectado, e-mail com o link do PDF.
//
// Fica em lib/ (sem .pb.js) para o PocketBase não carregar como hook.

const REPORTS = {
  dre: 'D.R.E. - Demonstração do Resultado do Período',
  cashflow: 'Fluxo de Caixa',
  trial: 'Balancete',
  availability: 'Disponibilidades',
  bills: 'Contas Pagas e Recebidas',
  contributions: 'Relatório de Contribuições',
}
const KINDS = ['SEMANAL', 'MES_FECHADO', 'LEMBRETE_FECHAMENTO']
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
const BRT = 3 * 3600 * 1000
const MAX_ATTEMPTS = 3

const pad = (n) => String(n).padStart(2, '0')
const pbDate = (ms) => new Date(ms).toISOString().replace('T', ' ')
const parseTs = (s) => (s ? new Date(String(s).replace(' ', 'T')).getTime() || 0 : 0)

function brtNow(ms) {
  const b = new Date((ms || Date.now()) - BRT)
  const ymd = b.getUTCFullYear() + '-' + pad(b.getUTCMonth() + 1) + '-' + pad(b.getUTCDate())
  return {
    ymd: ymd,
    ym: ymd.slice(0, 7),
    day: b.getUTCDate(),
    hour: b.getUTCHours(),
    weekday: b.getUTCDay(),
  }
}

function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function shiftMonth(ym, delta) {
  const i = Number(ym.slice(0, 4)) * 12 + (Number(ym.slice(5, 7)) - 1) + delta
  return Math.floor(i / 12) + '-' + pad((i % 12) + 1)
}

function monthBounds(ym) {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate()
  return { from: ym + '-01', to: ym + '-' + pad(last) }
}

/** Última semana fechada (segunda a domingo) antes de hoje. */
function lastClosedWeek(todayYmd) {
  const w = new Date(todayYmd + 'T12:00:00Z').getUTCDay()
  const sunday = addDays(todayYmd, -(w === 0 ? 7 : w))
  return { from: addDays(sunday, -6), to: sunday }
}

const dm = (ymd) => ymd.slice(8, 10) + '/' + ymd.slice(5, 7)
const dmy = (ymd) => dm(ymd) + '/' + ymd.slice(0, 4)

function periodLabel(from, to) {
  const b = monthBounds(from.slice(0, 7))
  if (b.from === from && b.to === to) {
    const m = MONTHS[Number(from.slice(5, 7)) - 1]
    return m.charAt(0).toUpperCase() + m.slice(1) + ' de ' + from.slice(0, 4)
  }
  return 'Semana de ' + dm(from) + ' a ' + dmy(to)
}

function list(collection, filter, params, sort, limit) {
  try {
    return $app.findRecordsByFilter(collection, filter, sort || '', limit || 0, 0, params || {})
  } catch (_) {
    return []
  }
}

function parseList(s) {
  try {
    const v = JSON.parse(s || '[]')
    return Array.isArray(v) ? v : []
  } catch (_) {
    return []
  }
}

function activeMember(churchId, userId) {
  const rows = list(
    'church_members',
    'church_id = {:c} && user_id = {:u} && is_active = true',
    { c: churchId, u: userId },
    '',
    1,
  )
  return rows.length ? rows[0] : null
}

function isMaster(churchId, userId) {
  const m = userId ? activeMember(churchId, userId) : null
  return !!m && m.getString('role') === 'MASTER'
}

/**
 * A pessoa pode receber este envio? MASTER sempre. Os outros precisam da tela Relatórios
 * (ou do Fechamento, para o lembrete) e da congregação da regra (todas = '*').
 */
function canReceive(member, kind, congregation) {
  if (!member || !member.getBool('is_active')) return 'sem acesso à igreja'
  if (member.getString('role') === 'MASTER') return ''
  const perms = parseList(member.getString('permissions'))
  const keys =
    kind === 'LEMBRETE_FECHAMENTO'
      ? ['financeiro.fechamento.ver', 'financeiro.fechamento.fechar']
      : ['financeiro.relatorios.ver']
  if (!keys.some((k) => perms.indexOf(k) !== -1)) return 'sem acesso a este relatório'
  const cong = parseList(member.getString('cong_financeiro'))
  if (cong.indexOf('*') !== -1) return ''
  if (congregation && cong.indexOf(congregation) !== -1) return ''
  return congregation
    ? 'sem acesso à congregação ' + congregation
    : 'sem acesso a todas as congregações'
}

function baseUrl() {
  const clean = (u) =>
    String(u || '')
      .replace(/\s+/g, '')
      .replace(/\/+$/, '')
  let base = clean($os.getenv('WHATSAPP_MEDIA_BASE_URL'))
  if (!base) {
    try {
      base = clean($app.settings().meta.appURL)
    } catch (_) {}
  }
  return base
}

function churchName(churchId) {
  try {
    const st = $app.findFirstRecordByFilter('fin_settings', 'church_id = {:c}', { c: churchId })
    if (st.getString('legal_name')) return st.getString('legal_name')
  } catch (_) {}
  try {
    return $app.findRecordById('churches', churchId).getString('name')
  } catch (_) {
    return 'Igreja'
  }
}

/** Último mês fechado (FECHADO mais recente) ou ''. */
function lockedUntil(churchId) {
  const rows = list(
    'fin_closings',
    "church_id = {:c} && status = 'FECHADO'",
    { c: churchId },
    '-month,-created',
    1,
  )
  return rows.length ? rows[0].getString('month') : ''
}

function sendExists(ruleId, key) {
  return (
    list(
      'fin_report_sends',
      'rule_id = {:r} && period_key = {:k} && is_test = false',
      { r: ruleId, k: key },
      '',
      1,
    ).length > 0
  )
}

/** Cria o registro do envio. O cron gera o PDF e manda (status GERANDO). */
function createSend(rule, opts) {
  const col = $app.findCollectionByNameOrId('fin_report_sends')
  const send = new Record(col)
  const kind = rule.getString('kind')
  send.set('church_id', rule.getString('church_id'))
  send.set('rule_id', rule.id)
  send.set('rule_name', rule.getString('name'))
  send.set('kind', kind)
  send.set('report', kind === 'LEMBRETE_FECHAMENTO' ? '' : rule.getString('report'))
  send.set(
    'title',
    kind === 'LEMBRETE_FECHAMENTO'
      ? 'Lembrete de fechamento'
      : REPORTS[rule.getString('report')] || 'Relatório',
  )
  send.set('period_from', opts.from)
  send.set('period_to', opts.to)
  send.set('period_key', opts.key)
  send.set('congregation', rule.getString('congregation'))
  send.set('status', opts.status || 'GERANDO')
  send.set('version', opts.version || 1)
  send.set('is_test', !!opts.test)
  send.set('attempts', 0)
  if (opts.requestedBy) send.set('requested_by', opts.requestedBy)
  if (opts.closedByName) send.set('closed_by_name', opts.closedByName)
  $app.save(send)
  return send
}

/** Período que o "Enviar teste para mim" usa. */
function testPeriod(rule) {
  const now = brtNow()
  const kind = rule.getString('kind')
  if (kind === 'SEMANAL') {
    const w = lastClosedWeek(now.ymd)
    return { from: w.from, to: w.to, key: 'S' + w.from }
  }
  const locked = lockedUntil(rule.getString('church_id'))
  const ym = kind === 'MES_FECHADO' && locked ? locked : shiftMonth(now.ym, -1)
  const b = monthBounds(ym)
  return { from: b.from, to: b.to, key: (kind === 'MES_FECHADO' ? 'M' : 'L') + ym }
}

// ---------- Mensagens ----------

function queueWhatsApp(churchId, phone, name, text, refId, media) {
  const msg = new Record($app.findCollectionByNameOrId('whatsapp_messages'))
  msg.set('church_id', churchId)
  msg.set('kind', 'RELATORIO')
  msg.set('phone', phone)
  msg.set('name', name)
  msg.set('text', text.slice(0, 4000))
  msg.set('status', 'FILA')
  msg.set('attempts', 0)
  msg.set('ref_id', refId)
  if (media) {
    msg.set('media_type', 'DOCUMENTO')
    msg.set('media_url', media.url)
    msg.set('file_name', media.name)
  }
  msg.set('send_after', new Date().toISOString())
  $app.save(msg)
}

function sendEmail(churchId, address, subject, text, link) {
  const settings = $app.settings()
  if (!settings.smtp.enabled || !address) return false
  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    )
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1e293b">' +
    text
      .split('\n')
      .map((l) =>
        esc(l)
          .replace(/\*([^*]+)\*/g, '<b>$1</b>')
          .replace(/_([^_]+)_/g, '<i>$1</i>'),
      )
      .join('<br>') +
    (link
      ? '<p style="margin-top:18px"><a href="' +
        esc(link) +
        '" style="background:#059669;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Baixar o PDF</a></p>'
      : '') +
    '</div>'
  $app.newMailClient().send(
    new MailerMessage({
      from: {
        address: settings.meta.senderAddress,
        name: settings.meta.senderName || churchName(churchId),
      },
      to: [{ address: address }],
      subject: subject,
      html: html,
    }),
  )
  return true
}

function whatsAppOpen(churchId) {
  if (!String($os.getenv('WHATSAPP_API_URL') || '').trim()) return false
  try {
    const st = $app.findFirstRecordByFilter('whatsapp_settings', 'church_id = {:c}', {
      c: churchId,
    })
    return st.getString('status') === 'open' && !!st.getString('instance')
  } catch (_) {
    return false
  }
}

/** Manda para cada pessoa pelo WhatsApp (ou e-mail). Devolve o resultado por pessoa. */
function deliver(churchId, members, text, subject, refId, media, link) {
  const waOpen = whatsAppOpen(churchId)
  const out = []
  for (const m of members) {
    const name = m.name || m.member.getString('display_name') || ''
    const row = { member_id: m.member.id, name: name, channel: '', status: '', reason: '' }
    if (m.reason) {
      row.status = 'FORA'
      row.reason = m.reason
      out.push(row)
      continue
    }
    const phone = m.member.getString('phone').replace(/\D/g, '')
    try {
      if (waOpen && phone.length >= 10) {
        queueWhatsApp(churchId, phone.length <= 11 ? '55' + phone : phone, name, text, refId, media)
        row.channel = 'WHATSAPP'
        row.status = 'NA_FILA'
      } else {
        let email = ''
        try {
          email = $app.findRecordById('users', m.member.getString('user_id')).getString('email')
        } catch (_) {}
        if (sendEmail(churchId, email, subject, text, link)) {
          row.channel = 'EMAIL'
          row.status = 'ENVIADO'
        } else {
          row.status = 'FORA'
          row.reason =
            phone.length >= 10
              ? 'WhatsApp da igreja desconectado e e-mail não configurado'
              : 'sem celular e sem e-mail'
        }
      }
    } catch (err) {
      row.status = 'ERRO'
      row.reason = String(err).slice(0, 200)
    }
    out.push(row)
  }
  return out
}

/** Destinatários do envio, cada um com o motivo de ficar de fora ('' = recebe). */
function recipientsOf(send, rule) {
  const churchId = send.getString('church_id')
  const kind = send.getString('kind')
  const cong = send.getString('congregation')
  let ids = []
  if (send.getBool('is_test')) {
    const me = activeMember(churchId, send.getString('requested_by'))
    ids = me ? [me.id] : []
  } else if (rule) {
    ids = rule.getStringSlice('recipients')
  }
  const out = []
  for (const id of ids) {
    let member = null
    try {
      member = $app.findRecordById('church_members', id)
    } catch (_) {}
    if (!member || member.getString('church_id') !== churchId) continue
    let name = member.getString('display_name')
    if (!name) {
      try {
        name = $app.findRecordById('users', member.getString('user_id')).getString('name')
      } catch (_) {}
    }
    out.push({ member: member, name: name, reason: canReceive(member, kind, cong) })
  }
  return out
}

/** O que trava o fechamento do mês (para o lembrete e o aviso da semana). */
function pendingOf(churchId, from, to, congregation) {
  const params = {
    c: churchId,
    s: from + ' 00:00:00.000Z',
    e: addDays(to, 1) + ' 00:00:00.000Z',
    g: congregation,
  }
  const cong = congregation ? ' && account_id.congregation = {:g}' : ''
  const counts = list(
    'fin_counts',
    "church_id = {:c} && status = 'CONTADO' && date >= {:s} && date < {:e}" + cong,
    params,
  ).length
  const lines = list(
    'fin_bank_lines',
    "church_id = {:c} && status = 'PENDENTE' && date >= {:s} && date < {:e}" + cong,
    params,
  ).length
  return { counts: counts, lines: lines }
}

// ---------- Geração do PDF ----------

/** Quem a página de impressão "é": quem criou a regra, se ainda for MASTER; senão outro MASTER. */
function renderUser(send, rule) {
  const churchId = send.getString('church_id')
  const candidates = []
  if (send.getBool('is_test')) candidates.push(send.getString('requested_by'))
  if (rule) candidates.push(rule.getString('created_by'))
  for (const id of candidates) if (id && isMaster(churchId, id)) return id
  const masters = list(
    'church_members',
    "church_id = {:c} && role = 'MASTER' && is_active = true && user_id != ''",
    { c: churchId },
    'created',
    1,
  )
  return masters.length ? masters[0].getString('user_id') : ''
}

function headerOf(res, name) {
  const h = res.headers || {}
  let v = h[name] || h[name.toLowerCase()]
  if (v && typeof v === 'object' && v.length !== undefined) v = v[0]
  return v ? String(v) : ''
}

/** Chama o serviço de PDF. Devolve { bytes, title, summary }. */
function render(send) {
  const base = baseUrl()
  if (!base) throw new Error('Falta o endereço público do servidor (WHATSAPP_MEDIA_BASE_URL).')
  const api = String($os.getenv('RELATORIOS_API_URL') || 'http://relatorios:8092')
    .replace(/\s+/g, '')
    .replace(/\/+$/, '')
  const key = String(
    $os.getenv('RELATORIOS_API_KEY') || $os.getenv('WHATSAPP_API_KEY') || '',
  ).trim()
  const code = $security.randomString(48)
  send.set('render_code_hash', $security.sha256(code))
  send.set('render_expires', pbDate(Date.now() + 5 * 60 * 1000))
  $app.save(send)
  let res = null
  try {
    res = $http.send({
      url: api + '/render',
      method: 'POST',
      body: JSON.stringify({ url: base + '/imprimir/relatorio#' + code }),
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      timeout: 150,
    })
  } catch (err) {
    throw new Error('O serviço de PDF não respondeu (' + String(err).slice(0, 200) + ')')
  }
  if (res.statusCode !== 200) {
    let msg = ''
    try {
      msg = res.json && res.json.error ? res.json.error : ''
    } catch (_) {}
    throw new Error(
      'O serviço de PDF recusou (código ' + res.statusCode + ')' + (msg ? ': ' + msg : ''),
    )
  }
  let info = {}
  try {
    info = JSON.parse(decodeURIComponent(headerOf(res, 'X-Report-Info'))) || {}
  } catch (_) {}
  return { bytes: res.body, title: String(info.title || ''), summary: info.summary || [] }
}

// ---------- Processar um envio ----------

function process(send) {
  const churchId = send.getString('church_id')
  const kind = send.getString('kind')
  const from = send.getString('period_from')
  const to = send.getString('period_to')
  const cong = send.getString('congregation')
  let rule = null
  try {
    rule = $app.findRecordById('fin_report_rules', send.getString('rule_id'))
  } catch (_) {}
  if (!rule && !send.getBool('is_test')) {
    send.set('status', 'CANCELADO')
    send.set('error', 'A regra foi apagada.')
    $app.save(send)
    return
  }
  send.set('attempts', send.getInt('attempts') + 1)
  const recipients = recipientsOf(send, rule)
  const church = churchName(churchId)
  const period = periodLabel(from, to)
  const lines = []
  if (send.getBool('is_test'))
    lines.push('_Teste do envio automático: "' + send.getString('rule_name') + '"_', '')

  if (kind === 'LEMBRETE_FECHAMENTO') {
    const ym = from.slice(0, 7)
    const locked = lockedUntil(churchId)
    const p = pendingOf(churchId, from, to, '')
    lines.push('*Fechamento de ' + period.toLowerCase() + '*')
    lines.push(church)
    lines.push('')
    if (locked && locked >= ym) {
      lines.push('O mês já está fechado. Nada a fazer.')
    } else {
      lines.push('O mês ainda não foi fechado.')
      if (p.counts) lines.push('• ' + p.counts + ' contagem(ns) do culto sem a 2ª conferência')
      if (p.lines) lines.push('• ' + p.lines + ' movimento(s) do extrato sem conciliar')
      if (!p.counts && !p.lines) lines.push('Está tudo conferido: só falta fechar.')
      const base = baseUrl()
      if (base) lines.push('', 'Abrir o fechamento: ' + base + '/financeiro/fechamento')
    }
    const text = lines.join('\n')
    send.set('message', text)
    send.set(
      'recipients_result',
      deliver(churchId, recipients, text, 'Fechamento de ' + period, send.id, null, ''),
    )
    send.set('status', 'ENVIADO')
    send.set('sent_at', pbDate(Date.now()))
    send.set('render_expires', '')
    $app.save(send)
    return
  }

  if (!recipients.some((r) => !r.reason)) {
    send.set('status', 'ERRO')
    send.set(
      'error',
      'Ninguém da lista pode receber este relatório (confira o acesso de cada pessoa).',
    )
    send.set(
      'recipients_result',
      recipients.map((r) => ({
        member_id: r.member.id,
        name: r.name,
        status: 'FORA',
        reason: r.reason,
      })),
    )
    $app.save(send)
    return
  }

  const out = render(send)
  if (!out.bytes || !out.bytes.length)
    throw new Error('O serviço de PDF devolveu um arquivo vazio.')
  const title = out.title || send.getString('title')
  const fileName =
    (title + ' ' + period)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9 -]/g, '')
      .trim()
      .replace(/[\s-]+/g, '-') + '.pdf'
  const mediaKey = $security.randomString(40)
  send.set('pdf', $filesystem.fileFromBytes(out.bytes, fileName))
  send.set('title', title)
  send.set('media_key', mediaKey)
  const summary = (Array.isArray(out.summary) ? out.summary : []).map(String).slice(0, 12)
  send.set('summary', summary.join('\n'))
  send.set('render_code_hash', '')
  $app.save(send)

  if (send.getInt('version') > 1)
    lines.push('*Versão corrigida* (o mês foi reaberto e fechado de novo)', '')
  lines.push('*' + title + '*')
  lines.push(church + ' · ' + period + (cong ? ' · ' + cong : ''))
  if (summary.length) {
    lines.push('')
    for (const s of summary) lines.push('• ' + s)
  }
  if (kind === 'SEMANAL') {
    const p = pendingOf(churchId, from, to, cong)
    if (p.lines) {
      lines.push(
        '',
        '⚠️ ' +
          p.lines +
          ' movimento(s) do extrato desta semana ainda sem conciliar: quando forem conciliados, os números mudam.',
      )
    }
  }
  if (kind === 'MES_FECHADO') {
    const who = send.getString('closed_by_name')
    if (who) lines.push('', 'Mês fechado por ' + who + '.')
  }
  lines.push('', 'O relatório completo está no PDF.')
  const text = lines.join('\n')
  const link = baseUrl() + '/backend/v1/public/report-pdf/' + send.id + '/' + mediaKey
  send.set('message', text)
  send.set(
    'recipients_result',
    deliver(
      churchId,
      recipients,
      text,
      title + ' · ' + period,
      send.id,
      { url: link, name: fileName },
      link,
    ),
  )
  send.set('status', 'ENVIADO')
  send.set('error', '')
  send.set('sent_at', pbDate(Date.now()))
  send.set('render_expires', '')
  $app.save(send)
}

function processSafe(send) {
  try {
    process(send)
  } catch (err) {
    try {
      const fresh = $app.findRecordById('fin_report_sends', send.id)
      const attempts = Math.max(fresh.getInt('attempts'), send.getInt('attempts'))
      fresh.set('attempts', attempts)
      fresh.set('render_code_hash', '')
      fresh.set('error', String(err && err.message ? err.message : err).slice(0, 1000))
      if (attempts >= MAX_ATTEMPTS) {
        fresh.set('status', 'ERRO')
      } else {
        // Tenta de novo daqui a 5, 10 minutos
        fresh.set('render_expires', pbDate(Date.now() + attempts * 5 * 60 * 1000))
      }
      $app.save(fresh)
    } catch (_) {}
  }
}

/** Avisa os MASTER que um mês fechado por outra pessoa espera a confirmação do envio. */
function notifyMasters(send) {
  const churchId = send.getString('church_id')
  const masters = list(
    'church_members',
    "church_id = {:c} && role = 'MASTER' && is_active = true",
    { c: churchId },
  )
  const base = baseUrl()
  const period = periodLabel(send.getString('period_from'), send.getString('period_to'))
  const text =
    '*' +
    period +
    ' foi fechado' +
    (send.getString('closed_by_name') ? ' por ' + send.getString('closed_by_name') : '') +
    '*\n' +
    'O envio automático "' +
    send.getString('rule_name') +
    '" espera a sua confirmação.' +
    (base ? '\n\nConfirmar: ' + base + '/financeiro/envios' : '')
  deliver(
    churchId,
    masters.map((m) => ({ member: m, name: m.getString('display_name'), reason: '' })),
    text,
    'Confirmar envio: ' + send.getString('rule_name'),
    send.id,
    null,
    '',
  )
}

// ---------- Agenda (cron a cada minuto) ----------

function tick() {
  const now = brtNow()
  const rules = list('fin_report_rules', 'is_active = true', {})
  for (const rule of rules) {
    const kind = rule.getString('kind')
    try {
      if (kind === 'SEMANAL') {
        if (now.weekday !== rule.getInt('weekday') || now.hour < rule.getInt('hour')) continue
        const w = lastClosedWeek(now.ymd)
        const key = 'S' + w.from
        if (!sendExists(rule.id, key)) createSend(rule, { from: w.from, to: w.to, key: key })
      } else if (kind === 'LEMBRETE_FECHAMENTO') {
        if (now.day !== (rule.getInt('month_day') || 5) || now.hour < rule.getInt('hour')) continue
        const ym = shiftMonth(now.ym, -1)
        const key = 'L' + ym
        if (sendExists(rule.id, key)) continue
        const locked = lockedUntil(rule.getString('church_id'))
        if (locked && locked >= ym) continue
        const b = monthBounds(ym)
        createSend(rule, { from: b.from, to: b.to, key: key })
      }
    } catch (err) {
      $app.logger().warn('report rule tick failed', 'rule', rule.id, 'error', String(err))
    }
  }

  const due = list(
    'fin_report_sends',
    "status = 'GERANDO' && attempts < {:max} && (render_expires = '' || render_expires < {:now})",
    { max: MAX_ATTEMPTS, now: pbDate(Date.now()) },
    'created',
    3,
  )
  for (const send of due) processSafe(send)
}

// ---------- Fechamento do mês ----------

function onClosing(closing, before) {
  const churchId = closing.getString('church_id')
  const month = closing.getString('month')
  const key = 'M' + month
  const status = closing.getString('status')
  if (status === 'REABERTO' && before === 'FECHADO') {
    for (const s of list(
      'fin_report_sends',
      "church_id = {:c} && period_key = {:k} && status = 'AGUARDANDO_MASTER'",
      { c: churchId, k: key },
    )) {
      s.set('status', 'CANCELADO')
      s.set('error', 'O mês foi reaberto antes da confirmação.')
      $app.save(s)
    }
    return
  }
  if (status !== 'FECHADO' || before === 'FECHADO') return
  const closedBy = closing.getString('closed_by')
  const byMaster = isMaster(churchId, closedBy)
  const b = monthBounds(month)
  const rules = list(
    'fin_report_rules',
    "church_id = {:c} && kind = 'MES_FECHADO' && is_active = true",
    { c: churchId },
  )
  for (const rule of rules) {
    const previous = list(
      'fin_report_sends',
      'rule_id = {:r} && period_key = {:k} && is_test = false',
      { r: rule.id, k: key },
    )
    // Já tem um esperando (ou gerando) para este mês: não duplica
    if (
      previous.some((s) => ['AGUARDANDO_MASTER', 'GERANDO'].indexOf(s.getString('status')) !== -1)
    ) {
      continue
    }
    const sent = previous.filter((s) => s.getString('status') === 'ENVIADO').length
    const send = createSend(rule, {
      from: b.from,
      to: b.to,
      key: key,
      version: sent + 1,
      status: byMaster ? 'GERANDO' : 'AGUARDANDO_MASTER',
      closedByName: closing.getString('closed_by_name'),
    })
    if (!byMaster) {
      try {
        notifyMasters(send)
      } catch (err) {
        $app.logger().warn('report confirm notice failed', 'error', String(err))
      }
    }
  }
}

// ---------- Validação da regra (tela do MASTER) ----------

function validateRule(rec, auth, original) {
  const churchId = rec.getString('church_id')
  if (!isMaster(churchId, auth.id))
    throw new ForbiddenError('Só o MASTER mexe nos envios automáticos.')
  const kind = rec.getString('kind')
  if (KINDS.indexOf(kind) === -1) throw new BadRequestError('Tipo de envio desconhecido.')
  if (kind !== 'LEMBRETE_FECHAMENTO' && !REPORTS[rec.getString('report')]) {
    throw new BadRequestError('Escolha o relatório.')
  }
  if (!String(rec.getString('name')).trim()) throw new BadRequestError('Dê um nome ao envio.')
  const ids = rec.getStringSlice('recipients')
  for (const id of ids) {
    let m = null
    try {
      m = $app.findRecordById('church_members', id)
    } catch (_) {}
    if (!m || m.getString('church_id') !== churchId) {
      throw new BadRequestError('Um dos destinatários não é desta igreja.')
    }
  }
  if (original) {
    rec.set('church_id', original.getString('church_id'))
    rec.set('created_by', original.getString('created_by'))
    rec.set('created_by_name', original.getString('created_by_name'))
  } else {
    rec.set('created_by', auth.id)
    rec.set('created_by_name', auth.getString('name') || auth.getString('email'))
  }
}

module.exports = {
  REPORTS: REPORTS,
  brtNow: brtNow,
  lastClosedWeek: lastClosedWeek,
  monthBounds: monthBounds,
  shiftMonth: shiftMonth,
  periodLabel: periodLabel,
  canReceive: canReceive,
  isMaster: isMaster,
  activeMember: activeMember,
  createSend: createSend,
  testPeriod: testPeriod,
  processSafe: processSafe,
  tick: tick,
  onClosing: onClosing,
  validateRule: validateRule,
  renderUser: renderUser,
  pbDate: pbDate,
  parseTs: parseTs,
}
