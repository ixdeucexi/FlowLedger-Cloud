import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { buildReviewQueue, countReviewQueue } from "./reviewCenter";
import { unmatchedPendingTransactions } from "./pendingPlanMatches";

// Execute the real memo callbacks so financial/controller work cannot hide in
// a presentation that never renders the ordinary Activity feed.
const source = readFileSync("components/ActivityScreen.tsx", "utf8");
const parsed = ts.createSourceFile("ActivityScreen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = new Map<string, string>();
function visit(node: ts.Node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer) && node.initializer.expression.getText(parsed) === "useMemo") {
    callbacks.set(node.name.text, node.initializer.arguments[0].getText(parsed));
  }
  ts.forEachChild(node, visit);
}
visit(parsed);
function execute(name: string, context: Record<string, unknown>) {
  const callback = callbacks.get(name);
  assert.ok(callback, `Missing ${name} callback`);
  const js = ts.transpileModule(`const evaluate = ${callback}; exports.run = evaluate;`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const output: { run?: () => unknown } = {};
  new Function("exports", ...Object.keys(context), js)(output, ...Object.values(context));
  return output.run!();
}

test("embedded matching never walks the ordinary ledger or builds unused feed and forecast summaries", () => {
  const forbidden = () => { throw new Error("Ordinary Activity calculation ran inside matching"); };
  const context = { matchingOnly: true, selectDepositoryTransactions: forbidden, getIncomeOccurrencesInMonth: forbidden, getRemainingDebtPlanForMonth: forbidden, buildReviewQueue: forbidden, unmatchedPendingTransactions: forbidden, pendingManualReplacementIds: forbidden, activityRunningBalancesFromDatedAnchor: forbidden, summarizeActivitySnapshot: forbidden };
  for (const name of ["activityTransactions", "allActivity", "unmatchedPendingActivity"]) {
    assert.deepEqual(execute(name, context), []);
  }
  assert.equal((execute("runningBalanceById", context) as Map<string, number>).size, 0);
  assert.deepEqual(execute("activityReviewIds", context), new Set());
  assert.deepEqual(execute("monthSummaryBasis", context), { title: "", income: 0, out: 0, net: 0, weeks: [] });
  assert.deepEqual(execute("activitySummary", context), { title: "", income: 0, out: 0, net: 0, transactions: 0, latestWeeksOnly: false, weeks: [] });
});

test("ordinary Activity still reads its ledger, builds income occurrences, and requests planned summaries", () => {
  const row = { id: "manual-entry" };
  let ledgerCalls = 0;
  assert.deepEqual(execute("activityTransactions", { matchingOnly: false, transactions: [row], transactionAccountIdentities: [], selectDepositoryTransactions: (rows: unknown[]) => { ledgerCalls += 1; return { included: rows }; } }), [row]);
  assert.equal(ledgerCalls, 1);
  let incomeCalls = 0;
  assert.deepEqual(execute("allActivity", {
    matchingOnly: false, localDay: "2026-11-16", activityTransactions: [], pendingBankTransactions: [], pendingPlanMatches: [], overrides: [], bills: [], incomes: [], extraPayments: [], forecastAccounts: [],
    matchedOccurrenceAllocations: () => new Map(), matchedIncomeOccurrenceAllocations: () => new Map(), activePendingPlanMatches: () => [],
    isConfirmedBillMatch: () => false,
    getIncomeOccurrencesInMonth: () => { incomeCalls += 1; return []; },
  }), []);
  assert.equal(incomeCalls, 25);
  assert.throws(() => execute("monthSummaryBasis", { matchingOnly: false, monthFilter: "2026-11", getRemainingDebtPlanForMonth: () => { throw new Error("Ordinary debt plan requested"); } }), /Ordinary debt plan requested/);
  const reviewContext = {
    matchingOnly: false, transactions: [row], localDay: "2026-11-16", buildReviewQueue: () => [row],
    autoMatchingTransactionIds: new Set<string>(),
  };
  assert.deepEqual(execute("activityReviewIds", reviewContext), new Set([row.id]));
  reviewContext.autoMatchingTransactionIds.add(row.id);
  assert.deepEqual(execute("activityReviewIds", reviewContext), new Set());
});

test("Activity dots track the tab count while pending matching stays expense-only", () => {
  const today = "2026-12-26";
  const row = { id: "charge", amount: -20, date: today, note: "Test", category: "Other", source: "plaid", review_status: "needs_review" };
  const transactions = [
    row, { ...row, id: "deposit", amount: 20 }, { ...row, id: "matched", review_status: "matched" },
    { ...row, id: "auto" }, { ...row, id: "removed", removed_at: today },
    { ...row, id: "old", date: "2026-11-12" }, { ...row, id: "rollover", date: "2026-11-30" },
  ];
  const autoMatchingTransactionIds = new Set(["auto"]);
  const context = { matchingOnly: false, transactions, localDay: today, autoMatchingTransactionIds, buildReviewQueue };
  const ids = execute("activityReviewIds", context) as Set<string>;
  assert.deepEqual(ids, new Set(["charge", "deposit", "rollover"]));
  assert.equal(ids.size, countReviewQueue(transactions, today, undefined, autoMatchingTransactionIds));
  row.review_status = "matched";
  assert.deepEqual(execute("activityReviewIds", context), new Set(["deposit", "rollover"]));

  const expense = { plaid_transaction_id: "pending-payment", amount: -25 };
  const pendingBankTransactions = [
    expense, { plaid_transaction_id: "pending-credit", amount: 25 },
    { plaid_transaction_id: "pending-hold:account", amount: -10 },
    { plaid_transaction_id: "assigned", amount: -5 },
    { plaid_transaction_id: "card-hold", amount: 0 },
  ];
  const pendingPlanMatches = [{ status: "active", pending_plaid_transaction_id: "assigned" }];
  const pending = { matchingOnly: false, pendingPlanMatches, pendingBankTransactions, unmatchedPendingTransactions };
  const unmatchedPendingActivity = execute("unmatchedPendingActivity", pending);
  assert.deepEqual(execute("unmatchedPendingIds", { unmatchedPendingActivity }), new Set(["pending-payment", "pending-credit"]));
  assert.deepEqual(execute("unmatchedPendingCharges", { unmatchedPendingActivity }), [expense]);
  pendingPlanMatches.push({ status: "active", pending_plaid_transaction_id: expense.plaid_transaction_id });
  assert.deepEqual(execute("unmatchedPendingIds", {
    unmatchedPendingActivity: execute("unmatchedPendingActivity", pending),
  }), new Set(["pending-credit"]));
});
