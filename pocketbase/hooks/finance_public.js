// Página pública de doação de uma campanha (sem login)
//
// GET /backend/v1/public/campaign/{id}
// Só responde para campanha ATIVA marcada como pública (is_public). Devolve o necessário para a
// página: nome, descrição, meta, quanto já entrou, quantas contribuições, prazo, cor, nome da
// igreja e a chave PIX dos dados da igreja. Nunca devolve nomes de quem contribuiu nem valores
// individuais. Limite de requisições pela regra "/backend/v1/public/" (migração 0064).

routerAdd('GET', '/backend/v1/public/campaign/{id}', (e) => {
  const id = String(e.request.pathValue('id') || '')
  const notFound = () => e.json(404, { message: 'Campanha não encontrada ou encerrada.' })
  if (!/^[a-z0-9]{15}$/.test(id)) return notFound()

  let campaign = null
  try {
    campaign = $app.findRecordById('fin_campaigns', id)
  } catch (_) {}
  if (!campaign || !campaign.getBool('is_public') || campaign.getString('status') !== 'ATIVA') {
    return notFound()
  }
  const churchId = campaign.getString('church_id')

  // Soma no próprio banco (antes lia até 20 mil lançamentos a cada visita da página pública)
  let raised = 0
  let participants = 0
  try {
    const row = new DynamicModel({ raised: 0, people: 0, anon: 0 })
    $app
      .db()
      .newQuery(
        "SELECT COALESCE(SUM(amount_cents), 0) AS raised, COUNT(DISTINCT NULLIF(person_id, '')) AS people, " +
          "COALESCE(SUM(CASE WHEN person_id IS NULL OR person_id = '' THEN 1 ELSE 0 END), 0) AS anon " +
          "FROM fin_transactions WHERE campaign_id = {:id} AND church_id = {:c} AND type = 'ENTRADA' AND status != 'ESTORNADO'",
      )
      .bind({ id: id, c: churchId })
      .one(row)
    raised = row.raised
    participants = row.people + row.anon
  } catch (_) {}

  let churchName = ''
  try {
    churchName = $app.findRecordById('churches', churchId).getString('name')
  } catch (_) {}

  let pix = null
  try {
    const s = $app.findFirstRecordByFilter('fin_settings', 'church_id = {:c}', { c: churchId })
    if (s.getString('pix_key')) {
      pix = {
        key: s.getString('pix_key'),
        key_type: s.getString('pix_key_type'),
        name: s.getString('pix_name') || s.getString('legal_name') || churchName,
        city: s.getString('pix_city') || s.getString('city'),
      }
      if (!churchName) churchName = s.getString('legal_name')
    }
  } catch (_) {}

  return e.json(200, {
    id: id,
    name: campaign.getString('name'),
    description: campaign.getString('description'),
    goal_cents: campaign.getInt('goal_cents'),
    raised_cents: raised,
    participants: participants,
    end_date: campaign.getString('end_date'),
    color: campaign.getString('color'),
    church_name: churchName,
    pix: pix,
  })
})
