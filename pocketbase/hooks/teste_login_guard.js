// Ambiente de teste: só o MASTER entra (red team 2026-12-29).
//
// O teste recebe uma cópia dos dados reais ("Copiar produção para o teste"), com as mesmas
// contas e senhas, e fica aberto na internet. Para não virar uma segunda porta para os mesmos
// dados, no teste só entra quem é MASTER de alguma igreja. Quem precisar testar com outro
// perfil: o MASTER entra no teste e dá MASTER para essa pessoa lá (vale só no teste até a
// próxima cópia).
//
// O teste é reconhecido pelo endereço do app (Settings > Application URL), que a cópia ajusta
// para https://teste.... Na produção este hook não faz nada.
//
// JSVM: tudo dentro do handler.

onRecordAuthRequest((e) => {
  let appUrl = ''
  try {
    appUrl = String($app.settings().meta.appURL || '')
  } catch (_) {}
  const isTeste = /^https?:\/\/teste\./i.test(appUrl)
  if (!isTeste || e.collection.name !== 'users') return e.next()

  let isMaster = false
  try {
    isMaster =
      $app.findRecordsByFilter(
        'church_members',
        "user_id = {:u} && is_active = true && role = 'MASTER'",
        '',
        1,
        0,
        { u: e.record.id },
      ).length > 0
  } catch (_) {}
  if (!isMaster) {
    throw new ForbiddenError(
      'No ambiente de teste só o MASTER entra. Use o endereço oficial gestao.ibmaldeia.com.br.',
    )
  }
  return e.next()
})
