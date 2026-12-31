// Acesso aos dados do Financeiro. As regras de quem lê e quem grava ficam no PocketBase
// (migração 0051); aqui só montamos as consultas.

import pb from "@/lib/pocketbase/client";
import {
  DEFAULT_CATEGORIES,
  addMonthsToDate,
  monthRange,
} from "@/lib/financeSummary";
import type { OfxStatement } from "@/lib/ofx";
import { fundKey } from "@/lib/realizedBalance";
import type {
  FinAccount,
  FinBankConnection,
  BankSecretInput,
  BankSecretsInfo,
  FinBankImport,
  FinBankLine,
  FinBill,
  FinAudit,
  FinAuditComment,
  FinClosing,
  FinClosingCheck,
  FinBillKind,
  FinBudget,
  FinCampaign,
  PublicCampaign,
  FinCategory,
  FinCount,
  FinCountEnvelope,
  FinCostCenter,
  FinSettings,
  FinSigner,
  FinSupplier,
  FinTransaction,
  FinReceipt,
  FinReconcileRule,
  FinReceiptSender,
  FinReceiptsStatus,
  Person,
} from "@/types/finance";

export type RegistryCollection =
  | "fin_accounts"
  | "fin_categories"
  | "fin_cost_centers"
  | "fin_suppliers"
  | "fin_signers"
  | "people";

const byChurch = (churchId: string) =>
  pb.filter("church_id = {:churchId}", { churchId });

export async function listRegistry<T>(
  collection: RegistryCollection,
  churchId: string,
) {
  return pb
    .collection(collection)
    .getFullList<T>({ filter: byChurch(churchId), sort: "name" });
}

export const listAccounts = (churchId: string) =>
  listRegistry<FinAccount>("fin_accounts", churchId);
/** Categorias que recebem lançamento (sem os grupos totalizadores do plano de contas). */
export const listCategories = (churchId: string) =>
  pb.collection("fin_categories").getFullList<FinCategory>({
    filter: pb.filter("church_id = {:churchId} && is_group != true", {
      churchId,
    }),
    sort: "name",
  });
/** Plano de contas inteiro: grupos e categorias. */
export const listCategoryTree = (churchId: string) =>
  listRegistry<FinCategory>("fin_categories", churchId);
export const listCostCenters = (churchId: string) =>
  listRegistry<FinCostCenter>("fin_cost_centers", churchId);
export const listSuppliers = (churchId: string) =>
  listRegistry<FinSupplier>("fin_suppliers", churchId);
export const listPeople = (churchId: string) =>
  listRegistry<Person>("people", churchId);
export const listSigners = (churchId: string) =>
  listRegistry<FinSigner>("fin_signers", churchId);

export async function saveRegistry<T>(
  collection: RegistryCollection,
  churchId: string,
  data: Record<string, unknown>,
  id?: string,
): Promise<T> {
  if (id) return pb.collection(collection).update<T>(id, data);
  return pb
    .collection(collection)
    .create<T>({ is_active: true, ...data, church_id: churchId });
}

/** Cria o plano de contas sugerido (só quando a igreja ainda não tem nenhuma categoria). */
export async function seedDefaultCategories(churchId: string) {
  const groups = new Map<string, string>();
  for (const c of DEFAULT_CATEGORIES) {
    const key = `${c.direction}:${c.group}`;
    if (!groups.has(key)) {
      const g = await pb.collection("fin_categories").create({
        church_id: churchId,
        name: c.group,
        direction: c.direction,
        is_group: true,
        is_contribution: false,
        is_active: true,
      });
      groups.set(key, g.id);
    }
    await pb.collection("fin_categories").create({
      church_id: churchId,
      name: c.name,
      direction: c.direction,
      parent_id: groups.get(key),
      is_contribution: Boolean(c.is_contribution),
      is_active: true,
    });
  }
}

/** Data de calendário (YYYY-MM-DD) gravada ao meio-dia UTC, para não mudar de dia com o fuso. */
export const toPbDate = (ymd: string) => `${ymd} 12:00:00.000Z`;

const EXPAND =
  "account_id,to_account_id,category_id,cost_center_id,person_id,supplier_id,event_id,campaign_id";

export async function listTransactionsOfMonth(churchId: string, ym: string) {
  const { start, end } = monthRange(ym);
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:churchId} && date >= {:start} && date < {:end}",
      {
        churchId,
        start: `${start} 00:00:00`,
        end: `${end} 00:00:00`,
      },
    ),
    sort: "-date,-created",
    expand: EXPAND,
  });
}

/**
 * Lançamentos confirmados iguais ao que vai ser criado (mesmo tipo, contas e valor, até 3 dias
 * de diferença). Serve para avisar antes de lançar em dobro, por exemplo uma transferência que a
 * conciliação já criou a partir do extrato.
 */
export async function findSimilarTransactions(
  churchId: string,
  input: Pick<
    TransactionInput,
    "type" | "date" | "amount_cents" | "account_id" | "to_account_id"
  >,
) {
  const day = 24 * 60 * 60 * 1000;
  const at = new Date(`${input.date}T12:00:00Z`).getTime();
  const from = new Date(at - 3 * day).toISOString().slice(0, 10);
  const to = new Date(at + 3 * day).toISOString().slice(0, 10);
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:c} && status = 'CONFIRMADO' && type = {:t} && amount_cents = {:v} && account_id = {:a} && to_account_id = {:b} && date >= {:from} && date <= {:to}",
      {
        c: churchId,
        t: input.type,
        v: input.amount_cents,
        a: input.account_id,
        b: input.to_account_id || "",
        from: `${from} 00:00:00`,
        to: `${to} 23:59:59`,
      },
    ),
    fields: "id,date,description,amount_cents,bank_line_id,to_bank_line_id",
    sort: "date",
  });
}

