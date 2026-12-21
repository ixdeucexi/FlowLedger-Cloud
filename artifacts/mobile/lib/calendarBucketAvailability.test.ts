import assert from "node:assert/strict";
import test from "node:test";
import { calendarBucketAvailability } from "./calendarBucketAvailability";
import type { Goal, PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";

const holiday: Goal = {
  id: "holiday", name: "Holiday", goal_type: "planned_expense", target_date: "2026-12-25",
  target_amount: 2250, current_amount: 638.88, created_at: "2026-11-01",
};
const purchases: PendingBankTransaction[] = [253.15, 171.91].map((amount, index) => ({
  plaid_transaction_id: "charge-" + index, plaid_account_id: "checking",
  transaction_date: "2026-12-" + (20 + index), amount: -amount, name: "Store", category: "Shopping",
}));
const links: PendingPlanMatch[] = purchases.map((purchase, index) => ({
  id: "link-" + index, target_id: holiday.id, target_type: "bucket", target_name: holiday.name,
  occurrence_date: purchase.transaction_date, status: "active", planned_amount: 1611.12,
  pending_plaid_transaction_id: purchase.plaid_transaction_id, pending_account_id: purchase.plaid_account_id,
  pending_transaction_date: purchase.transaction_date, pending_amount: -purchase.amount,
  created_at: purchase.transaction_date, updated_at: purchase.transaction_date,
}));

test("calendar Remaining accounts for earlier pending purchases without changing the forecast reserve", () => {
  const row = calendarBucketAvailability([holiday], links, purchases, []).get(holiday.id)!;
  assert.equal(row.planned, 2250);
  assert.equal(row.spent, 638.88);
  assert.equal(row.remaining, 1611.12);
  assert.equal(row.held, 425.06);
  assert.equal(row.holdLabel, "Pending");
  assert.equal(row.available, 1186.06);
});

test("posting and matching a bucket purchase keeps the same dollars available through review", () => {
  const payment: Transaction = {
    id: "posted", source: "plaid", plaid_transaction_id: "bank-posted", review_status: "needs_review",
    date: "2026-12-22", amount: -253.15, category: "Shopping", note: "Store",
  };
  const reviewing: PendingPlanMatch = {
    ...links[0], status: "ready_review", posted_transaction_id: payment.id,
    posted_plaid_transaction_id: payment.plaid_transaction_id, posted_amount: 253.15,
  };
  const mixed = calendarBucketAvailability([holiday], [reviewing, links[1]], [purchases[1]], [payment]).get(holiday.id)!;
  assert.equal(mixed.holdLabel, "Pending or in review");
  assert.equal(mixed.available, 1186.06);
  const posted = calendarBucketAvailability([holiday], [reviewing], [], [payment]).get(holiday.id)!;
  assert.equal(posted.holdLabel, "To review");
  assert.equal(posted.held, 253.15);
  const settled = calendarBucketAvailability(
    [{ ...holiday, current_amount: 892.03 }], [reviewing, links[1]], [purchases[1]], [{ ...payment, review_status: "matched" }],
  ).get(holiday.id)!;
  assert.equal(settled.held, 171.91);
  assert.equal(settled.available, 1186.06);
});

test("calendar availability stays local to the bucket and never spends a released balance", () => {
  const rows = calendarBucketAvailability([
    { ...holiday, current_amount: 0, target_amount: 300 },
    { ...holiday, id: "other" },
    { ...holiday, id: "saved", goal_type: "savings" },
    { ...holiday, id: "old", archived_at: "2026-12-22" },
  ], links, purchases, []);
  assert.equal(rows.get(holiday.id)?.available, 0);
  assert.equal(rows.get("other")?.available, 1611.12);
  assert.equal(rows.has("saved"), false);
  assert.equal(rows.has("old"), false);
  const closed = calendarBucketAvailability([{ ...holiday, closed_at: "2026-12-22" }], links, purchases, []).get(holiday.id)!;
  assert.equal(closed.held, 0);
  assert.equal(closed.released, 1611.12);
  const reopened = calendarBucketAvailability([holiday], [{ ...links[0], status: "expired" }], purchases, []).get(holiday.id)!;
  assert.equal(reopened.available, 1611.12);
});
