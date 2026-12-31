// Trava de login contra força-bruta (ver migração 0085).
//
// Duas contas, no mesmo login_attempts:
// - e-mail + IP: após 10 senhas erradas do MESMO IP para o MESMO e-mail, esse IP fica 15
//   minutos sem tentar aquele e-mail. Quem está em outro lugar (a própria pessoa) continua
//   entrando: antes a trava era só por e-mail e qualquer um travava a conta de outra pessoa
//   de propósito (red team, 31/12/2026). O IP agora é o real (Cloudflare + Caddy, PR #142).
// - e-mail de todos os IPs: 50 erradas em 15 minutos travam o e-mail para todos, contra
//   força-bruta espalhada por muitos IPs.
// O contador zera sozinho depois de 15 minutos sem errar. Um login certo zera os dois.
//
// Observação 1: o hook roda ANTES da validação. Se o e-mail nem existe, ainda
// contamos a tentativa, o que também barra varredura de e-mails.
// Observação 2 (JSVM): o PocketBase roda este handler num runtime isolado, então
// TODA constante e helper precisa ficar DENTRO da função — nada do escopo do
// arquivo é visível aqui dentro.

onRecordAuthWithPasswordRequest((e) => {
  const LOCK_MS = 15 * 60 * 1000 // tempo travado
  const WINDOW_MS = 15 * 60 * 1000 // janela que zera o contador se ficou quieto
  const MSG =
    'Muitas tentativas de login para esta conta. Aguarde alguns minutos e tente novamente.'

  const email = String(e.identity || '')
    .trim()
    .toLowerCase()

  // sem identificador: deixa o PocketBase responder o erro normal
  if (!email) {
    e.next()
    return
  }

  let ip = ''
  try {
    ip = String(e.realIP() || '')
  } catch (_) {}
  const now = Date.now()
  // A conta antiga (só o e-mail) vira a conta de todos os IPs
  const keys = [
    { ident: ('ip:' + ip + '|' + email).slice(0, 255), max: 10 },
    { ident: email, max: 50 },
  ]
  const find = (ident) => {
    try {
      return $app.findFirstRecordByData('login_attempts', 'ident', ident)
    } catch (_) {
      return null
    }
  }
  for (const k of keys) {
    k.rec = find(k.ident)
    if (k.rec && (k.rec.getFloat('locked_until') || 0) > now) throw new ApiError(429, MSG, null)
  }

  const registerFailure = (k) => {
    try {
      let r = k.rec
      if (!r) {
        r = new Record($app.findCollectionByNameOrId('login_attempts'))
        r.set('ident', k.ident)
        r.set('fails', 0)
      }
      const last = r.getFloat('last_fail') || 0
      let fails = r.getFloat('fails') || 0
      // ficou quieto tempo suficiente: começa a contar de novo
      if (now - last > WINDOW_MS) fails = 0
      fails = fails + 1
      r.set('fails', fails)
      r.set('last_fail', now)
      let lockedNow = false
      if (fails >= k.max) {
        r.set('locked_until', now + LOCK_MS)
        lockedNow = true
      }
      $app.save(r)
      return lockedNow
    } catch (_) {
      // nunca deixar a contabilidade da trava quebrar o fluxo de login
      return false
    }
  }

  try {
    e.next()
  } catch (err) {
    let lockedNow = false
    for (const k of keys) if (registerFailure(k)) lockedNow = true
    if (lockedNow) throw new ApiError(429, MSG, null)
    throw err // mantém a resposta original (ex.: 400 credencial inválida)
  }

  // login certo: zera o histórico de falhas
  for (const k of keys) {
    if (!k.rec) continue
    try {
      $app.delete(k.rec)
    } catch (_) {
      /* sem problema */
    }
  }
})
