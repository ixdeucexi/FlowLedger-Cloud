import assert from "node:assert/strict";
import test from "node:test";
import type { Transaction } from "./financialProjectionTypes";
import { buildMerchantSuggestions, canSuggestExpense, cleanMerchantLabel, transactionMerchantName } from "./transactionMerchant";

const names = ["Other", "Shopping", "Entertainment", "Groceries", "Debt", "Income", "Transfer"];
const tx: Transaction = {
  id: "old", source: "manual", category: "Entertainment", amount: -17,
  note: "Netflix", date: "2026-12-01",
};
const suggestFrom = (...history: Transaction[]) => buildMerchantSuggestions(history, names, "2026-12-21", "current");

test("merchant preview removes bank boilerplate and terminal suffixes without changing raw notes", () => {
  const source = Object.freeze({ ...tx, note: "Point Of Sale Withdrawal NETFLIX #1234" });
  assert.equal(cleanMerchantLabel(source.note), "Netflix");
  assert.equal(source.note, "Point Of Sale Withdrawal NETFLIX #1234");
  assert.equal(cleanMerchantLabel("Point Of Sale Withdrawal JIFFY* / BLANKS SUPPLY #2457"), "JIFFY / BLANKS SUPPLY");
  assert.equal(cleanMerchantLabel("POS DEBIT PAYPAL *SPOTIFY"), "Spotify");
  assert.equal(cleanMerchantLabel("  SQ *Café  Rosa   "), "Café Rosa");
  assert.equal(cleanMerchantLabel("CARD PURCHASE The Gym 247"), "The Gym 247");
  assert.equal(cleanMerchantLabel("Target Practice"), "Target Practice");
  assert.equal(cleanMerchantLabel("Point of Sale"), "Point of Sale");
  assert.equal(cleanMerchantLabel(null), "");
});

test("an exact previous merchant can suggest an active category without assigning it", () => {
  const statement = Object.freeze({ ...tx, source: "plaid", review_status: "categorized", merchant_name: "NETFLIX", note: "Original description" } as const);
  const suggest = suggestFrom(tx, statement);
  assert.equal(suggest("Point Of Sale Withdrawal NETFLIX"), "Entertainment");
  assert.equal(suggest("Netflix Shop"), undefined);
  assert.equal(suggest("Original description"), undefined);
  assert.equal(suggest("Netflix #9876"), undefined);
  assert.equal(suggest("PayPal *Netflix"), undefined);
  assert.equal(suggestFrom()("Netflix"), undefined);
  assert.equal(suggestFrom({ ...tx, note: "Online payment" })("Online payment"), undefined);
  assert.equal(statement.note, "Original description");
});

test("reopened bank charges and suggestions honor renamed merchants while keeping the raw note", () => {
  const bank = Object.freeze({ ...tx, note: "  Netflix  ", merchant_name: "  Spotify  ", source: "plaid" });
  const edited = Object.freeze({ ...bank, user_edited_at: "2026-12-20T08:00:00Z" });
  assert.equal(transactionMerchantName(bank, bank.note), "Spotify");
  assert.equal(transactionMerchantName(edited, edited.note), "Netflix");
  assert.equal(transactionMerchantName(edited, "Target"), "Target");
  assert.equal(transactionMerchantName(edited, ""), "");
  assert.equal(transactionMerchantName({ ...edited, note: " " }), "Spotify");
  const suggested = suggestFrom(edited);
  assert.equal(suggested("Netflix"), "Entertainment");
  assert.equal(suggested("Spotify"), undefined);
  assert.equal(edited.note, "  Netflix  ");
  assert.equal(edited.merchant_name, "  Spotify  ");
});

test("conflicting history is ambiguous in either order and remains scoped to one form", () => {
  const different = { ...tx, id: "different", category: "Shopping" };
  assert.equal(suggestFrom(tx, different)("Netflix"), undefined);
  assert.equal(suggestFrom(different, tx, { ...tx, id: "other" })("Netflix"), undefined);
  const otherHousehold = suggestFrom(different);
  assert.equal(otherHousehold("Netflix"), "Shopping");
  assert.equal(suggestFrom(tx)("Netflix"), "Entertainment");
});

test("suggestions exclude transfers, pending, linked, split, deleted, future and ineligible categories", () => {
  const exclusions: Partial<Transaction>[] = [
    { amount: 20 }, { pending: true }, { review_status: "transfer" }, { transfer_group_id: "pair" },
    { linked_bill_id: "bill" }, { linked_plan_id: "bucket" }, { debt_applied_bill_id: "card" },
    { linked_income_id: "salary" }, { deleted_at: "2026-12-01" }, { removed_at: "2026-12-01" },
    { review_resolution: "manual" }, { review_status: "matched" },
    { review_allocations: [{ type: "bill", amount: 17 }] },
    { review_allocations: [{ type: "category", amount: 10 }, { type: "category", amount: 7 }] },
  ];
  for (const patch of exclusions) assert.equal(canSuggestExpense({ ...tx, ...patch }), false, JSON.stringify(patch));
  for (const patch of [...exclusions, { id: "current" }, { date: "2026-12-25" }, { review_status: "needs_review" as const },
    ...["Archived", "Other", "Debt", "Transfer", "Income"].map(category => ({ category }))]) {
    assert.equal(suggestFrom({ ...tx, ...patch })("Netflix"), undefined, JSON.stringify(patch));
  }
});
