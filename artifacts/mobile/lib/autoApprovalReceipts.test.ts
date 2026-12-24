import assert from "node:assert/strict";
import test from "node:test";
import { buildAutoApprovalReceipts, confirmedApprovalIds, nextApprovalBatch } from "./autoApprovalReceipts";
import type { AutoBillSaving } from "./autoBillSavings";
import type { Transaction } from "./financialProjectionTypes";
import { maskMoneyText } from "./moneyPrivacy";
import { dismissNotification, EMPTY_NOTIFICATION_STATE, markNotificationRead, unreadNotificationCount, visibleNotifications } from "./notificationCenter";

const scope = { userId: "member", householdId: "family", budgetId: "plan" };
const now = new Date("2026-12-22T18:45:00.000Z");
const base: Transaction = {
  id: "insurance", date: "2026-12-21", amount: -275.56, note: "Bank debit", category: "Insurance",
  source: "plaid", pending: false, merchant_name: "Insurer", household_id: "family", budget_id: "plan",
  review_status: "matched", review_resolution: "bill", auto_matched: true, reviewed_by: "member",
  reviewed_at: "2026-12-22T16:15:00Z", linked_bill_id: "car",
};
const bucket: Transaction = {
  ...base, id: "purchase", amount: -8.01, merchant_name: "Supplies", reviewed_at: "2026-12-22T16:15:01Z",
  review_resolution: "goal", linked_bill_id: undefined, linked_plan_id: "gifts", linked_plan_type: "goal",
};
const saved: AutoBillSaving = {
  transaction_id: base.id, household_id: "family", budget_id: "plan", bill_id: "car", bill_name: "Car insurance",
  amount: 24.44, status: "routed", payment_id: "payment", payment_date: "2027-01-07", debt_id: "debt",
  debt_name: "Loan", routed_amount: 24.44, created_at: base.reviewed_at!, is_actor: true,
};
const receipts = (rows: Transaction[], savings: AutoBillSaving[] = []) => buildAutoApprovalReceipts(
  scope, rows, [{ id: "car", name: "Car insurance", is_debt: false }, { id: "debt", name: "Loan", is_debt: true }],
  [{ id: "gifts", name: "Holiday gifts" }], savings, now,
);

test("only verified debits approved by this member on this household plan get receipts", () => {
  for (const patch of [
    { source: "manual" }, { pending: true }, { review_status: "needs_review" }, { review_resolution: "transfer" },
    { auto_matched: false }, { auto_matched: undefined }, { amount: 0 }, { amount: NaN }, { amount: 100 },
    { removed_at: "2026-12-22" }, { deleted_at: "2026-12-22" }, { reviewed_by: "other" }, { reviewed_by: undefined },
    { budget_id: "old" }, { household_id: "other" }, { household_id: undefined }, { reviewed_at: "invalid" },
    { date: "2026-02-31" },
  ] as Partial<Transaction>[]) {
    const changed = [{ ...base, ...patch }];
    assert.deepEqual(confirmedApprovalIds(new Set([base.id]), changed, scope), []);
    assert.deepEqual(receipts(changed, [saved]), []);
  }
});

test("a live batch excludes unrelated previous approvals, while each has one recent bell receipt", () => {
  const rows = [base, bucket, { ...bucket, id: "failed", auto_matched: false }];
  assert.deepEqual(confirmedApprovalIds(new Set(["purchase", "failed"]), rows, scope), ["purchase"]);
  assert.deepEqual(confirmedApprovalIds(new Set(), rows, scope), []);
  const items = receipts([...rows, base, { ...base, id: "old", reviewed_at: "2026-01-01T00:00:00Z" }]);
  assert.deepEqual(items.map(row => row.kind), ["Bucket", "Bill"]);
  assert.equal(items[0].money, "$8.01");
  assert.equal(items[0].target, "Holiday gifts");
  assert.equal(items[1].date, "Dec 21, 2026");
  assert.equal(items[1].merchant, "Insurer");
  assert.match(items[1].notice.body, /\$275\.56.*Dec 21, 2026\nBill · Car insurance/);
  assert.deepEqual(items[0].notice.params, { activityId: "purchase", activityDate: "2026-12-21" });
});

test("manual and debt payments name the matched plan without implying a debt was paid off", () => {
  const manual: Transaction = { ...bucket, id: "fuel", review_resolution: "manual", linked_plan_type: "transaction",
    linked_plan_id: "entry", review_allocations: [{ type: "planned_expense", source: "transaction", targetId: "entry", name: "Fuel stop", amount: 8.01 }] };
  const items = receipts([{ ...base, linked_bill_id: "debt" }, manual]);
  assert.equal(items[0].target, "Fuel stop");
  assert.equal(items[0].kind, "Manual entry");
  assert.equal(items[1].kind, "Debt");
  assert.equal(items[1].target, "Loan");
  assert.doesNotMatch(items[1].notice.body, /paid|saved/);
});

