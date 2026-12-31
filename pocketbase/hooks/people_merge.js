// Juntar fichas repetidas em Membros (revisão de design, etapa 6, 31/12/2026)
//
// POST /backend/v1/people/merge { church_id, keep_id, drop_id }
//   Passa tudo o que aponta para a ficha `drop_id` (grupos, famílias, inscrições, histórico,
//   assembleias, contribuições, contas e cartões do Financeiro) para a ficha `keep_id`,
//   completa na ficha que fica os campos que estavam vazios e apaga a ficha repetida.
//   Tudo numa transação só: se algo falhar, nada muda.
//
// Quem pode: MASTER, ou quem tem membresia.pessoas.alterar e membresia.pessoas.excluir na
// congregação das duas fichas. Exige a senha confirmada há pouco (security/confirm).
// Os valores do Financeiro não mudam: só o nome de quem contribuiu passa para a outra ficha.
// Grava JUNTOU_FICHAS em audit_logs.
routerAdd(
  'POST',
  '/backend/v1/people/merge',
  (e) => {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {}
    const churchId = String(body.church_id || '')
    const keepId = String(body.keep_id || '')
    const dropId = String(body.drop_id || '')
    if (!churchId || !keepId || !dropId || keepId === dropId)
      return e.json(400, { message: 'Escolha as duas fichas que vão ser juntadas.' })

    let caller = null
    try {
      caller = $app.findFirstRecordByFilter(
        'church_members',
        'church_id = {:c} && user_id = {:u} && is_active = true',
        { c: churchId, u: e.auth.id },
      )
    } catch (_) {}
    if (!caller) return e.json(403, { message: 'Você não faz parte desta igreja.' })

    let keep = null
    let drop = null
    try {
      keep = $app.findRecordById('people', keepId)
      drop = $app.findRecordById('people', dropId)
    } catch (_) {}
    if (!keep || !drop || keep.getString('church_id') !== churchId || drop.getString('church_id') !== churchId)
      return e.json(404, { message: 'Ficha não encontrada.' })

    if (caller.getString('role') !== 'MASTER') {
      let perms = []
      let congs = []
      try {
        perms = JSON.parse(caller.getString('permissions') || '[]') || []
      } catch (_) {}
      try {
        congs = JSON.parse(caller.getString('cong_membresia') || '[]') || []
      } catch (_) {}
      const okCong = (p) => congs.indexOf('*') !== -1 || congs.indexOf(p.getString('congregation')) !== -1
      if (
        perms.indexOf('membresia.pessoas.alterar') === -1 ||
        perms.indexOf('membresia.pessoas.excluir') === -1 ||
        !okCong(keep) ||
        !okCong(drop)
      )
        return e.json(403, { message: 'Seu perfil de acesso não permite juntar fichas.' })
    }

    const until = $app.store().get('reauth:' + e.auth.id) || 0
    if (!(until > Date.now()))
      return e.json(403, { message: 'Confirme a sua senha para juntar as fichas.' })

    const ku = keep.getString('user_id')
    const du = drop.getString('user_id')
    if (ku && du && ku !== du)
      return e.json(400, {
        message:
          'As duas fichas têm conta de acesso diferentes. Desligue a conta de uma delas antes de juntar.',
      })

    // Pares que não podem repetir: a linha da ficha repetida sai se a outra já estiver lá
    const DROP_ON_CLASH = { people_relations: true, church_group_members: true }
    const BLOCK_ON_CLASH = {
      assembly_candidates: 'as duas fichas são candidatas no mesmo cargo de uma assembleia',
      assembly_attendees: 'as duas fichas estão na lista de presença da mesma assembleia',
      assembly_online_voters: 'as duas fichas votaram na mesma assembleia',
    }
    const moved = {}
    const removed = {}
    const peopleCol = $app.findCollectionByNameOrId('people')
    const typeOf = (f) => (typeof f.type === 'function' ? f.type() : f.type)
    const nameOf = (f) => (typeof f.getName === 'function' ? f.getName() : f.name)

    try {
      $app.runInTransaction((tx) => {
        const raw = tx.unsafeWithoutHooks()
        for (const col of tx.findAllCollections()) {
          if (col.system) continue
          for (const f of col.fields) {
            if (typeOf(f) !== 'relation' || f.collectionId !== peopleCol.id) continue
            const fname = nameOf(f)
            const rows = tx.findRecordsByFilter(col.name, fname + ' ?= {:d}', '', 0, 0, { d: dropId })
            for (const r of rows) {
              if (col.name === 'people_relations') {
                // Parentesco da ficha com ela mesma depois de juntar: some
                const other = fname === 'person_id' ? r.getString('relative_id') : r.getString('person_id')
                if (other === keepId) {
                  raw.delete(r)
                  removed[col.name] = (removed[col.name] || 0) + 1
                  continue
                }
              }
              const cur = r.get(fname)
              if (Array.isArray(cur)) {
                const next = []
                for (const id of cur) {
                  const v = id === dropId ? keepId : id
                  if (next.indexOf(v) === -1) next.push(v)
                }
                r.set(fname, next)
              } else {
                r.set(fname, keepId)
              }
              try {
                raw.save(r)
                moved[col.name] = (moved[col.name] || 0) + 1
              } catch (err) {
                if (DROP_ON_CLASH[col.name]) {
                  raw.delete(tx.findRecordById(col.name, r.id))
                  removed[col.name] = (removed[col.name] || 0) + 1
                } else if (BLOCK_ON_CLASH[col.name]) {
                  throw new Error('BLOQUEIO:' + BLOCK_ON_CLASH[col.name])
                } else {
                  throw err
                }
              }
            }
          }
        }

        // Completa a ficha que fica com o que só a repetida tinha
        const fresh = tx.findRecordById('people', keepId)
        const old = tx.findRecordById('people', dropId)
        const filled = []
        const SKIP = { id: 1, church_id: 1, created: 1, updated: 1, photo: 1, profile_pending: 1, is_active: 1 }
        for (const f of peopleCol.fields) {
          const fn = nameOf(f)
          if (SKIP[fn] || typeOf(f) === 'file' || typeOf(f) === 'autodate') continue
          const a = fresh.getString(fn)
          const b = old.getString(fn)
          const empty = a === '' || a === '[]' || a === '0'
          if (empty && b !== '' && b !== '[]') {
            fresh.set(fn, old.get(fn))
            filled.push(fn)
          }
        }
        const notes = [fresh.getString('notes'), old.getString('notes')].filter(Boolean)
        if (notes.length === 2 && notes[0] !== notes[1]) fresh.set('notes', notes.join('\n\n'))
        // Campos únicos (CPF, conta) saem da repetida antes de ir para a que fica
        raw.delete(old)
        raw.save(fresh)

        const log = new Record(tx.findCollectionByNameOrId('audit_logs'))
        log.set('church_id', churchId)
        log.set('user_id', e.auth.id)
        log.set('action', 'JUNTOU_FICHAS')
        log.set('entity_type', 'people')
        log.set('entity_id', keepId)
        log.set('details', {
          by_name: e.auth.getString('name') || e.auth.email(),
          label: old.getString('name') + ' → ' + fresh.getString('name'),
          drop_id: dropId,
          moved: moved,
          removed: removed,
          filled: filled,
        })
        tx.save(log)
      })
    } catch (err) {
      const msg = String(err && err.message ? err.message : err)
      const i = msg.indexOf('BLOQUEIO:')
      if (i !== -1) return e.json(409, { message: 'Não deu para juntar: ' + msg.slice(i + 9) + '.' })
      console.log('people_merge: ' + msg)
      return e.json(500, { message: 'Não deu para juntar as fichas. Nada foi mudado.' })
    }
    return e.json(200, { keep_id: keepId, moved: moved, removed: removed })
  },
  $apis.requireAuth('users'),
)
