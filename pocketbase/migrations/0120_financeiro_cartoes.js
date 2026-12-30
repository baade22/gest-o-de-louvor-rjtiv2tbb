// Migração 0120: cartão de crédito com as compras da fatura detalhadas (pedido do Pedro,
// 29/12/2026). Desenho: Doc "Cartão de crédito: compras detalhadas na conciliação".
//
// O cartão é uma conta do Financeiro (fin_accounts.kind = CARTAO, desde a 0095). A fatura do
// banco entra em fin_card_statements, cada linha dela em fin_card_lines e cada linha é
// detalhada em uma ou mais partes (rateio) em fin_card_splits, com categoria, centro de custo,
// campanha e fornecedor. O débito da fatura no banco é uma transferência banco → cartão.
//
// Os lançamentos das compras (fin_transactions na conta do cartão) só são criados pelo
// servidor quando há pagamento para eles (hook finance_cards.js, "settle"): assim os
// relatórios da igreja seguem o caixa e a regra de só contar o que foi conciliado. Cada
// lançamento guarda a parte (card_split_id), a linha (card_line_id) e a data da compra
// (purchase_date, para a visão por competência). Estorno de compra vira ENTRADA marcada
// is_refund, que os relatórios descontam da despesa da mesma categoria.
//
// - fin_accounts ganha os dados do cartão (bandeira, fechamento, vencimento, conta que paga,
//   débito automático, política de comprovante e aprovação, categorias dos encargos).
// - fin_cards: portadores (titular, adicional, virtual), só os 4 últimos números.
// - fin_card_plans: compras parceladas.
// - fin_bills.card_statement_id: o título da fatura (a baixa é a transferência).
// - Perfis de acesso: chaves financeiro.cartoes.ver / alterar / aprovar / portador. Quem já
//   concilia (financeiro.conciliacao.alterar) ganha ver e alterar; quem vê a conciliação ganha
//   ver.
//
// Tudo o que mexe nas faturas, linhas, partes e planos passa pelas rotas do hook (as regras
// de criar e alterar dessas coleções ficam vazias). As regras de leitura conferem a chave e a
// congregação da conta do cartão; o portador lê as linhas dos cartões dele.

const BASE =
  "@request.auth.id != '' && @collection.church_members.church_id ?= church_id && " +
  '@collection.church_members.user_id ?= @request.auth.id && ' +
  '@collection.church_members.is_active ?= true && '
const M = "@collection.church_members.role ?= 'MASTER'"
const P = (k) => '@collection.church_members.permissions ?~ \'"' + k + '"\''
const CONG = (field) =>
  "(@collection.church_members.cong_financeiro ?~ '\"*\"' || " +
  '@collection.church_members.cong_financeiro ?~ ' +
  field +
  ')'
const SEE = (field) =>
  '((' +
  [
    P('financeiro.cartoes.ver'),
    P('financeiro.cartoes.alterar'),
    P('financeiro.cartoes.aprovar'),
  ].join(' || ') +
  ') && ' +
  CONG(field) +
  ')'
const READ = (field, holder) =>
  BASE +
  '(' +
  M +
  ' || ' +
  SEE(field) +
  (holder ? ' || (' + P('financeiro.cartoes.portador') + ' && ' + holder + ')' : '') +
  ')'

const CARD_KEYS_FULL = ['financeiro.cartoes.ver', 'financeiro.cartoes.alterar']
const CARD_KEYS_SEE = ['financeiro.cartoes.ver']

function addField(col, field) {
  if (!col.fields.getByName(field.name)) col.fields.add(field)
}