/** Todos os lançamentos, só com os campos de que os saldos precisam. */
export async function listLedger(churchId: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: byChurch(churchId),
    fields:
      "id,type,amount_cents,account_id,to_account_id,category_id,person_id,is_anonymous,status,date,description,bank_line_id,to_bank_line_id,is_refund",
    sort: "date",
  });
}

export interface TransactionInput {
  type: FinTransaction["type"];
  date: string; // YYYY-MM-DD
  amount_cents: number;
  description?: string;
  account_id: string;
  to_account_id?: string;
  category_id?: string;
  cost_center_id?: string;
  campaign_id?: string;
  payment_method?: string;
  person_id?: string;
  is_anonymous?: boolean;
  supplier_id?: string;
  event_id?: string;
  notes?: string;
  attachment?: File | null;
}

function toFormData(input: TransactionInput) {
  const form = new FormData();
  const { attachment, date, ...rest } = input;
  form.append("date", toPbDate(date));
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;
    form.append(
      key,
      typeof value === "boolean" ? String(value) : String(value),
    );
  }
  if (attachment) form.append("attachment", attachment);
  return form;
}

/** Lançamentos já trazidos do Eklesia (a marca fica nas observações), estornados também. */
export async function listEklesiaImported(churchId: string) {
  return pb
    .collection("fin_transactions")
    .getFullList<Pick<FinTransaction, "id" | "notes">>({
      filter: pb.filter("church_id = {:churchId} && notes ~ {:mark}", {
        churchId,
        mark: "Importado do Eklesia #",
      }),
      fields: "id,notes",
    });
}

export async function createTransaction(
  churchId: string,
  input: TransactionInput,
) {
  const form = toFormData(input);
  form.append("church_id", churchId);
  form.append("status", "CONFIRMADO");
  form.append("created_by", pb.authStore.record?.id || "");
  return pb.collection("fin_transactions").create<FinTransaction>(form);
}

export async function updateTransaction(id: string, input: TransactionInput) {
  return pb
    .collection("fin_transactions")
    .update<FinTransaction>(id, toFormData(input));
}

/** Estorno: o lançamento continua no histórico, mas sai dos saldos e não pode mais ser editado. */
export async function voidTransaction(id: string, reason: string) {
  return pb
    .collection("fin_transactions")
    .update<FinTransaction>(id, { status: "ESTORNADO", void_reason: reason });
}

export function attachmentUrl(tx: FinTransaction) {
  if (!tx.attachment) return "";
  return pb.files.getURL(tx, tx.attachment);
}

/** Link temporário para comprovantes (o arquivo é protegido). */
export async function openAttachment(tx: FinTransaction) {
  const token = await pb.files.getToken();
  window.open(
    pb.files.getURL(tx, tx.attachment || "", { token }),
    "_blank",
    "noopener",
  );
}

export async function listRecentEvents(churchId: string) {
  return pb
    .collection("events")
    .getList<{ id: string; title: string; date: string }>(1, 30, {
      filter: byChurch(churchId),
      sort: "-date",
      fields: "id,title,date",
    });
}

// ---- Contagem do culto ----

export async function listCounts(churchId: string) {
  return pb.collection("fin_counts").getList<FinCount>(1, 60, {
    filter: byChurch(churchId),
    sort: "-date,-created",
    expand: "account_id,event_id",
  });
}

export interface CountInput {
  date: string; // YYYY-MM-DD
  event_id: string;
  account_id: string;
  cash_cents: number;
  offering_category_id: string;
  envelopes: FinCountEnvelope[];
  notes: string;
}

/** Quem registra a contagem fica como quem contou; a aprovação é sempre de outra pessoa. */
export async function createCount(churchId: string, input: CountInput) {
  return pb.collection("fin_counts").create<FinCount>({
    ...input,
    date: toPbDate(input.date),
    church_id: churchId,
    status: "CONTADO",
    counted_by: pb.authStore.record?.id || "",
  });
}

/** Corrigir a contagem limpa a diferença apontada, e ela volta para conferência. */
export async function updateCount(id: string, input: CountInput) {
  return pb
    .collection("fin_counts")
    .update<FinCount>(id, {
      ...input,
      date: toPbDate(input.date),
      difference_note: "",
    });
}

export async function pointCountDifference(id: string, note: string) {
  return pb
    .collection("fin_counts")
    .update<FinCount>(id, { difference_note: note });
}

export async function cancelCount(id: string) {
  return pb
    .collection("fin_counts")
    .update<FinCount>(id, { status: "CANCELADO" });
}

/** Aprova e cria os lançamentos (servidor, numa transação só). */
export async function approveCount(id: string) {
  return pb.send("/backend/v1/finance/counts/approve", {
    method: "POST",
    body: { count_id: id },
  });
}

// ---- Contas a pagar e a receber ----

const BILL_EXPAND =
  "category_id,supplier_id,person_id,account_id,paid_account_id";

