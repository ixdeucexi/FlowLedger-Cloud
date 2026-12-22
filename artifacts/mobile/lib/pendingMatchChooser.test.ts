import { revealedPrivacyBindings } from "./privacyTestHarness";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, JsxEmit } from "typescript";
import { rankBillMatches, manualActivityMatchCandidates } from "./billMatching";
import { pendingMatchesForKind, strongestPendingMatch } from "./pendingMatchChooser";
import { isInferredPendingBankHold } from "./plaidActivity";

const ranked = rankBillMatches({ date: "2026-10-22", amount: -100, description: "Rent" }, [
  { billId: "rent", name: "Rent", category: "Housing", plannedAmount: 100, occurrenceDates: ["2026-10-22"] },
  { billId: "card", name: "Card", category: "Debt", plannedAmount: 100, occurrenceDates: ["2026-10-23"] },
  { billId: "gone", name: "Stale", category: "Other", plannedAmount: 90, occurrenceDates: ["2026-10-21"] },
]);
test("explicit type separates current bills/debts without changing canonical order or payment data", () => {
  const bills = [{ id: "rent", is_debt: false }, { id: "card", is_debt: true }];
  assert.deepEqual(pendingMatchesForKind(null, ranked, [], bills), []);
  for (const [kind, id] of [["bill", "rent"], ["debt", "card"]] as const) {
    const options = pendingMatchesForKind(kind, ranked, [], bills);
    assert.deepEqual(options.map(item => item.billId), [id]);
    assert.deepEqual(options[0], { ...ranked.find(item => item.billId === id), targetType: "bill" });
  }
  assert.deepEqual(pendingMatchesForKind("debt", ranked, [], [{ id: "card", is_debt: false }]), []);
  assert.deepEqual(pendingMatchesForKind("bill", ranked, [], []), []);
});
test("manual choices retain canonical same-month and eligibility exclusions", () => {
  const candidates = manualActivityMatchCandidates([
    { id: "ok", date: "2026-10-22", amount: -100, category: "Food", source: "manual" },
    { id: "prior", date: "2026-09-22", amount: -100, category: "Food", source: "manual" },
    { id: "bank", date: "2026-10-22", amount: -100, category: "Food", source: "plaid" },
    { id: "pending", date: "2026-10-22", amount: -100, category: "Food", pending: true },
  ], "2026-10-22");
  const manual = rankBillMatches({ date: "2026-10-22", amount: -100, description: "Food" }, candidates);
  assert.deepEqual(pendingMatchesForKind("manual", ranked, manual, []).map(item => [item.billId, item.targetType]), [["ok", "manual"]]);
});
const source = () => readFileSync("components/ActivityScreen.tsx", "utf8");
const pendingMatchHelp = source().match(/const PENDING_MATCH_HELP =\s*"([^"]+)"/)?.[1];
function extract(start: string, end: string, bindings: Record<string, unknown>) {
  bindings = revealedPrivacyBindings({
    PENDING_MATCH_HELP: pendingMatchHelp,
    isInferredPendingBankHold, canEditHousehold: true,
    pendingSourceAccountRef: "bank:11111111-1111-4111-8111-111111111111",
    setShowOtherPendingAccounts: () => {},
    ...bindings,
  });
  const s = source(); const a = s.indexOf(`  const ${start} =`); const b = s.indexOf(`  const ${end} =`, a);
  return new Function(...Object.keys(bindings), `${transpileModule(s.slice(a,b), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText}; return ${start};`)(...Object.values(bindings));
}
test("every open/close/different pending payment synchronously clears chooser type without persisting", () => {
  let kind: unknown = "debt"; let pending: unknown; let includeOtherAccounts = true; let choosingBucket = true;
  const set = extract("setPendingMatchTx", "[pendingTransactionSource, setPendingTransactionSource]", {
    useCallback: (fn: unknown) => fn, setPendingMatchKind: (v: unknown) => { kind = v; }, setPendingMatchTxState: (v: unknown) => { pending = v; },
    setShowOtherPendingAccounts: (value: boolean) => { includeOtherAccounts = value; },
    setChoosingBucket: (value: boolean) => { choosingBucket = value; },
  });
  for (const value of [{ plaid_transaction_id: "a" }, null, { plaid_transaction_id: "b" }]) {
    kind = "manual"; includeOtherAccounts = true; choosingBucket = true;
    set(value); assert.equal(kind, null); assert.equal(pending, value);
    assert.equal(choosingBucket, false, "bucket chooser does not carry over to another pending payment");
    assert.equal(includeOtherAccounts, false, "cross-account intent cannot carry into another pending payment");
  }
});
test("debt and manual candidate clicks call their existing persistence handlers only on explicit action", async () => {
  for (const manual of [false, true]) {
    const calls: unknown[][] = []; const state: unknown[] = []; const notices: string[] = [];
    const fn = extract(manual ? "handleMatchPendingManual" : "handleMatchPendingBill", manual ? "openPendingTransactionCreator" : "handleMatchPendingManual", {
      pendingMatchTx: { plaid_transaction_id: "pending", transaction_date: "2026-10-22" }, savingMatch: false,
      pendingBillMatchOptions: ranked, pendingManualMatchOptions: ranked,
      setSavingMatch: (v: unknown) => state.push(v), setPendingMatchTx: () => {}, setDetailItem: () => {},
      matchPendingTransactionToBill: async (...args: unknown[]) => { calls.push(args); }, matchPendingTransactionToManual: async (...args: unknown[]) => { calls.push(args); },
      privacyAlert: (_title: string, message: string) => notices.push(message), showFormError() {},
    });
    assert.equal(calls.length, 0); await fn("missing"); assert.equal(calls.length, 0);
    await fn("card"); assert.equal(calls.length, 1); assert.deepEqual(calls[0].slice(0,2), ["pending", "card"]);
    assert.deepEqual(state, [true,false]);
    assert.match(notices[0], /automatically approves exact matches.*Changes need your review/);
    if (!manual) assert.equal(calls[0][2], "2026-10-23");
  }
});