migrate(
  (app) => {
    const churches = app.findCollectionByNameOrId('churches')
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    const accounts = app.findCollectionByNameOrId('fin_accounts')
    const categories = app.findCollectionByNameOrId('fin_categories')
    const centers = app.findCollectionByNameOrId('fin_cost_centers')
    const campaigns = app.findCollectionByNameOrId('fin_campaigns')
    const suppliers = app.findCollectionByNameOrId('fin_suppliers')
    const people = app.findCollectionByNameOrId('people')

    // ---- dados do cartão na conta ----
    addField(accounts, new TextField({ name: 'card_brand', max: 40 }))
    addField(accounts, new NumberField({ name: 'closing_day', onlyInt: true, min: 1, max: 31 }))
    addField(accounts, new NumberField({ name: 'due_day', onlyInt: true, min: 1, max: 31 }))
    addField(
      accounts,
      new RelationField({
        name: 'pay_account_id',
        collectionId: accounts.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )
    addField(accounts, new BoolField({ name: 'autodebit' }))
    addField(
      accounts,
      new NumberField({ name: 'receipt_required_above_cents', onlyInt: true, min: 0 }),
    )
    addField(accounts, new NumberField({ name: 'approval_above_cents', onlyInt: true, min: 0 }))
    for (const n of [
      'card_fee_category_id',
      'card_interest_category_id',
      'card_iof_category_id',
      'card_cashback_category_id',
    ]) {
      addField(
        accounts,
        new RelationField({
          name: n,
          collectionId: categories.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }
    app.save(accounts)
    // Política padrão dos cartões que já existem: comprovante acima de R$ 50 e aprovação
    // acima de R$ 1.000 (o tesoureiro muda no cadastro do cartão)
    try {
      for (const a of app.findRecordsByFilter('fin_accounts', "kind = 'CARTAO'", '', 0, 0)) {
        if (!a.getInt('receipt_required_above_cents')) a.set('receipt_required_above_cents', 5000)
        if (!a.getInt('approval_above_cents')) a.set('approval_above_cents', 100000)
        app.saveNoValidate(a)
      }
    } catch (_) {}

    // ---- portadores ----
    let cards = null
    try {
      cards = app.findCollectionByNameOrId('fin_cards')
    } catch (_) {}
    if (!cards) {
      const WRITE = (k) => BASE + '(' + M + ' || (' + P(k) + ' && ' + CONG('account_id.congregation') + '))'
      cards = new Collection({
        name: 'fin_cards',
        type: 'base',
        listRule: READ('account_id.congregation', 'holder_user_id = @request.auth.id'),
        viewRule: READ('account_id.congregation', 'holder_user_id = @request.auth.id'),
        createRule:
          WRITE('financeiro.cadastros.novo') +
          " && account_id.church_id = church_id && account_id.kind = 'CARTAO'",
        updateRule:
          WRITE('financeiro.cadastros.alterar') +
          ' && (@request.body.church_id:isset = false || @request.body.church_id = church_id)' +
          ' && (@request.body.account_id:isset = false || @request.body.account_id = account_id)',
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
            name: 'account_id',
            type: 'relation',
            required: true,
            collectionId: accounts.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          // Só os 4 últimos números (nunca o número inteiro, validade ou código)
          { name: 'last4', type: 'text', required: true, min: 4, max: 4, pattern: '^[0-9]{4}$' },
          {
            name: 'kind',
            type: 'select',
            required: true,
            values: ['TITULAR', 'ADICIONAL', 'VIRTUAL'],
            maxSelect: 1,
          },
          { name: 'holder_name', type: 'text', max: 120 },
          {
            name: 'holder_person_id',
            type: 'relation',
            collectionId: people.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'holder_user_id',
            type: 'relation',
            collectionId: users.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'own_limit_cents', type: 'number', onlyInt: true, min: 0 },
          { name: 'notes', type: 'text', max: 300 },
          { name: 'is_active', type: 'bool' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_fin_cards_account ON fin_cards (account_id)'],
      })
      app.save(cards)
    }

    // ---- faturas ----
    let statements = null
    try {
      statements = app.findCollectionByNameOrId('fin_card_statements')
    } catch (_) {}
    if (!statements) {
      statements = new Collection({
        name: 'fin_card_statements',
        type: 'base',
        listRule: READ('account_id.congregation', ''),
        viewRule: READ('account_id.congregation', ''),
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
            name: 'account_id',
            type: 'relation',
            required: true,
            collectionId: accounts.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          // AAAA-MM do vencimento
          { name: 'reference_month', type: 'text', required: true, max: 7 },
          { name: 'period_start', type: 'date' },
          { name: 'period_end', type: 'date' },
          { name: 'closing_date', type: 'date' },
          { name: 'due_date', type: 'date', required: true },
          { name: 'previous_balance_cents', type: 'number', onlyInt: true },
          // Primeira fatura no sistema: a fatura anterior já foi paga e lançada do jeito
          // antigo (saída no banco), então o saldo anterior não espera pagamento aqui
          { name: 'previous_settled_old', type: 'bool' },
          { name: 'payments_cents', type: 'number', onlyInt: true },
          { name: 'purchases_cents', type: 'number', onlyInt: true },
          { name: 'credits_cents', type: 'number', onlyInt: true },
          { name: 'charges_cents', type: 'number', onlyInt: true },
          { name: 'total_cents', type: 'number', onlyInt: true },
          { name: 'minimum_cents', type: 'number', onlyInt: true, min: 0 },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['CONFERINDO', 'CONFERIDA'],
            maxSelect: 1,
          },
          {
            name: 'payment_status',
            type: 'select',
            values: ['EM_ABERTO', 'PARCIAL', 'PAGA'],
            maxSelect: 1,
          },
          { name: 'paid_cents', type: 'number', onlyInt: true },
          { name: 'paid_at', type: 'date' },
          { name: 'bill_id', type: 'text', max: 20 },
          {
            name: 'source',
            type: 'select',
            values: ['PDF', 'OFX', 'CSV', 'DIGITADA'],
            maxSelect: 1,
          },
          {
            name: 'file',
            type: 'file',
            maxSelect: 1,
            maxSize: 15728640,
            mimeTypes: [
              'application/pdf',
              'text/csv',
              'text/plain',
              'application/x-ofx',
              'application/octet-stream',
              'image/jpeg',
              'image/png',
            ],
            protected: true,
          },
          { name: 'file_name', type: 'text', max: 200 },
          { name: 'imported_by_name', type: 'text', max: 200 },
          { name: 'reviewed_by_name', type: 'text', max: 200 },
          { name: 'reviewed_at', type: 'date' },
          { name: 'reopen_reason', type: 'text', max: 500 },
          { name: 'reopened_by_name', type: 'text', max: 200 },
          // Sugestões da IA para as linhas sem regra: PENDENTE (na fila), FEITO, ERRO
          { name: 'ai_status', type: 'text', max: 20 },
          { name: 'notes', type: 'text', max: 1000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_fin_card_statements_account ON fin_card_statements (account_id, reference_month)',
        ],
      })
      app.save(statements)
    }

    // ---- compras parceladas ----
    let plans = null
    try {
      plans = app.findCollectionByNameOrId('fin_card_plans')
    } catch (_) {}
    if (!plans) {
      plans = new Collection({
        name: 'fin_card_plans',
        type: 'base',
        listRule: READ('account_id.congregation', ''),
        viewRule: READ('account_id.congregation', ''),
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
            name: 'account_id',
            type: 'relation',
            required: true,
            collectionId: accounts.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'last4', type: 'text', max: 4 },
          { name: 'merchant_norm', type: 'text', max: 120 },
          { name: 'description', type: 'text', max: 200 },
          { name: 'purchase_date', type: 'date' },
          { name: 'installments', type: 'number', onlyInt: true, min: 2, max: 48 },
          { name: 'installment_cents', type: 'number', onlyInt: true, min: 1 },
          { name: 'total_cents', type: 'number', onlyInt: true, min: 1 },
          // Última parcela que já apareceu numa fatura
          { name: 'last_installment', type: 'number', onlyInt: true, min: 0 },
          // Partes de uma parcela: [{category_id, cost_center_id, campaign_id, supplier_id,
          // description, amount_cents}] (a soma é o valor da parcela)
          { name: 'template', type: 'json', maxSize: 8000 },
          { name: 'is_asset', type: 'bool' },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['ATIVO', 'TERMINADO', 'CANCELADO'],
            maxSelect: 1,
          },
          { name: 'created_by_name', type: 'text', max: 200 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_fin_card_plans_account ON fin_card_plans (account_id, status)'],
      })
      app.save(plans)
    }

    // ---- linhas da fatura (e compras aguardando a fatura) ----
    let lines = null
    try {
      lines = app.findCollectionByNameOrId('fin_card_lines')
    } catch (_) {}
    if (!lines) {
      lines = new Collection({
        name: 'fin_card_lines',
        type: 'base',
        listRule: READ('account_id.congregation', 'card_id.holder_user_id = @request.auth.id'),
        viewRule: READ('account_id.congregation', 'card_id.holder_user_id = @request.auth.id'),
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
            name: 'account_id',
            type: 'relation',
            required: true,
            collectionId: accounts.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          // Vazio = compra lançada antes da fatura (comprovante), aguardando a fatura
          {
            name: 'statement_id',
            type: 'relation',
            collectionId: statements.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'card_id',
            type: 'relation',
            collectionId: cards.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'last4', type: 'text', max: 4 },
          { name: 'seq', type: 'number', onlyInt: true, min: 0 },
          // Identidade da linha (cartão + data + valor + texto + parcela + ordem): não duplica
          { name: 'fingerprint', type: 'text', max: 300 },
          { name: 'date', type: 'date', required: true },
          { name: 'description', type: 'text', max: 300 },
          { name: 'merchant_norm', type: 'text', max: 120 },
          // Positivo = compra ou encargo (a dívida cresce); negativo = crédito ou pagamento
          { name: 'amount_cents', type: 'number', onlyInt: true, required: true },
          {
            name: 'kind',
            type: 'select',
            required: true,
            values: [
              'COMPRA',
              'PARCELA',
              'ESTORNO',
              'PAGAMENTO',
              'ANUIDADE',
              'TARIFA',
              'JUROS',
              'MULTA',
              'IOF',
              'CASHBACK',
              'SAQUE',
              'AJUSTE',
            ],
            maxSelect: 1,
          },
          { name: 'installment', type: 'number', onlyInt: true, min: 0 },
          { name: 'installments', type: 'number', onlyInt: true, min: 0 },
          {
            name: 'plan_id',
            type: 'relation',
            collectionId: plans.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          // Parcelamento novo (parcela 01) ou plano não achado: alguém confirma
          { name: 'plan_pending', type: 'bool' },
          { name: 'currency', type: 'text', max: 3 },
          { name: 'amount_original_cents', type: 'number', onlyInt: true },
          { name: 'fx_rate', type: 'number' },
          {
            name: 'status',
            type: 'select',
            required: true,
            // AGUARDANDO: compra lançada pelo comprovante, sem fatura ainda
            // PENDENTE: na fatura, falta detalhar · DETALHADA: partes somam o valor
            // CONTESTADA: ninguém reconhece (protocolo do banco) · INFO: pagamento da fatura
            values: ['AGUARDANDO', 'PENDENTE', 'DETALHADA', 'CONTESTADA', 'INFO'],
            maxSelect: 1,
          },
          // Sugestão (regra, IA ou comprovante): [{category_id, cost_center_id, ...amount_cents}]
          { name: 'suggestion', type: 'json', maxSize: 8000 },
          // REGRA, IA, PLANO, COMPROVANTE, ENCARGO
          { name: 'suggest_source', type: 'text', max: 20 },
          { name: 'is_asset', type: 'bool' },
          {
            name: 'attachment',
            type: 'file',
            maxSelect: 1,
            maxSize: 10485760,
            mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'],
            protected: true,
          },
          { name: 'receipt_source', type: 'text', max: 20 },
          { name: 'no_receipt_reason', type: 'text', max: 300 },
          { name: 'no_receipt_by_name', type: 'text', max: 200 },
          { name: 'approved_by_name', type: 'text', max: 200 },
          { name: 'approved_at', type: 'date' },
          { name: 'dispute_protocol', type: 'text', max: 100 },
          { name: 'captured_by_name', type: 'text', max: 200 },
          { name: 'detailed_by_name', type: 'text', max: 200 },
          { name: 'paid_cents', type: 'number', onlyInt: true },
          { name: 'notes', type: 'text', max: 500 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_fin_card_lines_statement ON fin_card_lines (statement_id, seq)',
          'CREATE INDEX idx_fin_card_lines_account ON fin_card_lines (account_id, status)',
          'CREATE INDEX idx_fin_card_lines_fp ON fin_card_lines (account_id, fingerprint)',
        ],
      })
      app.save(lines)
      // Estorno → compra, IOF → compra em moeda estrangeira
      lines.fields.add(
        new RelationField({
          name: 'related_line_id',
          collectionId: lines.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
      app.save(lines)
    }

    // ---- partes de cada linha (rateio) ----
    let splits = null
    try {
      splits = app.findCollectionByNameOrId('fin_card_splits')
    } catch (_) {}
    if (!splits) {
      splits = new Collection({
        name: 'fin_card_splits',
        type: 'base',
        listRule: READ('account_id.congregation', 'line_id.card_id.holder_user_id = @request.auth.id'),
        viewRule: READ('account_id.congregation', 'line_id.card_id.holder_user_id = @request.auth.id'),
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
            name: 'account_id',
            type: 'relation',
            required: true,
            collectionId: accounts.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'line_id',
            type: 'relation',
            required: true,
            collectionId: lines.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'seq', type: 'number', onlyInt: true, min: 0 },
          {
            name: 'category_id',
            type: 'relation',
            collectionId: categories.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'cost_center_id',
            type: 'relation',
            collectionId: centers.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'campaign_id',
            type: 'relation',
            collectionId: campaigns.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'supplier_id',
            type: 'relation',
            collectionId: suppliers.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'description', type: 'text', max: 200 },
          // Com o sinal da linha (negativo = crédito)
          { name: 'amount_cents', type: 'number', onlyInt: true, required: true },
          // Quanto já virou lançamento (sempre positivo, até o valor absoluto da parte)
          { name: 'paid_cents', type: 'number', onlyInt: true, min: 0 },
          { name: 'purchase_date', type: 'date' },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_fin_card_splits_line ON fin_card_splits (line_id)',
          'CREATE INDEX idx_fin_card_splits_account ON fin_card_splits (account_id)',
        ],
      })
      app.save(splits)
    }

    // ---- lançamentos e títulos ----
    const txs = app.findCollectionByNameOrId('fin_transactions')
    addField(
      txs,
      new RelationField({
        name: 'card_line_id',
        collectionId: lines.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )
    addField(
      txs,
      new RelationField({
        name: 'card_split_id',
        collectionId: splits.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )
    addField(txs, new DateField({ name: 'purchase_date' }))
    addField(txs, new BoolField({ name: 'is_refund' }))
    const guard =
      ' && @request.body.card_line_id:isset = false && @request.body.card_split_id:isset = false' +
      ' && @request.body.purchase_date:isset = false && @request.body.is_refund:isset = false'
    const create = '' + (txs.createRule || '')
    if (create && create.indexOf('card_split_id') === -1) txs.createRule = create + guard
    const update = '' + (txs.updateRule || '')
    if (update && update.indexOf('card_split_id') === -1) {
      // Lançamento de compra no cartão só muda pela tela do cartão
      txs.updateRule = update + guard + " && card_split_id = ''"
    }
    app.save(txs)

    const bills = app.findCollectionByNameOrId('fin_bills')
    addField(
      bills,
      new RelationField({
        name: 'card_statement_id',
        collectionId: statements.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )
    const bCreate = '' + (bills.createRule || '')
    if (bCreate && bCreate.indexOf('card_statement_id') === -1) {
      bills.createRule = bCreate + ' && @request.body.card_statement_id:isset = false'
    }
    const bUpdate = '' + (bills.updateRule || '')
    if (bUpdate && bUpdate.indexOf('card_statement_id') === -1) {
      // O título da fatura acompanha a fatura: não se edita nem cancela à mão
      bills.updateRule =
        bUpdate + " && card_statement_id = '' && @request.body.card_statement_id:isset = false"
    }
    app.save(bills)

    // ---- perfis de acesso ----
    const grant = (perms) => {
      let changed = false
      const add = (keys) => {
        for (const k of keys) {
          if (perms.indexOf(k) === -1) {
            perms.push(k)
            changed = true
          }
        }
      }
      if (perms.indexOf('financeiro.conciliacao.alterar') !== -1) add(CARD_KEYS_FULL)
      else if (perms.indexOf('financeiro.conciliacao.ver') !== -1) add(CARD_KEYS_SEE)
      return changed
    }
    let profiles = []
    try {
      profiles = app.findRecordsByFilter('access_profiles', "id != ''", '', 0, 0)
    } catch (_) {}
    for (const p of profiles) {
      let perms = []
      try {
        perms = JSON.parse(p.getString('permissions') || '[]') || []
      } catch (_) {}
      if (grant(perms)) {
        perms.sort()
        p.set('permissions', perms)
        app.saveNoValidate(p)
      }
    }
    let members = []
    try {
      members = app.findRecordsByFilter('church_members', "id != ''", '', 0, 0)
    } catch (_) {}
    for (const m of members) {
      let perms = []
      try {
        perms = JSON.parse(m.getString('permissions') || '[]') || []
      } catch (_) {}
      if (perms.indexOf('*') !== -1) continue
      if (grant(perms)) {
        perms.sort()
        m.set('permissions', perms)
        app.saveNoValidate(m)
      }
    }
  },
  (app) => {
    const strip = (rule, piece) => ('' + (rule || '')).split(piece).join('')
    try {
      const txs = app.findCollectionByNameOrId('fin_transactions')
      const guard =
        ' && @request.body.card_line_id:isset = false && @request.body.card_split_id:isset = false' +
        ' && @request.body.purchase_date:isset = false && @request.body.is_refund:isset = false'
      txs.createRule = strip(txs.createRule, guard)
      txs.updateRule = strip(strip(txs.updateRule, guard), " && card_split_id = ''")
      for (const f of ['card_line_id', 'card_split_id', 'purchase_date', 'is_refund']) {
        if (txs.fields.getByName(f)) txs.fields.removeByName(f)
      }
      app.save(txs)
    } catch (_) {}
    try {
      const bills = app.findCollectionByNameOrId('fin_bills')
      bills.createRule = strip(bills.createRule, ' && @request.body.card_statement_id:isset = false')
      bills.updateRule = strip(
        bills.updateRule,
        " && card_statement_id = '' && @request.body.card_statement_id:isset = false",
      )
      if (bills.fields.getByName('card_statement_id')) bills.fields.removeByName('card_statement_id')
      app.save(bills)
    } catch (_) {}
    for (const n of [
      'fin_card_splits',
      'fin_card_lines',
      'fin_card_plans',
      'fin_card_statements',
      'fin_cards',
    ]) {
      try {
        app.delete(app.findCollectionByNameOrId(n))
      } catch (_) {}
    }
    try {
      const accounts = app.findCollectionByNameOrId('fin_accounts')
      for (const f of [
        'card_brand',
        'closing_day',
        'due_day',
        'pay_account_id',
        'autodebit',
        'receipt_required_above_cents',
        'approval_above_cents',
        'card_fee_category_id',
        'card_interest_category_id',
        'card_iof_category_id',
        'card_cashback_category_id',
      ]) {
        if (accounts.fields.getByName(f)) accounts.fields.removeByName(f)
      }
      app.save(accounts)
    } catch (_) {}
  },
)
