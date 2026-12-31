// Migração 0123: cada conta só enxerga a(s) própria(s) igreja(s) (teste de isolamento entre
// igrejas, 2026-12-31).
//
// A coleção churches estava com list/view abertos a qualquer conta logada (0042), e ela guarda
// CNPJ, endereço, quem assina os documentos e os textos de felicitação (0048/0050/0110). Com mais
// de uma igreja no sistema, a conta de uma igreja (até a do app do membro) listava as outras.
// Agora só quem é membro ativo da igreja a vê. O site público e o app do membro não dependem
// disso: leem a igreja pelas rotas /backend/v1/public/*, que já escolhem o que mostram.
//
// Rollback: volta ao "qualquer conta logada".

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('churches')
    const rule =
      "@request.auth.id != '' && @collection.church_members.church_id ?= id && @collection.church_members.user_id ?= @request.auth.id && @collection.church_members.is_active ?= true"
    col.listRule = rule
    col.viewRule = rule
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('churches')
    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    app.save(col)
  },
)