test("one suggestion spans eligible current targets, retaining its own kind and the existing threshold", () => {
  const bills = [{ id: "rent", is_debt: false }, { id: "card", is_debt: true }];
  const before = JSON.stringify(ranked);
  const debt = ranked.find(option => option.billId === "card")!;
  assert.equal(strongestPendingMatch(ranked, [], bills)?.billId, "rent");
  assert.equal(strongestPendingMatch([debt], [], bills)?.kind, "debt");
  const manual = [{ ...debt, billId: "manual-exact-id", score: 100 }];
  assert.equal(strongestPendingMatch(ranked, manual, bills)?.kind, "manual");
  assert.equal(strongestPendingMatch(ranked, manual, bills)?.targetType, "manual");
  assert.equal(JSON.stringify(ranked), before);
  assert.equal(strongestPendingMatch(ranked, [], []), null);
  assert.equal(strongestPendingMatch([{ ...debt, score: 47.99 }], [], bills), null);
  assert.equal(strongestPendingMatch([{ ...debt, score: 48 }], [], bills)?.billId, "card");
  assert.equal(strongestPendingMatch([], [], bills), null);
});

test("combined suggestion preserves canonical score, amount, distance and name ordering across types", () => {
  const candidate = (id: string, values: Partial<(typeof ranked)[number]>) => ({ ...ranked[0], billId: id, ...values });
  for (const [winner, other] of [
    [candidate("winner", { score: 90, amountDifference: 10 }), candidate("other", { score: 89, amountDifference: 0 })],
    [candidate("winner", { amountDifference: 1 }), candidate("other", { amountDifference: 2 })],
    [candidate("winner", { daysApart: 3 }), candidate("other", { daysApart: null })],
    [candidate("winner", { name: "Alpha 2" }), candidate("other", { name: "Zulu 1" })],
  ]) {
    const bills = [{ id: "other" }];
    const manual = [winner]; const original = JSON.stringify([manual, other]);
    assert.equal(strongestPendingMatch([other], manual, bills)?.billId, "winner");
    assert.equal(JSON.stringify([manual, other]), original);
  }
});

