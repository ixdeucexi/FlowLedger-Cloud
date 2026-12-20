import assert from "node:assert/strict";
import test from "node:test";
import { pendingBucketCandidate, pendingBudgetMatchingRows, postedBudgetMatchingRows, budgetMatchingMonth } from "./budgetMatching";
import { activePendingBucketIds, createPendingBucketReminders, pendingBucketReminderKey } from "./pendingBucketReminders";
import { buildCategoryPlan } from "./categoryPlanning";
import { transactionCategoryParts, type ReviewTransactionLike } from "./reviewCenter";

const period = { month: 10, year: 2026 };
const accountRef = (row: { plaid_account_id?: string }) => row.plaid_account_id ? `bank:${row.plaid_account_id}` as const : null;
const pending = (id: string, date = "2026-11-16", amount = -48, account = "checking-a") => ({ plaid_transaction_id: id, plaid_account_id: account, transaction_date: date, amount, name: id });
const posted = (id: string, date = "2026-11-16", account = "checking-a"): ReviewTransactionLike => ({ id, date, amount: -48, note: id, category: "Food", source: "plaid", plaid_account_id: account, review_status: "needs_review" });

test("a pending bucket draft pre-fills an editable reserve without a posted transaction id", () => {
  const charge = Object.freeze({ ...pending("p", "2026-11-15", -49.17), merchant_name: "  Market  " });
  assert.deepEqual(pendingBucketCandidate(charge, "2026-11-16", true, false), {
    pendingId: "p", name: "Market", date: "2026-11-16", amount: 49.17,
  });
  assert.equal(pendingBucketCandidate(pending("p", "2026-11-18"), "2026-11-16", true, false)?.date, "2026-11-18");
});

test("pending buckets reject viewers, missing or planned charges, deposits and estimated holds", () => {
  const charge = pending("p");
  assert.equal(pendingBucketCandidate(charge, "2026-11-16", false, false), null);
  assert.equal(pendingBucketCandidate(charge, "2026-11-16", true, true), null);
  for (const row of [undefined, pending(""), pending("pending-hold:x"), pending("Pending bank hold"),
    pending("credit", undefined, 100), pending("zero", undefined, 0), pending("bad", undefined, -Infinity)]) {
    assert.equal(pendingBucketCandidate(row, "2026-11-16", true, false), null);
  }
});

test("pending placement selects real outflows from the exact budget month and keeps matched rows available for undo", () => {
  const rows = [pending("new"), pending("already-linked"), pending("pending-hold:estimated"), pending("deposit", undefined, 200), pending("last-month", "2026-10-31"), pending("next-month", "2026-12-01")];
  const before = JSON.stringify(rows);
  assert.deepEqual(pendingBudgetMatchingRows(rows, period, null, accountRef).map(row => row.plaid_transaction_id), ["already-linked", "new"]);
  assert.equal(JSON.stringify(rows), before);
});

test("both matching tabs use the same account filter without touching other accounts", () => {
  const pendingRows = [pending("a"), pending("b", undefined, -48, "checking-b")];
  const postedRows = [posted("a"), posted("b", undefined, "checking-b"), { ...posted("unassigned"), plaid_account_id: undefined }];
  assert.deepEqual(pendingBudgetMatchingRows(pendingRows, period, "bank:checking-a", accountRef).map(row => row.plaid_transaction_id), ["a"]);
  assert.deepEqual(postedBudgetMatchingRows(postedRows, period, "bank:checking-a", accountRef).map(row => row.id), ["a"]);
  assert.deepEqual(postedBudgetMatchingRows(postedRows, period, "unassigned", accountRef).map(row => row.id), ["unassigned"]);
  assert.equal(pendingBudgetMatchingRows(pendingRows, period, "bank:missing", accountRef).length, 0);
});

test("selected periods handle year boundaries and never leak ordinary Review Center rollover rows", () => {
  const rows = [posted("december", "2026-12-31"), posted("january", "2027-01-01")];
  assert.deepEqual(postedBudgetMatchingRows(rows, { month: 0, year: 2027 }, null, accountRef).map(row => row.id), ["january"]);
  assert.deepEqual(postedBudgetMatchingRows(rows, { month: 11, year: 2026 }, null, accountRef).map(row => row.id), ["december"]);
  for (const invalid of [{ month: 12, year: 2026 }, { month: -1, year: 2026 }, { month: 0, year: NaN }]) {
    assert.equal(budgetMatchingMonth(invalid), null);
    assert.deepEqual(postedBudgetMatchingRows(rows, invalid, null, accountRef), []);
  }
});

test("posted badges only include imported posted activity that still needs review", () => {
  const rows = [posted("review"), { ...posted("manual"), source: "manual" }, { ...posted("pending"), pending: true }, { ...posted("removed"), removed_at: "2026-11-16" }, { ...posted("done"), review_status: "matched" }];
  assert.deepEqual(postedBudgetMatchingRows(rows, period, null, accountRef).map(row => row.id), ["review"]);
});

