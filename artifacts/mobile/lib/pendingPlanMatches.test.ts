import assert from "node:assert/strict";
import test from "node:test";
import { livePendingMatches, matchingPostedIds, submitPendingApprovals } from "./autoApprovalRunner";
import { normalizePendingPlanMatchRow } from "./financialProjectionInput";
import {
  activePendingPlanMatches,
  postedPendingApproval,
  matchesPendingTarget,
  debtSourceCommitmentsForDebts,
  debtSourceCommitmentsFromPendingMatches,
  livePendingPlanMatchForOccurrence,
  pendingPlanMatchForOccurrence,
  pendingMatchStatusLabel,
  prioritizePendingPlanTarget,
  unmatchedPendingTransactions,
  type PendingPlanMatch,
} from "./pendingPlanMatches";

test("match queues exclude balance holds while preserving previews and real charges", () => {
  const hold = { plaid_transaction_id: "pending-hold:checking:50.00", name: "Pending bank hold", amount: -50 };
  const cachedHold = { plaid_transaction_id: "cached-hold", name: " Pending BANK hold ", amount: -50 };
  const actual = { plaid_transaction_id: "actual-charge", name: "Card payment", amount: -50 };
  const previews = [hold, cachedHold, actual];
  assert.deepEqual(unmatchedPendingTransactions([], [hold]), []);
  assert.deepEqual(unmatchedPendingTransactions([], previews), [actual]);
  assert.deepEqual(previews, [hold, cachedHold, actual]);
  assert.deepEqual(unmatchedPendingTransactions([match({ pending_plaid_transaction_id: actual.plaid_transaction_id })], previews), []);
});

function match(overrides: Partial<PendingPlanMatch> = {}): PendingPlanMatch {
  return {
    id: "match-1",
    pending_plaid_transaction_id: "pending-1",
    target_type: "bill",
    target_id: "bill-1",
    target_name: "Electric",
    occurrence_date: "2026-07-29",
    planned_amount: 100,
    pending_amount: 98,
    pending_transaction_date: "2026-07-29",
    status: "active",
    created_at: "2026-07-29T12:00:00Z",
    updated_at: "2026-07-29T12:00:00Z",
    ...overrides,
  };
}

test("a live pending match protects only its exact bill occurrence", () => {
  const matches = [match()];
  const pending = [{ plaid_transaction_id: "pending-1" }];
  assert.equal(pendingPlanMatchForOccurrence(matches, pending, "bill-1", "2026-07-29")?.id, "match-1");
  assert.equal(pendingPlanMatchForOccurrence(matches, pending, "bill-1", "2026-08-29"), undefined);
  assert.equal(livePendingPlanMatchForOccurrence(matches, pending, "bill-1", "2026-07-29")?.pending_amount, 98);
});

test("debt source commitments distinguish live pending, vanished, and posted review states", () => {
  const pending = [{ plaid_transaction_id: "pending-1" }];
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([match({ pending_amount: 42.81 })], pending, []), [{
    sourceBillId: "bill-1", sourceBillName: "Electric", date: "2026-07-29", amount: 42.81, state: "pending",
  }]);
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([match()], [], []), []);
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([
    match({ status: "ready_review", posted_transaction_id: "posted-1" }),
  ], [], [{ id: "posted-1" }]), [{
    sourceBillId: "bill-1", sourceBillName: "Electric", date: "2026-07-29", amount: 0, state: "posted",
  }]);
});

test("a reviewed posted replacement stops suppressing the remaining debt obligation", () => {
  const ready = match({ status: "ready_review", posted_transaction_id: "posted-1" });

  assert.deepEqual(
    debtSourceCommitmentsFromPendingMatches([ready], [], [{ id: "posted-1", review_status: "matched" }]),
    [],
  );
  assert.deepEqual(
    debtSourceCommitmentsFromPendingMatches([ready], [], [{ id: "posted-1", review_status: "categorized" }]),
    [],
  );
  assert.deepEqual(
    debtSourceCommitmentsFromPendingMatches([ready], [], [{ id: "posted-1", review_status: "needs_review" }]),
    [{
      sourceBillId: "bill-1", sourceBillName: "Electric", date: "2026-07-29", amount: 0, state: "posted",
    }],
  );
});

