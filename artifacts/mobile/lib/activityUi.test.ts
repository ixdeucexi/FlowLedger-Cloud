import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { transpileModule, ScriptTarget } from "typescript";
import { budgetMatchingMonth } from "./budgetMatching";

const mobileActivity = readFileSync("components/ActivityScreen.tsx", "utf8");
const desktopActivity = readFileSync(
  "components/desktop/DesktopActivityPage.tsx",
  "utf8",
);
const transactionModal = readFileSync(
  "components/AddTransactionModal.tsx",
  "utf8",
);

test("Activity uses the competitive money-movement hierarchy on phone and desktop", () => {
  assert.match(mobileActivity, /<MobileBrandHeader \/>[\s\S]*?<PlanViewSelector textStyle=\{styles\.title\}/);
  assert.match(mobileActivity, /NET FLOW/);
  assert.match(mobileActivity, /Inflows/);
  assert.match(mobileActivity, /Outflows/);
  assert.match(mobileActivity, /Recent Activity/);
  assert.match(mobileActivity, /accessibilityLabel="Add activity"/);
  assert.match(
    mobileActivity,
    /accessibilityLabel="Export visible activity as CSV"/,
  );

  assert.match(desktopActivity, /NET MOVEMENT/);
  assert.match(desktopActivity, /title="Spending Mix"/);
  assert.match(desktopActivity, /summaryIsPartial/);
  assert.doesNotMatch(desktopActivity, /SummaryMetricCard/);
});

