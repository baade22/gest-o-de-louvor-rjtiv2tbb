// Cenário da auditoria contábil de 30/12/2026: os relatórios precisam fechar entre si.
// Banco com conciliação desde 01/12, Caixa sem extrato. Antes da correção o Balancete
// mostrava 1.000 + 910 − 200 ≠ 1.910 e o Fluxo somava as transferências nas entradas.

import { describe, expect, it } from "vitest";
import {
  accountMovements,
  contributionsReport,
  dreReport,
} from "./financeReports";
import { cashFlowReport, treeTotals } from "./treeReports";
import {
  onlyRealized,
  onlyRealizedBothSides,
  realizedFilter,
} from "./realizedBalance";
import {
  INTEREST_PAID_ID,
  interestCategories,
  splitInterest,
} from "./interestSplit";
import type { FinTransaction } from "@/types/finance";

const d = (s: string) => `${s} 12:00:00.000Z`;
const cats = [
  {
    id: "diz",
    name: "Dízimo",
    direction: "ENTRADA" as const,
    is_contribution: true,
  },
  {
    id: "ofe",
    name: "Oferta",
    direction: "ENTRADA" as const,
    is_contribution: true,
  },
  { id: "ene", name: "Energia", direction: "SAIDA" as const },
];
const accounts = [
  { id: "cx", name: "Caixa", opening_balance_cents: 0, kind: "CAIXA" as const },
  {
    id: "bc",
    name: "Banco",
    opening_balance_cents: 100000,
    kind: "BANCO" as const,
  },
];
type T = Pick<
  FinTransaction,
  "id" | "type" | "date" | "amount_cents" | "account_id" | "status"
> &
  Partial<FinTransaction>;
const tx = (t: T) => t;
const txs: T[] = [
  tx({
    id: "1",
    type: "ENTRADA",
    date: d("2026-12-05"),
    amount_cents: 50000,
    account_id: "bc",
    status: "CONFIRMADO",
    category_id: "diz",
    person_id: "p1",
    bank_line_id: "l1",
  }),
  // Paga pelo banco e ainda sem movimento no extrato: não vale no saldo nem nos relatórios
  tx({
    id: "2",
    type: "SAIDA",
    date: d("2026-12-10"),
    amount_cents: 20000,
    account_id: "bc",
    status: "CONFIRMADO",
    category_id: "ene",
  }),
  tx({
    id: "3",
    type: "ENTRADA",
    date: d("2026-12-07"),
    amount_cents: 30000,
    account_id: "cx",
    status: "CONFIRMADO",
    category_id: "ofe",
    is_anonymous: true,
  }),
  tx({
    id: "4",
    type: "TRANSFERENCIA",
    date: d("2026-12-08"),
    amount_cents: 30000,
    account_id: "cx",
    to_account_id: "bc",
    status: "CONFIRMADO",
    to_bank_line_id: "l2",
  }),
  // PIX sem pessoa e sem marca de anônimo: não identificado
  tx({
    id: "5",
    type: "ENTRADA",
    date: d("2026-12-09"),
    amount_cents: 10000,
    account_id: "bc",
    status: "CONFIRMADO",
    category_id: "diz",
    is_anonymous: false,
    bank_line_id: "l3",
  }),
  tx({
    id: "6",
    type: "ENTRADA",
    date: d("2026-12-09"),
    amount_cents: 99900,
    account_id: "bc",
    status: "ESTORNADO",
    category_id: "diz",
  }),
];
const starts = { bc: "2026-12-01" };
const from = "2026-12-01";
const to = "2026-12-31";