function renderSuggestion(suggestion: ReturnType<typeof strongestPendingMatch>, savingMatch = false, canEditHousehold = true) {
  const s = source();
  const start = s.indexOf("{pendingMatchSuggestion ? (");
  const end = s.indexOf("What does this payment cover?", start);
  const expression = s.slice(start + 1, s.lastIndexOf(") : null}", end) + ") : null".length);
  const calls: unknown[][] = [];
  const bindings = revealedPrivacyBindings({
    React: { createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }) },
    Pressable: "button", View: "view", Text: "text", Feather: "icon",
    pendingMatchSuggestion: suggestion, pendingMatchKindLabels: { bill: "Bill", debt: "Debt", manual: "Manual transaction" },
    savingMatch, canEditHousehold, styles: {}, c: {},
    pendingSourceAccountRef: "bank:11111111-1111-4111-8111-111111111111",
    matchingAccountCopy: () => "Bills account",
    handleMatchPendingManual: (id: string) => calls.push(["manual", id]),
    handleMatchPendingBill: (id: string) => calls.push(["bill", id]),
  });
  const js = transpileModule(`const result = (${expression});`, {
    fileName: "suggestion.tsx", compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.React },
  }).outputText;
  const rendered = new Function(...Object.keys(bindings), `${js}; return result;`)(...Object.values(bindings));
  return { rendered, calls };
}

test("unfiltered suggestion renders actual target kind and exact explicit action; saving disables it", () => {
  for (const kind of ["bill", "debt", "manual"] as const) {
    const candidate = { ...ranked[0], billId: `${kind}-exact-id` };
    const suggestion = strongestPendingMatch(kind === "manual" ? [] : [candidate], kind === "manual" ? [candidate] : [], [{ id: candidate.billId, is_debt: kind === "debt" }]);
    const { rendered, calls } = renderSuggestion(suggestion);
    assert.equal(calls.length, 0, "rendering never matches automatically");
    assert.match(rendered.props.accessibilityLabel, new RegExp(`Use suggested ${kind === "manual" ? "manual transaction" : kind}`));
    assert.equal(rendered.props.disabled, false);
    rendered.props.onPress();
    assert.deepEqual(calls, [[kind === "manual" ? "manual" : "bill", candidate.billId]]);
    assert.equal(renderSuggestion(suggestion, true).rendered.props.disabled, true);
    assert.equal(renderSuggestion(suggestion, false, false).rendered.props.disabled, true, "viewers cannot apply a pending match");
  }
  assert.equal(renderSuggestion(null).rendered, null);
});

test("suggestion is before filters in one unmatched scroll region and independent of selected type", () => {
  const s = source();
  const create = s.indexOf('accessibilityLabel="Create transaction for pending charge"');
  const suggestion = s.indexOf("{pendingMatchSuggestion ? (", create);
  const filters = s.indexOf("What does this payment cover?", suggestion);
  const emptyCopy = s.indexOf("Choose a type for other entries", filters);
  assert.ok(create < suggestion && suggestion < filters && filters < emptyCopy);
  assert.doesNotMatch(s.slice(suggestion, filters), /pendingMatchKind[^L]/);
  assert.doesNotMatch(s.slice(s.indexOf("const pendingMatchSuggestion ="), s.indexOf("const bucketMatchOptions =")), /pendingMatchKind/);
  assert.equal((s.slice(s.lastIndexOf("<ScrollView", create), emptyCopy).match(/<ScrollView/g) ?? []).length, 1);
});

