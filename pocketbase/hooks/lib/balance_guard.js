// Saldo não pode ficar negativo (pedido do Pedro, 04/12/2026)
//
// Um pagamento (saída) ou transferência que deixe a conta de origem negativa é recusado.
// Caixa em espécie nunca fica negativo. Conta bancária só fica negativa até o limite de
// crédito cadastrado na conta (fin_accounts.credit_limit_cents, migração 0115).
//
// O saldo é o mesmo da tela Saldos: na conta bancária só vale o que foi conciliado com o
// extrato (src/lib/realizedBalance.ts); o pagamento novo entra como se já tivesse saído.
// A conferência é dia a dia, da data do pagamento em diante, para que um pagamento com data
// antiga não deixe negativo um dia que já passou.
//
// Só bloqueia quando a mudança piora o saldo: se a conta já estava negativa por lançamentos
// antigos, o que não mexe nisso continua passando. Cartão e "outra" ficam de fora.
//
// Usado por finance_balance_guard.js (lançamentos pela API) e finance_bills.js (baixa).
// Fica em lib/ (sem .pb.js) para o PocketBase não carregar como hook.

const GUARDED = ["CAIXA", "BANCO", "APLICACAO", "PLATAFORMA"];

const ymd = (s) => String(s || "").slice(0, 10);

const money = (cents) => {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const reais = String(Math.floor(abs / 100)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ".",
  );
  const cs = String(abs % 100).padStart(2, "0");
  return (neg ? "-R$ " : "R$ ") + reais + "," + cs;
};

const brDate = (d) =>
  d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4);

/** Efeito do lançamento no saldo da conta (como txEffect do site). */
function effect(tx, accountId) {
  if (tx.status !== "CONFIRMADO") return 0;
  if (tx.type === "TRANSFERENCIA") {
    let v = 0;
    if (tx.account_id === accountId) v -= tx.amount_cents;
    if (tx.to_account_id === accountId) v += tx.amount_cents;
    return v;
  }
  if (tx.account_id !== accountId) return 0;
  return tx.type === "SAIDA" ? -tx.amount_cents : tx.amount_cents;
}

function plain(rec) {
  return {
    id: rec.id || "",
    church_id: rec.getString("church_id"),
    type: rec.getString("type"),
    status: rec.getString("status") || "CONFIRMADO",
    account_id: rec.getString("account_id"),
    to_account_id: rec.getString("to_account_id"),
    amount_cents: rec.getInt("amount_cents"),
    date: ymd(rec.getString("date")),
    bank_line_id: rec.getString("bank_line_id"),
    to_bank_line_id: rec.getString("to_bank_line_id"),
    notes: rec.getString("notes"),
  };
}

/** Início da conciliação e se é conta de fundo (como listReconcileStarts do site). */
function reconcileInfo(app, churchId, accountId) {
  let start = "";
  let fund = false;
  try {
    const first = app.findRecordsByFilter(
      "fin_bank_lines",
      "church_id = {:c} && account_id = {:a} && status != 'EXTRATO'",
      "date",
      1,
      0,
      { c: churchId, a: accountId },
    );
    if (first.length) {
      start = ymd(first[0].getString("date"));
      const own = app.findRecordsByFilter(
        "fin_bank_lines",
        "church_id = {:c} && account_id = {:a} && fitid !~ '%|inv'",
        "",
        1,
        0,
        { c: churchId, a: accountId },
      );
      fund = own.length === 0;
    }
  } catch (_) {}
  return { start: start, fund: fund };
}

/** O lançamento já vale no saldo desta conta? (como isRealized do site) */
function realized(tx, accountId, info) {
  if (!info.start) return true;
  if (tx.date < info.start) return true;
  if (tx.type !== "TRANSFERENCIA" && info.fund) return true;
  if (
    tx.type === "TRANSFERENCIA" &&
    tx.to_account_id === accountId &&
    tx.account_id !== accountId
  )
    return !!tx.to_bank_line_id;
  return !!tx.bank_line_id;
}

/** Saldo de fim de cada dia, da data em diante (o primeiro é o próprio dia `from`). */
function series(opening, deltas, from, days) {
  let running = opening;
  for (const d of Object.keys(deltas)) if (d < from) running += deltas[d];
  const out = [];
  for (const d of days) {
    running += deltas[d] || 0;
    out.push(running);
  }
  return out;
}

/**
 * Confere o lançamento proposto. Devolve a mensagem de recusa, ou '' quando pode salvar.
 * proposed: registro (Record) ou objeto simples; previous: versão antiga numa edição.
 */