test("pending-to-posted review never spends category money twice or alters an unsaved budget draft", () => {
  const drafts = Object.freeze({ Food: "125.50" });
  const charge = pending("bank-charge");
  assert.equal(pendingBudgetMatchingRows([charge], period, null, accountRef).length, 1);
  const categoryPlan = (rows: ReviewTransactionLike[]) => buildCategoryPlan(["Food"], [], rows.flatMap(transactionCategoryParts), [{ category: "Food", amount: Number(drafts.Food) }])[0];
  assert.equal(categoryPlan([]).spent, 0);
  const bankPosted = posted("posted-charge");
  assert.equal(categoryPlan([bankPosted]).spent, 0); // Waiting for review.
  const reviewed: ReviewTransactionLike = { ...bankPosted, review_status: "matched", review_resolution: "category", review_allocations: [{ type: "category", amount: 48, category: "Food" }] };
  assert.equal(postedBudgetMatchingRows([reviewed], period, null, accountRef).length, 0);
  const plan = categoryPlan([reviewed]);
  assert.equal(plan.spent, 48);
  assert.equal(plan.remaining, 77.5);
  assert.deepEqual(drafts, { Food: "125.50" });
});

const household = { householdId: "h", budgetId: "b" };
const scope = pendingBucketReminderKey("u", household, false)!;
function reminderStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => { data.set(key, value); },
  };
}

test("pending reminders share screens, survive reload, and persist only scoped identifier pairs", async () => {
  const storage = reminderStorage();
  const open = createPendingBucketReminders(storage);
  const activity = open(scope);
  const zero = open(scope);
  assert.equal(activity.getSnapshot(), null);
  await Promise.all([activity.load(), zero.load()]);
  let changes = 0;
  const unsubscribe = zero.subscribe(() => changes++);
  await Promise.all([activity.remember("p1", "g1", () => true), zero.remember("p2", "g2", () => true)]);
  unsubscribe();
  assert.equal(changes, 2);
  assert.deepEqual([...zero.getSnapshot()!], [["p1", "g1"], ["p2", "g2"]]);
  assert.equal(storage.data.get(scope), '[["p1","g1"],["p2","g2"]]');
  const reloaded = createPendingBucketReminders(storage)(scope);
  await reloaded.load();
  assert.deepEqual(reloaded.getSnapshot(), activity.getSnapshot());
  const legacy = pendingBucketReminderKey("u", { ...household, budgetId: null }, false);
  assert.ok(legacy && legacy !== scope && legacy !== pendingBucketReminderKey("u", { ...household, budgetId: "null" }, false));
  for (const other of [
    legacy,
    pendingBucketReminderKey("other", household, false),
    pendingBucketReminderKey("u", { ...household, householdId: "other" }, false),
    pendingBucketReminderKey("u", { ...household, budgetId: "other" }, false),
    pendingBucketReminderKey("u", household, true),
  ]) {
    assert.ok(other && other !== scope);
    await open(other).load();
    assert.equal(open(other).getSnapshot()?.size, 0);
  }
  assert.equal(pendingBucketReminderKey(undefined, household, false), null);
  assert.equal(pendingBucketReminderKey("u", null, false), null);
  assert.equal(pendingBucketReminderKey("u", { ...household, householdId: "", budgetId: null }, false), null);
  assert.equal(pendingBucketReminderKey("u", { ...household, budgetId: "" }, false), null);
  await open(null).remember("pending", "goal", () => true);
  assert.equal(storage.data.size, 1);
  await open(legacy).remember("p1", "legacy-goal", () => true);
  const legacyReloaded = createPendingBucketReminders(storage)(legacy);
  await legacyReloaded.load();
  assert.equal(legacyReloaded.getSnapshot()?.get("p1"), "legacy-goal");
  assert.equal(open(scope).getSnapshot()?.get("p1"), "g1");
});

test("stale queued saves cannot publish across a scope switch and device errors never retry a goal", async () => {
  const storage = reminderStorage();
  storage.data.set(scope, "bad JSON");
  const store = createPendingBucketReminders(storage)(scope);
  await store.load();
  assert.equal(store.getSnapshot()?.size, 0);
  let current = true;
  const stale = store.remember("pending", "goal", () => current);
  current = false;
  await stale;
  await store.remember("pending", "goal", () => false);
  assert.equal(storage.data.get(scope), "bad JSON");
  assert.equal(store.getSnapshot()?.size, 0);
  const unavailable = createPendingBucketReminders({
    getItem: () => { throw new Error("blocked storage"); },
    setItem: async () => { throw new Error("quota exceeded"); },
  })(scope);
  await unavailable.load();
  await unavailable.remember("pending", "goal", () => true);
  assert.equal(unavailable.getSnapshot()?.get("pending"), "goal");
});

test("pending reminders apply only to the same real pending expense and open spending bucket", () => {
  const reminders = new Map([["p", "g"], ["pending-hold:x", "g"]]);
  const bucket = { id: "g", goal_type: "planned_expense" };
  assert.deepEqual([...activePendingBucketIds(reminders, [pending("p")], [bucket])], ["p"]);
  for (const goals of [[], [{ ...bucket, id: "other" }], [{ ...bucket, goal_type: "savings" }],
    [{ ...bucket, archived_at: "now" }], [{ ...bucket, closed_at: "now" }]]) {
    assert.equal(activePendingBucketIds(reminders, [pending("p")], goals).size, 0);
  }
  for (const rows of [[], [pending("other")], [pending("p", undefined, 50)], [pending("pending-hold:x")]]) {
    assert.equal(activePendingBucketIds(reminders, rows, [bucket]).size, 0);
  }
});