function extractBudgetCallback(name: string, bindings: Record<string, unknown>) {
  const context = readFileSync("context/BudgetContext.tsx", "utf8");
  const marker = `  const ${name} = useCallback(`;
  const start = context.indexOf(marker) + marker.length;
  assert.ok(start >= marker.length, `actual ${name} callback exists`);
  const end = context.indexOf("\n  }, [", start) + 4;
  assert.ok(end > start);
  const js = transpileModule(`const callback = ${context.slice(start, end)};`, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  return new Function(...Object.keys(bindings), `${js}; return callback;`)(...Object.values(bindings));
}

test("actual matching and creation callbacks reject inferred holds before demo state or persistence", async () => {
  for (const demoMode of [false, true]) {
    for (const pending of [
      { plaid_transaction_id: "pending-hold:checking:50.00", name: "Pending bank hold" },
      { plaid_transaction_id: "cached-hold", name: "Pending BANK hold" },
    ]) {
      let calls = 0;
      const forbidden = () => { calls++; throw new Error("unexpected state or persistence"); };
      const bindings = {
        user: { id: "owner" }, assertCanEditHousehold: () => {},
        pendingBankTransactions: [{ ...pending, amount: -50, transaction_date: "2026-11-03" }],
        isInferredPendingBankHold, demoMode,
        setPendingPlanMatches: forbidden, setTransactions: forbidden,
        supabase: { from: forbidden }, createPendingActivityTransactionAtomically: forbidden,
        markSaveStarted: forbidden, runTrackedFinancialMutation: forbidden,
      };
      const match = extractBudgetCallback("matchPendingTransactionToPlan", bindings);
      const create = extractBudgetCallback("createTransactionForPendingCharge", bindings);
      await assert.rejects(match(pending.plaid_transaction_id, "bill", "debt", "2026-11-03", 50), /transaction details for this balance hold/);
      await assert.rejects(create(pending.plaid_transaction_id, { amount: -50, date: "2026-11-03", category: "Other" }), /transaction details for this balance hold/);
      assert.equal(calls, 0);
    }
  }
});

test("actual matching callback upserts real debt and manual targets with the original source identity", async () => {
  for (const targetType of ["bill", "manual"] as const) {
    const requests: { table: string; payload?: Record<string, unknown>; conflict?: unknown }[] = [];
    let savedRows: unknown[] = [];
    let completed = false;
    const pending = { plaid_transaction_id: "real-pending", plaid_account_id: "checking", amount: -50, transaction_date: "2026-11-03", name: "Card payment" };
    const target = { id: "debt", name: "Card", is_debt: true };
    const manual = { id: "manual", date: "2026-11-03", amount: -50, category: "Other", source: "manual", note: "Card payment" };
    const fn = extractBudgetCallback("matchPendingTransactionToPlan", {
      user: { id: "owner" }, assertCanEditHousehold: () => {}, pendingBankTransactions: [pending],
      bills: [target], transactions: [manual], pendingPlanMatches: [], demoMode: false,
      isInferredPendingBankHold, manualActivityMatchCandidates,
      genId: () => "match", roundMoney: (n: number) => Math.round(n * 100) / 100,
      scopedPayload: (payload: Record<string, unknown>) => ({ ...payload, household_id: "household", budget_id: "budget" }),
      markSaveStarted: () => "operation", markSaveCompleted: () => { completed = true; },
      markSaveFailed: () => assert.fail("real pending match should save"),
      normalizePendingPlanMatchRow: (row: unknown) => row,
      setPendingPlanMatches: (update: (rows: unknown[]) => unknown[]) => { savedRows = update(savedRows); },
      supabase: { from(table: string) {
        const request: (typeof requests)[number] = { table }; requests.push(request);
        return { upsert(payload: Record<string, unknown>, conflict: unknown) {
          request.payload = payload; request.conflict = conflict;
          return { select: () => ({ single: async () => ({ data: { id: "saved", ...payload }, error: null }) }) };
        } };
      } },
    });
    await fn(pending.plaid_transaction_id, targetType, targetType === "bill" ? target.id : manual.id, "2026-11-03", 50);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].table, "pending_plan_matches");
    assert.deepEqual(requests[0].conflict, { onConflict: "household_id,pending_plaid_transaction_id" });
    assert.equal(requests[0].payload?.pending_plaid_transaction_id, pending.plaid_transaction_id);
    assert.equal(requests[0].payload?.pending_account_id, pending.plaid_account_id);
    assert.equal(requests[0].payload?.target_id, targetType === "bill" ? target.id : manual.id);
    assert.equal(requests[0].payload?.target_type, targetType);
    assert.equal(requests[0].payload?.household_id, "household");
    assert.equal(requests[0].payload?.pending_amount, 50);
    assert.equal(requests[0].payload?.status, "active");
    assert.equal(requests[0].payload?.user_id, "owner");
    assert.equal(requests[0].payload?.created_by, "owner");
    assert.equal(completed, true);
    assert.equal(savedRows.length, 1);
  }
});

