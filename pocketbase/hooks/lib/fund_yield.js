// Rendimento automático da conta do fundo (pedido do Pedro, 18/12/2026)
//
// O rendimento de um fundo (ex.: Fundo Max DI do Bradesco) nunca vem no extrato: só as
// aplicações e os resgates. A cada busca do banco, o saldo do fundo informado pelo banco é
// comparado com o saldo conciliado da conta do fundo no LouvorFlow, e a diferença vira um
// lançamento de rendimento do dia (entrada em "Rendimentos"; quando o fundo cai, por exemplo
// pelo IR come-cotas, saída em "Rendimento negativo"). Um lançamento automático por dia: as
// buscas seguintes do mesmo dia só ajustam o valor dele.
//
// Fica de fora (para uma pessoa olhar) quando:
// - há aplicação ou resgate do fundo ainda a conciliar (a diferença pode ser isso);
// - a diferença passa de 2% do saldo (grande demais para ser rendimento);
// - o mês está fechado (a trava do fechamento recusa).
//
// Usado por finance_bank_sync.js. Fica em lib/ (sem .pb.js) para o PocketBase não carregar
// como hook.

const MARK = "Rendimento automático do fundo";
const MAX_SHARE = 0.02;

/**
 * Decide o lançamento automático do dia. Puro, para testar.
 * bank: saldo do fundo no banco; realized: saldo conciliado sem o automático de hoje;
 * pending: aplicações/resgates do fundo a conciliar.
 * Devolve { action: 'SKIP', reason } | { action: 'NONE' } | { action: 'SET', type, cents }.
 */
function plan(bank, realized, pending) {
  if (!Number.isInteger(bank) || bank <= 0)
    return { action: "SKIP", reason: "sem saldo do fundo" };
  if (pending > 0)
    return {
      action: "SKIP",
      reason: "aplicação ou resgate do fundo a conciliar",
    };
  const diff = bank - realized;
  if (diff === 0) return { action: "NONE" };
  if (Math.abs(diff) > Math.round(bank * MAX_SHARE))
    return {
      action: "SKIP",
      reason: "diferença grande demais para ser rendimento",
    };
  return {
    action: "SET",
    type: diff > 0 ? "ENTRADA" : "SAIDA",
    cents: Math.abs(diff),
  };
}

/** Dia de Brasília (AAAA-MM-DD) de um instante. */
function brtDay(iso) {
  const s = String(iso || "").replace(" ", "T");
  const t = Date.parse(/[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : s + "Z");
  const ms = Number.isNaN(t) ? Date.now() : t;
  return new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function categoryFor(app, churchId, type) {
  const name = type === "ENTRADA" ? "Rendimentos" : "Rendimento negativo";
  const rows = app.findRecordsByFilter(
    "fin_categories",
    "church_id = {:c} && direction = {:d} && is_active = true && is_group != true && (name ~ 'rendiment' || name ~ 'rentab')",
    "created",
    20,
    0,
    { c: churchId, d: type },
  );
  const exact = rows.find(
    (r) => r.getString("name").toLowerCase() === name.toLowerCase(),
  );
  if (exact || rows.length) return (exact || rows[0]).id;
  const cat = new Record(app.findCollectionByNameOrId("fin_categories"));
  cat.set("church_id", churchId);
  cat.set("name", name);
  cat.set("direction", type);
  cat.set("is_active", true);
  app.save(cat);
  return cat.id;
}

function ownerOf(app, churchId) {
  const rows = app.findRecordsByFilter(
    "church_members",
    "church_id = {:c} && role = 'MASTER' && is_active = true",
    "created",
    1,
    0,
    { c: churchId },
  );
  return rows.length ? rows[0].getString("user_id") : "";
}

/**
 * Ajusta o rendimento automático do dia da conta do fundo. Devolve um texto curto para o
 * log do conector (o que fez ou por que não fez).
 */
function sync(app, churchId, accountId, bankCents, balanceAt) {
  const guard = require(`${__hooks}/lib/balance_guard.js`);
  const day = brtDay(balanceAt);
  const mine = app.findRecordsByFilter(
    "fin_transactions",
    "church_id = {:c} && account_id = {:a} && status = 'CONFIRMADO' && notes = {:m} && date >= {:from} && date <= {:to}",
    "created",
    10,
    0,
    {
      c: churchId,
      a: accountId,
      m: MARK,
      from: day + " 00:00:00.000Z",
      to: day + " 23:59:59.999Z",
    },
  );
  const today = mine.length ? mine[0] : null;
  const pending = app.findRecordsByFilter(
    "fin_bank_lines",
    "church_id = {:c} && account_id = {:a} && status = 'PENDENTE'",
    "",
    1,
    0,
    { c: churchId, a: accountId },
  ).length;
  const realized = guard.balanceOf(app, accountId, today ? today.id : "");
  const p = plan(bankCents, realized, pending);
  if (p.action === "SKIP") return "rendimento do fundo não lançado: " + p.reason;
  if (p.action === "NONE") {
    if (today) app.delete(today);
    return "fundo igual ao banco";
  }
  let tx = today;
  if (!tx) {
    const userId = ownerOf(app, churchId);
    if (!userId) return "rendimento do fundo não lançado: igreja sem MASTER";
    tx = new Record(app.findCollectionByNameOrId("fin_transactions"));
    tx.set("church_id", churchId);
    tx.set("account_id", accountId);
    tx.set("date", day + " 12:00:00.000Z");
    tx.set("status", "CONFIRMADO");
    tx.set("notes", MARK);
    tx.set("created_by", userId);
  } else if (
    tx.getString("type") === p.type &&
    tx.getInt("amount_cents") === p.cents
  ) {
    return "rendimento do fundo já lançado";
  }
  tx.set("type", p.type);
  tx.set("amount_cents", p.cents);
  tx.set("category_id", categoryFor(app, churchId, p.type));
  tx.set(
    "description",
    p.type === "ENTRADA"
      ? "Rendimento do fundo"
      : "Rendimento negativo do fundo (IR ou queda da cota)",
  );
  app.save(tx);
  return (
    "rendimento do fundo do dia " +
    day +
    ": " +
    (p.type === "ENTRADA" ? "+" : "-") +
    (p.cents / 100).toFixed(2)
  );
}

module.exports = { plan: plan, sync: sync, brtDay: brtDay, MARK: MARK };
