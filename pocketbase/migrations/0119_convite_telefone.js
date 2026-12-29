// Migração 0119: telefone no convite (pedido do Pedro, 29/12/2026).
//
// A aba Convites foi unificada com Usuários: "Novo usuário" agora gera o link de convite.
// O formulário já pedia o telefone/WhatsApp, então o convite guarda esse número e, quando a
// pessoa aceita, ele vai para a conta (church_members.phone) e para a ficha em Membros.

migrate(
  (app) => {
    const invitations = app.findCollectionByNameOrId('invitations')
    if (!invitations.fields.getByName('phone')) {
      invitations.fields.add(new TextField({ name: 'phone', max: 40 }))
    }
    app.save(invitations)
  },
  (app) => {
    const invitations = app.findCollectionByNameOrId('invitations')
    invitations.fields.removeByName('phone')
    app.save(invitations)
  },
)
