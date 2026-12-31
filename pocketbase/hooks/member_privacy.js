// Privacidade no app do membro (LGPD, revisão de design etapa 6, 31/12/2026)
//
// GET /backend/v1/member/my-data?slug=
//   Devolve uma cópia do que a igreja guarda sobre a pessoa logada: a ficha (sem as
//   observações internas da secretaria e do acompanhamento), família, grupos, linha do
//   tempo e inscrições em eventos. As contribuições ficam em "Minhas contribuições".
//   Cada pedido fica em audit_logs (BAIXOU_MEUS_DADOS).
routerAdd(
  'GET',
  '/backend/v1/member/my-data',
  (e) => {
    const q = e.requestInfo().query || {}
    const slug = String(q.slug || '')
      .trim()
      .toLowerCase()
    let churchId = ''
    let churchName = ''
    try {
      const list = slug
        ? $app.findRecordsByFilter('site_settings', 'published = true && slug = {:s}', '', 1, 0, {
            s: slug,
          })
        : $app.findRecordsByFilter('site_settings', 'published = true', 'created', 1, 0)
      if (list.length) churchId = list[0].getString('church_id')
    } catch (_) {}
    if (!churchId) return e.json(404, { message: 'Site não encontrado.' })
    try {
      churchName = $app.findRecordById('churches', churchId).getString('name')
    } catch (_) {}

    const uid = e.auth.id
    let person = null
    try {
      const list = $app.findRecordsByFilter('people', 'church_id = {:c} && user_id = {:u}', '', 1, 0, {
        c: churchId,
        u: uid,
      })
      person = list.length ? list[0] : null
    } catch (_) {}
    if (!person) {
      const m = /^m([a-z0-9]{15})@membros\.invalid$/.exec(String(e.auth.email()).toLowerCase())
      if (m) {
        try {
          const p = $app.findRecordById('people', m[1])
          if (p.getString('church_id') === churchId) person = p
        } catch (_) {}
      }
    }
    if (!person) return e.json(404, { message: 'Sua conta ainda não tem ficha nesta igreja.' })

    const day = (r, f) => (r.getString(f) || '').substring(0, 10)
    const FIELDS = [
      ['name', 'Nome'],
      ['birth_date', 'Nascimento', 'date'],
      ['gender', 'Sexo'],
      ['marital_status', 'Estado civil'],
      ['wedding_date', 'Casamento', 'date'],
      ['phone', 'Celular'],
      ['email', 'E-mail'],
      ['document', 'CPF'],
      ['rg', 'RG'],
      ['rg_issuer', 'Órgão emissor do RG'],
      ['nationality', 'Nacionalidade'],
      ['profession', 'Profissão'],
      ['zip_code', 'CEP'],
      ['address', 'Endereço'],
      ['neighborhood', 'Bairro'],
      ['city', 'Cidade'],
      ['state', 'UF'],
      ['congregation', 'Congregação'],
      ['status', 'Situação'],
      ['roll_number', 'Nº de rol'],
      ['conversion_date', 'Conversão', 'date'],
      ['baptism_date', 'Batismo', 'date'],
      ['admission_date', 'Membro desde', 'date'],
      ['admission_type', 'Forma de admissão'],
      ['church_office', 'Cargo na igreja'],
      ['skills', 'Dons e habilidades'],
    ]
    const ficha = []
    for (const f of FIELDS) {
      let v = f[2] === 'date' ? day(person, f[0]) : person.getString(f[0])
      if (v === '[]') v = ''
      ficha.push({ label: f[1], value: v })
    }

    const safe = (fn) => {
      try {
        return fn()
      } catch (_) {
        return []
      }
    }
    const family = safe(() =>
      $app
        .findRecordsByFilter('people_relations', 'person_id = {:p}', '', 100, 0, { p: person.id })
        .map((r) => {
          let name = ''
          try {
            name = $app.findRecordById('people', r.getString('relative_id')).getString('name')
          } catch (_) {}
          return { relation: r.getString('kind'), name: name }
        }),
    )
    const groups = safe(() =>
      $app
        .findRecordsByFilter('church_group_members', 'person_id = {:p}', '', 100, 0, { p: person.id })
        .map((r) => {
          let name = ''
          try {
            name = $app.findRecordById('church_groups', r.getString('group_id')).getString('name')
          } catch (_) {}
          return { name: name, role: r.getString('role') }
        }),
    )
    const timeline = safe(() =>
      $app
        .findRecordsByFilter('people_events', 'person_id = {:p}', '-date', 200, 0, { p: person.id })
        .map((r) => ({ date: day(r, 'date'), title: r.getString('title'), kind: r.getString('kind') })),
    )
    const registrations = safe(() =>
      $app
        .findRecordsByFilter('church_event_registrations', 'person_id = {:p}', '-created', 200, 0, {
          p: person.id,
        })
        .map((r) => {
          let title = ''
          let when = ''
          try {
            const ev = $app.findRecordById('church_events', r.getString('event_id'))
            title = ev.getString('title')
            when = day(ev, 'starts_on')
          } catch (_) {}
          return { event: title, date: when, attended: r.getBool('attended') }
        }),
    )

    try {
      const log = new Record($app.findCollectionByNameOrId('audit_logs'))
      log.set('church_id', churchId)
      log.set('user_id', uid)
      log.set('action', 'BAIXOU_MEUS_DADOS')
      log.set('entity_type', 'people')
      log.set('entity_id', person.id)
      log.set('details', { by_name: person.getString('name') })
      $app.save(log)
    } catch (err) {
      console.log('member_privacy: não gravou o registro: ' + err)
    }

    return e.json(200, {
      church: churchName,
      generated_at: new Date().toISOString(),
      ficha: ficha,
      family: family,
      groups: groups,
      timeline: timeline,
      registrations: registrations,
    })
  },
  $apis.requireAuth('users'),
)
