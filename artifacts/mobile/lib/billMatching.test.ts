import assert from "node:assert/strict";
import test from "node:test";

import { canMatchExpenseToBill, confirmedBillMatchId, confirmedBillMatchOccurrenceDate, isActiveTransaction, isCashFlowTransaction, isCheckingBalanceTransaction, isCheckingForecastLedgerTransaction, isConfirmedBillMatch, isDeletedTransaction, isMatchedPaymentLowerThanPlanned, manualActivityMatchCandidates, rankBillMatches, resolveMatchedBillBudget } from "./billMatching";

test("ranks an exact nearby utility payment above unrelated bills", () => {
  const ranked = rankBillMatches(
    { date: "2026-07-12", amount: -142.18, description: "CITY ELECTRIC ONLINE PMT", category: "Utilities" },
    [
      { billId: "electric", name: "City Electric", category: "Utilities", plannedAmount: 142.18, occurrenceDates: ["2026-07-14"] },
      { billId: "rent", name: "Rent", category: "Housing", plannedAmount: 1400, occurrenceDates: ["2026-07-01"] },
    ],
  );

  assert.equal(ranked[0].billId, "electric");
  assert.equal(ranked[0].confidence, "strong");
  assert.equal(ranked[0].nearestOccurrenceDate, "2026-07-14");
  assert.ok(ranked[0].reasons.includes("exact amount"));
});

test("uses each occurrence amount for weekly bills", () => {
  const ranked = rankBillMatches(
    { date: "2026-07-15", amount: -50, description: "Weekly childcare" },
    [{ billId: "care", name: "Childcare", category: "Other", plannedAmount: 50, occurrenceDates: ["2026-07-01", "2026-07-08", "2026-07-15"] }],
  );

  assert.equal(ranked[0].amountDifference, 0);
  assert.equal(ranked[0].daysApart, 0);
  assert.equal(ranked[0].nearestOccurrenceDate, "2026-07-15");
  assert.equal(ranked[0].confidence, "strong");
});

test("offers a debt-applied manual activity as a Plaid match without exposing generated rows", () => {
  const candidates = manualActivityMatchCandidates([
    { id: "manual-debt", date: "2026-08-13", amount: -57, category: "Debt", note: "James shoes", source: "manual", debt_applied_bill_id: "discover", debt_applied_amount: 57 },
    { id: "generated", date: "2026-08-13", amount: -57, category: "Debt", note: "Generated", source: "manual", import_hash: "generated-row" },
    { id: "other-month", date: "2026-07-13", amount: -57, category: "Debt", note: "Old", source: "manual" },
    { id: "bill-linked", date: "2026-08-13", amount: -57, category: "Debt", note: "Bill", source: "manual", linked_bill_id: "discover" },
  ], "2026-08-13");

  assert.deepEqual(candidates, [{
    billId: "manual-debt",
    name: "James shoes",
    category: "Debt",
    plannedAmount: 57,
    occurrenceDates: ["2026-08-13"],
  }]);
});

test("removed, deleted, or pending rows are not active", () => {
  assert.equal(isActiveTransaction({ removed_at: null }), true);
  assert.equal(isActiveTransaction({ removed_at: null, pending: false }), true);
  assert.equal(isActiveTransaction({ removed_at: null, pending: true }), false);
  assert.equal(isActiveTransaction({ removed_at: "2026-07-14T12:00:00Z" }), false);
  assert.equal(isActiveTransaction({ deleted_at: "2026-07-20T04:00:00Z" }), false);
  assert.equal(isDeletedTransaction({ deleted_at: "2026-07-20T04:00:00Z" }), true);
  assert.equal(isDeletedTransaction({ deleted_at: "2026-07-20T04:00:00Z", removed_at: "2026-07-20T05:00:00Z" }), false);
});

