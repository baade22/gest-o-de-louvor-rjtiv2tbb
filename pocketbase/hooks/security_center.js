// Central de segurança da conta (revisão de UX/UI, etapa 3, 31/12/2026).
//
// GET  /backend/v1/security/me?church_id=...
//      -> { mfa: { required, active }, logins: [...], password_changed_at, devices_30d }
//      Os acessos vêm de audit_logs (LOGIN, gravado por audit_trail.js), só os da própria
//      conta. audit_logs continua fechado pela API para quem não é MASTER nem cuida das
//      pessoas; esta rota devolve a cada um só o que é dele.
// POST /backend/v1/security/logout-others  { church_id }
//      Troca a chave dos tokens da conta (tokenKey): todo aparelho conectado com a conta sai
//      na hora. Devolve um token novo só para este aparelho continuar entrando. Grava
//      SAIU_DOS_APARELHOS em audit_logs.
// Toda troca de senha (o PocketBase troca o tokenKey junto) grava SENHA_ALTERADA.
//
// JSVM: tudo dentro do handler.

routerAdd(
  'GET',
  '/backend/v1/security/me',
  (e) => {
    const churchId = String(e.request.url.query().get('church_id') || '')
    if (!churchId) return e.json(400, { message: 'church_id é obrigatório' })
    const uid = e.auth.id
    const rows = $app.findRecordsByFilter(
      'church_members',
      'church_id = {:c} && user_id = {:u} && is_active = true',
      '',
      1,
      0,
      { c: churchId, u: uid },
    )
    if (!rows.length) return e.json(403, { message: 'Você não faz parte desta igreja.' })
    const m = rows[0]
    const required =
      m.getString('role') === 'MASTER' || m.getString('permissions').indexOf('"financeiro.') !== -1
    let active = false
    try {
      active = !!$app.findCollectionByNameOrId('users').mfa.enabled
    } catch (_) {}

    const logs = $app.findRecordsByFilter(
      'audit_logs',
      "church_id = {:c} && user_id = {:u} && (action = 'LOGIN' || action = 'SENHA_ALTERADA' || action = 'SAIU_DOS_APARELHOS')",
      '-created',
      60,
      0,
      { c: churchId, u: uid },
    )
    const logins = []
    let passwordAt = ''
    let logoutAt = ''
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000
    const devices = {}
    for (const r of logs) {
      const action = r.getString('action')
      const at = r.getString('created')
      if (action === 'SENHA_ALTERADA') {
        if (!passwordAt) passwordAt = at
        continue
      }
      if (action === 'SAIU_DOS_APARELHOS') {
        if (!logoutAt) logoutAt = at
        continue
      }
      let d = {}
      try {
        d = JSON.parse(r.getString('details') || '{}') || {}
      } catch (_) {}
      const ua = String(d.user_agent || '')
      if (Date.parse(at.replace(' ', 'T')) >= since && ua) devices[ua] = true
      if (logins.length < 20)
        logins.push({
          at: at,
          ip: String(d.ip || ''),
          method: String(d.method || ''),
          user_agent: ua,
        })
    }
    return e.json(200, {
      mfa: { required: required, active: active && required },
      logins: logins,
      password_changed_at: passwordAt,
      logout_others_at: logoutAt,
      devices_30d: Object.keys(devices).length,
    })
  },
  $apis.requireAuth('users'),
)

routerAdd(
  'POST',
  '/backend/v1/security/logout-others',
  (e) => {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {}
    const churchId = String(body.church_id || '')
    const user = $app.findRecordById('users', e.auth.id)
    user.refreshTokenKey()
    $app.save(user)
    let token = ''
    try {
      token = user.newAuthToken()
    } catch (err) {
      return e.json(500, { message: 'Os outros aparelhos saíram, mas entre de novo neste.' })
    }
    let isMember = false
    if (churchId) {
      // Só grava no histórico de uma igreja de que a conta é membro (isolamento, 2026-12-31)
      try {
        $app.findFirstRecordByFilter(
          'church_members',
          'church_id = {:c} && user_id = {:u} && is_active = true',
          { c: churchId, u: user.id },
        )
        isMember = true
      } catch (_) {}
    }
    if (isMember) {
      try {
        let ip = ''
        try {
          ip = e.realIP()
        } catch (_) {}
        const log = new Record($app.findCollectionByNameOrId('audit_logs'))
        log.set('church_id', churchId)
        log.set('user_id', user.id)
        log.set('action', 'SAIU_DOS_APARELHOS')
        log.set('entity_type', 'users')
        log.set('entity_id', user.id)
        log.set('details', { by_name: user.getString('name') || user.email(), ip: ip })
        $app.save(log)
      } catch (_) {}
    }
    return e.json(200, { token: token, record: user })
  },
  $apis.requireAuth('users'),
)