/** Todas as contas de um tipo (em aberto de qualquer data e o histórico recente). */
export async function listBills(churchId: string, kind?: FinBillKind) {
  return pb.collection("fin_bills").getFullList<FinBill>({
    filter: kind
      ? pb.filter("church_id = {:churchId} && kind = {:kind}", {
          churchId,
          kind,
        })
      : byChurch(churchId),
    sort: "due_date,created",
    expand: BILL_EXPAND,
  });
}

/** Contas em aberto, só com o que o painel precisa. */
export async function listOpenBills(churchId: string) {
  return pb.collection("fin_bills").getFullList<FinBill>({
    filter: pb.filter("church_id = {:churchId} && status = 'ABERTO'", {
      churchId,
    }),
    fields: "id,kind,description,amount_cents,settled_cents,due_date,status",
    sort: "due_date",
  });
}

export interface BillInput {
  kind: FinBillKind;
  description: string;
  amount_cents: number;
  due_date: string; // YYYY-MM-DD
  issue_date?: string; // YYYY-MM-DD
  category_id?: string;
  cost_center_id?: string;
  campaign_id?: string;
  supplier_id?: string;
  person_id?: string;
  account_id?: string;
  document_type?: string;
  document_number?: string;
  notes?: string;
  attachment?: File | null;
}

function billForm(
  input: BillInput,
  extra: Record<string, string | number> = {},
) {
  const form = new FormData();
  const { attachment, due_date, issue_date, ...rest } = input;
  form.append("due_date", toPbDate(due_date));
  form.append("issue_date", issue_date ? toPbDate(issue_date) : "");
  for (const [key, value] of Object.entries({ ...rest, ...extra })) {
    if (value === undefined || value === null) continue;
    form.append(key, String(value));
  }
  if (attachment) form.append("attachment", attachment);
  return form;
}

/** Repetição do título, como no Eklesia. */
export type BillRepeat = "UNICA" | "RECORRENTE" | "PARCELADA";

/** Valor de cada parcela: divide o total e põe os centavos que sobram na primeira. */
export function splitInstallments(total: number, times: number) {
  const base = Math.floor(total / times);
  return Array.from({ length: times }, (_, i) =>
    i === 0 ? total - base * (times - 1) : base,
  );
}

/**
 * Cria o título. Recorrente: `repeat` títulos de mesmo valor, um por mês, no mesmo dia.
 * Parcelada: o valor é dividido em `repeat` parcelas mensais. O anexo fica só no primeiro.
 */