test("pending matcher refuses inferred sources and stale hold actions without opening or saving", async () => {
  const pending = { plaid_transaction_id: "pending-hold:checking:50.00", name: "Pending bank hold", amount: -50 };
  let selected: unknown = "unset";
  const set = extract("setPendingMatchTx", "[pendingTransactionSource, setPendingTransactionSource]", {
    useCallback: (fn: unknown) => fn, setPendingMatchKind: () => {}, setChoosingBucket: () => {}, setPendingMatchTxState: (v: unknown) => { selected = v; },
  });
  set(pending); assert.equal(selected, null);
  for (const [start, end] of [
    ["handleMatchPendingBill", "handleMatchPendingManual"],
    ["handleMatchPendingManual", "openPendingTransactionCreator"],
    ["openPendingTransactionCreator", "pendingTransactionInitialValues"],
  ]) {
    const fn = extract(start, end, { pendingMatchTx: pending, savingMatch: false });
    await fn("debt");
  }
});

test("pending bucket writes require a current eligible charge and report success only after saving", async () => {
  const calls: string[][] = [], notices: string[] = [];
  let closed = false;
  const options = [
    { id: "food", name: "Food", available: 45, held: 10 },
    { id: "travel", name: "Travel", available: 5, held: 12 },
    { id: "empty", name: "Empty", available: 0, held: 0 },
  ];
  const charge = { pendingId: "debit", amount: 23 };
  const handler = (overrides = {}) => extract("handleAssignPendingBucket", "handleMatchPendingBill", {
    bucketCandidate: charge, pendingBucketOptions: options, canAssignBucket: true,
    assignmentScope: "here", liveAssignmentScope: { current: "here" }, bucketPickerVisible: true,
    chargeIsCurrent: true, assigningBucket: { current: false }, savingMatch: false,
    setSavingMatch() {}, setPendingMatchTx: () => { closed = true; },
    privacyAlert: (title: string) => notices.push(title), privacyFormError: (title: string) => notices.push(title),
    matchPendingTransactionToBucket: async (...args: string[]) => { calls.push(args); },
    ...overrides,
  });
  for (const bad of [
    { chargeIsCurrent: false }, { canAssignBucket: false }, { pendingSourceAccountRef: null },
    { liveAssignmentScope: { current: "different" } }, { bucketPickerVisible: false },
    { bucketCandidate: { ...charge, assignment: { target_id: "food" } } },
  ]) await handler(bad)("food");
  for (const id of ["missing", "empty", "travel"]) await handler()(id);
  assert.deepEqual(calls, []);
  assert.deepEqual(notices, ["Other charges are set aside"]);
  await handler({ matchPendingTransactionToBucket: async () => { throw new Error("Offline"); } })("food");
  assert.equal(closed, false);
  assert.deepEqual(notices, ["Other charges are set aside", "Could not assign bucket"]);
  const assign = handler();
  await Promise.all([assign("food"), assign("food")]);
  assert.deepEqual(calls, [["debit", "food"]]);
  assert.equal(closed, true);
  assert.equal(notices.at(-1), "Bucket assigned");
});

