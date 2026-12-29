// Código do login em dois passos pelo WhatsApp (Pedro, 2026-12-29).
//
// Quem precisa do código (MASTER e Financeiro, ver mfa_config.js) recebe os 6 números no
// WhatsApp do telefone da sua conta (church_members.phone; se vazio, o da ficha em Membros).
// Sem telefone, sem WhatsApp configurado ou se o envio falhar, vai por e-mail como antes, para
// ninguém ficar sem entrar. O histórico do WhatsApp não guarda o código.
//
// A tela de login pergunta por onde foi (GET /backend/v1/auth/otp-sent?otp=<otpId>), para dizer
// "mandamos no seu WhatsApp (81) 9••••-1234" ou "no seu e-mail". A resposta só tem o destino
// mascarado, e some depois de 10 minutos.
//
// JSVM: tudo dentro do handler.

onMailerRecordOTPSend((e) => {
  const waNumber = (p) => {
    let d = String(p || '').replace(/\D/g, '')
    while (d.indexOf('0') === 0) d = d.slice(1)
    if (d.length >= 12 && d.indexOf('55') === 0) d = d.slice(2)
    return d.length === 10 || d.length === 11 ? '55' + d : ''
  }
  const remember = (channel, to) => {
    try {
      const otpId = String((e.meta && e.meta.otpId) || '')
      if (otpId) $app.store().set('otp_sent:' + otpId, { channel: channel, to: to, at: Date.now() })
    } catch (_) {}
  }
  const maskEmail = (m) => {
    const s = String(m || '')
    const at = s.indexOf('@')
    if (at < 1) return ''
    return s.slice(0, 1) + '•••' + s.slice(at)
  }

  let sent = false
  try {
    const user = e.record
    const code = String((e.meta && e.meta.password) || '')
    const apiUrl = String($os.getenv('WHATSAPP_API_URL') || '')
      .replace(/\s+/g, '')
      .replace(/\/+$/, '')
    const apiKey = String($os.getenv('WHATSAPP_API_KEY') || '').trim()
    if (user && user.collection().name === 'users' && code && apiUrl && apiKey) {
      const members = $app.findRecordsByFilter(
        'church_members',
        'user_id = {:u} && is_active = true',
        '-updated',
        5,
        0,
        { u: user.id },
      )
      for (const m of members) {
        if (sent) break
        const churchId = m.getString('church_id')
        let number = waNumber(m.getString('phone'))
        if (!number) {
          try {
            const p = $app.findFirstRecordByFilter('people', 'church_id = {:c} && user_id = {:u}', {
              c: churchId,
              u: user.id,
            })
            number = waNumber(p.getString('phone'))
          } catch (_) {}
        }
        if (!number) continue
        let st = null
        try {
          st = $app.findFirstRecordByFilter('whatsapp_settings', 'church_id = {:c}', {
            c: churchId,
          })
        } catch (_) {}
        const inst = st ? st.getString('instance') : ''
        if (!inst) continue
        const paused = st.getString('paused_until')
        if (paused && new Date(paused.replace(' ', 'T')).getTime() > Date.now()) continue

        const pretty = code.slice(0, 3) + ' ' + code.slice(3)
        const text =
          '*' +
          pretty +
          '* é o seu código para entrar no LouvorFlow.\n\nVale por 5 minutos. Não passe este código para ninguém. Se não foi você que tentou entrar, troque a sua senha.'
        let ok = false
        try {
          const res = $http.send({
            url: apiUrl + '/message/sendText/' + encodeURIComponent(inst),
            method: 'POST',
            headers: { apikey: apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ number: number, text: text, delay: 300 }),
            timeout: 20,
          })
          ok = res.statusCode >= 200 && res.statusCode < 300
        } catch (_) {}
        try {
          const msg = new Record($app.findCollectionByNameOrId('whatsapp_messages'))
          msg.set('church_id', churchId)
          msg.set('kind', 'CODIGO')
          msg.set('phone', number)
          msg.set('name', m.getString('display_name') || user.getString('name'))
          msg.set('text', 'Código do login em dois passos (não guardado)')
          msg.set('status', ok ? 'ENVIADO' : 'ERRO')
          msg.set('attempts', 1)
          msg.set('send_after', new Date().toISOString())
          if (ok) msg.set('sent_at', new Date().toISOString())
          else msg.set('error', 'Código do login não enviado; foi por e-mail')
          $app.save(msg)
        } catch (_) {}
        if (ok) {
          const d = number.slice(2)
          remember(
            'whatsapp',
            '(' + d.slice(0, 2) + ') ' + (d.length === 11 ? '9••••-' : '••••-') + d.slice(-4),
          )
          sent = true
        }
      }
    }
  } catch (err) {
    console.log('otp_whatsapp: ' + err)
  }
  if (sent) return // não manda o e-mail
  remember('email', maskEmail(e.record ? e.record.email() : ''))
  e.next()
})

routerAdd('GET', '/backend/v1/auth/otp-sent', (e) => {
  const otp = String(e.requestInfo().query.otp || '').trim()
  if (!/^[a-z0-9]{10,20}$/.test(otp)) return e.json(200, { channel: '' })
  let v = null
  try {
    v = $app.store().get('otp_sent:' + otp)
  } catch (_) {}
  if (!v || Date.now() - v.at > 10 * 60 * 1000) return e.json(200, { channel: '' })
  try {
    $app.store().remove('otp_sent:' + otp)
  } catch (_) {}
  return e.json(200, { channel: v.channel, to: v.to })
})