test("cash flow waits for posted bank activity to be reviewed", () => {
  assert.equal(isCashFlowTransaction({ review_status: "needs_review" }), false);
  assert.equal(isCashFlowTransaction({ review_status: "transfer" }), false);
  assert.equal(isCashFlowTransaction({ review_status: "matched" }), true);
  assert.equal(isCashFlowTransaction({ review_status: "categorized" }), true);
  assert.equal(isCashFlowTransaction({}), true);
});

test("only the checking side of a reviewed transfer changes the checking forecast", () => {
  const accounts = [
    { plaid_account_id: "checking-1", account_type: "depository", account_subtype: "checking", is_active: true },
    { plaid_account_id: "savings-1", account_type: "depository", account_subtype: "savings", is_active: true },
  ];
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-1", review_status: "transfer" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "savings-1", review_status: "transfer" }, accounts), false);
  assert.equal(isCheckingBalanceTransaction({ source: "manual", review_status: "transfer" }, accounts), false);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-1", review_status: "categorized" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-1", review_status: "needs_review" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-1", review_status: "needs_review", pending: true }, accounts), false);
});

test("credit-card and savings activity stays out of checking cash", () => {
  const accounts = [
    { plaid_account_id: "checking-1", account_type: "depository", account_subtype: "checking", is_active: true },
    { plaid_account_id: "savings-1", account_type: "depository", account_subtype: "savings", is_active: true },
    { plaid_account_id: "card-1", account_type: "credit", account_subtype: "credit card", is_active: true },
  ];
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-1", review_status: "categorized" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "savings-1", review_status: "categorized" }, accounts), false);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "card-1", review_status: "needs_review" }, accounts), false);
  assert.equal(isCheckingForecastLedgerTransaction({ source: "plaid", plaid_account_id: "card-1", review_status: "categorized" }, accounts), false);
});

test("Plaid classification retains inactive identities and fails closed for unknown accounts", () => {
  const accounts = [
    { id: "internal-checking", plaid_account_id: "checking-old", account_type: "depository", account_subtype: "checking", is_active: false },
    { id: "internal-card", plaid_account_id: "card-old", account_type: "credit", account_subtype: "credit card", is_active: false },
  ];
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "checking-old" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "internal-checking" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "card-old" }, accounts), false);
  assert.equal(isCheckingBalanceTransaction({ source: "plaid", plaid_account_id: "missing" }, accounts), false);
  assert.equal(isCheckingForecastLedgerTransaction({ source: "plaid", plaid_account_id: "missing", deleted_at: "2026-08-01T00:00:00Z" }, accounts), false);
  assert.equal(isCheckingBalanceTransaction({ source: "manual", review_status: "categorized" }, accounts), true);
  assert.equal(isCheckingBalanceTransaction({ source: "statement", import_hash: "statement-row", review_status: "categorized" }, accounts), true);
});

test("forecast ledger keeps hidden posted bank money without reviving manual or pending rows", () => {
  const accounts = [
    { plaid_account_id: "checking-1", account_type: "depository", account_subtype: "checking", is_active: true },
  ];
  assert.equal(isCheckingForecastLedgerTransaction({
    source: "plaid",
    plaid_account_id: "checking-1",
    review_status: "matched",
    deleted_at: "2026-07-28T12:00:00Z",
  }, accounts), true);
  assert.equal(isCheckingForecastLedgerTransaction({
    source: "statement",
    import_hash: "statement-row",
    deleted_at: "2026-07-28T12:00:00Z",
  }, accounts), true);
  assert.equal(isCheckingForecastLedgerTransaction({
    source: "manual",
    deleted_at: "2026-07-28T12:00:00Z",
  }, accounts), false);
  assert.equal(isCheckingForecastLedgerTransaction({
    source: "plaid",
    plaid_account_id: "checking-1",
    deleted_at: "2026-07-28T12:00:00Z",
    pending: true,
  }, accounts), false);
  assert.equal(isCheckingForecastLedgerTransaction({
    source: "plaid",
    plaid_account_id: "checking-1",
    deleted_at: "2026-07-28T12:00:00Z",
    removed_at: "2026-07-28T13:00:00Z",
  }, accounts), false);
});

