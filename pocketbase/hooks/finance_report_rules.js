// Envios automáticos de relatórios do Financeiro (migração 0116). A lógica fica em
// lib/report_sends.js; aqui só os gatilhos:
// - cron a cada minuto: regras com hora marcada e envios esperando o PDF;
// - fechamento/reabertura do mês (fin_closings);
// - conferência das regras que o MASTER grava;
// - rotas: teste, confirmar/cancelar, página de impressão (código de uso único) e PDF.

cronAdd('finance_report_rules', '* * * * *', () => {
  require(`${__hooks}/lib/report_sends.js`).tick()
})

onRecordAfterCreateSuccess((e) => {
  e.next()
  try {
    require(`${__hooks}/lib/report_sends.js`).onClosing(e.record, '')
  } catch (err) {
    $app.logger().warn('report sends on closing failed', 'error', String(err))
  }
}, 'fin_closings')

onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    const orig = e.record.original()
    require(`${__hooks}/lib/report_sends.js`).onClosing(
      e.record,
      orig ? orig.getString('status') : '',
    )
  } catch (err) {
    $app.logger().warn('report sends on closing failed', 'error', String(err))
  }
}, 'fin_closings')

onRecordCreateRequest((e) => {
  if (!e.auth) throw new UnauthorizedError('Não autorizado')
  require(`${__hooks}/lib/report_sends.js`).validateRule(e.record, e.auth, null)
  e.next()
}, 'fin_report_rules')

onRecordUpdateRequest((e) => {
  if (!e.auth) throw new UnauthorizedError('Não autorizado')
  require(`${__hooks}/lib/report_sends.js`).validateRule(e.record, e.auth, e.record.original())
  e.next()
}, 'fin_report_rules')

// "Enviar teste para mim": gera agora (em até 1 minuto) só para quem pediu
routerAdd(
  'POST',
  '/backend/v1/finance/report-rules/test',
  (e) => {
    const lib = require(`${__hooks}/lib/report_sends.js`)
    const body = e.requestInfo().body || {}
    let rule = null
    try {
      rule = $app.findRecordById('fin_report_rules', String(body.rule_id || ''))
    } catch (_) {}
    if (!rule) return e.json(404, { message: 'Envio não encontrado.' })
    if (!lib.isMaster(rule.getString('church_id'), e.auth.id)) {
      return e.json(403, { message: 'Só o MASTER testa os envios automáticos.' })
    }
    const p = lib.testPeriod(rule)
    const send = lib.createSend(rule, {
      from: p.from,
      to: p.to,
      key: p.key,
      test: true,
      requestedBy: e.auth.id,
    })
    return e.json(200, { id: send.id })
  },
  $apis.requireAuth(),
)

// Confirmar (ou cancelar) o envio de um mês que outra pessoa fechou
routerAdd(
  'POST',
  '/backend/v1/finance/report-sends/decide',
  (e) => {
    const lib = require(`${__hooks}/lib/report_sends.js`)
    const body = e.requestInfo().body || {}
    let send = null
    try {
      send = $app.findRecordById('fin_report_sends', String(body.send_id || ''))
    } catch (_) {}
    if (!send) return e.json(404, { message: 'Envio não encontrado.' })
    if (!lib.isMaster(send.getString('church_id'), e.auth.id)) {
      return e.json(403, { message: 'Só o MASTER confirma o envio.' })
    }
    if (send.getString('status') !== 'AGUARDANDO_MASTER') {
      return e.json(400, { message: 'Este envio não está esperando confirmação.' })
    }
    const who = e.auth.getString('name') || e.auth.getString('email')
    if (body.action === 'cancel') {
      send.set('status', 'CANCELADO')
      send.set('error', 'Cancelado por ' + who)
    } else {
      send.set('status', 'GERANDO')
      send.set('confirmed_by_name', who)
      send.set('confirmed_at', lib.pbDate(Date.now()))
    }
    $app.save(send)
    return e.json(200, { status: send.getString('status') })
  },
  $apis.requireAuth(),
)

