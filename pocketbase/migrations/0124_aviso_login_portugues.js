// Migração 0124: o e-mail de "login em um lugar novo" do PocketBase chegava em inglês
// (red team, 31/12/2026). Passa a ir em português, no mesmo tom dos outros e-mails.
// Rollback: volta o texto padrão do PocketBase.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.authAlert.emailTemplate.subject = 'Novo acesso à sua conta do {APP_NAME}'
    users.authAlert.emailTemplate.body =
      '<p>Olá,</p>\n' +
      '<p>A sua conta do {APP_NAME} acabou de ser acessada de um aparelho ou lugar novo:</p>\n' +
      '<p><em>{ALERT_INFO}</em></p>\n' +
      '<p><strong>Se não foi você, troque a sua senha agora em "Esqueci a senha", na tela de ' +
      'entrada, e avise o responsável da igreja.</strong> Trocar a senha encerra o acesso nos ' +
      'outros aparelhos.</p>\n' +
      '<p>Se foi você, pode ignorar este e-mail.</p>\n' +
      '<p>\n  Obrigado,<br/>\n  Equipe {APP_NAME}\n</p>'
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.authAlert.emailTemplate.subject = 'Login from a new location'
    users.authAlert.emailTemplate.body =
      '<p>Hello,</p>\n' +
      '<p>We noticed a login to your {APP_NAME} account from a new location:</p>\n' +
      '<p><em>{ALERT_INFO}</em></p>\n' +
      "<p><strong>If this wasn't you, you should immediately change your {APP_NAME} account " +
      'password to revoke access from all other locations.</strong></p>\n' +
      '<p>If this was you, you may disregard this email.</p>\n' +
      '<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>'
    app.save(users)
  },
)