test("Activity keeps exact money and accessible modal and touch-target contracts", () => {
  assert.match(mobileActivity, /function formatActivityMoney/);
  assert.doesNotMatch(mobileActivity, /toFixed\(0\)/);
  assert.match(mobileActivity, /accessibilityViewIsModal/g);
  assert.match(
    mobileActivity,
    /accessibilityHint="Opens activity details"\s+onPress=\{\(\) => openItem\(item\)\}\s+style=\{[\s\S]*?styles\.txRow/,
  );
  const rowMinHeight = Number(mobileActivity.match(/txRow:\s*\{\s*minHeight:\s*(\d+)/)?.[1]);
  assert.ok(rowMinHeight >= 44, "The whole Activity row is the accessible touch target.");
  assert.match(
    mobileActivity,
    /modalCloseButton:\s*\{[\s\S]*?width: 44,[\s\S]*?height: 44,/,
  );
});

test("Activity reuses the complete account-aware ledger and keeps filtered weekly totals honest", () => {
  assert.match(
    mobileActivity,
    /BudgetContext already loads the complete, account-aware transaction ledger/,
  );
  assert.match(
    mobileActivity,
    /selectDepositoryTransactions\(\s*transactions,\s*transactionAccountIdentities,\s*\)\.included/,
  );
  assert.match(mobileActivity, /const historyHasMore = false/);
  assert.doesNotMatch(
    mobileActivity,
    /ACTIVITY_PAGE_SIZE|historyTransactions|dateIdKeysetFilter/,
  );
  assert.match(
    mobileActivity,
    /weeks:\s*usesCompletePlannedSummary\s*\?\s*monthSummaryBasis\.weeks/,
  );
  assert.match(mobileActivity, /Weekly totals reflect loaded results only\./);
});

test("review and pending attention remain separate actionable destinations", () => {
  assert.match(
    mobileActivity,
    /const unmatchedPendingActivity = useMemo\([\s\S]*?unmatchedPendingTransactions/,
  );
  assert.match(
    mobileActivity,
    /unmatchedPendingTransactions\([\s\S]*?\.filter\(\(transaction\) => Number\(transaction\.amount\) < -0\.005\)/,
  );
  assert.match(
    mobileActivity,
    /const openFirstUnmatchedPending = \(\) => \{[\s\S]*?setPendingMatchTx\(pending\);/,
  );
  assert.match(mobileActivity, /Review posted activity\. \$\{reviewAttentionTitle\}/);
  assert.match(mobileActivity, /Match pending\. \$\{pendingAttentionTitle\}/);
  assert.match(mobileActivity, /accessibilityHint="Opens Review Center"/);
  assert.match(mobileActivity, /"Opens pending match options"/);
  assert.match(mobileActivity, /onPress=\{openFirstUnmatchedPending\}/);
  assert.match(
    mobileActivity,
    /activityReviewCount > 0 \? \([\s\S]*?router\.push[\s\S]*?pendingActivityCount > 0 \? \([\s\S]*?onPress=\{openFirstUnmatchedPending\}/,
  );
  assert.match(mobileActivity, /\? "Match pending"/);
  assert.match(mobileActivity, /: "Deposit pending"/);
  assert.doesNotMatch(mobileActivity, /activityAttentionCount/);
});

test("Activity keeps everyday controls visible and moves secondary tools out of the feed", () => {
  const header = mobileActivity.slice(
    mobileActivity.indexOf("const renderListHeader"),
    mobileActivity.indexOf("<View style={!matchingOnly"),
  );
  assert.match(header, /accessibilityLabel="Search activity by name or category"/);
  assert.match(header, /accessibilityLabel="Filter activity"/);
  assert.match(header, /accessibilityLabel="Clear activity filters"\s+onPress=\{clearFilterSelections\}/);
  assert.doesNotMatch(header, /renderAccountFilter\(|quickChips/);
  assert.match(header, /moreActionsOpen \? \([\s\S]*?renderTransferPlanActions\(\)[\s\S]*?Export visible activity as CSV/);
  assert.match(mobileActivity, /styles\.filterSheetScroll[\s\S]*?renderAccountFilter\(\)[\s\S]*?"bank_transaction" as SourceFilter/);
  assert.match(desktopActivity, /tab === "Transfers" && transferActions/);
  assert.match(desktopActivity, /<FilterButton[\s\S]*?onPress=\{onDateRangePress\}/);
});

test("pending charges can create one prefilled replacement-safe Activity transaction", () => {
  assert.match(
    mobileActivity,
    /accessibilityLabel="Create transaction for pending charge"/,
  );
  assert.match(mobileActivity, /pendingChargeTransactionDraft/);
  assert.match(mobileActivity, /createTransactionForPendingCharge/);
  assert.match(mobileActivity, /creationContext=\{/);
  assert.match(mobileActivity, /An exact match replaces it automatically on sync so it counts once/);
  assert.match(transactionModal, /an exact match replaces this entry automatically on sync/);
  assert.match(mobileActivity, /automatically approves exact matches when posted payments sync\. Changes need your review/);
  assert.match(readFileSync("components/PendingBucketPicker.tsx", "utf8"), /Changes and overages need review/);
});

test("transaction creation blocks a second tap before React can rerender", () => {
  assert.match(transactionModal, /const savingRef = useRef\(false\)/);
  assert.match(
    transactionModal,
    /if \(savingRef\.current \|\| saving\) return;/,
  );
  assert.match(
    transactionModal,
    /savingRef\.current = true;[\s\S]*?await onSave\(payload\)/,
  );
});

test("compact desktop Activity keeps its hero and feed at intrinsic height", () => {
  assert.match(
    desktopActivity,
    /netFlowBlockStack:\s*\{[\s\S]*?flexBasis: "auto"/,
  );
  assert.match(
    desktopActivity,
    /activityCardStack:\s*\{[\s\S]*?flexBasis: "auto"/,
  );
  assert.match(
    desktopActivity,
    /flowSupportGridStack:\s*\{[\s\S]*?flexBasis: "auto"/,
  );
  assert.doesNotMatch(desktopActivity, /activityCardStack:\s*\{\s*flex: 0/);
});

test("Activity shows the Auto-matched receipt only for a confirmed automatic bank payment", () => {
  const helper = readFileSync("lib/autoApprovalReceipts.ts", "utf8").match(/function isAutoMatched\([\s\S]+?\n}/)?.[0];
  assert.ok(helper);
  const body = transpileModule(helper, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  const isAutoMatched = new Function(body + "\nreturn isAutoMatched;")();
  const row = { auto_matched: true, source: "plaid", amount: -25, review_status: "matched", review_resolution: "bill" };
  for (const review_resolution of ["bill", "manual", "goal"]) {
    assert.equal(isAutoMatched({ ...row, review_resolution }), true);
  }
  for (const change of [
    { auto_matched: false }, { auto_matched: undefined }, { source: "manual" }, { amount: 25 },
    { pending: true }, { review_status: "needs_review" }, { review_resolution: "transfer" },
    { deleted_at: "2026-12-01" }, { removed_at: "2026-12-01" },
  ]) assert.equal(isAutoMatched({ ...row, ...change }), false);
  assert.equal(isAutoMatched(null), false);
  assert.match(mobileActivity, /autoMatched: isAutoMatched\(tx\)/);
  assert.match(mobileActivity, /autoMatched: item\.autoMatched/);
  assert.match(desktopActivity, /row\.autoMatched \? "Auto-matched"/);
  assert.match(mobileActivity, /autoMatched \? "Auto-matched to"/);
  assert.match(mobileActivity, /Undo match to [\s\S]+?handleUnmatchBill\(\)/);
});

test("Zero Budget separates completed matches from the review count and respects the selected account and month", () => {
  const helper = readFileSync("lib/autoApprovalReceipts.ts", "utf8").match(/function isAutoMatched\([\s\S]+?\n}/)?.[0];
  const memo = mobileActivity.match(/const inlineAutoMatches = useMemo\(([\s\S]*?\n  }), \[/)?.[1];
  assert.ok(helper && memo);
  const code = transpileModule(helper + "\nconst select = " + memo, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  const posted = { date: "2027-01-03", amount: -20, auto_matched: true, source: "plaid", review_status: "matched", review_resolution: "goal" };
  function select(overrides = {}) {
    const context = {
      budgetMatchingMonth, matchingMonth: 0, matchingYear: 2027, matchingOnly: true, matchingReady: true,
      isFeatureLocked: () => false, accountFilter: null, resolveTransactionAccountRef: (row: { ref: string }) => row.ref,
      transactions: [
        { ...posted, id: "a", ref: "one" }, { ...posted, id: "b", ref: "two", date: "2027-01-08" },
        { ...posted, id: "c", ref: null }, { ...posted, id: "d", date: "2026-12-30" },
        { ...posted, id: "e", auto_matched: false }, { ...posted, id: "f", review_status: "needs_review" },
      ], ...overrides,
    };
    return new Function(...Object.keys(context), code + "\nreturn select().map(row => row.id);")(...Object.values(context));
  }
  assert.deepEqual(select(), ["b", "a", "c"]);
  assert.deepEqual(select({ accountFilter: "one" }), ["a"]);
  assert.deepEqual(select({ accountFilter: "unassigned" }), ["c"]);
  assert.deepEqual(select({ matchingOnly: false }), []);
  assert.deepEqual(select({ matchingReady: false }), []);
  assert.deepEqual(select({ isFeatureLocked: () => true }), []);
  assert.match(mobileActivity, /postedCount=\{inlinePostedRows\.length}/);
});
