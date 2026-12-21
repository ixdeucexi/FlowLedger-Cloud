import assert from "node:assert/strict";
import test from "node:test";
import { buildForecastAccountCatalog } from "./accountForecasts";
import { autoPendingApprovals } from "./autoPendingApproval";
import { createFinancialProjection } from "./financialProjection";
import { normalizeSettingsRow } from "./financialProjectionInput";
import type { Bill, FinancialProjectionSnapshot, Goal, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";

const checking = "00000000-0000-4000-8000-000000000001";
const savings = "00000000-0000-4000-8000-000000000002";
const banks = [checking, savings].map((id, index) => ({
  id, plaid_account_id: `provider-${index}`, name: "Account", account_type: "depository",
  account_subtype: index ? "savings" : "checking", current_balance: 900, available_balance: 800,
  is_active: true, updated_at: "2027-01-20T12:00:00Z",
}));
const date = "2027-01-15";
const bill: Bill = {
  id: "bill", name: "Internet", category: "Utilities", is_debt: false, balance: 0, interest_rate: 0, priority: 1,
  frequency: "monthly", is_recurring: true, amount: 45.15, due_day: 15, created_at: "2026-12-01",
  start_date: "2027-01-01", funding_account_ref: `bank:${checking}`,
};
const posted: Transaction = {
  id: "posted", date: "2027-01-18", amount: -45.15, category: "Other", note: "Final name",
  source: "plaid", plaid_transaction_id: "final", plaid_account_id: "provider-0", review_status: "needs_review",
};
const link: PendingPlanMatch = {
  id: "mapping", pending_plaid_transaction_id: "pending", pending_account_id: checking,
  target_type: "bill", target_id: bill.id, target_name: bill.name, occurrence_date: date,
  planned_amount: 45.15, pending_amount: 45.15, pending_transaction_date: date, status: "ready_review",
  posted_transaction_id: posted.id, posted_plaid_transaction_id: posted.plaid_transaction_id, posted_amount: 45.15,
  auto_approval_user_id: "me", auto_approval_ready: true, created_at: date, updated_at: posted.date,
};

function fixture(patch: Partial<FinancialProjectionSnapshot> = {}) {
  const data: FinancialProjectionSnapshot = {
    settings: normalizeSettingsRow({}), bills: [bill], overrides: [], billDateMoves: [], transactions: [posted],
    deletedTransactions: [], incomes: [], goals: [], extraPayments: [], decisions: [], accounts: [],
    connectedBankAccounts: banks, transactionAccountIdentities: banks,
    pendingBankTransactions: [], pendingPlanMatches: [link], ...patch,
  };
  return {
    ...data, userId: "me", forecastAccounts: buildForecastAccountCatalog({ accounts: [], bankAccounts: banks }),
    ...createFinancialProjection(data, { now: new Date("2027-01-20T12:00:00Z"), timeZone: "UTC" }),
  };
}

function check(input: Parameters<typeof autoPendingApprovals>[0], amount: number | null = null) {
  const [result, ...others] = autoPendingApprovals(input);
  assert.equal(others.length, 0);
  assert.equal(result.link, input.pendingPlanMatches[0]);
  assert.equal(result.eligible, amount !== null);
  assert.equal(result.plannedAmount, amount);
}

test("only fresh assignments by this user run, with no history scan for suggestions, undo or old reviews", () => {
  const input = fixture();
  const transactions = new Proxy([posted], { get() { throw Error("read history"); } });
  for (const patch of [
    { auto_approval_ready: false }, { auto_approval_ready: undefined }, { auto_approval_user_id: "another" },
    { status: "cancelled" }, { status: "completed" }, { status: "expired" }, { status: "active" },
  ] as const) {
    assert.deepEqual(autoPendingApprovals({ ...input, transactions, pendingPlanMatches: [{ ...link, ...patch }] }), []);
  }
  assert.deepEqual(autoPendingApprovals({ ...input, transactions, pendingPlanMatches: [] }), []);
});

test("same verified debit, paid from the right account, keeps the exact saved installment", () => {
  const input = fixture();
  check(input, 45.15);
  assert.equal(autoPendingApprovals(input)[0].transaction, posted);
  check({ ...input, forecastAccounts: [] });
  check({ ...input, forecastAccounts: input.forecastAccounts.map(row => ({ ...row, active: false })) });
  check({ ...input, forecastAccounts: [...input.forecastAccounts, ...input.forecastAccounts] });
  check({ ...input, forecastAccounts: input.forecastAccounts.map(row => ({ ...row, unavailableReason: "Conflict" })) });
  for (const patch of [
    { pending_account_id: savings }, { pending_plaid_transaction_id: "pending-hold:checking" },
    { posted_plaid_transaction_id: "other" }, { pending_amount: 45.16 }, { posted_amount: 45.14 },
    { planned_amount: 45.14 }, { posted_amount: undefined }, { occurrence_date: "2027-02-29" },
  ]) check({ ...input, pendingPlanMatches: [{ ...link, ...patch }] });
  for (const patch of [
    { plaid_account_id: "provider-1" }, { pending: true }, { deleted_at: date }, { removed_at: date },
    { source: "manual" }, { amount: 45.15 }, { amount: -45.151 }, { review_status: "matched" },
    { linked_bill_id: "other" }, { reviewed_at: date }, { user_edited_at: date }, { transfer_group_id: "move" },
    { auto_matched: true }, { debt_applied_amount: 45.15 }, { matched_occurrence_date: date },
  ] as const) check({ ...input, transactions: [{ ...posted, ...patch }] });
  check({ ...input, transactions: [] });
  check({ ...input, transactions: [posted, { ...posted, id: "duplicate-provider" }] });
  check({ ...input, pendingPlanMatches: [link, { ...link, id: "another", auto_approval_ready: false }] });
  check({ ...input, pendingPlanMatches: [link, { ...link, id: "another", status: "active", pending_plaid_transaction_id: "hold2" }] });
  check({ ...input, pendingBankTransactions: [{
    plaid_transaction_id: "pending", transaction_date: date, amount: -45.15, name: "Hold", category: "Other",
  }] });
});

test("exact bank postings keep the saved bill estimate even when the charge is below or above it", () => {
  for (const amount of [42.18, 48.19]) {
    const saved = { ...link, pending_amount: amount, posted_amount: amount };
    const payment = { ...posted, amount: -amount };
    const input = fixture({ pendingPlanMatches: [saved], transactions: [payment] });
    check(input, link.planned_amount);
    // A changed estimate still requires review, even if it now equals the charge.
    check(fixture({ pendingPlanMatches: [saved], transactions: [payment], bills: [{ ...bill, amount }] }));
    // A one-cent bank correction must never be mistaken for the saved amount.
    const corrected = Math.round(amount * 100 + 1) / 100;
    check(fixture({
      pendingPlanMatches: [{ ...saved, posted_amount: corrected }],
      transactions: [{ ...payment, amount: -corrected }],
    }));
  }
});

test("moved, renamed, paid, changed, cross-month or partly settled bill stays in review", () => {
  for (const patch of [
    { amount: 45.14 }, { amount: 45.16 }, { name: "Changed" }, { due_day: 20 }, { funding_account_ref: "missing" },
    { funding_account_ref: `bank:${savings}` }, { end_date: "2027-01-01" },
  ]) check(fixture({ bills: [{ ...bill, ...patch }] }));
  check(fixture({ bills: [] }));
  check(fixture({ transactions: [{ ...posted, date: "2027-02-01" }] }));
  check(fixture({ overrides: [{ id: "paid", bill_id: bill.id, month: 0, year: 2027, paid_amount: 45.15, paid_date: date }] }));
  check(fixture({ transactions: [posted, {
    id: "prior", date, amount: -45.15, category: "Other", note: "Manual", linked_bill_id: bill.id,
  }] }));
  check(fixture({ bills: [{ ...bill, amount: 55.15 }], transactions: [posted, {
    ...posted, id: "prior", plaid_transaction_id: "previous", review_status: "matched", amount: -10,
    review_allocations: [{ type: "bill", targetId: bill.id, amount: 10, plannedAmount: 55.15, occurrenceDate: date, settlement: "partial" }],
  }] }));
});

test("active debt works, paused or repaid debt needs review", () => {
  const debt = { ...bill, is_debt: true, balance: 300 };
  check(fixture({ bills: [debt] }), 45.15);
  const extra = {
    pendingPlanMatches: [{ ...link, pending_amount: 60.15, posted_amount: 60.15 }],
    transactions: [{ ...posted, amount: -60.15 }],
  };
  check(fixture({ ...extra, bills: [debt] }), 45.15);
  check(fixture({ ...extra, bills: [{ ...debt, balance: 60.14 }] }));
  check(fixture({ bills: [{ ...debt, balance: 0 }] }));
  check(fixture({ bills: [{ ...debt, balance: 45.14 }] }));
  check(fixture({ bills: [{ ...debt, debt_payment_pauses: [{
    id: "pause", start_date: date, resume_date: "2027-02-01", redirect_payment: true,
  }] }] }));
});

test("weekly payments keep their chosen date, never the closer installment", () => {
  const weekly: Bill = { ...bill, frequency: "weekly", day_of_week: 5 };
  const later = { ...posted, date: "2027-01-28" };
  const change = { id: "edited", bill_id: weekly.id, created_at: date, custom_amount: 60 };
  check(fixture({ bills: [weekly], transactions: [later], billDateMoves: [
    { ...change, from_date: "2027-01-29", to_date: "2027-01-29" },
  ] }), 45.15);
  check(fixture({ bills: [weekly], transactions: [later], billDateMoves: [
    { ...change, from_date: date, to_date: date },
  ] }));
});

test("the selected manual entry can clear next month only when unchanged and still replaceable", () => {
  const manual: Transaction = { id: "entry", amount: -45.15, category: "Other", note: "Purchase", source: "manual", date };
  const saved: PendingPlanMatch = { ...link, target_type: "manual", target_id: manual.id, target_name: manual.note };
  const bank = { ...posted, date: "2027-02-01" };
  const input = fixture({ pendingPlanMatches: [saved], transactions: [manual, bank] });
  check(input, 45.15);
  check({ ...input, transactions: [bank] });
  for (const patch of [
    { amount: -45.16 }, { date: "2027-01-14" }, { import_hash: "file" }, { note: "New" },
    { account_id: "missing" }, { forecast_account_ref: `bank:${savings}` }, { removed_at: date },
    { source: "plaid" }, { linked_bill_id: bill.id }, { linked_plan_id: "other" },
  ]) check({ ...input, transactions: [{ ...manual, ...patch }, bank] });
});

test("an exact posting can replace a saved manual estimate while a debt payment still has to agree", () => {
  const manual: Transaction = { id: "entry", amount: -50, category: "Other", note: "Purchase", source: "manual", date };
  const saved: PendingPlanMatch = { ...link, target_type: "manual", target_id: manual.id, target_name: manual.note, planned_amount: 50 };
  const input = fixture({ pendingPlanMatches: [saved], transactions: [manual, posted], bills: [{ ...bill, is_debt: true, balance: 300 }] });
  check(input, 50);
  check({ ...input, transactions: [manual, { ...posted, date: "2027-02-02" }] }, 50);
  check({ ...input, transactions: [{ ...manual, amount: posted.amount }, posted] });
  check({ ...input, pendingPlanMatches: [{ ...saved, posted_amount: 45.16 }], transactions: [manual, { ...posted, amount: -45.16 }] });
  for (const patch of [{ linked_bill_id: bill.id }, { debt_applied_bill_id: bill.id }, { debt_applied_amount: 50 }]) {
    check({ ...input, transactions: [{ ...manual, ...patch }, posted] });
  }
  const debtPayment = { ...manual, linked_bill_id: bill.id, debt_applied_bill_id: bill.id, debt_applied_amount: 50 };
  check({ ...input, pendingPlanMatches: [{ ...saved, pending_amount: 50, posted_amount: 50 }], transactions: [debtPayment, { ...posted, amount: -50 }] }, 50);
});

test("bucket assignment allows the reserved purchase, protects other holds and never splits", () => {
  const goal: Goal = { id: "bucket", name: "Food", goal_type: "planned_expense", target_amount: 100.15,
    current_amount: 20, target_date: "2027-01-31", created_at: date };
  const saved: PendingPlanMatch = { ...link, target_type: "bucket", target_id: goal.id, target_name: goal.name, planned_amount: 80.15 };
  const another: PendingPlanMatch = { ...saved, id: "next", pending_plaid_transaction_id: "hold2", status: "active",
    pending_amount: 35, posted_transaction_id: undefined, posted_plaid_transaction_id: undefined, posted_amount: undefined };
  const hold = { plaid_transaction_id: "hold2", plaid_account_id: checking, transaction_date: date, amount: -35, name: "Food", category: "Other" };
  const input = fixture({ pendingPlanMatches: [saved, another], goals: [goal], pendingBankTransactions: [hold] });
  check(input, 80.15);
  check({ ...input, pendingBankTransactions: [] });
  check({ ...input, pendingBankTransactions: [{ ...hold, amount: -35.01 }] });
  for (const patch of [
    { current_amount: 55.01 }, { closed_at: date }, { archived_at: date }, { name: "Changed" },
    { goal_type: "savings" }, { funding_account_ref: `bank:${savings}` },
  ] as const) check({ ...input, goals: [{ ...goal, ...patch }] });
  check({ ...input, pendingPlanMatches: [{ ...saved, planned_amount: 45.14 }] });

  const second = { ...posted, id: "posted2", plaid_transaction_id: "final2", amount: -35 };
  const next: PendingPlanMatch = { ...another, status: "ready_review", posted_transaction_id: second.id, posted_amount: 35,
    posted_plaid_transaction_id: second.plaid_transaction_id };
  const postedBoth = { ...input, pendingPlanMatches: [saved, next], transactions: [posted, second], pendingBankTransactions: [] };
  check(postedBoth, 80.15);
  // After a lost response the earlier purchase must still be reserved, but
  // must not block a separate eligible charge when the plan reloads.
  const retry = { ...postedBoth, attemptedIds: new Set([saved.id]) };
  const work = autoPendingApprovals(retry);
  assert.equal(work.length, 1);
  assert.equal(work[0].link, next);
  assert.equal(work[0].plannedAmount, 80.15);
  assert.equal(work[0].eligible, true);
  assert.equal(autoPendingApprovals({ ...retry, goals: [{ ...goal, current_amount: 20.01 }] })[0].eligible, false);
  assert.deepEqual(autoPendingApprovals({ ...postedBoth, attemptedIds: new Set([saved.id, next.id]) }), []);
  check({ ...input, pendingPlanMatches: [next], transactions: [second], pendingBankTransactions: [],
    goals: [{ ...goal, current_amount: 65.15 }] }, 35);
});
