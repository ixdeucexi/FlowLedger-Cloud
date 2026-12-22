import assert from "node:assert/strict";
import test from "node:test";
import { buildAutoApprovalReceipts, confirmedApprovalIds } from "./autoApprovalReceipts";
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