test("a posted replacement keeps its real amount while waiting for review", () => {
  const ready = match({
    status: "ready_review",
    posted_transaction_id: "posted-1",
    posted_amount: 114,
  });
  assert.deepEqual(
    debtSourceCommitmentsFromPendingMatches([ready], [], [{ id: "posted-1", review_status: "needs_review" }]),
    [{
      sourceBillId: "bill-1",
      sourceBillName: "Electric",
      date: "2026-07-29",
      amount: 114,
      state: "posted",
    }],
  );
});

test("same-occurrence pending matches aggregate and a posted replacement wins deterministically", () => {
  const pending = [{ plaid_transaction_id: "pending-1" }, { plaid_transaction_id: "pending-2" }];
  const first = match({ id: "first", pending_amount: 20 });
  const second = match({ id: "second", pending_plaid_transaction_id: "pending-2", pending_amount: 22.81 });
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([first, second], pending, []), [{
    sourceBillId: "bill-1", sourceBillName: "Electric", date: "2026-07-29", amount: 42.81, state: "pending",
  }]);

  const posted = match({ id: "posted", status: "ready_review", posted_transaction_id: "posted-1" });
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([second, posted, first], pending, [{ id: "posted-1" }]), [{
    sourceBillId: "bill-1", sourceBillName: "Electric", date: "2026-07-29", amount: 0, state: "posted",
  }]);
});

test("only matched debts become debt-plan commitments", () => {
  const pending = [{ plaid_transaction_id: "pending-1" }];
  const ordinaryBill = { id: "bill-1", name: "YMCA", balance: 0, is_debt: false };
  assert.deepEqual(
    debtSourceCommitmentsForDebts([match({ target_name: "YMCA" })], pending, [], [ordinaryBill]),
    [],
  );

  const debt = { ...ordinaryBill, name: "Camera", balance: 42.81, is_debt: true };
  assert.deepEqual(
    debtSourceCommitmentsForDebts([match({ target_name: "Camera", pending_amount: 42.81 })], pending, [], [debt]),
    [{
      sourceBillId: "bill-1",
      sourceBillName: "Camera",
      sourceBalance: 42.81,
      date: "2026-07-29",
      amount: 42.81,
      state: "pending",
    }],
  );
});

test("a pending manual Activity match never becomes a second debt-plan commitment", () => {
  const pending = [{ plaid_transaction_id: "pending-1" }];
  const manual = match({ target_type: "manual", target_id: "manual-57", target_name: "James shoes" });
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([manual], pending, []), []);
  assert.equal(livePendingPlanMatchForOccurrence([manual], pending, "manual-57", "2026-07-29"), undefined);
  assert.deepEqual(unmatchedPendingTransactions([manual], pending), []);
});

test("a vanished pending charge stops suppressing overdue", () => {
  assert.deepEqual(activePendingPlanMatches([match()], []), []);
});

test("a matched pending charge no longer needs an alert counter", () => {
  const pending = [
    { plaid_transaction_id: "pending-1" },
    { plaid_transaction_id: "pending-2" },
  ];
  assert.deepEqual(
    unmatchedPendingTransactions([match()], pending),
    [{ plaid_transaction_id: "pending-2" }],
  );
});

test("cancelled pending matches do not hide the alert counter", () => {
  const pending = [{ plaid_transaction_id: "pending-1" }];
  assert.deepEqual(
    unmatchedPendingTransactions([match({ status: "cancelled" })], pending),
    pending,
  );
});

test("a posted replacement remains protected while waiting for review", () => {
  const ready = match({ status: "ready_review", posted_transaction_id: "posted-1" });
  assert.deepEqual(activePendingPlanMatches([ready], []), [ready]);
  assert.equal(pendingMatchStatusLabel(ready), "REVIEW PAYMENT");
});

test("the posted replacement prioritizes the bill chosen while pending", () => {
  const targets = [
    { type: "bill", id: "other", occurrenceDate: "2026-07-29", score: 80, reasons: [] as string[] },
    { type: "bill", id: "bill-1", occurrenceDate: "2026-07-29", score: 20, reasons: ["Close amount"] },
  ];
  const ranked = prioritizePendingPlanTarget(
    targets,
    "posted-1",
    [match({ status: "ready_review", posted_transaction_id: "posted-1" })],
  );
  assert.equal(ranked[0]?.id, "bill-1");
  assert.equal(ranked[0]?.score, 100);
  assert.equal(ranked[0]?.reasons[0], "Matched while pending");
});

