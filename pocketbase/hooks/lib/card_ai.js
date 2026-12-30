// Sugestões da IA para as linhas da fatura do cartão (migração 0120).
//
// Depois da importação, as linhas que nenhuma regra, parcelamento, comprovante ou encargo
// explicou ficam PENDENTE. A cada 2 minutos este módulo pega uma fatura com ai_status
// PENDENTE e pede à IA a categoria (e o centro de custo, quando der para saber) de cada uma.
// A sugestão só aparece na tela: uma pessoa aceita ou troca. Nada é lançado sozinho.
//
// Segredo ANTHROPIC_API_KEY (LOUVORFLOW_AI_MODEL e LOUVORFLOW_AI_URL trocam o modelo e o
// endereço), igual aos comprovantes do WhatsApp. Sem o segredo, a fatura fica SEM_IA.

function listOf(app, col, filter, churchId) {
  try {
    return app.findRecordsByFilter(col, filter, 'name', 400, 0, { c: churchId })
  } catch (_) {
    return []
  }
}

function categories(app, churchId, direction) {
  const rows = listOf(
    app,
    'fin_categories',
    "church_id = {:c} && direction = '" + direction + "' && is_active = true",
    churchId,
  )
  const byId = {}
  for (const r of rows) byId[r.id] = r
  return rows
    .filter((r) => !r.getBool('is_group'))
    .map((r) => {
      const p = byId[r.getString('parent_id')]
      return { id: r.id, name: (p ? p.getString('name') + ' › ' : '') + r.getString('name') }
    })
}

function ask(lines, outCats, inCats, centers) {
  const key = String($os.getenv('ANTHROPIC_API_KEY') || '').trim()
  if (!key) {
    const err = new Error('sem chave')
    err.noKey = true
    throw err
  }
  const model = String($os.getenv('LOUVORFLOW_AI_MODEL') || '').trim() || 'claude-opus-5-5'
  const url =
    String($os.getenv('LOUVORFLOW_AI_URL') || '').trim() || 'https://api.anthropic.com/v1/messages'
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['line_id', 'category_id', 'cost_center_id', 'confident'],
          properties: {
            line_id: { type: 'string' },
            category_id: { type: 'string' },
            cost_center_id: { type: 'string' },
            confident: { type: 'boolean' },
          },
        },
      },
    },
  }
  const system =
    'Você ajuda a tesouraria de uma igreja evangélica brasileira a classificar as compras da fatura do cartão de crédito da igreja. ' +
    'Para cada linha, escolha o id da categoria que melhor descreve o gasto (só ids da lista; categoria de saída para compras, ' +
    'de entrada só se for um crédito que não é estorno) e, se der para saber, o id do centro de custo. ' +
    'Deixe vazio quando não der para saber pelo nome do estabelecimento; confident = false quando estiver em dúvida. ' +
    'Não invente ids.'
  const text =
    'Categorias de saída (id: nome):\n' +
    outCats.map((c) => c.id + ': ' + c.name).join('\n') +
    '\n\nCategorias de entrada (id: nome):\n' +
    inCats.map((c) => c.id + ': ' + c.name).join('\n') +
    '\n\nCentros de custo (id: nome):\n' +
    (centers.length ? centers.map((c) => c.id + ': ' + c.getString('name')).join('\n') : '(nenhum)') +
    '\n\nLinhas da fatura (id | data | descrição | valor em centavos, negativo = crédito):\n' +
    lines
      .map(
        (l) =>
          l.id +
          ' | ' +
          l.getString('date').slice(0, 10) +
          ' | ' +
          l.getString('description') +
          ' | ' +
          l.getInt('amount_cents'),
      )
      .join('\n')
  const payload = {
    model: model,
    max_tokens: 8000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: schema } },
    system: system,
    messages: [{ role: 'user', content: [{ type: 'text', text: text }] }],
  }
  const headers = {
    'x-api-key': key,
    'anthropic-version': '2026-10-21',
    'Content-Type': 'application/json',
  }
  if (model === 'claude-opus-5-5') {
    payload.fallbacks = 'default'
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'
  }
  const res = $http.send({
    url: url,
    method: 'POST',
    headers: headers,
    body: JSON.stringify(payload),
    timeout: 120,
  })
  const json = res.json || {}
  if (res.statusCode !== 200) {
    const m = (json.error && json.error.message) || ''
    throw new Error('A IA respondeu ' + res.statusCode + (m ? ': ' + m : ''))
  }
  const block = (json.content || []).find((b) => b.type === 'text')
  if (!block) throw new Error('A IA não devolveu a leitura.')
  return JSON.parse(block.text).items || []
}

function tick(app) {
  let rows = []
  try {
    rows = app.findRecordsByFilter(
      'fin_card_statements',
      "ai_status = 'PENDENTE'",
      'created',
      1,
      0,
    )
  } catch (_) {
    return
  }
  for (const st of rows) {
    const churchId = st.getString('church_id')
    let lines = []
    try {
      lines = app
        .findRecordsByFilter(
          'fin_card_lines',
          "statement_id = {:s} && status = 'PENDENTE'",
          'seq',
          0,
          0,
          { s: st.id },
        )
        .filter((l) => !l.getString('suggestion') || l.getString('suggestion') === 'null')
        .slice(0, 150)
    } catch (_) {}
    if (!lines.length) {
      st.set('ai_status', 'FEITO')
      app.saveNoValidate(st)
      continue
    }
    const outCats = categories(app, churchId, 'SAIDA')
    const inCats = categories(app, churchId, 'ENTRADA')
    const centers = listOf(app, 'fin_cost_centers', 'church_id = {:c} && is_active = true', churchId)
    const okCat = {}
    for (const c of outCats.concat(inCats)) okCat[c.id] = true
    const okCenter = {}
    for (const c of centers) okCenter[c.id] = true
    try {
      const items = ask(lines, outCats, inCats, centers)
      const byId = {}
      for (const l of lines) byId[l.id] = l
      for (const it of items) {
        const l = byId[it.line_id]
        if (!l || !okCat[it.category_id]) continue
        l.set('suggestion', [
          {
            category_id: it.category_id,
            cost_center_id: okCenter[it.cost_center_id] ? it.cost_center_id : '',
            campaign_id: '',
            supplier_id: '',
            description: '',
            amount_cents: l.getInt('amount_cents'),
          },
        ])
        l.set('suggest_source', it.confident ? 'IA' : 'IA_DUVIDA')
        app.saveNoValidate(l)
      }
      st.set('ai_status', 'FEITO')
    } catch (err) {
      st.set('ai_status', err.noKey ? 'SEM_IA' : 'ERRO')
      if (!err.noKey) console.log('cartões: sugestões da IA falharam: ' + err)
    }
    app.saveNoValidate(st)
  }
}

module.exports = { tick: tick }