test("removing a pending bucket uses the live match ID and never deletes a goal", async () => {
  const removed: string[] = [];
  const unassign = (chargeIsCurrent: boolean) => extract("handleRemovePendingMatch", "handleMatchManual", {
    selectedPendingPlanMatch: { id: "the-match", target_type: "bucket", target_id: "food" },
    chargeIsCurrent, assigningBucket: { current: false }, savingMatch: false, canAssignBucket: true,
    assignmentScope: "here", liveAssignmentScope: { current: "here" },
    removePendingPlanMatch: async (id: string) => removed.push(id),
    setSavingMatch() {}, setPendingMatchTx() {},
  });
  await unassign(false)();
  assert.deepEqual(removed, []);
  await unassign(true)();
  assert.deepEqual(removed, ["the-match"]);
});

test("confirming posted buckets preserves other reservations and splits only unreserved overages", async () => {
  const { isEligibleSpendingBucketMatch, spendingBucketMatch, bucketAvailability } = await import("./spendingBuckets");
  const run = async (held: number, actual: number) => {
    let saved: any;
    const confirm = extract("handleMatchBucket", "saveOneTimeCharge", {
      goals: [{ id: "food", goal_type: "planned_expense", target_amount: 150, current_amount: 50 }],
      matchTx: { id: "posted", amount: -actual, date: "2027-01-02", category: "Dining" },
      bucketMatchOptions: [{ billId: "food", plannedAmount: 100 - held }],
      otherBucketHolds: new Map([["food", held]]), isEligibleSpendingBucketMatch, spendingBucketMatch, bucketAvailability,
      savingMatch: false, setSavingMatch() {}, setMatchTx() {},
      reconcileTransaction: async (values: unknown) => { saved = values; },
    });
    await confirm("food");
    return saved;
  };
  const partial = await run(35, 65);
  assert.equal(partial.targetId, "food");
  assert.equal(partial.plannedAmount, 100);
  assert.equal(partial.settlement, "partial");
  assert.equal(await run(35, 66), undefined);
  const extra = await run(0, 117);
  assert.equal(extra.settlement, "split");
  assert.equal(extra.extraCategory, "Dining");
  assert.equal((await run(0, 100)).settlement, "exact");
});

