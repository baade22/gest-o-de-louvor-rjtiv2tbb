// Migração 0114: contribuições ligadas à ficha pelo CPF, inclusive as antigas (pedido do Pedro,
// 28/11/2026).
//
// O Pix de quem tem o CPF na ficha deve entrar no nome dela sozinho, mesmo que a entrada tenha
// sido lançada como anônima (ex.: "Lançar marcados" numa categoria de contribuição). O hook
// finance_payers.js passa a fazer isso dali em diante; esta migração arruma o que já existe:
//
// 1. Entrada conciliada sem o CPF de quem pagou ganha o CPF/CNPJ e o nome do movimento do
//    extrato (as de antes do PR #90).
// 2. Entrada sem pessoa (anônima ou não) cujo CPF/CNPJ é de UMA ficha da mesma igreja passa a
//    ser dessa pessoa e deixa de ser anônima. Documento em duas fichas fica como está.
//
// É só identificação (não muda valor, categoria nem data): grava direto no banco, vale em mês
// fechado e não muda "updated" (não derruba a aprovação do conselho fiscal). Pode rodar de
// novo sem efeito. Não há volta: a migração não guarda quais eram anônimas.

migrate(
  (app) => {
    const db = app.db()

    // 1. CPF do extrato nas entradas conciliadas
    db.newQuery(
      "UPDATE fin_transactions SET payer_doc = (SELECT l.counterparty_doc FROM fin_bank_lines l WHERE l.id = fin_transactions.bank_line_id), payer_name = COALESCE(NULLIF(payer_name, ''), (SELECT l.counterparty_name FROM fin_bank_lines l WHERE l.id = fin_transactions.bank_line_id), '') WHERE type = 'ENTRADA' AND payer_doc = '' AND bank_line_id != '' AND EXISTS (SELECT 1 FROM fin_bank_lines l WHERE l.id = fin_transactions.bank_line_id AND l.counterparty_doc != '')",
    ).execute()

    // 2. Documento de uma ficha só → a entrada é dela
    const people = app.findRecordsByFilter('people', "document != ''", '', 0, 0)
    const byKey = {}
    for (const p of people) {
      const doc = String(p.getString('document')).replace(/\D/g, '')
      if (doc.length !== 11 && doc.length !== 14) continue
      const key = p.getString('church_id') + '|' + doc
      byKey[key] = byKey[key] ? 'DUPLICADO' : p.id
    }
    let linked = 0
    for (const key in byKey) {
      const personId = byKey[key]
      if (personId === 'DUPLICADO') continue
      const parts = key.split('|')
      const res = db
        .newQuery(
          "UPDATE fin_transactions SET person_id = {:p}, is_anonymous = 0 WHERE church_id = {:c} AND payer_doc = {:d} AND person_id = '' AND type = 'ENTRADA'",
        )
        .bind({ p: personId, c: parts[0], d: parts[1] })
        .execute()
      try {
        linked += res.rowsAffected()
      } catch (_) {}
    }
    console.log('0114: entradas ligadas pelo CPF: ' + linked)
  },
  () => {
    // Sem volta (não se sabe quais eram anônimas)
  },
)