onRecordUpdateRequest((e) => {
  let before = ''
  try {
    before = e.record.original().getString('tokenKey')
  } catch (_) {}
  e.next()
  try {
    if (!before || e.record.getString('tokenKey') === before) return
    const rows = $app.findRecordsByFilter(
      'church_members',
      'user_id = {:u} && is_active = true',
      '',
      1,
      0,
      { u: e.record.id },
    )
    if (!rows.length) return
    let ip = ''
    try {
      ip = e.realIP()
    } catch (_) {}
    const log = new Record($app.findCollectionByNameOrId('audit_logs'))
    log.set('church_id', rows[0].getString('church_id'))
    if (e.auth && e.auth.collection().name === 'users') log.set('user_id', e.record.id)
    log.set('action', 'SENHA_ALTERADA')
    log.set('entity_type', 'users')
    log.set('entity_id', e.record.id)
    log.set('details', {
      by_name: e.record.getString('name') || e.record.email(),
      ip: ip,
      by_self: !!(e.auth && e.auth.id === e.record.id),
    })
    $app.save(log)
  } catch (err) {
    console.log('security_center: não gravou a troca de senha: ' + err)
  }
}, 'users')

// Rascunho da conciliação (migração 0122): grava quem mexeu por último e confere o formato.
onRecordCreateRequest((e) => {
  const check = () => {
    let items = null
    try {
      items = JSON.parse(e.record.getString('items') || '{}')
    } catch (_) {
      return 'Rascunho inválido.'
    }
    if (!items || typeof items !== 'object' || Array.isArray(items)) return 'Rascunho inválido.'
    const keys = Object.keys(items)
    if (keys.length > 3000) return 'Rascunho grande demais.'
    for (const k of keys) {
      const v = items[k]
      if (!v || typeof v !== 'object' || typeof v.label !== 'string' || !v.target)
        return 'Rascunho inválido.'
    }
    return ''
  }
  const err = check()
  if (err) throw new BadRequestError(err)
  let name = ''
  try {
    name = e.auth.getString('name') || e.auth.email() || ''
  } catch (_) {}
  e.record.set('updated_by_name', String(name).slice(0, 120))
  e.next()
}, 'fin_reconcile_drafts')

onRecordUpdateRequest((e) => {
  let items = null
  try {
    items = JSON.parse(e.record.getString('items') || '{}')
  } catch (_) {
    throw new BadRequestError('Rascunho inválido.')
  }
  if (!items || typeof items !== 'object' || Array.isArray(items))
    throw new BadRequestError('Rascunho inválido.')
  const keys = Object.keys(items)
  if (keys.length > 3000) throw new BadRequestError('Rascunho grande demais.')
  for (const k of keys) {
    const v = items[k]
    if (!v || typeof v !== 'object' || typeof v.label !== 'string' || !v.target)
      throw new BadRequestError('Rascunho inválido.')
  }
  let name = ''
  try {
    name = e.auth.getString('name') || e.auth.email() || ''
  } catch (_) {}
  e.record.set('updated_by_name', String(name).slice(0, 120))
  e.next()
}, 'fin_reconcile_drafts')

