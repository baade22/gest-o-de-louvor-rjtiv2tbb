// Gatilho do cartão de crédito (migração 0120): um lançamento que mexe numa conta de cartão
// refaz as contas dele (lib/card_ledger.js). Os lançamentos das compras (card_split_id) são o
// resultado do próprio acerto e não disparam de novo.

function run(app, tx, old) {
  if (tx.getString('card_split_id')) return
  const ids = {}
  for (const r of old ? [tx, old] : [tx]) {
    for (const f of ['account_id', 'to_account_id']) {
      const id = r.getString(f)
      if (id) ids[id] = true
    }
  }
  for (const id of Object.keys(ids)) {
    let acc = null
    try {
      acc = app.findRecordById('fin_accounts', id)
    } catch (_) {
      continue
    }
    if (acc.getString('kind') !== 'CARTAO') continue
    try {
      const r = require(`${__hooks}/lib/card_ledger.js`).settle(app, id, tx.getString('created_by'))
      if (r.errors && r.errors.length) console.log('cartões: ' + r.errors.join(' | '))
    } catch (err) {
      console.log('cartões: não foi possível acertar o cartão ' + id + ': ' + err)
    }
  }
}

module.exports = { run: run }