test("only confirmed matches replace a planned bill event", () => {
  assert.equal(isConfirmedBillMatch({ linked_bill_id: "utility", match_reason: "confirmed_bill_match" }), true);
  assert.equal(isConfirmedBillMatch({ match_reason: "rule suggestion" }), false);
});

test("review allocations recover a confirmed bill link so Activity shows one row", () => {
  const reviewed = {
    match_reason: "confirmed_bill_match",
    review_status: "matched",
    review_resolution: "bill",
    matched_occurrence_date: "2026-07-21",
    review_allocations: [{ type: "bill", targetId: "car-insurance", occurrenceDate: "2026-07-21" }],
  };
  assert.equal(confirmedBillMatchId(reviewed), "car-insurance");
  assert.equal(confirmedBillMatchOccurrenceDate(reviewed), "2026-07-21");
  assert.equal(isConfirmedBillMatch(reviewed), true);
});

test("a review allocation without confirmed match state does not hide bank activity", () => {
  assert.equal(confirmedBillMatchId({
    match_reason: "rule suggestion",
    review_status: "needs_review",
    review_resolution: "bill",
    review_allocations: [{ type: "bill", targetId: "car-insurance" }],
  }), null);
});

test("manual expenses can use bill matching without exposing generated transactions", () => {
  assert.equal(canMatchExpenseToBill({ amount: -45 }), true);
  assert.equal(canMatchExpenseToBill({ amount: -45, source: "plaid" }), true);
  assert.equal(canMatchExpenseToBill({ amount: -45, linked_bill_id: "utility", match_reason: "confirmed_bill_match" }), true);
  assert.equal(canMatchExpenseToBill({ amount: 45 }), false);
  assert.equal(canMatchExpenseToBill({ amount: -45, transfer_group_id: "transfer" }), false);
  assert.equal(canMatchExpenseToBill({ amount: -45, import_hash: "generated" }), false);
  assert.equal(canMatchExpenseToBill({ amount: -45, linked_bill_id: "debt" }), false);
});

test("prompts for leftover money only when a confirmed payment is lower", () => {
  assert.equal(isMatchedPaymentLowerThanPlanned(-350, 370), true);
  assert.equal(isMatchedPaymentLowerThanPlanned(-370, 370), false);
  assert.equal(isMatchedPaymentLowerThanPlanned(-400, 370), false);
  assert.equal(isMatchedPaymentLowerThanPlanned(-369.999, 370), false);
});

test("regular bill matching keeps the bill budget when a monthly override is lower", () => {
  const budgeted = resolveMatchedBillBudget(349, 370);
  assert.equal(budgeted, 370);
  assert.equal(isMatchedPaymentLowerThanPlanned(-349, budgeted), true);
  assert.equal(resolveMatchedBillBudget(390, 370), 390);
});


test("manual selected debt is eligible only with a current scoped debt and retains every other exclusion", () => {
  const linked = { id: "manual-discover", date: "2026-10-22", amount: -50, category: "Debt", source: "manual", linked_bill_id: "discover" };
  const debts = [{ id: "discover", is_debt: true }];
  assert.equal(manualActivityMatchCandidates([{ ...linked, source: null }], "2026-10-22", undefined, debts).length, 1);
  assert.deepEqual(manualActivityMatchCandidates([linked], "2026-10-22", undefined, debts).map(item => item.billId), [linked.id]);
  assert.deepEqual(manualActivityMatchCandidates([linked], "2026-10-22"), []);
  assert.deepEqual(manualActivityMatchCandidates([linked], "2026-10-22", undefined, [{ id: "discover", is_debt: false }]), []);
  for (const excluded of [{ source: "statement" }, { source: "snowball_plan" }, { source: "plaid" }, { import_hash: "generated" }, { transfer_group_id: "transfer" }, { pending: true }, { deleted_at: "now" }, { removed_at: "now" }, { linked_plan_id: "plan" }, { review_status: "matched" }, { category: "Transfer" }, { amount: 50 }, { date: "2026-09-22" }]) {
    assert.deepEqual(manualActivityMatchCandidates([{ ...linked, ...excluded }], "2026-10-22", undefined, debts), []);
  }
  assert.deepEqual(manualActivityMatchCandidates([linked], "2026-10-22", linked.id, debts), []);
});