test("a pending bucket assignment saves the exact household, debit and previous selection, then verifies the reply", async () => {
  const { bucketHolds, bucketAvailability, isEligibleSpendingBucketMatch } = await import("./spendingBuckets");
  const { normalizePendingPlanMatchRow } = await import("./financialProjectionInput");
  const scope = { householdId: "family", budgetId: "shared" };
  const pending = { plaid_transaction_id: "p", plaid_account_id: "checking", amount: -20.17, name: "Market", transaction_date: "2026-12-01" };
  let rows: ReturnType<typeof normalizePendingPlanMatchRow>[] = [];
  const calls: unknown[] = [];
  let wrongScope = false;
  const generation = { current: 1 };
  const assign = (options = {}) => extractBudgetCallback("assignPendingBucket", {
    user: { id: "editor" }, activeHousehold: scope, assertCanEditHousehold: () => {},
    userScopeIdRef: { current: "editor" }, householdScopeRef: { current: scope }, financialScopeGenerationRef: generation,
    pendingBankTransactions: [pending], pendingPlanMatches: rows, transactions: [], demoMode: false,
    goals: ["food", "family"].map(id => ({ id, name: id, goal_type: "planned_expense", target_amount: 50, current_amount: 1 })),
    bucketHolds, bucketAvailability, isEligibleSpendingBucketMatch, isInferredPendingBankHold, normalizePendingPlanMatchRow,
    genId: () => "link", roundMoney: (n: number) => Math.round(n * 100) / 100,
    setPendingPlanMatches: (update: (previous: typeof rows) => typeof rows) => { rows = update(rows); },
    runTrackedFinancialMutation: (save: () => Promise<void>) => save(),
    supabase: { rpc: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, "assign_pending_bucket");
      calls.push(args);
      return { data: {
        id: "link", household_id: wrongScope ? "other" : "family", budget_id: "shared", pending_plaid_transaction_id: "p",
        target_type: "bucket", target_id: args.p_bucket_id ?? args.p_expected_bucket_id, pending_account_id: "checking",
        status: args.p_bucket_id ? "active" : "cancelled", planned_amount: 49, pending_amount: 20.17,
        pending_transaction_date: pending.transaction_date, occurrence_date: pending.transaction_date,
      } };
    } },
    ...options,
  });
  await assert.rejects(assign()("p", "missing"), /open spending bucket/);
  await assert.rejects(assign({ pendingBankTransactions: [{ ...pending, amount: 3 }] })("p", "food"), /pending purchase/);
  await assert.rejects(assign({ pendingBankTransactions: [{ ...pending, name: "Pending bank hold" }] })("p", "food"), /pending purchase/);
  await assert.rejects(assign({ activeHousehold: { ...scope, budgetId: "other" } })("p", "food"), /Refresh/);
  assert.equal(calls.length, 0);
  await assign()("p", "food");
  const base = {
    p_pending_plaid_transaction_id: "p", p_pending_account_id: "checking", p_pending_date: pending.transaction_date,
    p_pending_amount: 20.17, p_household_id: "family", p_budget_id: "shared",
  };
  assert.deepEqual(calls[0], { ...base, p_bucket_id: "food", p_expected_bucket_id: null });
  assert.equal(rows[0].target_type, "bucket");
  await assign()("p", "family");
  assert.deepEqual(calls[1], { ...base, p_bucket_id: "family", p_expected_bucket_id: "food" });
  assert.deepEqual(rows.map(x => x.target_id), ["family"]);
  await assert.rejects(assign()("p", null, "stale"), /assignment changed/);
  wrongScope = true;
  await assert.rejects(assign()("p", "food"), /Could not confirm/);
  assert.deepEqual(rows.map(x => x.target_id), ["family"]);
  wrongScope = false;
  await assign()("p", null, "link");
  assert.deepEqual(calls[3], { ...base, p_bucket_id: null, p_expected_bucket_id: "family" });
  assert.equal(rows.length, 0);
  await assign({ demoMode: true })("p", "food");
  assert.equal(rows[0].target_id, "food");
  await assign({ demoMode: true })("p", null, "link");
  assert.equal(rows.length, 0);
  assert.equal(calls.length, 4);
});

test("Activity approval uses the saved target only on request and resists repeat taps and stale household scope", async () => {
  for (const target_type of ["bill", "manual", "bucket"]) {
    const calls: unknown[][] = [];
    const save = (kind: string) => async (...args: unknown[]) => { calls.push([kind, ...args]); };
    const approve = (overrides = {}) => extract("approvePostedMatch", "handleMatchBill", {
      matchTx: { id: "posted" }, approval: { target_type, target_id: "saved", occurrence_date: "2026-12-28" },
      approvalOption: { billId: "saved" }, savingMatch: false, approvingMatch: { current: false },
      approvalEnabled: true, liveAssignmentScope: { current: "family" }, assignmentScope: "family",
      liveApproval: { current: "expected" }, approvalScope: "expected",
      handleMatchBill: save("bill"), handleMatchManual: save("manual"), handleMatchBucket: save("bucket"),
      ...overrides,
    });
    for (const invalid of [{ approval: undefined }, { approvalOption: undefined }, { savingMatch: true },
      { approvalEnabled: false }, { liveAssignmentScope: { current: "different" } }, { liveApproval: { current: "updated" } }, { matchTx: null }]) {
      await approve(invalid)();
    }
    const accept = approve();
    assert.equal(calls.length, 0);
    await Promise.all([accept(), accept()]);
    assert.deepEqual(calls, [[target_type, "saved", ...(target_type === "bill" ? ["2026-12-28"] : [])]]);
  }
});

