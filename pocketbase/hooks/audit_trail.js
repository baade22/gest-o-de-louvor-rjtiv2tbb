// Histórico de quem apagou o quê e de quem entrou (red team 2026-12-29).
//
// Antes, apagar uma ficha, música, culto ou evento não deixava rastro. Agora toda exclusão
// feita pela API nas coleções abaixo grava em audit_logs (EXCLUIU) quem apagou, o que era
// (nome ou título) e o IP. Cada login com senha ou código grava LOGIN com o IP e o método.
// audit_logs só é lido por quem tem admin.pessoas.ver (ou MASTER) e ninguém cria nem apaga
// pela API (0040).
//
// JSVM: tudo dentro do handler.

onRecordDeleteRequest(
  (e) => {
    const rec = e.record
    const churchId = rec.getString('church_id')
    let label = ''
    for (const f of ['name', 'title', 'display_name', 'description', 'email']) {
      try {
        label = rec.getString(f)
      } catch (_) {}
      if (label) break
    }
    let ip = ''
    try {
      ip = e.realIP()
    } catch (_) {}
    e.next()
    if (!churchId || !e.auth) return
    try {
      const log = new Record($app.findCollectionByNameOrId('audit_logs'))
      log.set('church_id', churchId)
      if (e.auth.collection().name === 'users') log.set('user_id', e.auth.id)
      log.set('action', 'EXCLUIU')
      log.set('entity_type', e.collection.name)
      log.set('entity_id', rec.id)
      log.set('details', {
        by_name: e.auth.getString('name') || e.auth.email(),
        label: String(label).slice(0, 200),
        ip: ip,
      })
      $app.save(log)
    } catch (err) {
      console.log('audit_trail: não gravou a exclusão: ' + err)
    }
  },
  'people',
  'people_relations',
  'people_events',
  'people_signups',
  'songs',
  'events',
  'event_songs',
  'church_events',
  'church_event_registrations',
  'church_groups',
  'media_assets',
  'church_members',
  'access_profiles',
  'assemblies',
  'site_pages',
  'site_highlights',
  'whatsapp_campaigns',
  'whatsapp_contacts',
  'whatsapp_lists',
  'fin_bills',
  'fin_categories',
  'fin_accounts',
  'fin_campaigns',
  'event_tasks',
)

onRecordAuthRequest((e) => {
  e.next()
  if (e.collection.name !== 'users') return
  try {
    const rows = $app.findRecordsByFilter(
      'church_members',
      'user_id = {:u} && is_active = true',
      '',
      1,
      0,
      { u: e.record.id },
    )
    if (!rows.length) return // contas do app do membro e quem não é da equipe
    let ip = ''
    try {
      ip = e.realIP()
    } catch (_) {}
    let ua = ''
    try {
      // No evento de login e.request não existe no JSVM; o cabeçalho vem pelo requestInfo
      ua = String(e.requestInfo().headers['user_agent'] || '').slice(0, 200)
    } catch (_) {}
    const log = new Record($app.findCollectionByNameOrId('audit_logs'))
    log.set('church_id', rows[0].getString('church_id'))
    log.set('user_id', e.record.id)
    log.set('action', 'LOGIN')
    log.set('entity_type', 'users')
    log.set('entity_id', e.record.id)
    log.set('details', {
      by_name: e.record.getString('name') || e.record.email(),
      method: String(e.authMethod || ''),
      ip: ip,
      user_agent: ua,
    })
    $app.save(log)
  } catch (err) {
    console.log('audit_trail: não gravou o login: ' + err)
  }
})