test("manual debt replacement keeps its debt application link without settling a separate planned bill", () => {
  const bank = { linked_bill_id: "discover", match_reason: "confirmed_manual_match", review_status: "matched", review_resolution: "manual", matched_occurrence_date: "2026-10-22", review_allocations: [{ type: "planned_expense", targetId: "manual-discover", occurrenceDate: "2026-10-22" }] };
  assert.equal(confirmedBillMatchId(bank), null);
  assert.equal(isConfirmedBillMatch(bank), false);
});

test("only the exact manual entry matched while pending can follow a debit across New Year", () => {
  const manual = { id: "market", amount: -101, date: "2026-12-30", category: "Groceries", source: "manual" };
  const second = { ...manual, id: "similar" };
  const posted = { id: "payment", amount: -102.43, source: "plaid", date: "2027-01-02", category: "Food",
    plaid_transaction_id: "posted", plaid_account_id: "provider-account", review_status: "needs_review" };
  const match = {
    id: "link", status: "ready_review" as const, pending_plaid_transaction_id: "hold", pending_account_id: "account",
    posted_transaction_id: posted.id, posted_plaid_transaction_id: posted.plaid_transaction_id,
    target_type: "manual" as const, target_id: manual.id, target_name: "Market", occurrence_date: manual.date,
    pending_transaction_date: "2026-12-31", pending_amount: 100, planned_amount: 101,
    posted_amount: 102.43, created_at: manual.date, updated_at: posted.date,
  };
  type Match = import("./pendingPlanMatches").PendingPlanMatch;
  const offers = (links: Match[], bank = posted, target = manual) => manualActivityMatchCandidates(
    [target, second, bank], posted.date, posted.id, [], true, links,
  ).map(item => item.billId);
  assert.deepEqual(offers([match]), ["market"]);
  assert.deepEqual(offers([{ ...match, pending_plaid_transaction_id: "posted" }]), ["market"]);
  assert.deepEqual(offers([]), []);
  assert.deepEqual(offers([match, { ...match, id: "conflict", target_id: second.id }]), []);
  const invalid: Partial<Match>[] = [
    { target_type: "bill" }, { target_type: "bucket" }, { target_id: "other" }, { status: "cancelled" },
    { status: "active" }, { status: "expired" }, { status: "completed" }, { posted_transaction_id: "other" },
    { posted_plaid_transaction_id: "other" }, { posted_amount: 100 }, { posted_amount: undefined },
    { pending_plaid_transaction_id: "pending-hold:account" }, { pending_transaction_date: "2026-11-30" },
    { planned_amount: 100.99 }, { occurrence_date: "2026-12-31" }, { pending_account_id: undefined },
  ];
  for (const item of invalid) assert.deepEqual(offers([{ ...match, ...item }]), [], JSON.stringify(item));
  for (const item of [{ amount: 102.43 }, { date: "2027-01-03" }, { review_status: "matched" }, { source: "manual" }]) {
    assert.deepEqual(offers([match], { ...posted, ...item }), []);
  }
  for (const item of [{ amount: -100 }, { date: "2026-12-31" }, { source: "statement" }, { category: "Transfer" }]) {
    assert.deepEqual(offers([match], posted, { ...manual, ...item }), []);
  }
});