function check(app, proposed, previous) {
  const tx =
    typeof proposed.getString === "function" ? plain(proposed) : proposed;
  const old = previous
    ? typeof previous.getString === "function"
      ? plain(previous)
      : previous
    : null;
  if (tx.status !== "CONFIRMADO") return "";
  if (tx.type !== "SAIDA" && tx.type !== "TRANSFERENCIA") return "";
  if (!(tx.amount_cents > 0) || !tx.account_id || !tx.date) return "";
  // Histórico trazido do Eklesia: entra como era
  if (String(tx.notes || "").indexOf("Importado do Eklesia #") !== -1)
    return "";

  const accountId = tx.account_id;
  let account = null;
  try {
    account = app.findRecordById("fin_accounts", accountId);
  } catch (_) {
    return "";
  }
  const kind = account.getString("kind");
  if (GUARDED.indexOf(kind) === -1) return "";
  const limit =
    kind === "CAIXA" ? 0 : Math.max(0, account.getInt("credit_limit_cents"));
  const churchId = account.getString("church_id");
  const info =
    kind === "CAIXA"
      ? { start: "", fund: false }
      : reconcileInfo(app, churchId, accountId);

  const rows = app.findRecordsByFilter(
    "fin_transactions",
    "church_id = {:c} && status = 'CONFIRMADO' && (account_id = {:a} || to_account_id = {:a})",
    "",
    0,
    0,
    { c: churchId, a: accountId },
  );
  const base = {};
  for (const r of rows) {
    if (tx.id && r.id === tx.id) continue;
    const t = plain(r);
    const v = effect(t, accountId);
    if (!v || !realized(t, accountId, info)) continue;
    base[t.date] = (base[t.date] || 0) + v;
  }
  const withTx = (extra) => {
    const out = {};
    for (const d in base) out[d] = base[d];
    if (extra) {
      const v = effect(extra, accountId);
      if (v) out[extra.date] = (out[extra.date] || 0) + v;
    }
    return out;
  };

  const opening = account.getInt("opening_balance_cents");
  // Antes: com a versão antiga do lançamento (se valia); depois: com a nova, já valendo.
  // Recusa quando algum dia, da data em diante, fica abaixo do limite por causa da mudança.
  const oldCounts =
    old && old.status === "CONFIRMADO" && realized(old, accountId, info);
  const from = old && old.date && old.date < tx.date ? old.date : tx.date;
  const beforeDeltas = withTx(oldCounts ? old : null);
  const afterDeltas = withTx(tx);
  const daySet = {};
  daySet[from] = true;
  for (const d in afterDeltas) if (d >= from) daySet[d] = true;
  for (const d in beforeDeltas) if (d >= from) daySet[d] = true;
  const days = Object.keys(daySet).sort();
  const before = series(opening, beforeDeltas, from, days);
  const after = series(opening, afterDeltas, from, days);
  let worst = 0;
  let bad = false;
  for (let i = 0; i < days.length; i++) {
    if (
      after[i] < -limit &&
      after[i] < before[i] &&
      (!bad || after[i] < worst)
    ) {
      worst = after[i];
      bad = true;
    }
  }
  if (!bad) return "";

  // Quanto dá para pagar na data: o menor saldo de lá em diante, sem este lançamento
  const without = series(
    opening,
    withTx(null),
    tx.date,
    days.filter((d) => d >= tx.date),
  );
  let room = without.length ? without[0] : 0;
  for (const v of without) if (v < room) room = v;
  const available = Math.max(0, room + limit);
  const name = account.getString("name") || "A conta";
  const why =
    kind === "CAIXA"
      ? "Dinheiro em espécie não pode ficar negativo."
      : limit
        ? "O limite de crédito cadastrado é " + money(limit) + "."
        : "A conta não tem limite de crédito cadastrado.";
  return (
    name +
    " ficaria com " +
    money(worst) +
    (tx.date ? " (a partir de " + brDate(tx.date) + ")" : "") +
    ". " +
    why +
    " Nessa data dá para pagar no máximo " +
    money(available) +
    ". Confira o valor e a conta."
  );
}

/**
 * Saldo conciliado da conta agora (o mesmo da tela Saldos), sem o lançamento `skipId`.
 */
function balanceOf(app, accountId, skipId) {
  const account = app.findRecordById("fin_accounts", accountId);
  const churchId = account.getString("church_id");
  const info = reconcileInfo(app, churchId, accountId);
  const rows = app.findRecordsByFilter(
    "fin_transactions",
    "church_id = {:c} && status = 'CONFIRMADO' && (account_id = {:a} || to_account_id = {:a})",
    "",
    0,
    0,
    { c: churchId, a: accountId },
  );
  let total = account.getInt("opening_balance_cents");
  for (const r of rows) {
    if (skipId && r.id === skipId) continue;
    const t = plain(r);
    if (realized(t, accountId, info)) total += effect(t, accountId);
  }
  return total;
}

module.exports = {
  check: check,
  balanceOf: balanceOf,
  plain: plain,
  reconcileInfo: reconcileInfo,
  realized: realized,
};