describe("auditoria contábil: os relatórios fecham entre si", () => {
  const real = onlyRealized(txs, starts);

  it("D.R.E. só com o que vale no saldo", () => {
    const r = dreReport(real, cats, from, to);
    expect([r.totalIncome, r.totalExpense, r.result]).toEqual([
      90000, 0, 90000,
    ]);
  });

  it("Balancete: saldo inicial + entradas − saídas = saldo final", () => {
    const t = treeTotals(cats, real, {
      from,
      to,
      columns: 2,
      column: (x) => (x.type === "ENTRADA" ? 0 : 1),
    });
    const moves = accountMovements(
      accounts,
      real,
      from,
      to,
      realizedFilter(starts),
    );
    const opening = moves.reduce((s, m) => s + m.opening, 0);
    const closing = moves.reduce((s, m) => s + m.closing, 0);
    expect(opening + t.incomeValues[0] - t.expenseValues[1]).toBe(closing);
    expect(closing).toBe(190000);
  });

  it("Fluxo de caixa: transferência fica fora das entradas e saídas", () => {
    const names = {
      categories: new Map(),
      people: new Map(),
      suppliers: new Map(),
    };
    const r = cashFlowReport(
      accounts,
      txs,
      from,
      to,
      names,
      true,
      realizedFilter(starts),
    );
    expect([r.income, r.expense, r.transfers]).toEqual([90000, 0, 0]);
    expect(r.openingTotal + r.income - r.expense + r.transfers).toBe(
      r.closingTotal,
    );
    // Só o Banco no relatório: o depósito do Caixa entra como transferência
    const bank = cashFlowReport(
      [accounts[1]],
      txs,
      from,
      to,
      names,
      false,
      realizedFilter(starts),
    );
    expect([bank.income, bank.transfers]).toEqual([60000, 30000]);
    expect(
      bank.openingTotal + bank.income - bank.expense + bank.transfers,
    ).toBe(bank.closingTotal);
  });

  it("anônimas e não identificadas separadas", () => {
    const r = contributionsReport(
      real,
      cats,
      [{ id: "p1", name: "Ana" }],
      from,
      to,
    );
    expect([r.nominal, r.anonymous, r.unidentified, r.total]).toEqual([
      50000, 30000, 10000, 90000,
    ]);
  });

  it("arquivo do contador: transferência só quando vale nos dois lados", () => {
    const half = tx({
      id: "7",
      type: "TRANSFERENCIA",
      date: d("2026-12-12"),
      amount_cents: 500,
      account_id: "cx",
      to_account_id: "bc",
      status: "CONFIRMADO",
    });
    expect(
      onlyRealizedBothSides([...txs, half], starts).map((x) => x.id),
    ).not.toContain("7");
    expect(onlyRealized([...txs, half], starts).map((x) => x.id)).toContain(
      "7",
    );
  });
});

describe("juros e multa à parte", () => {
  it("a baixa com multa vira duas linhas nos relatórios", () => {
    const ids = interestCategories(cats);
    expect(ids.paidId).toBe(INTEREST_PAID_ID);
    const paid = tx({
      id: "b",
      type: "SAIDA",
      date: d("2026-12-15"),
      amount_cents: 21000,
      interest_cents: 1000,
      account_id: "cx",
      status: "CONFIRMADO",
      category_id: "ene",
      description: "Luz",
    });
    const out = splitInterest([paid], ids);
    expect(out.map((x) => [x.category_id, x.amount_cents])).toEqual([
      ["ene", 20000],
      [INTEREST_PAID_ID, 1000],
    ]);
    const r = treeTotals([...cats, ...ids.extra], out, {
      from,
      to,
      columns: 1,
      column: () => 0,
    });
    expect(r.expense.map((l) => [l.name, l.total])).toEqual([
      ["Energia", 20000],
      ["Juros e multas pagos", 1000],
    ]);
  });

  it("usa a categoria de juros da igreja quando existe", () => {
    const ids = interestCategories([
      ...cats,
      { id: "jm", name: "Juros e Multas", direction: "SAIDA" as const },
    ]);
    expect(ids.paidId).toBe("jm");
    expect(ids.extra.map((c) => c.direction)).toEqual(["ENTRADA"]);
  });
});
