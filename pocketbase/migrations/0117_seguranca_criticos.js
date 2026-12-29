// Migração 0117: correções críticas do red team de 2026-12-29.
//
// 1. Senha fixa antiga: o cadastro de músico criava a conta com uma senha fixa que está no
//    repositório público. Toda conta que ainda abre com essa senha recebe uma senha aleatória
//    (ninguém conhece). A pessoa cria a própria senha por "Esqueci a senha" no login.
//    A senha é montada em partes para não aparecer inteira no código.
// 2. E-mail de "Esqueci a senha": o link ia para o painel /_/ do PocketBase (que agora fica
//    fechado para a internet). Passa a abrir a página do próprio site /redefinir-senha/<token>,
//    em português. O link vale 24 horas (o e-mail de boas-vindas de quem é cadastrado em Músicos
//    usa o mesmo link).
// 3. Coleção admin_panel_unlocks: liberação temporária do painel /_/ e do login de super-admin
//    para o IP de um MASTER que confirmou a senha (hook admin_panel_guard.js). Sem acesso pela API.
//
// Rollback: remove a coleção e volta o e-mail ao padrão do PocketBase. As senhas trocadas não
// voltam (de propósito).

migrate(
  (app) => {
    // 1. Senha fixa antiga
    const fixed = ['Skip', '@', 'Pass'].join('')
    let changed = 0
    try {
      const users = app.findAllRecords('users')
      for (const u of users) {
        try {
          if (u.validatePassword(fixed)) {
            u.setPassword($security.randomString(40))
            app.save(u)
            changed++
            console.log('0117: senha fixa trocada na conta ' + u.email())
          }
        } catch (err) {
          console.log('0117: não deu para conferir a conta ' + u.id + ': ' + err)
        }
      }
    } catch (err) {
      console.log('0117: não deu para ler as contas: ' + err)
    }
    console.log('0117: ' + changed + ' conta(s) com a senha fixa antiga receberam senha aleatória')

    // 2. E-mail de redefinição de senha
    const users = app.findCollectionByNameOrId('users')
    users.resetPasswordTemplate.subject = 'Crie ou troque sua senha do {APP_NAME}'
    users.resetPasswordTemplate.body =
      '<p>Olá,</p>\n' +
      '<p>Recebemos um pedido para criar ou trocar a sua senha do {APP_NAME}.</p>\n' +
      '<p>\n  <a class="btn" href="{APP_URL}/redefinir-senha/{TOKEN}" target="_blank" rel="noopener">Criar minha senha</a>\n</p>\n' +
      '<p>O link vale por 24 horas e só pode ser usado uma vez.</p>\n' +
      '<p><i>Se você não pediu, ignore este e-mail: sua senha continua a mesma.</i></p>\n' +
      '<p>{APP_NAME}</p>'
    users.passwordResetToken.duration = 86400
    app.save(users)

    // 3. Liberação temporária do painel do banco
    try {
      app.findCollectionByNameOrId('admin_panel_unlocks')
    } catch (_) {
      app.save(
        new Collection({
          name: 'admin_panel_unlocks',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'ip', type: 'text', required: true, max: 64 },
            { name: 'user_id', type: 'text', max: 32 },
            { name: 'user_email', type: 'text', max: 255 },
            { name: 'expires_at', type: 'number' }, // época em ms
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          ],
          indexes: ['CREATE INDEX idx_admin_panel_unlocks_ip ON admin_panel_unlocks (ip)'],
        }),
      )
    }

    // Limite: 5 pedidos de liberação a cada 10 minutos por IP
    const settings = app.settings()
    const rules = Array.isArray(settings.rateLimits.rules) ? settings.rateLimits.rules : []
    const label = 'POST /backend/v1/admin-panel/unlock'
    if (!rules.some((r) => r.label === label)) {
      settings.rateLimits.rules = rules.concat([
        { label: label, audience: '', duration: 600, maxRequests: 5 },
      ])
      app.save(settings)
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('admin_panel_unlocks'))
    } catch (_) {}
    try {
      const users = app.findCollectionByNameOrId('users')
      users.resetPasswordTemplate.subject = 'Reset your {APP_NAME} password'
      users.resetPasswordTemplate.body =
        '<p>Hello,</p>\n<p>Click on the button below to reset your password.</p>\n<p>\n  <a class="btn" href="{APP_URL}/_/#/auth/confirm-password-reset/{TOKEN}" target="_blank" rel="noopener">Reset password</a>\n</p>\n<p><i>If you didn\'t ask to reset your password, please ignore this email.</i></p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>'
      users.passwordResetToken.duration = 1800
      app.save(users)
    } catch (_) {}
    const settings = app.settings()
    const rules = Array.isArray(settings.rateLimits.rules) ? settings.rateLimits.rules : []
    settings.rateLimits.rules = rules.filter(
      (r) => r.label !== 'POST /backend/v1/admin-panel/unlock',
    )
    app.save(settings)
  },
)
