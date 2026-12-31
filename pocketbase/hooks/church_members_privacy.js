// Telefone de quem tem acesso fica só para a própria pessoa e para quem cuida das pessoas.
// A lista de church_members é aberta a qualquer membro ativo da igreja (nomes nas escalas,
// avisos etc.), então o telefone sai da resposta para quem não tem chave admin.pessoas.*
// nem é MASTER. Teste de perfis, 2026-12-31.

onRecordEnrich((e) => {
  try {
    const info = e.requestInfo
    const auth = info ? info.auth : null
    if (!auth || auth.collection().name === '_superusers') return e.next()
    if (e.record.getString('user_id') === auth.id) return e.next()
    let keys = []
    try {
      const me = $app.findFirstRecordByFilter(
        'church_members',
        'church_id = {:c} && user_id = {:u} && is_active = true',
        { c: e.record.getString('church_id'), u: auth.id },
      )
      keys = JSON.parse(me.getString('permissions') || '[]') || []
    } catch (_) {}
    const ok = keys.some((k) => k === '*' || String(k).indexOf('admin.pessoas.') === 0)
    if (!ok) e.record.hide('phone')
  } catch (_) {}
  return e.next()
}, 'church_members')
