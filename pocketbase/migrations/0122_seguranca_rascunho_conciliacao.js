// Migração 0122: rascunho da conciliação guardado no servidor (revisão de UX/UI, etapa 3,
// 31/12/2026).
//
// Antes o rascunho ("Pôr no rascunho" → "Salvar conciliação") ficava só no navegador: começar
// no computador e terminar no iPhone perdia tudo, e a outra pessoa da tesouraria não via.
// Agora há um rascunho por conta (fin_reconcile_drafts), visto por quem vê a conciliação
// daquela conta e mudado por quem pode conciliar. O rascunho não lança nada: ao salvar, a
// tela usa as mesmas rotas de sempre, com as mesmas conferências do servidor.
//
// updated_by_name é gravado pelo hook finance_reconcile_drafts.js (nome de quem mexeu por
// último); o que o navegador mandar nesse campo é ignorado.

const BASE =
  "@request.auth.id != '' && @collection.church_members.church_id ?= church_id && " +
  '@collection.church_members.user_id ?= @request.auth.id && ' +
  '@collection.church_members.is_active ?= true && '
const M = "@collection.church_members.role ?= 'MASTER'"
const P = (k) => '@collection.church_members.permissions ?~ \'"' + k + '"\''
const CONG =
  '(@collection.church_members.cong_financeiro ?~ \'"*"\' || ' +
  '@collection.church_members.cong_financeiro ?~ account_id.congregation)'

const READ =
  BASE +
  '(' +
  M +
  ' || ((' +
  P('financeiro.conciliacao.ver') +
  ' || ' +
  P('financeiro.conciliacao.alterar') +
  ') && ' +
  CONG +
  '))'
const WRITE = BASE + '(' + M + ' || (' + P('financeiro.conciliacao.alterar') + ' && ' + CONG + '))'

migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('fin_reconcile_drafts')
      return
    } catch (_) {}
    const churches = app.findCollectionByNameOrId('churches')
    const accounts = app.findCollectionByNameOrId('fin_accounts')
    const col = new Collection({
      name: 'fin_reconcile_drafts',
      type: 'base',
      listRule: READ,
      viewRule: READ,
      createRule: WRITE + ' && account_id.church_id = church_id',
      updateRule:
        WRITE +
        ' && (@request.body.church_id:isset = false || @request.body.church_id = church_id)' +
        ' && (@request.body.account_id:isset = false || @request.body.account_id = account_id)',
      deleteRule: WRITE,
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
          cascadeDelete: true,
          maxSelect: 1,
        },
        // { [id do movimento do extrato]: { target, label } }
        { name: 'items', type: 'json', maxSize: 512000 },
        { name: 'updated_by_name', type: 'text', max: 120 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_fin_reconcile_drafts_account ON fin_reconcile_drafts (account_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('fin_reconcile_drafts'))
    } catch (_) {}
  },
)