test("bucket identity wins over suggested bills on the actual posted charge only", () => {
  const assigned = match({ target_type: "bucket", target_name: "Groceries", target_id: "spend", status: "ready_review", posted_transaction_id: "posted-1" });
  const targets = [
    { type: "bill", id: "spend", occurrenceDate: assigned.occurrence_date, score: 1000, reasons: ["Other match"] },
    { type: "goal", id: "spend", occurrenceDate: "2027-02-15", score: 1, reasons: [] as string[] },
  ];
  const priority = prioritizePendingPlanTarget(targets, "posted-1", [assigned]);
  assert.equal(priority[0].type, "goal");
  assert.equal(priority[0].reasons[0], "Assigned while pending");
  assert.equal(prioritizePendingPlanTarget(targets, "posted-2", [assigned]), targets);
  assert.equal(prioritizePendingPlanTarget(targets, "posted-1", [{ ...assigned, status:"cancelled" }]), targets);
  assert.equal(pendingPlanMatchForOccurrence([assigned], [], "spend", assigned.occurrence_date), undefined);
  assert.deepEqual(debtSourceCommitmentsFromPendingMatches([assigned], [], [{ id:"posted-1" }]), []);
});

test("one verified posting offers approval of the chosen installment, even when the amount changed", () => {
  const tx = { id: "tx", source: "plaid", review_status: "needs_review", plaid_transaction_id: "final",
    amount: -102.47, plaid_account_id: "provider-id" };
  const link = match({ status: "ready_review", pending_account_id: "row-id", posted_transaction_id: "tx",
    posted_plaid_transaction_id: "final", posted_amount: 102.47 });
  const accounts = [{ active: true, name: "Checking", currentBalance: null, availableBalance: null,
    aliases: ["provider:provider-id", "row:row-id"], source: "bank" as const, ref: "bank:row-id" as const, type: "checking" as const,
    asOfDate: null, safetyFloor: null, savingsApy: null }];
  const approved = postedPendingApproval(tx, [link], accounts);
  assert.equal(approved, link);
  const intended = { type: "bill", id: "bill-1", occurrenceDate: "2026-07-29" };
  assert.equal(matchesPendingTarget(approved, intended), true);
  assert.equal(matchesPendingTarget(approved, { ...intended, occurrenceDate: "2026-08-05" }), false);
  assert.equal(matchesPendingTarget(approved, { ...intended, type: "manual" }), false);
  assert.equal(matchesPendingTarget({ ...link, target_type: "bucket" }, { ...intended, type: "goal", occurrenceDate: "2026-08-05" }), true);
  assert.equal(postedPendingApproval(tx, [link, link], accounts), undefined);
  for (const patch of [{ id: "different" }, { plaid_transaction_id: "different" }, { amount: 102.47 },
    { amount: -99 }, { pending: true }, { removed_at: "2026-08-05" }, { source: "manual" },
    { review_status: "matched" }, { plaid_account_id: "wrong-account" }]) {
    assert.equal(postedPendingApproval({ ...tx, ...patch }, [link], accounts), undefined);
  }
  for (const patch of [{ status: "cancelled" }, { status: "completed" }, { pending_account_id: "other" },
    { posted_plaid_transaction_id: undefined }, { pending_plaid_transaction_id: "pending-hold:checking" }] as const) {
    assert.equal(postedPendingApproval(tx, [{ ...link, ...patch }], accounts), undefined);
  }
});

const approvalScope = { householdId: "house", budgetId: "budget" };
const postedMatch = match({
  status: "ready_review", posted_transaction_id: "posted", posted_plaid_transaction_id: "bank-posted",
  pending_amount: 100, posted_amount: 100, auto_approval_user_id: "editor", auto_approval_ready: true,
});