// ---- Confirmar a identidade em ações de risco (etapa 4, 31/12/2026) ----
// POST /backend/v1/security/confirm { password, church_id?, purpose?, detail? }
//      Confere a senha da conta e libera ações de risco por 5 minutos (guardado na memória do
//      servidor; se o servidor reiniciar, pede de novo). 5 senhas erradas seguidas travam a
//      confirmação por 15 minutos. purpose 'exportar_membros' grava EXPORTOU_MEMBROS.
// Exigem a confirmação recente (conferido aqui no servidor, não só na tela):
//   - estornar um lançamento (fin_transactions vira ESTORNADO);
//   - mudar a chave Pix da igreja (fin_settings pix_*), que também grava PIX_ALTERADO.
routerAdd(
  'POST',
  '/backend/v1/security/confirm',
  (e) => {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {}
    const uid = e.auth.id
    const store = $app.store()
    const now = Date.now()
    const failKey = 'reauth_fail:' + uid
    const fail = store.get(failKey) || { n: 0, until: 0, last: 0 }
    if (fail.until && fail.until > now)
      return e.json(429, {
        message: 'Muitas senhas erradas. Espere 15 minutos e tente de novo.',
      })
    const user = $app.findRecordById('users', uid)
    const password = String(body.password || '')
    if (!password || !user.validatePassword(password)) {
      const n = (now - (fail.last || 0) > 15 * 60 * 1000 ? 0 : fail.n || 0) + 1
      store.set(failKey, { n: n, last: now, until: n >= 5 ? now + 15 * 60 * 1000 : 0 })
      return e.json(400, { message: 'Senha incorreta.' })
    }
    store.remove(failKey)
    const until = now + 5 * 60 * 1000
    store.set('reauth:' + uid, until)

    const purpose = String(body.purpose || '')
    const churchId = String(body.church_id || '')
    if (purpose === 'exportar_membros' && churchId) {
      try {
        const rows = $app.findRecordsByFilter(
          'church_members',
          'church_id = {:c} && user_id = {:u} && is_active = true',
          '',
          1,
          0,
          { c: churchId, u: uid },
        )
        if (rows.length) {
          const log = new Record($app.findCollectionByNameOrId('audit_logs'))
          log.set('church_id', churchId)
          log.set('user_id', uid)
          log.set('action', 'EXPORTOU_MEMBROS')
          log.set('entity_type', 'people')
          log.set('entity_id', churchId)
          log.set('details', {
            by_name: user.getString('name') || user.email(),
            label: String(body.detail || '').slice(0, 200),
          })
          $app.save(log)
        }
      } catch (err) {
        console.log('security_center: não gravou a exportação: ' + err)
      }
    }
    return e.json(200, { until: until })
  },
  $apis.requireAuth('users'),
)

onRecordUpdateRequest((e) => {
  let before = ''
  try {
    before = e.record.original().getString('status')
  } catch (_) {}
  if (before !== 'ESTORNADO' && e.record.getString('status') === 'ESTORNADO' && e.auth) {
    const until = $app.store().get('reauth:' + e.auth.id) || 0
    if (!(until > Date.now()))
      throw new ForbiddenError('Confirme a sua senha para estornar este lançamento.')
  }
  e.next()
}, 'fin_transactions')

const pixGuard = (e) => {
  const FIELDS = ['pix_key', 'pix_key_type', 'pix_name', 'pix_city']
  let orig = null
  try {
    orig = e.record.original()
  } catch (_) {}
  const was = (f) => (orig && orig.id ? orig.getString(f) : '')
  // Conta como mudança do Pix: a chave mudou, ou, havendo chave, o tipo, o nome ou a cidade
  const changed = FIELDS.filter((f) => e.record.getString(f) !== was(f)).filter(
    (f) => f === 'pix_key' || e.record.getString('pix_key') !== '',
  )
  if (changed.length && e.auth) {
    const until = $app.store().get('reauth:' + e.auth.id) || 0
    if (!(until > Date.now()))
      throw new ForbiddenError('Confirme a sua senha para mudar a chave Pix da igreja.')
  }
  e.next()
  if (!changed.length || !e.auth) return
  try {
    const log = new Record($app.findCollectionByNameOrId('audit_logs'))
    log.set('church_id', e.record.getString('church_id'))
    log.set('user_id', e.auth.id)
    log.set('action', 'PIX_ALTERADO')
    log.set('entity_type', 'fin_settings')
    log.set('entity_id', e.record.id)
    const key = e.record.getString('pix_key')
    log.set('details', {
      by_name: e.auth.getString('name') || e.auth.email(),
      // Só o fim da chave nova, para conferir sem expor
      label: key ? '…' + key.slice(-4) : '(sem chave)',
    })
    $app.save(log)
  } catch (_) {}
}
onRecordCreateRequest(pixGuard, 'fin_settings')
onRecordUpdateRequest(pixGuard, 'fin_settings')