test("approval settles the selected installment and never moves it to the nearest posting date", async () => {
  const { isMatchedPaymentLowerThanPlanned } = await import("./billMatching");
  const payments: unknown[][] = [];
  const prompts: unknown[] = [];
  const handle = extract("handleMatchBill", "handleAssignPendingBucket", {
    savingMatch: false, matchTx: { id: "posted", amount: -95, date: "2027-01-04" },
    bills: [{ id: "weekly", name: "Weekly charge", frequency: "weekly" }],
    billMatchOptions: [
      { billId: "weekly", nearestOccurrenceDate: "2027-01-04", plannedAmount: 80 },
      { billId: "weekly", nearestOccurrenceDate: "2026-12-28", plannedAmount: 100 },
    ],
    isMatchedPaymentLowerThanPlanned, setSavingMatch() {}, setMatchTx() {},
    setQueuedFullPaymentPrompt: (prompt: unknown) => prompts.push(prompt),
    matchTransactionToBill: async (...args: unknown[]) => { payments.push(args); },
  });
  await handle("weekly", "2026-12-21");
  assert.equal(payments.length, 0, "a removed installment cannot pay a different one");
  await handle("weekly", "2026-12-28");
  assert.deepEqual(payments, [["posted", "weekly", "2026-12-28", 100]]);
  assert.deepEqual(prompts, [null], "no monthly override after an explicit partial approval");
});

test("manual approval uses the bank date and the remaining manual amount without creating a new expense", async () => {
  const decisions: unknown[] = [];
  for (const amount of [-95, -100]) {
    const save = extract("handleMatchManual", "handleMatchBucket", {
      matchTx: { id: "posted", amount, date: "2027-01-04" }, savingMatch: false,
      manualMatchOptions: [{ billId: "entry", plannedAmount: 100, nearestOccurrenceDate: "2026-12-28" }],
      setSavingMatch() {}, setMatchTx() {}, reconcileTransaction: async (decision: unknown) => { decisions.push(decision); },
    });
    await save("entry");
  }
  assert.deepEqual(decisions, ["full", "exact"].map(settlement => ({
    transactionId: "posted", resolution: "manual", targetId: "entry", occurrenceDate: "2027-01-04",
    plannedAmount: 100, settlement,
  })));
});

test("Activity undo sends all three auto-match types back through reconciliation, including a spent bucket", async () => {
  for (const review_resolution of ["bill", "manual", "goal"]) {
    const events: string[] = [];
    const undo = (overrides = {}) => extract("handleUnmatchBill", "openExtraPaymentEditor", {
      matchTx: { id: "posted", review_status: "matched", review_resolution, auto_matched: true },
      savingMatch: false, protectsRollover: false,
      setSavingMatch: (value: boolean) => events.push(value ? "start" : "finish"),
      removeReviewSurplusFunding: async (id: string) => events.push("surplus " + id),
      undoTransactionReconciliation: async (id: string) => events.push("undo " + id),
      unmatchTransactionFromBill: async () => assert.fail("wrong undo route"),
      setMatchTx: (value: unknown) => { assert.equal(value, null); events.push("close"); },
      ...overrides,
    });
    await undo({ canEditHousehold: false })();
    await undo({ savingMatch: true })();
    await undo({ protectsRollover: true })();
    await undo({ matchTx: null })();
    assert.deepEqual(events, []);
    await undo()();
    assert.deepEqual(events, [
      "start", ...(review_resolution === "bill" ? ["surplus posted"] : []), "undo posted", "close", "finish",
    ]);
  }
});