test("only an authoritative read for the assigning editor and budget may request automatic matching", () => {
  const row = { ...postedMatch, household_id: "house", budget_id: "budget" };
  const [live] = livePendingMatches([row], "editor", approvalScope);
  assert.equal(live.auto_approval_ready, true);
  assert.equal(normalizePendingPlanMatchRow(live).auto_approval_ready, undefined);
  assert.equal(livePendingMatches([row], "other", approvalScope)[0].auto_approval_ready, undefined);
  for (const change of [
    { status: "active" }, { posted_transaction_id: null }, { posted_plaid_transaction_id: "" },
    { auto_approval_ready: "false" }, { household_id: "other" }, { budget_id: "other" }, { target_type: "other" },
  ]) {
    assert.equal(livePendingMatches([{ ...row, ...change }], "editor", approvalScope)[0].auto_approval_ready, undefined);
  }
});

test("only the assigning editor sees matching in progress on an exact, unclaimed live posting", () => {
  const raw = { ...postedMatch, household_id: "house", budget_id: "budget" };
  const live = livePendingMatches([raw], "editor", approvalScope);
  assert.deepEqual([...matchingPostedIds(live, "editor")], ["posted"]);
  assert.equal(matchingPostedIds(live, "another").size, 0);
  assert.equal(matchingPostedIds(live.map(normalizePendingPlanMatchRow), "editor").size, 0);
  const [retrieved] = livePendingMatches([raw], "editor", approvalScope, new Set([raw.id]));
  assert.equal(retrieved.auto_approval_ready, undefined);
  assert.equal(retrieved.status, "ready_review");
  for (const change of [{ posted_amount: 99.99 }, { pending_amount: 100.01 }, { auto_approval_ready: false },
    { posted_transaction_id: undefined }, { status: "completed" as const }]) {
    assert.equal(matchingPostedIds([{ ...postedMatch, ...change }], "editor").size, 0);
  }
});

test("submit exactly once and retire a failed eligibility check without requesting any payment", async () => {
  const first = { link: postedMatch, eligible: true, plannedAmount: 100, transaction: undefined };
  const second = { ...first, link: { ...postedMatch, id: "changed" }, eligible: false };
  const calls: Record<string, unknown>[] = [];
  const submit = async (args: Record<string, unknown>) => { calls.push(args); return { error: null }; };
  const seen = new Set<string>();
  await Promise.all([1, 2].map(() => submitPendingApprovals([first, second], approvalScope, seen, () => true, submit)));
  assert.deepEqual(calls, [true, false].map(eligible => ({
    p_match_id: eligible ? "match-1" : "changed", p_household_id: "house", p_budget_id: "budget",
    p_posted_transaction_id: "posted", p_target_type: "bill", p_target_id: "bill-1",
    p_occurrence_date: "2026-07-29", p_amount: 100, p_planned_amount: eligible ? 100 : null, p_eligible: eligible,
  })));
});

test("a household change interrupts the queue and an uncertain response is never retried locally", async () => {
  const first = { link: postedMatch, eligible: true, plannedAmount: 100, transaction: undefined };
  const second = { ...first, link: { ...postedMatch, id: "second" } };
  const seen = new Set<string>();
  let current = true;
  await submitPendingApprovals([first, second], approvalScope, seen, () => current, async () => {
    current = false;
    return { error: null };
  });
  assert.deepEqual([...seen], ["match-1"]);
  await assert.rejects(submitPendingApprovals([second], approvalScope, seen, () => true,
    async () => ({ error: new Error("lost response") })), /lost response/);
  await submitPendingApprovals([first, second], approvalScope, seen, () => true,
    async () => assert.fail("must refresh instead of retrying an uncertain write"));
});

test("a zero-dollar bank hold stays visible without an alert until it has a real amount", () => {
  const hold = { plaid_transaction_id: "card-hold", amount: 0, name: "Card Hold / PENDING CREDIT = 0.01" };
  const rows = [hold];
  assert.deepEqual(unmatchedPendingTransactions([], rows), []);
  assert.deepEqual(rows, [hold]);
  for (const amount of [-0.01, 0.01]) {
    const updated = { ...hold, amount };
    assert.deepEqual(unmatchedPendingTransactions([], [updated]), [updated]);
    assert.deepEqual(unmatchedPendingTransactions([match({ pending_plaid_transaction_id: hold.plaid_transaction_id })], [updated]), []);
  }
});
