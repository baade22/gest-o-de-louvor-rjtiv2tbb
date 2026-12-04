// Migração 0115: limite de crédito da conta (pedido do Pedro, 04/12/2026).
//
// Pagamento ou transferência que deixe a conta negativa é recusado (hook
// finance_balance_guard.js). Só a conta bancária com limite de crédito (cheque especial)
// pode ficar negativa, até esse limite. Caixa em espécie nunca fica negativo. Sem valor = 0.

migrate(
  (app) => {
    const accounts = app.findCollectionByNameOrId("fin_accounts");
    if (!accounts.fields.getByName("credit_limit_cents")) {
      accounts.fields.add(
        new NumberField({ name: "credit_limit_cents", onlyInt: true, min: 0 }),
      );
    }
    app.save(accounts);
  },
  (app) => {
    const accounts = app.findCollectionByNameOrId("fin_accounts");
    accounts.fields.removeByName("credit_limit_cents");
    app.save(accounts);
  },
);
