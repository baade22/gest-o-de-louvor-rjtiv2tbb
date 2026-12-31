// Painel do banco (/_/) e login de super-admin fechados para a internet (red team 2026-12-29).
//
// O super-admin do PocketBase lê e apaga tudo. Antes, qualquer pessoa chegava na tela de login
// dele. Agora o painel /_/ e as rotas da coleção _superusers (login, código, redefinição de
// senha) só respondem para:
//   - um IP da lista LOUVORFLOW_ADMIN_IPS (no arquivo de ambiente do servidor, separado por
//     vírgula; vazio = nenhum), ou
//   - o IP de um MASTER que confirmou a própria senha no LouvorFlow (Configurações > Igreja >
//     Painel do banco). A liberação vale 60 minutos e fica em admin_panel_unlocks (0117).
// Para qualquer outro IP a resposta é 404, como se o painel não existisse.
//
// O IP vem de e.realIP(): o Caddy acrescenta o IP de quem chamou no X-Forwarded-For e o
// PocketBase lê o último (0042), então quem chama não consegue inventar um IP.
//
// JSVM: tudo dentro do handler (o runtime é isolado; nada do escopo do arquivo é visível).

routerUse(
  new Middleware((e) => {
    let path = ''
    try {
      path = String(e.request.url.path || '')
    } catch (_) {}
    const guarded =
      path === '/_' ||
      path.indexOf('/_/') === 0 ||
      path.indexOf('/api/collections/_superusers/') === 0 ||
      path.indexOf('/api/collections/pbc_3142635823/') === 0
    if (!guarded) return e.next()

    let ip = ''
    try {
      ip = String(e.realIP() || '')
    } catch (_) {}

    let allowed = false
    const fixed = String($os.getenv('LOUVORFLOW_ADMIN_IPS') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (ip && fixed.indexOf(ip) !== -1) allowed = true

    if (!allowed && ip) {
      try {
        const now = Date.now()
        const rows = $app.findRecordsByFilter(
          'admin_panel_unlocks',
          'ip = {:ip} && expires_at > {:now}',
          '-expires_at',
          1,
          0,
          { ip: ip, now: now },
        )
        allowed = rows.length > 0
      } catch (_) {
        allowed = false
      }
    }

    if (!allowed) return e.json(404, { message: 'Não encontrado.' })
    return e.next()
  }, -2),
)

// GET  /backend/v1/admin-panel/unlock  → { ip, unlocked, expires_at }
// POST /backend/v1/admin-panel/unlock  { password, action: 'unlock' | 'lock' }
// Só MASTER ativo. Liberar pede a senha de novo (como as credenciais de banco).
routerAdd(
  'GET',
  '/backend/v1/admin-panel/unlock',
  (e) => {
    let ip = ''
    try {
      ip = String(e.realIP() || '')
    } catch (_) {}
    let isMaster = false
    try {
      isMaster =
        $app.findRecordsByFilter(
          'church_members',
          "user_id = {:u} && is_active = true && role = 'MASTER'",
          '',
          1,
          0,
          { u: e.auth.id },
        ).length > 0
    } catch (_) {}
    if (!isMaster) return e.json(403, { message: 'Só o MASTER libera o painel do banco.' })
    let expires = 0
    try {
      const rows = $app.findRecordsByFilter(
        'admin_panel_unlocks',
        'ip = {:ip} && expires_at > {:now}',
        '-expires_at',
        1,
        0,
        { ip: ip, now: Date.now() },
      )
      if (rows.length) expires = rows[0].getInt('expires_at')
    } catch (_) {}
    return e.json(200, { ip: ip, unlocked: expires > 0, expires_at: expires })
  },
  $apis.requireAuth('users'),
)

routerAdd(
  'POST',
  '/backend/v1/admin-panel/unlock',
  (e) => {
    const MINUTES = 60
    const body = e.requestInfo().body || {}
    const action = String(body.action || 'unlock')
    let ip = ''
    try {
      ip = String(e.realIP() || '')
    } catch (_) {}
    if (!ip) return e.json(400, { message: 'Não deu para saber o endereço deste aparelho.' })

    let membership = null
    try {
      const rows = $app.findRecordsByFilter(
        'church_members',
        "user_id = {:u} && is_active = true && role = 'MASTER'",
        '',
        1,
        0,
        { u: e.auth.id },
      )
      membership = rows.length ? rows[0] : null
    } catch (_) {}
    if (!membership) return e.json(403, { message: 'Só o MASTER libera o painel do banco.' })

    const audit = (what) => {
      try {
        const log = new Record($app.findCollectionByNameOrId('audit_logs'))
        log.set('church_id', membership.getString('church_id'))
        log.set('user_id', e.auth.id)
        log.set('action', what)
        log.set('entity_type', 'admin_panel')
        log.set('entity_id', membership.getString('church_id')) // entity_id é obrigatório em audit_logs
        log.set('details', {
          by_name: e.auth.getString('name') || e.auth.getString('email'),
          ip: ip,
        })
        $app.save(log)
      } catch (_) {}
    }

    if (action === 'lock') {
      try {
        const rows = $app.findRecordsByFilter('admin_panel_unlocks', 'ip = {:ip}', '', 50, 0, {
          ip: ip,
        })
        for (const r of rows) $app.delete(r)
      } catch (_) {}
      audit('PAINEL_BANCO_FECHADO')
      return e.json(200, { ip: ip, unlocked: false, expires_at: 0 })
    }

    const password = String(body.password || '')
    if (!password || !e.auth.validatePassword(password)) {
      audit('PAINEL_BANCO_SENHA_ERRADA')
      return e.json(400, { message: 'Senha incorreta.' })
    }

    // Limpa liberações vencidas
    try {
      const old = $app.findRecordsByFilter(
        'admin_panel_unlocks',
        'expires_at <= {:now}',
        '',
        200,
        0,
        { now: Date.now() },
      )
      for (const r of old) $app.delete(r)
    } catch (_) {}

    const expires = Date.now() + MINUTES * 60000
    const rec = new Record($app.findCollectionByNameOrId('admin_panel_unlocks'))
    rec.set('ip', ip)
    rec.set('user_id', e.auth.id)
    rec.set('user_email', e.auth.email())
    rec.set('expires_at', expires)
    $app.save(rec)
    audit('PAINEL_BANCO_LIBERADO')
    return e.json(200, { ip: ip, unlocked: true, expires_at: expires })
  },
  $apis.requireAuth('users'),
)
