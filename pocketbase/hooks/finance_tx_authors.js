// Quem lançou e quem alterou cada lançamento (migração 0121, revisão de design 30/12/2026).
//
// Na criação grava created_by_name; em toda edição pela API grava updated_by_name. O valor
// que vier do navegador é sempre ignorado: o nome sai da conta que está salvando.
// Lançamentos criados pelo próprio servidor (conciliação, baixas) não passam por aqui e
// continuam com os campos próprios de cada rotina (reconciled_by_name etc.).
//
// JSVM: tudo dentro do handler.

onRecordCreateRequest(
  (e) => {
    let name = ''
    if (e.auth) {
      try {
        name = e.auth.getString('name') || e.auth.email() || ''
      } catch (_) {}
    }
    e.record.set('created_by_name', String(name).slice(0, 120))
    e.record.set('updated_by_name', '')
    e.next()
  },
  'fin_transactions',
)

onRecordUpdateRequest(
  (e) => {
    let name = ''
    if (e.auth) {
      try {
        name = e.auth.getString('name') || e.auth.email() || ''
      } catch (_) {}
    }
    // Não deixa o navegador trocar quem lançou
    try {
      const original = e.record.original()
      e.record.set('created_by_name', original.getString('created_by_name'))
    } catch (_) {}
    e.record.set('updated_by_name', String(name).slice(0, 120))
    e.next()
  },
  'fin_transactions',
)
