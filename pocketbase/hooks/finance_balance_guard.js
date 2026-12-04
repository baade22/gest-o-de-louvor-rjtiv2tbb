// Pagamento sem saldo (pedido do Pedro, 04/12/2026): saída ou transferência que deixe a conta
// negativa é recusada. Caixa em espécie nunca fica negativo; conta bancária só até o limite
// de crédito cadastrado. A regra está em lib/balance_guard.js.
//
// Vale para o que a pessoa lança pela tela (criar ou editar lançamento). O que vem do extrato
// do banco (conciliação, regras, tarifas) não passa por aqui: o banco já aceitou o movimento.
// A baixa de título (finance_bills.js) chama a mesma regra.

onRecordCreateRequest((e) => {
  const guard = require(`${__hooks}/lib/balance_guard.js`);
  const msg = guard.check(e.app, e.record, null);
  if (msg) throw new BadRequestError(msg);
  e.next();
}, "fin_transactions");

onRecordUpdateRequest((e) => {
  const old = e.record.original();
  const rec = e.record;
  const changed =
    ["type", "status", "account_id", "to_account_id", "date"].some(
      (f) => old.getString(f) !== rec.getString(f),
    ) || old.getInt("amount_cents") !== rec.getInt("amount_cents");
  if (changed) {
    const guard = require(`${__hooks}/lib/balance_guard.js`);
    const msg = guard.check(e.app, rec, old);
    if (msg) throw new BadRequestError(msg);
  }
  e.next();
}, "fin_transactions");
