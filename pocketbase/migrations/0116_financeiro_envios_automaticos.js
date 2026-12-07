// Migração 0116: Financeiro, envios automáticos de relatórios (pedido do Pedro, 2026-12-07).
//
// - fin_report_rules: as regras. Só o MASTER cria, muda e vê (hook finance_report_rules.js
//   confere a igreja, os destinatários e grava quem criou). Tipos:
//   SEMANAL (dia da semana + hora, relatório da última semana fechada, seg a dom),
//   MES_FECHADO (sai quando o mês é fechado; se quem fechou não foi o MASTER, espera o
//   MASTER confirmar) e LEMBRETE_FECHAMENTO (no dia escolhido, se o mês passado ainda não
//   fechou, avisa o que está travando; só texto).
// - fin_report_sends: cada envio (o PDF, o resumo e para quem foi). Só o servidor grava; o
//   MASTER lê. Uma regra não envia duas vezes o mesmo período (period_key), a não ser a
//   "versão corrigida" de um mês reaberto e fechado de novo.
// - whatsapp_messages.kind ganha RELATORIO.

const MASTER_ONLY =
  "@request.auth.id != '' && @collection.church_members.church_id ?= church_id && " +
  '@collection.church_members.user_id ?= @request.auth.id && ' +
  '@collection.church_members.is_active ?= true && ' +
  "@collection.church_members.role ?= 'MASTER'"

migrate(
  (app) => {
    const churches = app.findCollectionByNameOrId('churches')
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    const members = app.findCollectionByNameOrId('church_members')

    let rules = null
    try {
      rules = app.findCollectionByNameOrId('fin_report_rules')
    } catch (_) {}
    if (!rules) {
      rules = new Collection({
        name: 'fin_report_rules',
        type: 'base',
        listRule: MASTER_ONLY,
        viewRule: MASTER_ONLY,
        createRule: MASTER_ONLY,
        updateRule:
          MASTER_ONLY +
          ' && (@request.body.church_id:isset = false || @request.body.church_id = church_id)',
        deleteRule: MASTER_ONLY,
        fields: [
          {
            name: 'church_id',
            type: 'relation',
            required: true,
            collectionId: churches.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          { name: 'name', type: 'text', required: true, max: 120 },
          {
            name: 'kind',
            type: 'select',
            required: true,
            values: ['SEMANAL', 'MES_FECHADO', 'LEMBRETE_FECHAMENTO'],
            maxSelect: 1,
          },
          // Chave do relatório da tela Relatórios (dre, cashflow, trial, availability...)
          { name: 'report', type: 'text', max: 30 },
          // 0 = domingo, 1 = segunda ... 6 = sábado (SEMANAL)
          { name: 'weekday', type: 'number', onlyInt: true, min: 0, max: 6 },
          // Hora de Brasília (SEMANAL e LEMBRETE_FECHAMENTO)
          { name: 'hour', type: 'number', onlyInt: true, min: 0, max: 23 },
          // Dia do mês (LEMBRETE_FECHAMENTO)
          { name: 'month_day', type: 'number', onlyInt: true, min: 1, max: 28 },
          // Vazio = todas as congregações
          { name: 'congregation', type: 'text', max: 80 },
          {
            name: 'recipients',
            type: 'relation',
            collectionId: members.id,
            cascadeDelete: false,
            maxSelect: 50,
          },
          // Nível do plano de contas e sintético/analítico
          { name: 'options', type: 'json', maxSize: 2000 },
          { name: 'is_active', type: 'bool' },
          {
            name: 'created_by',
            type: 'relation',
            collectionId: users.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'created_by_name', type: 'text', max: 200 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_fin_report_rules_church ON fin_report_rules (church_id)'],
      })
      app.save(rules)
    }

    try {
      app.findCollectionByNameOrId('fin_report_sends')
    } catch (_) {
      const sends = new Collection({
        name: 'fin_report_sends',
        type: 'base',
        listRule: MASTER_ONLY,
        viewRule: MASTER_ONLY,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'church_id',
            type: 'relation',
            required: true,
            collectionId: churches.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'rule_id',
            type: 'relation',
            collectionId: rules.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'rule_name', type: 'text', max: 120 },
          { name: 'kind', type: 'text', max: 30 },
          { name: 'report', type: 'text', max: 30 },
          { name: 'title', type: 'text', max: 200 },
          { name: 'period_from', type: 'text', max: 10 },
          { name: 'period_to', type: 'text', max: 10 },
          // S2026-11-30 (semana que começa nesse dia), M2026-11 (mês), L2026-11 (lembrete)
          { name: 'period_key', type: 'text', max: 20 },
          { name: 'congregation', type: 'text', max: 80 },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['AGUARDANDO_MASTER', 'GERANDO', 'ENVIADO', 'ERRO', 'CANCELADO'],
            maxSelect: 1,
          },
          // 2 ou mais = versão corrigida (mês reaberto e fechado de novo)
          { name: 'version', type: 'number', onlyInt: true, min: 0 },
          { name: 'is_test', type: 'bool' },
          {
            name: 'pdf',
            type: 'file',
            maxSelect: 1,
            maxSize: 15 * 1024 * 1024,
            mimeTypes: ['application/pdf'],
            protected: true,
          },
          { name: 'summary', type: 'text', max: 3000 },
          { name: 'message', type: 'text', max: 4000 },
          // Quem recebeu, por onde, e quem ficou de fora (e por quê)
          { name: 'recipients_result', type: 'json', maxSize: 50000 },
          { name: 'error', type: 'text', max: 1000 },
          { name: 'attempts', type: 'number', onlyInt: true, min: 0 },
          {
            name: 'requested_by',
            type: 'relation',
            collectionId: users.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'closed_by_name', type: 'text', max: 200 },
          { name: 'confirmed_by_name', type: 'text', max: 200 },
          { name: 'confirmed_at', type: 'date' },
          { name: 'sent_at', type: 'date' },
          // Só o servidor: código de uso único da página de impressão e chave do link do PDF
          { name: 'render_code_hash', type: 'text', max: 100, hidden: true },
          { name: 'render_expires', type: 'date', hidden: true },
          { name: 'media_key', type: 'text', max: 100, hidden: true },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_fin_report_sends_rule ON fin_report_sends (rule_id, period_key)',
          'CREATE INDEX idx_fin_report_sends_church ON fin_report_sends (church_id, created)',
        ],
      })
      app.save(sends)
    }

    const messages = app.findCollectionByNameOrId('whatsapp_messages')
    const kind = messages.fields.getByName('kind')
    const values = []
    for (const v of kind.values) values.push('' + v)
    if (values.indexOf('RELATORIO') === -1) {
      values.push('RELATORIO')
      kind.values = values
      app.save(messages)
    }
  },
  (app) => {
    for (const name of ['fin_report_sends', 'fin_report_rules']) {
      try {
        app.delete(app.findCollectionByNameOrId(name))
      } catch (_) {}
    }
    const messages = app.findCollectionByNameOrId('whatsapp_messages')
    const kind = messages.fields.getByName('kind')
    const values = []
    for (const v of kind.values) if ('' + v !== 'RELATORIO') values.push('' + v)
    kind.values = values
    app.save(messages)
  },
)
