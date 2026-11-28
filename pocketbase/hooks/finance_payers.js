// Quem pagou (Financeiro): CPF/CNPJ do extrato levado para a entrada e vínculo com o cadastro.
//
// - Entrada conciliada com um movimento do extrato ganha payer_doc/payer_name do movimento
//   (CPF/CNPJ e nome que o banco mandou; sem documento, o nome que o extrato traz).
// - Se a entrada não tem pessoa e existe UMA ficha em Membros com esse CPF/CNPJ, a entrada passa
//   a ser dessa pessoa, mesmo que tenha sido lançada como anônima (pedido do Pedro, 28/11/2026:
//   o Pix de quem tem o CPF na ficha entra no nome dela sozinho). Duas fichas com o mesmo
//   documento: ninguém é escolhido.
// - Quando alguém é cadastrado (ou ganha CPF no cadastro), as entradas de antes com esse
//   CPF/CNPJ e sem pessoa passam a ser dela, anônimas inclusive. Isso é só identificação (não
//   muda valor nem categoria), então vale também em mês fechado e não mexe na data de alteração
//   do lançamento (não derruba a aprovação do conselho fiscal).
// - Depois de ligada, se a tesouraria tirar a pessoa à mão, a escolha fica: a entrada só é
//   ligada de novo se o CPF ou o movimento do extrato mudarem.
// Nada aqui cria pessoa: quem não tem cadastro só aparece nos relatórios do Financeiro.

// Antes de gravar a entrada: completa o pagador e a pessoa
onRecordCreate((e) => {
  const tx = e.record
  if (tx.getString('type') !== 'ENTRADA') return e.next()
  const lineId = tx.getString('bank_line_id')
  if (lineId && !tx.getString('payer_doc') && !tx.getString('payer_name')) {
    try {
      const line = e.app.findRecordById('fin_bank_lines', lineId)
      const doc = line.getString('counterparty_doc')
      tx.set('payer_doc', doc)
      tx.set(
        'payer_name',
        (doc ? line.getString('counterparty_name') : '') || line.getString('counterparty'),
      )
    } catch (_) {}
  }
  const doc = tx.getString('payer_doc')
  if (doc && !tx.getString('person_id')) {
    try {
      const match = e.app
        .findRecordsByFilter('people', "church_id = {:c} && document != ''", '', 0, 0, {
          c: tx.getString('church_id'),
        })
        .filter((p) => String(p.getString('document')).replace(/\D/g, '') === doc)
      if (match.length === 1) {
        tx.set('person_id', match[0].id)
        tx.set('is_anonymous', false)
      }
    } catch (_) {}
  }
  return e.next()
}, 'fin_transactions')

onRecordUpdate((e) => {
  const tx = e.record
  if (tx.getString('type') !== 'ENTRADA') return e.next()
  const lineId = tx.getString('bank_line_id')
  if (lineId && !tx.getString('payer_doc') && !tx.getString('payer_name')) {
    try {
      const line = e.app.findRecordById('fin_bank_lines', lineId)
      const doc = line.getString('counterparty_doc')
      tx.set('payer_doc', doc)
      tx.set(
        'payer_name',
        (doc ? line.getString('counterparty_name') : '') || line.getString('counterparty'),
      )
    } catch (_) {}
  }
  const doc = tx.getString('payer_doc')
  // Anônima só é ligada quando o CPF ou o movimento do extrato acabou de chegar: se alguém
  // tirou a pessoa à mão depois, a escolha fica.
  const old = tx.original()
  const fresh =
    !old ||
    old.getString('payer_doc') !== doc ||
    old.getString('bank_line_id') !== tx.getString('bank_line_id')
  if (doc && !tx.getString('person_id') && (fresh || !tx.getBool('is_anonymous'))) {
    try {
      const match = e.app
        .findRecordsByFilter('people', "church_id = {:c} && document != ''", '', 0, 0, {
          c: tx.getString('church_id'),
        })
        .filter((p) => String(p.getString('document')).replace(/\D/g, '') === doc)
      if (match.length === 1) {
        tx.set('person_id', match[0].id)
        tx.set('is_anonymous', false)
      }
    } catch (_) {}
  }
  return e.next()
}, 'fin_transactions')