export async function createBills(
  churchId: string,
  input: BillInput,
  repeat = 1,
  mode: BillRepeat = "RECORRENTE",
) {
  const times = Math.max(1, Math.min(60, Math.floor(repeat)));
  const amounts =
    mode === "PARCELADA" && times > 1
      ? splitInstallments(input.amount_cents, times)
      : Array(times).fill(input.amount_cents);
  const group =
    times > 1
      ? `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      : "";
  const created: FinBill[] = [];
  for (let i = 0; i < times; i++) {
    const form = billForm(
      {
        ...input,
        amount_cents: amounts[i],
        due_date: addMonthsToDate(input.due_date, i),
        attachment: i === 0 ? input.attachment : null,
      },
      {
        church_id: churchId,
        status: "ABERTO",
        ...(group
          ? { recurrence_group: group, installment: i + 1, installments: times }
          : {}),
      },
    );
    created.push(await pb.collection("fin_bills").create<FinBill>(form));
  }
  return created;
}

export async function updateBill(id: string, input: BillInput) {
  return pb.collection("fin_bills").update<FinBill>(id, billForm(input));
}

/** Cancelar não apaga: a conta sai das pendências e fica no histórico. */
export async function cancelBill(id: string) {
  return pb
    .collection("fin_bills")
    .update<FinBill>(id, { status: "CANCELADO" });
}

export interface SettleInput {
  date: string; // YYYY-MM-DD
  account_id: string;
  amount_cents: number;
  payment_method: string;
  discount_cents?: number;
  interest_cents?: number;
}

/** Baixas de um título (pagamentos ou recebimentos), as estornadas também. */
export async function listBillPayments(billId: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter("bill_id = {:billId}", { billId }),
    sort: "date,created",
    expand: "account_id",
  });
}

/** Baixa: o servidor cria o lançamento e marca a conta como paga, numa transação só. */
export async function settleBill(id: string, input: SettleInput) {
  return pb.send("/backend/v1/finance/bills/settle", {
    method: "POST",
    body: { bill_id: id, ...input },
  });
}

export async function openBillAttachment(bill: FinBill) {
  const token = await pb.files.getToken();
  window.open(
    pb.files.getURL(bill, bill.attachment || "", { token }),
    "_blank",
    "noopener",
  );
}

// ---- Conciliação do extrato ----

export async function listBankLines(churchId: string, accountId: string) {
  return pb.collection("fin_bank_lines").getFullList<FinBankLine>({
    filter: pb.filter("church_id = {:churchId} && account_id = {:accountId}", {
      churchId,
      accountId,
    }),
    sort: "-date,-created",
    expand:
      "transaction_id,transaction_id.category_id,transaction_id.person_id",
  });
}

export async function listBankImports(churchId: string, accountId: string) {
  return pb.collection("fin_bank_imports").getList<FinBankImport>(1, 10, {
    filter: pb.filter("church_id = {:churchId} && account_id = {:accountId}", {
      churchId,
      accountId,
    }),
    sort: "-end_date,-created",
  });
}

/** Lançamentos da conta ainda não conciliados, num período (para as sugestões). */
export async function listUnreconciled(
  churchId: string,
  accountId: string,
  from: string,
  to: string,
) {
  const params = {
    churchId,
    accountId,
    from: `${from} 00:00:00`,
    to: `${to} 23:59:59`,
  };
  const list = (filter: string) =>
    pb.collection("fin_transactions").getFullList<FinTransaction>({
      filter: pb.filter(filter, params),
      sort: "date",
      expand: EXPAND,
    });
  try {
    return await list(
      "church_id = {:churchId} && ((account_id = {:accountId} && bank_line_id = '') || (to_account_id = {:accountId} && to_bank_line_id = '')) && status = 'CONFIRMADO' && date >= {:from} && date <= {:to}",
    );
  } catch (err) {
    // Servidor ainda sem a migração 0086 (campo to_bank_line_id): busca como antes
    if ((err as { status?: number })?.status !== 400) throw err;
    return list(
      "church_id = {:churchId} && (account_id = {:accountId} || to_account_id = {:accountId}) && status = 'CONFIRMADO' && bank_line_id = '' && date >= {:from} && date <= {:to}",
    );
  }
}

export async function importStatement(
  accountId: string,
  fileName: string,
  st: OfxStatement,
): Promise<{ created: number; skipped: number }> {
  return pb.send("/backend/v1/finance/bank/import", {
    method: "POST",
    body: {
      account_id: accountId,
      file_name: fileName,
      start_date: st.startDate,
      end_date: st.endDate,
      balance_cents: st.balanceCents,
      balance_date: st.balanceDate,
      lines: st.lines,
    },
  });
}

export interface ReconcileCreate {
  category_id?: string;
  cost_center_id?: string;
  campaign_id?: string;
  person_id?: string;
  is_anonymous?: boolean;
  supplier_id?: string;
  description?: string;
  payment_method?: string;
  /** Outra conta, quando o movimento é uma transferência. */
  transfer_account_id?: string;
  /** O débito parece fatura de cartão, mas não é (o servidor recusa sem isso). */
  not_card_payment?: boolean;
}

export type ReconcileTarget =
  | { transaction_id: string }
  | { bill_id: string; payment_method?: string }
  | { create: ReconcileCreate };

/**
 * Movimentos pendentes das outras contas da igreja: servem para reconhecer transferência entre
 * contas (sai de uma, entra na outra com o mesmo valor).
 */
export async function listPendingLinesElsewhere(
  churchId: string,
  accountId: string,
) {
  return pb.collection("fin_bank_lines").getFullList<FinBankLine>({
    filter: pb.filter(
      "church_id = {:churchId} && account_id != {:accountId} && status = 'PENDENTE'",
      { churchId, accountId },
    ),
    fields: "id,account_id,date,amount_cents,description,status",
  });
}

// ---- Regras aprendidas da conciliação ----

export async function listReconcileRules(churchId: string) {
  const res = await pb.send<{ items: FinReconcileRule[] }>(
    "/backend/v1/finance/rules/list",
    {
      method: "POST",
      body: { church_id: churchId },
    },
  );
  return res.items;
}

export async function setReconcileRuleAuto(ruleId: string, auto: boolean) {
  return pb.send("/backend/v1/finance/rules/auto", {
    method: "POST",
    body: { rule_id: ruleId, auto },
  });
}

export async function deleteReconcileRule(ruleId: string) {
  return pb.send("/backend/v1/finance/rules/delete", {
    method: "POST",
    body: { rule_id: ruleId },
  });
}

/** linked_other_date: a outra ponta da transferência também foi conciliada (data dela). */
export async function reconcileLine(
  lineId: string,
  target: ReconcileTarget,
): Promise<{ success: boolean; linked_other_date?: string }> {
  return pb.send("/backend/v1/finance/bank/reconcile", {
    method: "POST",
    body: { line_id: lineId, ...target },
  });
}

export async function unreconcileLine(lineId: string) {
  return pb.send("/backend/v1/finance/bank/unreconcile", {
    method: "POST",
    body: { line_id: lineId },
  });
}

/**
 * Lançamentos de algumas categorias num período (telas de rendimentos e despesas bancárias),
 * com o movimento do extrato a que estão ligados.
 */
export async function listCategoryTransactions(
  churchId: string,
  categoryIds: string[],
  from: string,
  to: string,
  opts: { accountId?: string; voided?: boolean } = {},
) {
  if (!categoryIds.length) return [];
  const params: Record<string, string> = {
    churchId,
    from: `${from} 00:00:00`,
    to: `${to} 23:59:59`,
  };
  const cats = categoryIds.map((id, i) => {
    params[`c${i}`] = id;
    return `category_id = {:c${i}}`;
  });
  let filter = `church_id = {:churchId} && date >= {:from} && date <= {:to} && (${cats.join(" || ")})`;
  filter += opts.voided
    ? " && status = 'ESTORNADO'"
    : " && status != 'ESTORNADO'";
  if (opts.accountId) {
    params.accountId = opts.accountId;
    filter += " && account_id = {:accountId}";
  }
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(filter, params),
    sort: "-date,-created",
    expand: "bank_line_id,account_id,category_id",
  });
}

/** Movimentos pendentes do extrato de uma conta num período. */
export async function listPendingLinesOf(
  churchId: string,
  accountId: string,
  from: string,
  to: string,
) {
  return pb.collection("fin_bank_lines").getFullList<FinBankLine>({
    filter: pb.filter(
      "church_id = {:churchId} && account_id = {:accountId} && status = 'PENDENTE' && date >= {:from} && date <= {:to}",
      { churchId, accountId, from: `${from} 00:00:00`, to: `${to} 23:59:59` },
    ),
    sort: "-date",
    fields: "id,account_id,date,amount_cents,description,status",
  });
}

/** Movimentos ainda não conciliados, só a conta de cada um (para o painel). */
export async function listPendingLines(churchId: string) {
  return pb.collection("fin_bank_lines").getFullList<FinBankLine>({
    filter: pb.filter("church_id = {:churchId} && status = 'PENDENTE'", {
      churchId,
    }),
    fields: "id,account_id",
  });
}

/** Ignorar: o movimento sai das pendências sem gerar lançamento (e pode voltar). */
export async function setLineIgnored(lineId: string, ignored: boolean) {
  return pb
    .collection("fin_bank_lines")
    .update<FinBankLine>(lineId, { status: ignored ? "IGNORADO" : "PENDENTE" });
}

/** Exclui um movimento ignorado; o banco e o OFX não o trazem de novo. */
export async function removeIgnoredLine(lineId: string) {
  return pb.send("/backend/v1/finance/bank/remove", {
    method: "POST",
    body: { line_id: lineId },
  });
}

// ---- Saldos e extratos (API do banco) ----

export async function listBankConnections(churchId: string) {
  return pb.collection("fin_bank_connections").getFullList<FinBankConnection>({
    filter: pb.filter("church_id = {:churchId}", { churchId }),
    sort: "created",
  });
}

export type BankConnectionInput = Pick<
  FinBankConnection,
  | "account_id"
  | "provider"
  | "environment"
  | "branch"
  | "account_number"
  | "account_type"
  | "credential_key"
  | "enabled"
  | "auto_reconcile"
  | "initial_days"
  | "purpose"
  | "reconcile_from"
  | "history_from"
  | "history_max"
  | "invest_account_id"
>;

export async function saveBankConnection(
  churchId: string,
  input: BankConnectionInput,
  id?: string,
) {
  const col = pb.collection("fin_bank_connections");
  return id
    ? col.update<FinBankConnection>(id, input)
    : col.create<FinBankConnection>({ ...input, church_id: churchId });
}

export async function deleteBankConnection(id: string) {
  return pb.collection("fin_bank_connections").delete(id);
}

/** "Atualizar agora": pede ao conector bancário uma busca fora do horário agendado. */
export type BankSyncRequestResult = {
  dispatched: boolean;
  /** Por que não disparou: sem acesso cadastrado, GitHub recusou (status) ou falha de rede. */
  reason?: "SEM_ACESSO" | "GITHUB" | "ERRO";
  status?: number;
  message?: string;
};

/** Pede a busca nos bancos. redoHistoryOf: conexão cujo histórico é buscado todo de novo. */
export async function requestBankSync(
  churchId: string,
  redoHistoryOf?: string,
): Promise<BankSyncRequestResult> {
  return pb.send("/backend/v1/finance/bank-sync/request", {
    method: "POST",
    body: { church_id: churchId, redo_history: redoHistoryOf || "" },
  });
}

export interface BankRawFetch {
  id: string;
  created: string;
  provider: string;
  account_id: string;
  start_date: string;
  end_date: string;
  lines_count: number;
  request?: unknown;
  response?: unknown;
}

/** Buscas do conector com a resposta crua do banco (só o MASTER vê). */
export async function listBankRaw(churchId: string, accountId: string) {
  const qs = new URLSearchParams({
    church_id: churchId,
    account_id: accountId,
  });
  const res = await pb.send<{ items: BankRawFetch[] }>(
    `/backend/v1/finance/bank-sync/raw?${qs}`,
    {},
  );
  return res.items;
}

export async function getBankRaw(churchId: string, id: string) {
  const qs = new URLSearchParams({ church_id: churchId, busca: id });
  return pb.send<BankRawFetch>(`/backend/v1/finance/bank-sync/raw?${qs}`, {});
}

/** Movimentos do extrato de uma conta num período (YYYY-MM-DD a YYYY-MM-DD). */
export async function listStatement(
  churchId: string,
  accountId: string,
  from: string,
  to: string,
) {
  return pb.collection("fin_bank_lines").getFullList<FinBankLine>({
    filter: pb.filter(
      "church_id = {:churchId} && account_id = {:accountId} && date >= {:from} && date <= {:to}",
      { churchId, accountId, from: `${from} 00:00:00`, to: `${to} 23:59:59` },
    ),
    sort: "date,created",
    expand: "transaction_id,transaction_id.category_id",
  });
}

/**
 * Dia em que a conciliação de cada conta começa: o primeiro movimento do extrato que entra na
 * conciliação (não o "só extrato"). Conta sem movimento assim fica de fora (vale tudo).
 */
export async function listReconcileStarts(
  churchId: string,
  accountIds: string[],
) {
  const out: Record<string, string> = {};
  await Promise.all(
    accountIds.map(async (accountId) => {
      const res = await pb
        .collection("fin_bank_lines")
        .getList<FinBankLine>(1, 1, {
          filter: pb.filter(
            "church_id = {:churchId} && account_id = {:accountId} && status != 'EXTRATO'",
            { churchId, accountId },
          ),
          sort: "date",
          fields: "date",
          requestKey: null,
        });
      if (!res.items[0]) return;
      out[accountId] = res.items[0].date.slice(0, 10);
      // Conta de fundo: o extrato só tem as aplicações e os resgates espelhados (fitid "…|inv")
      const own = await pb
        .collection("fin_bank_lines")
        .getList<FinBankLine>(1, 1, {
          filter: pb.filter(
            "church_id = {:churchId} && account_id = {:accountId} && fitid !~ '%|inv'",
            { churchId, accountId },
          ),
          fields: "id",
          skipTotal: true,
          requestKey: null,
        });
      if (!own.items.length) out[fundKey(accountId)] = "1";
    }),
  );
  return out;
}

/** Último arquivo ou busca de cada conta que trouxe saldo do banco. */
export async function listLatestBankBalances(churchId: string) {
  const rows = await pb
    .collection("fin_bank_imports")
    .getList<FinBankImport>(1, 200, {
      filter: pb.filter("church_id = {:churchId} && has_balance = true", {
        churchId,
      }),
      sort: "-balance_date,-created",
    });
  const out: Record<string, FinBankImport> = {};
  for (const r of rows.items) if (!out[r.account_id]) out[r.account_id] = r;
  return out;
}

// ---- Fechamento do mês (hook finance_closing.js) ----

export async function listClosings(churchId: string) {
  return pb.collection("fin_closings").getFullList<FinClosing>({
    filter: byChurch(churchId),
    sort: "-month,-created",
  });
}

/** Último mês fechado (AAAA-MM) ou '' se nenhum. */
export const lockedUntil = (closings: FinClosing[]) =>
  closings
    .filter((c) => c.status === "FECHADO")
    .map((c) => c.month)
    .sort()
    .pop() || "";

const closing = <T>(churchId: string, body: Record<string, unknown>) =>
  pb.send<T>("/backend/v1/finance/closing", {
    method: "POST",
    body: { church_id: churchId, ...body },
  });

export const checkClosing = (churchId: string, month: string) =>
  closing<FinClosingCheck>(churchId, { action: "check", month });

export const closeMonth = (churchId: string, month: string, notes: string) =>
  closing<FinClosingCheck>(churchId, { action: "close", month, notes });

export const reopenMonth = (churchId: string, reason: string) =>
  closing<{ reopened: string; locked_until: string }>(churchId, {
    action: "reopen",
    reason,
  });

// ---- Relatórios ----

/** Lançamentos até uma data (YYYY-MM-DD), com o que os relatórios mostram. */
export async function listReportTransactions(churchId: string, to: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter("church_id = {:churchId} && date <= {:to}", {
      churchId,
      to: `${to} 23:59:59`,
    }),
    fields:
      "id,type,amount_cents,account_id,to_account_id,category_id,person_id,is_anonymous,status,date,description,payment_method,event_id,supplier_id,bank_line_id,to_bank_line_id,payer_doc,payer_name,bill_id,interest_cents,is_refund,purchase_date,card_line_id",
    sort: "date",
  });
}

/** Contagens aprovadas num período, para o relatório de fechamento do culto. */
export async function listApprovedCounts(
  churchId: string,
  from: string,
  to: string,
) {
  return pb.collection("fin_counts").getFullList<FinCount>({
    filter: pb.filter(
      "church_id = {:churchId} && status = 'APROVADO' && date >= {:from} && date <= {:to}",
      { churchId, from: `${from} 00:00:00`, to: `${to} 23:59:59` },
    ),
    sort: "-date",
    expand: "account_id,event_id",
  });
}

// ---- Auditoria do conselho fiscal (hook finance_audit.js) ----

export async function listAudits(churchId: string, month: string) {
  return pb.collection("fin_audits").getFullList<FinAudit>({
    filter: pb.filter("church_id = {:churchId} && month = {:month}", {
      churchId,
      month,
    }),
  });
}

export async function listAuditComments(churchId: string, month: string) {
  return pb.collection("fin_audit_comments").getFullList<FinAuditComment>({
    filter: pb.filter("church_id = {:churchId} && month = {:month}", {
      churchId,
      month,
    }),
    sort: "created",
  });
}

/** Ressalvas ainda sem resposta da tesouraria, de qualquer mês. */
export async function listOpenObjections(churchId: string) {
  return pb.collection("fin_audits").getFullList<FinAudit>({
    filter: pb.filter("church_id = {:churchId} && status = 'RESSALVA'", {
      churchId,
    }),
    fields: "id,month,transaction_id",
  });
}

export const auditTransactions = (
  churchId: string,
  action: "approve" | "objection" | "reply",
  transactionIds: string[],
  text = "",
) =>
  pb.send<{ approved: number; skipped_own: number; status: string }>(
    "/backend/v1/finance/audit",
    {
      method: "POST",
      body: {
        church_id: churchId,
        action,
        transaction_ids: transactionIds,
        text,
      },
    },
  );

// ---- Contribuições por pessoa e informe anual ----

const GIVING_FIELDS =
  "id,type,amount_cents,account_id,category_id,person_id,is_anonymous,status,date,description,payment_method,bank_line_id,count_id,campaign_id";

/** Entradas com o nome da pessoa (nunca as anônimas), da mais recente para a mais antiga. */
export async function listPersonGiving(churchId: string, personId: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:churchId} && person_id = {:personId} && type = 'ENTRADA' && is_anonymous = false",
      { churchId, personId },
    ),
    fields: GIVING_FIELDS,
    sort: "-date,-created",
  });
}

/** Entradas com nome de um ano inteiro, para os informes de todos os contribuintes. */
export async function listYearGiving(churchId: string, year: number) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:churchId} && type = 'ENTRADA' && is_anonymous = false && person_id != '' && date >= {:from} && date <= {:to}",
      {
        churchId,
        from: `${year}-01-01 00:00:00`,
        to: `${year}-12-31 23:59:59`,
      },
    ),
    fields: GIVING_FIELDS,
    sort: "date",
  });
}

export async function getFinSettings(churchId: string) {
  const rows = await pb.collection("fin_settings").getList<FinSettings>(1, 1, {
    filter: byChurch(churchId),
  });
  return rows.items[0] || null;
}

export async function saveFinSettings(
  churchId: string,
  current: FinSettings | null,
  data: Partial<FinSettings>,
) {
  if (current)
    return pb.collection("fin_settings").update<FinSettings>(current.id, data);
  return pb
    .collection("fin_settings")
    .create<FinSettings>({ ...data, church_id: churchId });
}

// ---- Campanhas ----

export async function listCampaigns(churchId: string) {
  return pb.collection("fin_campaigns").getFullList<FinCampaign>({
    filter: byChurch(churchId),
    sort: "-start_date,name",
  });
}

export type CampaignInput = Pick<
  FinCampaign,
  | "name"
  | "description"
  | "goal_cents"
  | "congregation"
  | "color"
  | "status"
  | "is_public"
> & { start_date: string; end_date: string };

export async function saveCampaign(
  churchId: string,
  id: string | null,
  input: CampaignInput,
) {
  const data = {
    ...input,
    start_date: input.start_date ? toPbDate(input.start_date) : "",
    end_date: input.end_date ? toPbDate(input.end_date) : "",
  };
  if (id) return pb.collection("fin_campaigns").update<FinCampaign>(id, data);
  return pb
    .collection("fin_campaigns")
    .create<FinCampaign>({ ...data, church_id: churchId });
}

export const setCampaignStatus = (id: string, status: FinCampaign["status"]) =>
  pb.collection("fin_campaigns").update<FinCampaign>(id, { status });

/** Página pública de doação (sem login). */
export const getPublicCampaign = (id: string) =>
  pb.send<PublicCampaign>(
    `/backend/v1/public/campaign/${encodeURIComponent(id)}`,
    {
      method: "GET",
    },
  );

/** Lançamentos ligados a alguma campanha, para os totais e a lista de cada uma. */
export async function listCampaignTransactions(churchId: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter("church_id = {:churchId} && campaign_id != ''", {
      churchId,
    }),
    fields:
      "id,type,amount_cents,account_id,category_id,person_id,is_anonymous,status,date,description,payment_method,bank_line_id,count_id,bill_id,campaign_id,created_by",
    sort: "-date,-created",
  });
}

// ---- Orçamento (hook finance_budget.js) ----

export async function listBudgets(churchId: string, years: number[]) {
  return pb.collection("fin_budgets").getFullList<FinBudget>({
    filter: pb.filter(
      `church_id = {:churchId} && (${years.map((_, i) => `year = {:y${i}}`).join(" || ")})`,
      { churchId, ...Object.fromEntries(years.map((y, i) => [`y${i}`, y])) },
    ),
  });
}

export const saveBudget = (
  churchId: string,
  year: number,
  congregation: string,
  lines: { category_id: string; amount_cents: number }[],
) =>
  pb.send<{ lines: number }>("/backend/v1/finance/budget", {
    method: "POST",
    body: { church_id: churchId, year, congregation, lines },
  });

/** Lançamentos de um período (YYYY-MM-DD), só com o que o orçamento usa. */
export async function listTransactionsBetween(
  churchId: string,
  from: string,
  to: string,
) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:churchId} && date >= {:from} && date <= {:to}",
      {
        churchId,
        from: `${from} 00:00:00`,
        to: `${to} 23:59:59`,
      },
    ),
    fields: "id,type,amount_cents,account_id,category_id,status,date",
  });
}

// ---- Credenciais das APIs dos bancos (tela de Integrações) ----

/** Resumo do que está cadastrado; o servidor nunca devolve o segredo. */
export async function getBankSecrets(
  churchId: string,
): Promise<BankSecretsInfo> {
  return pb.send("/backend/v1/finance/bank-secrets", {
    query: { church_id: churchId },
  });
}

// Toda mudança nas credenciais dos bancos pede a senha do MASTER de novo (password)
export async function saveBankSecret(
  churchId: string,
  input: BankSecretInput,
  password: string,
) {
  return pb.send("/backend/v1/finance/bank-secrets", {
    method: "POST",
    body: { church_id: churchId, action: "save", password, ...input },
  });
}

export async function deleteBankSecret(
  churchId: string,
  id: string,
  password: string,
) {
  return pb.send("/backend/v1/finance/bank-secrets", {
    method: "POST",
    body: { church_id: churchId, action: "delete", id, password },
  });
}

/** Gera a chave do conector; ela só aparece nesta resposta. */
export async function newBankConnectorKey(
  churchId: string,
  password: string,
): Promise<{ token: string; key_prefix: string }> {
  return pb.send("/backend/v1/finance/bank-secrets", {
    method: "POST",
    body: { church_id: churchId, action: "new_key", password },
  });
}

export async function saveBankGithub(
  churchId: string,
  password: string,
  githubRepo: string,
  githubToken?: string,
) {
  return pb.send("/backend/v1/finance/bank-secrets", {
    method: "POST",
    body: {
      church_id: churchId,
      action: "github",
      password,
      github_repo: githubRepo,
      github_token: githubToken,
    },
  });
}

// ---- Comprovantes pelo WhatsApp ----

const receipts = <T>(
  churchId: string,
  action: string,
  body: Record<string, unknown> = {},
) =>
  pb.send<T>("/backend/v1/finance/receipts", {
    method: "POST",
    body: { church_id: churchId, action, ...body },
  });

// Manda o endereço do servidor que a tela usa: atrás de proxy, o servidor pode não saber o
// próprio endereço público (ele confere antes de usar)
export const receiptsStatus = (churchId: string) =>
  receipts<FinReceiptsStatus>(churchId, "status", {
    base: new URL(pb.baseURL || "/", window.location.href).href,
  });

export const listReceipts = (
  churchId: string,
  filter: "conferir" | "andamento" | "concluidos" | "",
  page = 1,
) =>
  receipts<{ items: FinReceipt[]; has_more: boolean }>(churchId, "list", {
    filter,
    page,
  });

export const listReceiptSenders = (churchId: string) =>
  receipts<{ items: FinReceiptSender[] }>(churchId, "senders").then(
    (r) => r.items,
  );

export const saveReceiptSender = (
  churchId: string,
  input: { id?: string; name: string; phone: string; is_active?: boolean },
) => receipts<{ id: string }>(churchId, "sender_save", input);

export const deleteReceiptSender = (churchId: string, id: string) =>
  receipts(churchId, "sender_delete", { id });

/** Liga o comprovante a um movimento do extrato; o servidor concilia em instantes. */
export const chooseReceiptLine = (
  churchId: string,
  id: string,
  lineId: string,
  categoryId: string,
) =>
  receipts(churchId, "choose", {
    id,
    line_id: lineId,
    category_id: categoryId,
  });

export const discardReceipt = (churchId: string, id: string) =>
  receipts(churchId, "discard", { id });

export const retryReceipt = (churchId: string, id: string) =>
  receipts(churchId, "retry", { id });

/** Arquivo do comprovante como endereço local (a rota pede o login no cabeçalho). */
export async function receiptFileUrl(id: string) {
  const res = await fetch(
    `${pb.baseURL.replace(/\/$/, "")}/backend/v1/finance/receipts/${id}/file`,
    { headers: { Authorization: pb.authStore.token } },
  );
  if (!res.ok) throw new Error("Não foi possível abrir o comprovante.");
  return URL.createObjectURL(await res.blob());
}

// ---- Desfazer os estornos da lista "O que falta conciliar" (retirada) ----

export const LIST_VOID_REASON = "Sem movimento no banco (duplicado)";

/** Lançamentos estornados pela lista que saiu do Painel. */
export async function listListVoided(churchId: string) {
  return pb.collection("fin_transactions").getFullList<FinTransaction>({
    filter: pb.filter(
      "church_id = {:churchId} && status = 'ESTORNADO' && void_reason = {:r}",
      {
        churchId,
        r: LIST_VOID_REASON,
      },
    ),
    fields: "id,date,description,amount_cents,type",
    sort: "date",
  });
}

export interface UnvoidResult {
  total: number;
  restored: number;
  linked: number;
  bills: number;
  not_linked: string[];
  failed: string[];
}

export async function unvoidList(churchId: string) {
  return pb.send<UnvoidResult>("/backend/v1/finance/unvoid-list", {
    method: "POST",
    body: { church_id: churchId },
  });
}

/* Rascunho da conciliação guardado no servidor (migração 0122): um por conta, visto por toda a
   tesouraria. Não lança nada; só guarda as decisões até alguém clicar em Salvar conciliação. */
export interface FinReconcileDraft {
  id: string
  church_id: string
  account_id: string
  items: Record<string, { target: ReconcileTarget | 'IGNORAR'; label: string }> | null
  updated_by_name?: string
  updated: string
}

export async function getReconcileDraft(churchId: string, accountId: string) {
  const res = await pb.collection('fin_reconcile_drafts').getList<FinReconcileDraft>(1, 1, {
    filter: pb.filter('church_id = {:c} && account_id = {:a}', { c: churchId, a: accountId }),
    requestKey: null,
  })
  return res.items[0] || null
}

/** Grava o rascunho (cria, atualiza ou apaga quando ficou vazio). Devolve o registro atual. */
export async function saveReconcileDraft(
  churchId: string,
  accountId: string,
  id: string | null,
  items: Record<string, { target: ReconcileTarget | 'IGNORAR'; label: string }>,
): Promise<FinReconcileDraft | null> {
  const empty = Object.keys(items).length === 0
  if (id) {
    if (empty) {
      await pb.collection('fin_reconcile_drafts').delete(id, { requestKey: null })
      return null
    }
    return pb
      .collection('fin_reconcile_drafts')
      .update<FinReconcileDraft>(id, { items }, { requestKey: null })
  }
  if (empty) return null
  try {
    return await pb
      .collection('fin_reconcile_drafts')
      .create<FinReconcileDraft>(
        { church_id: churchId, account_id: accountId, items },
        { requestKey: null },
      )
  } catch (err) {
    // Outra pessoa criou o rascunho desta conta ao mesmo tempo: atualiza o dela
    const other = await getReconcileDraft(churchId, accountId)
    if (!other) throw err
    return pb
      .collection('fin_reconcile_drafts')
      .update<FinReconcileDraft>(other.id, { items }, { requestKey: null })
  }
}
