// Juros e multa de uma baixa à parte nos relatórios.
//
// Na baixa de uma conta, o lançamento leva o que saiu (ou entrou) na conta, juros e multa
// inclusive, e guarda quanto disso foi juros (interest_cents). Sem separar, a conta de luz de
// R$ 200 paga com R$ 10 de multa sai na D.R.E. como "Energia R$ 210". Aqui o lançamento vira
// dois: o valor do título na categoria dele e os juros na categoria de juros (despesa ou
// receita financeira). O lançamento no banco continua um só; isto é só para os relatórios e
// para o arquivo do contador.

import type { FinCategory, FinTransaction } from "@/types/finance";

/** Categorias usadas quando a igreja não tem uma de juros cadastrada. */
export const INTEREST_PAID_ID = "__juros_pagos__";
export const INTEREST_RECEIVED_ID = "__juros_recebidos__";

type Cat = Pick<FinCategory, "id" | "name" | "direction"> &
  Partial<Pick<FinCategory, "is_group" | "is_active" | "parent_id">>;

const isInterest = (c: Cat) =>
  !c.is_group &&
  /\b(juros|multas?)\b/i.test(
    c.name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
  );

/**
 * Categoria de juros de cada lado: a da igreja (nome com "juros" ou "multa"), ou uma que só
 * existe nos relatórios. `extra` são as que precisam ser acrescentadas à lista de categorias.
 */
export function interestCategories<C extends Cat>(categories: C[]) {
  const pick = (dir: "ENTRADA" | "SAIDA") =>
    categories.find(
      (c) => c.direction === dir && c.is_active !== false && isInterest(c),
    ) || categories.find((c) => c.direction === dir && isInterest(c));
  const paid = pick("SAIDA");
  const received = pick("ENTRADA");
  const extra: Cat[] = [];
  if (!paid)
    extra.push({
      id: INTEREST_PAID_ID,
      name: "Juros e multas pagos",
      direction: "SAIDA",
    });
  if (!received)
    extra.push({
      id: INTEREST_RECEIVED_ID,
      name: "Juros e multas recebidos",
      direction: "ENTRADA",
    });
  return {
    paidId: paid?.id || INTEREST_PAID_ID,
    receivedId: received?.id || INTEREST_RECEIVED_ID,
    extra,
  };
}

type Tx = Pick<FinTransaction, "type" | "amount_cents"> &
  Partial<
    Pick<
      FinTransaction,
      "id" | "interest_cents" | "category_id" | "description"
    >
  >;

/** Separa os juros e a multa de cada baixa numa linha própria. */
export function splitInterest<T extends Tx>(
  txs: T[],
  ids: { paidId: string; receivedId: string },
): T[] {
  const out: T[] = [];
  for (const tx of txs) {
    const interest = tx.interest_cents || 0;
    if (
      (tx.type !== "ENTRADA" && tx.type !== "SAIDA") ||
      interest <= 0 ||
      interest >= tx.amount_cents
    ) {
      out.push(tx);
      continue;
    }
    out.push({ ...tx, amount_cents: tx.amount_cents - interest });
    out.push({
      ...tx,
      id: `${tx.id || ""}-juros`,
      amount_cents: interest,
      category_id: tx.type === "SAIDA" ? ids.paidId : ids.receivedId,
      description: ["Juros e multa", tx.description]
        .filter(Boolean)
        .join(" · "),
    });
  }
  return out;
}
