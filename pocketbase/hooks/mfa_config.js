// Login em dois passos (2FA) para quem mexe no que é mais sensível (red team 2026-12-29).
//
// Quem é MASTER ou tem qualquer acesso ao Financeiro entra com a senha e, em seguida, com um
// código de 6 números que chega por e-mail (MFA do PocketBase: senha + OTP). O resto da equipe
// continua só com a senha. A tela de login já pede o código quando o servidor exige.
//
// Liga sozinho a cada início do PocketBase, mas SÓ quando o e-mail do servidor funciona: sem
// SMTP (ambiente de teste manda para 127.0.0.1), ninguém receberia o código e ninguém entraria.
// LOUVORFLOW_MFA=off no arquivo de ambiente desliga (para uma emergência com o e-mail fora do ar).
//
// JSVM: tudo dentro do handler.

onBootstrap((e) => {
  e.next()
  try {
    const RULE =
      "@collection.church_members.user_id ?= id && @collection.church_members.is_active ?= true && (@collection.church_members.role ?= 'MASTER' || @collection.church_members.permissions ?~ '\"financeiro.')"
    const settings = $app.settings()
    const host = String((settings.smtp && settings.smtp.host) || '').trim()
    const smtpOk =
      !!(settings.smtp && settings.smtp.enabled) &&
      host !== '' &&
      host !== '127.0.0.1' &&
      host !== 'localhost'
    const off =
      String($os.getenv('LOUVORFLOW_MFA') || '')
        .trim()
        .toLowerCase() === 'off'
    const want = smtpOk && !off

    const col = $app.findCollectionByNameOrId('users')
    const subject = 'Seu código de acesso ao {APP_NAME}'
    const body =
      '<p>Olá,</p>\n' +
      '<p>Seu código para entrar no {APP_NAME} é:</p>\n' +
      '<p style="font-size:24px;letter-spacing:4px"><strong>{OTP}</strong></p>\n' +
      '<p>Ele vale por 5 minutos. Se não foi você que tentou entrar, troque a sua senha.</p>\n' +
      '<p>{APP_NAME}</p>'

    const same =
      col.mfa.enabled === want &&
      col.otp.enabled === want &&
      (!want ||
        (col.mfa.rule === RULE &&
          col.otp.length === 6 &&
          col.otp.duration === 300 &&
          col.otp.emailTemplate.subject === subject))
    if (same) return

    col.mfa.enabled = want
    col.mfa.rule = RULE
    col.otp.enabled = want
    col.otp.length = 6
    col.otp.duration = 300
    col.otp.emailTemplate.subject = subject
    col.otp.emailTemplate.body = body
    $app.save(col)
    console.log(
      'mfa_config: 2FA ' + (want ? 'LIGADO' : 'desligado') + ' (SMTP: ' + (host || 'nenhum') + ')',
    )
  } catch (err) {
    console.log('mfa_config: não deu para ajustar o 2FA: ' + err)
  }
})