// Página de impressão (/imprimir/relatorio#código), aberta pelo serviço de PDF da VPS.
// Troca o código de uso único (5 minutos) por uma sessão de 10 minutos de um MASTER e
// devolve o que imprimir. Sem código válido, nada.
routerAdd('POST', '/backend/v1/public/report-render/claim', (e) => {
  const lib = require(`${__hooks}/lib/report_sends.js`)
  const body = e.requestInfo().body || {}
  const code = String(body.code || '')
  if (code.length < 40) return e.json(404, { message: 'Código inválido.' })
  let send = null
  try {
    send = $app.findFirstRecordByFilter('fin_report_sends', 'render_code_hash = {:h}', {
      h: $security.sha256(code),
    })
  } catch (_) {}
  if (!send || send.getString('status') !== 'GERANDO') {
    return e.json(404, { message: 'Código inválido.' })
  }
  if (lib.parseTs(send.getString('render_expires')) < Date.now()) {
    return e.json(404, { message: 'Código vencido.' })
  }
  let rule = null
  try {
    rule = $app.findRecordById('fin_report_rules', send.getString('rule_id'))
  } catch (_) {}
  const userId = lib.renderUser(send, rule)
  if (!userId) return e.json(400, { message: 'A igreja não tem nenhum MASTER ativo.' })
  const user = $app.findRecordById('users', userId)
  let options = {}
  try {
    options = rule ? JSON.parse(rule.getString('options') || '{}') || {} : {}
  } catch (_) {}
  const token = user.newStaticAuthToken(10 * 60 * 1000 * 1000 * 1000)
  // A sessão do PDF só lê: o middleware abaixo recusa qualquer gravação com este token
  // (red team, 31/12/2026). O campo do código, já usado, passa a guardar o hash do token.
  send.set('render_code_hash', 'tok:' + $security.sha256(token))
  $app.save(send)
  $app.store().set('render_token_until', Date.now() + 11 * 60 * 1000)
  return e.json(200, {
    token: token,
    record: {
      id: user.id,
      collectionId: user.collection().id,
      collectionName: 'users',
      email: user.getString('email'),
      name: user.getString('name'),
    },
    church_id: send.getString('church_id'),
    report: send.getString('report'),
    from: send.getString('period_from'),
    to: send.getString('period_to'),
    congregation: send.getString('congregation'),
    levels: String(options.levels || ''),
    detail: String(options.detail || ''),
  })
})

// O PDF de um envio, para o WhatsApp (a Evolution baixa daqui) e o link do e-mail.
// Só com a chave do envio; vale 30 dias.
routerAdd('GET', '/backend/v1/public/report-pdf/{id}/{key}', (e) => {
  const lib = require(`${__hooks}/lib/report_sends.js`)
  let send = null
  try {
    send = $app.findRecordById('fin_report_sends', e.request.pathValue('id'))
  } catch (_) {}
  const key = String(e.request.pathValue('key') || '')
  if (!send || !send.getString('pdf') || key.length < 40 || send.getString('media_key') !== key) {
    return e.json(404, { message: 'Arquivo não encontrado.' })
  }
  if (lib.parseTs(send.getString('created')) < Date.now() - 30 * 24 * 3600 * 1000) {
    return e.json(410, { message: 'Este link venceu. Peça o relatório de novo no sistema.' })
  }
  const name = send.getString('pdf')
  const fsys = $app.newFilesystem()
  try {
    e.response.header().set('Cache-Control', 'private, no-store')
    e.response.header().set('X-Robots-Tag', 'noindex')
    fsys.serve(
      e.response,
      e.request,
      send.baseFilesPath() + '/' + name,
      name.replace(/_[a-z0-9]{10}(\.pdf)$/i, '$1'),
    )
  } finally {
    fsys.close()
  }
})

// Sessão do PDF só de leitura: o token entregue pelo claim acima não grava nada (nem
// renova a sessão, que o PocketBase já não deixa para token fixo). Só consulta o banco em
// pedidos que gravam e nos 10 minutos depois de algum PDF.
routerUse(
  new Middleware((e) => {
    const m = String(e.request.method || 'GET').toUpperCase()
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return e.next()
    let tok = ''
    try {
      tok = String(e.request.header.get('Authorization') || '')
        .replace(/^Bearer\s+/i, '')
        .trim()
    } catch (_) {}
    if (!tok) return e.next()
    // Só nos 10 minutos depois de algum PDF (marcado em memória pelo claim) consulta o banco
    let until = 0
    try {
      until = Number($app.store().get('render_token_until') || 0)
    } catch (_) {}
    if (!until || Date.now() > until) return e.next()
    try {
      $app.findFirstRecordByFilter('fin_report_sends', 'render_code_hash = {:h}', {
        h: 'tok:' + $security.sha256(tok),
      })
      return e.json(403, { message: 'Esta sessão só pode ler.' })
    } catch (_) {}
    return e.next()
  }, -1000),
)

// Depois de reiniciar, a marca em memória se perde: vale 11 minutos de novo por segurança
onBootstrap((e) => {
  e.next()
  try {
    $app.store().set('render_token_until', Date.now() + 11 * 60 * 1000)
  } catch (_) {}
})