const partial: Transaction = {
  ...base, id: "posted", merchant_name: "Discover", amount: -86, linked_bill_id: "debt",
  matched_occurrence_date: "2026-12-28", debt_applied_bill_id: "debt", debt_applied_amount: 86,
  review_allocations: [{ type: "bill", targetId: "debt", occurrenceDate: "2026-12-28",
    amount: 86, plannedAmount: 90, settlement: "partial" }],
};
const part = partial.review_allocations![0];
const lowerBill: Transaction = {
  ...base, matched_occurrence_date: "2026-12-26",
  review_allocations: [{ type: "bill", targetId: "car", occurrenceDate: "2026-12-26",
    amount: 275.56, plannedAmount: 300, settlement: "partial" }],
};

test("single auto-matched bill and debt underpayments stay due until confirmed", () => {
  const [debt, bill] = receipts([partial, lowerBill]);
  assert.equal(debt.remaining, 4);
  assert.equal(bill.remaining, 24.44);
  const refreshed = { ...lowerBill, linked_bill_id: undefined, match_reason: "confirmed_bill_match" };
  assert.equal(receipts([refreshed])[0].remaining, 24.44);
  assert.equal(debt.notice.tone, "watch");
  assert.match(debt.notice.body, /\$4\.00 remains due/);
  assert.match(bill.notice.body, /\$24\.44 remains due/);
  assert.doesNotMatch(maskMoneyText(debt.notice.body, true), /4\.00|86\.00/);
  assert.deepEqual(debt.notice.params, { activityId: partial.id, activityDate: partial.date });
  const [closed] = receipts([{ ...partial, review_allocations: [{ ...part, settlement: "full" }] }]);
  assert.equal(closed.remaining, undefined);
  assert.equal(closed.notice.id, debt.notice.id);
  assert.doesNotMatch(closed.notice.body, /remains due/);
});

test("decisions run one at a time and only consume their own receipt in a mixed batch", () => {
  const rows = receipts([bucket, partial, lowerBill]);
  const first = nextApprovalBatch(rows, true);
  assert.equal(first.decision, true);
  assert.deepEqual([...first.ids], [partial.id]);
  const others = rows.filter(row => !first.ids.has(row.transaction.id));
  assert.deepEqual([...nextApprovalBatch(others, true).ids], [lowerBill.id]);
  assert.equal(nextApprovalBatch(receipts([bucket]), true).decision, false);
  const viewer = nextApprovalBatch(rows, false);
  assert.equal(viewer.decision, false);
  assert.equal(viewer.ids.size, rows.length);
});

test("exact, stale, malformed and multiply funded matches never ask to release a difference", () => {
  for (const row of [
    { ...partial, review_allocations: [part, part] },
    { ...partial, matched_occurrence_date: "2026-12-27" },
    { ...partial, linked_bill_id: "car" },
    { ...partial, review_allocations: [{ ...part, settlement: "exact" }] },
    { ...partial, review_allocations: [{ ...part, amount: 83 }] },
    { ...partial, review_allocations: [{ ...part, plannedAmount: Infinity }] },
    { ...partial, review_allocations: [{ ...part, plannedAmount: 90.001 }] },
    { ...partial, review_allocations: [{ ...part, plannedAmount: 86 }] },
  ] as Transaction[]) {
    assert.equal(nextApprovalBatch(receipts([row]), true).decision, false);
  }
  const other = { ...partial, id: "another", reviewed_by: "another editor", auto_matched: false };
  assert.equal(nextApprovalBatch(receipts([partial, other]), true).decision, false);
  assert.equal(nextApprovalBatch(receipts([partial, { ...other, removed_at: "2026-12-22" }]), true).decision, true);
  assert.equal(nextApprovalBatch(receipts([lowerBill], [saved]), true).decision, false);
});

test("savings enrich one persistent entry without reviving a read or dismissed notification", () => {
  const waiting = receipts([base], [{ ...saved, status: "pending" }])[0].notice;
  assert.equal(waiting.rolloverTransactionId, undefined);
  const read = markNotificationRead(EMPTY_NOTIFICATION_STATE, waiting.id);
  const notices = receipts([base], [saved]).map(r => r.notice);
  assert.equal(notices.length, 1);
  const notice = notices[0];
  assert.equal(notice.id, "bill-savings:insurance");
  assert.equal(notice.rolloverTransactionId, "insurance");
  assert.match(notice.body, /Auto-approved.*\$275\.56/);
  assert.match(notice.body, /\$24\.44.*Loan/);
  assert.doesNotMatch(maskMoneyText(notice.title + notice.body, true), /275\.56|24\.44/);
  assert.equal(unreadNotificationCount(notices, read), 0);
  const released = receipts([base], [{ ...saved, status: "released" }])[0].notice;
  assert.equal(released.rolloverTransactionId, undefined);
  assert.deepEqual(visibleNotifications([released], dismissNotification(read, notice.id)), []);
  for (const wrong of [{ budget_id: "other" }, { household_id: "other" }, { bill_id: "unrelated" }]) {
    assert.equal(receipts([base], [{ ...saved, ...wrong }])[0].savingText, undefined);
  }
});
