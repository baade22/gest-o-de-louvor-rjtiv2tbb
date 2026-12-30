// Migração 0121: quem lançou e quem alterou cada lançamento (revisão de design, 30/12/2026).
//
// O Financeiro passa a mostrar "Lançado por Ana em 29/12 14:32 · Alterado por Bruno em 30/12"
// em cada lançamento, como os bancos fazem. Os nomes são gravados pelo hook
// finance_tx_authors.js no momento em que a pessoa salva; ninguém escreve neles pela API.

migrate(
  (app) => {
    const tx = app.findCollectionByNameOrId('fin_transactions')
    if (!tx.fields.getByName('created_by_name')) {
      tx.fields.add(new TextField({ name: 'created_by_name', max: 120 }))
    }
    if (!tx.fields.getByName('updated_by_name')) {
      tx.fields.add(new TextField({ name: 'updated_by_name', max: 120 }))
    }
    app.save(tx)
  },
  (app) => {
    const tx = app.findCollectionByNameOrId('fin_transactions')
    tx.fields.removeByName('created_by_name')
    tx.fields.removeByName('updated_by_name')
    app.save(tx)
  },
)