// O banco mandou o CPF/CNPJ depois (movimento gravado antes): leva para a entrada já conciliada
onRecordAfterUpdateSuccess((e) => {
  const line = e.record
  const doc = line.getString('counterparty_doc')
  const before = line.original() ? line.original().getString('counterparty_doc') : ''
  const txId = line.getString('transaction_id')
  if (doc && doc !== before && txId) {
    try {
      const tx = e.app.findRecordById('fin_transactions', txId)
      if (tx.getString('type') === 'ENTRADA' && !tx.getString('payer_doc')) {
        tx.set('payer_doc', doc)
        tx.set('payer_name', line.getString('counterparty_name'))
        e.app.save(tx)
      }
    } catch (err) {
      console.log('finance_payers: ' + err)
    }
  }
  e.next()
}, 'fin_bank_lines')

// Pessoa cadastrada (ou que ganhou CPF/CNPJ): as entradas de antes com esse documento são dela
onRecordAfterCreateSuccess((e) => {
  const person = e.record
  const doc = String(person.getString('document')).replace(/\D/g, '')
  const before = person.original()
    ? String(person.original().getString('document')).replace(/\D/g, '')
    : ''
  if ((doc.length === 11 || doc.length === 14) && doc !== before) {
    try {
      const churchId = person.getString('church_id')
      // Outra ficha com o mesmo documento: não dá para saber de quem é
      const same = e.app
        .findRecordsByFilter(
          'people',
          "church_id = {:c} && document != '' && id != {:p}",
          '',
          0,
          0,
          {
            c: churchId,
            p: person.id,
          },
        )
        .filter((p) => String(p.getString('document')).replace(/\D/g, '') === doc)
      if (same.length === 0) {
        // Direto no banco: só identificação, vale em mês fechado e não muda "updated"
        e.app
          .db()
          .newQuery(
            "UPDATE fin_transactions SET person_id = {:p}, is_anonymous = 0 WHERE church_id = {:c} AND payer_doc = {:d} AND person_id = '' AND type = 'ENTRADA'",
          )
          .bind({ p: person.id, c: churchId, d: doc })
          .execute()
      }
    } catch (err) {
      console.log('finance_payers: ' + err)
    }
  }
  e.next()
}, 'people')

onRecordAfterUpdateSuccess((e) => {
  const person = e.record
  const doc = String(person.getString('document')).replace(/\D/g, '')
  const before = person.original()
    ? String(person.original().getString('document')).replace(/\D/g, '')
    : ''
  if ((doc.length === 11 || doc.length === 14) && doc !== before) {
    try {
      const churchId = person.getString('church_id')
      // Outra ficha com o mesmo documento: não dá para saber de quem é
      const same = e.app
        .findRecordsByFilter(
          'people',
          "church_id = {:c} && document != '' && id != {:p}",
          '',
          0,
          0,
          {
            c: churchId,
            p: person.id,
          },
        )
        .filter((p) => String(p.getString('document')).replace(/\D/g, '') === doc)
      if (same.length === 0) {
        // Direto no banco: só identificação, vale em mês fechado e não muda "updated"
        e.app
          .db()
          .newQuery(
            "UPDATE fin_transactions SET person_id = {:p}, is_anonymous = 0 WHERE church_id = {:c} AND payer_doc = {:d} AND person_id = '' AND type = 'ENTRADA'",
          )
          .bind({ p: person.id, c: churchId, d: doc })
          .execute()
      }
    } catch (err) {
      console.log('finance_payers: ' + err)
    }
  }
  e.next()
}, 'people')
