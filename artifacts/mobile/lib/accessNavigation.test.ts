import { revealedPrivacyBindings, revealedPrivacyModule } from "./privacyTestHarness";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { JsxEmit, ModuleKind, transpileModule } from "typescript";
import { SPENDING_BUCKETS_ROUTE, requestedSettingsSection } from "./settingsNavigation";
import { SETTINGS_GROUPS, TOOLS_AND_LISTS, settingsSectionById, visibleSearchSettings, formatCountStatus, attentionCountStatus } from "./settingsHub";
import { buildUniversalSearchIndex } from "./universalSearch";
import * as reviewTools from "./reviewCenter";
import * as reviewBucketTargets from "./reviewBucketTargets";
import * as transactionNames from "./transactionNames";
import * as targetFilters from "./matchTargetFilters";
import * as bucketTools from "./spendingBuckets";
import * as pendingTools from "./pendingPlanMatches";
import * as billMatching from "./billMatching";
import * as candidateTools from "./billMatchCandidates";
import * as competitiveTools from "./competitiveGrowth";
import * as surplusRouting from "./billSurplusRouting";
import * as snowballFunding from "./snowballFunding";
import * as forecastDisplay from "./forecastDisplay";
import * as billOccurrencePayment from "./billOccurrencePayment";
import * as accountForecasts from "./accountForecasts";

function flatten(node: any): any[] {
  return Array.isArray(node) ? node.flatMap(flatten) : node && typeof node === "object" ? [node, ...flatten(node.props?.children)] : [];
}
function text(node: any): string {
  return Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.props?.children) : typeof node === "string" ? node : "";
}

const open = { id: "open", name: "Holiday", goal_type: "planned_expense", target_amount: 200, current_amount: 50, target_date: "2026-11-01" };
const closed = { ...open, id: "closed", name: "Closed trip", closed_at: "2026-10-23" };
const archived = { ...closed, id: "archived", name: "Archived trip", archived_at: "2026-10-23" };
const pending = { id: "bank", source: "plaid", plaid_account_id: "fictional-provider-checking", review_status: "needs_review", date: "2026-10-23", amount: -50, note: "Bank charge", category: "Other" };

function reviewHarness(goals: any[] = [open, closed, archived], canEdit = true) {
  const exported: any = {}, states: any[] = [], effects: Array<() => void> = [];
  let cursor = 0, dirty = false, added = 0;
  const budget: any = {
    activeHousehold: { householdId: "home", budgetId: "budget", role: canEdit ? "owner" : "viewer" }, canEditHousehold: canEdit,
    startupCoreReady: true, transactions: [pending], pendingBankTransactions: [], bills: [], incomes: [], goals, decisions: [], extraPayments: [], categories: [], pendingPlanMatches: [],
    settings: { debtPayoffEnabled: false, safety_floor: 200, forecast_horizon_months: 6 },
    getMonthlyBills: () => [], getBillOccurrencesInMonth: () => [], getBillOccurrenceAmount: () => 0,
    getExtraPayment: () => null, getRemainingDebtPlanForMonth: () => null,
    refreshBankData: async () => {}, previewDebtSnowball: () => ({ safeMaximum: 0, selectedExtra: 0, months: [], allocations: [] }),
    addGoal: async () => { added++; },
    forecastAccounts: [{ ref: "bank:11111111-1111-4111-8111-111111111111", aliases: ["bank:11111111-1111-4111-8111-111111111111", "row:11111111-1111-4111-8111-111111111111", "provider:fictional-provider-checking"], source: "bank", name: "Checking", type: "checking", active: true }],
    accountForecastReady: true,
    resolveTransactionAccountRef: (transaction: any) => accountForecasts.transactionForecastAccountRef(transaction, budget.forecastAccounts),
  };
  const React = { createElement: (type: any, props: any, ...children: any[]) => typeof type === "function" ? type(props) : ({ type, props: { ...props, children } }) };
  const hooks = {
    __esModule: true, default: React,
    useState: (initial: any) => { const index = cursor++; if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial; return [states[index], (next: any) => { const value = typeof next === "function" ? next(states[index]) : next; if (!Object.is(value, states[index])) { states[index] = value; dirty = true; } }]; },
    useRef: (initial: any) => { const index = cursor++; return states[index] ??= { current: initial }; },
    useMemo: (fn: () => any) => { cursor++; return fn(); },
    useEffect: (fn: () => void, deps: any[]) => { const index = cursor++; if (!states[index] || deps.some((value, i) => !Object.is(value, states[index][i]))) { states[index] = deps; effects.push(fn); } },
  };
  const modules: Record<string, any> = { accountForecasts, transactionNames, reviewBucketTargets, reviewCenter: reviewTools, matchTargetFilters: targetFilters, spendingBuckets: bucketTools, pendingPlanMatches: pendingTools, billMatching, billMatchCandidates: candidateTools, billOccurrencePayment, competitiveGrowth: competitiveTools, billSurplusRouting: surplusRouting, snowballFunding, forecastDisplay };
  const js = transpileModule(readFileSync("components/ReviewCenter.tsx", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.React, esModuleInterop: true } }).outputText;
  const requireStub = (name: string): any => {
    const privacyModule = revealedPrivacyModule(name);
    if (privacyModule) return privacyModule;
    if (name === "react") return hooks;
    if (name === "react-native") return { ...Object.fromEntries(["View", "Text", "Pressable", "Modal", "ScrollView"].map(value => [value, value])), Alert: { alert() {} }, StyleSheet: { create: (value: any) => value, hairlineWidth: 1 } };
    const leaf = name.split("/").at(-1)!;
    if (leaf === "FloDialogHeader") return { FloDialogHeader: leaf, floDialogStyles: { card: {}, title: {}, body: {} } };
    if (leaf === "BucketVisual") return { BucketThumbnail: "BucketThumbnail" };
    if (leaf === "AccountForecastPicker") return { AccountForecastPicker: "AccountForecastPicker", accountForecastLabel: (account: any) => `${account.name}${account.mask ? ` · ••${account.mask}` : ""}` };
    if (leaf === "PostedApprovalCard") {
      const card = transpileModule(readFileSync("components/PostedApprovalCard.tsx", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.React, esModuleInterop: true } });
      const approval = {};
      new Function("exports", "require", card.outputText)(approval, requireStub);
      return approval;
    }
    if (name.includes("/components/")) return { [leaf]: leaf };
    if (leaf === "BudgetContext") return { useBudget: () => budget };
    if (leaf === "BucketPersonalizationContext") return { useBucketPersonalization: () => ({ available: true, unavailableReason: null, open() {} }) };
    if (leaf === "AuthContext") return { useAuth: () => ({ user: { id: "user" } }) };
    if (leaf === "useBackDismiss") return { useBackDismiss: () => {} };
    if (leaf === "useLocalDay") return { useLocalDay: () => "2026-10-24" };
    if (leaf === "useColors") return { useColors: () => new Proxy({}, { get: () => "#000000" }) };
    if (leaf === "launchMode") return { FOUNDING_FREE_LAUNCH: true };
    if (leaf === "haptics") return { impactAsync() {}, notificationAsync() {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} };
    return modules[leaf] ?? {};
  };
  new Function("exports", "require", js)(exported, requireStub);
  const render = (mode: "review" | "buckets" = "buckets") => {
    let tree: any;
    for (let attempt = 0; attempt < 5; attempt++) { cursor = 0; dirty = false; tree = exported.ReviewCenter({ viewMode: mode }); effects.splice(0).forEach(fn => fn()); if (!dirty) break; }
    return tree;
  };
  const surplusRenderer = () => {
    const modal: any = {};
    const source = transpileModule(readFileSync("components/BillSurplusModal.tsx", "utf8"), {
      compilerOptions: { module: ModuleKind.CommonJS, jsx: JsxEmit.React, esModuleInterop: true },
    });
    new Function("exports", "require", source.outputText)(modal, requireStub);
    return modal.BillSurplusModal;
  };
  return { budget, render, added: () => added, surplusRenderer };
}

test("Dashboard bucket shortcuts and bucket search use the same dedicated list destination", () => {
  assert.deepEqual(SPENDING_BUCKETS_ROUTE, { pathname: "/(tabs)/more", params: { section: "buckets" } });
  assert.equal(requestedSettingsSection(["buckets"], undefined), "buckets");
  for (const file of ["app/(tabs)/index.tsx", "components/desktop/DesktopDashboard.tsx"]) {
    const source = readFileSync(file, "utf8"), start = source.indexOf('accessibilityLabel="Open spending buckets"');
    assert.ok(start >= 0); assert.match(source.slice(start, source.indexOf("</Pressable>", start)), /router\.push\(SPENDING_BUCKETS_ROUTE\)/);
  }
  const results = buildUniversalSearchIndex({ bills: [], goals: [open, { ...open, id: "savings", goal_type: "savings" }], transactions: [], categories: [], settings: [] } as any);
  assert.deepEqual(results.find(item => item.id === "open")?.params, SPENDING_BUCKETS_ROUTE.params);
  assert.equal(results.find(item => item.id === "open")?.kind, "Bucket");
  assert.equal(results.find(item => item.id === "open")?.icon, "shopping-bag");
  assert.equal(results.find(item => item.id === "savings")?.kind, "Goal");
  const modalSource = readFileSync("components/UniversalSearchModal.tsx", "utf8");
  assert.match(modalSource, /KIND_ORDER[^\n]*"Bucket"/);
  assert.deepEqual(results.find(item => item.id === "savings")?.params, { section: "goals" });
});

test("Tools and lists has predictable browse destinations without mixing true settings groups", () => {
  assert.deepEqual(TOOLS_AND_LISTS.sectionIds, ["buckets", "goals", "review", "reports", "subscriptions"]);
  assert.equal(settingsSectionById("goals").label, "Savings goals");
  assert.equal(settingsSectionById("buckets").label, "Buckets");
  assert.ok(SETTINGS_GROUPS.every(group => group.sectionIds.every(id => !TOOLS_AND_LISTS.sectionIds.includes(id as any))));
  const source = readFileSync("components/settings/MoreHub.tsx", "utf8");
  assert.match(source, /\[TOOLS_AND_LISTS, \.\.\.visibleSettingsGroups\(isAdmin\)\]\.map/);
});

test("search hides both admin-only destinations from ordinary users and keeps both for admins", () => {
  for (const isAdmin of [false, true]) {
    const results = buildUniversalSearchIndex({ bills: [], goals: [], transactions: [], categories: [], settings: visibleSearchSettings(isAdmin) });
    for (const id of ["admin", "updates"]) assert.equal(results.some(item => item.kind === "Settings" && item.id === id), isAdmin);
    assert.ok(results.some(item => item.kind === "Settings" && item.id === "buckets"));
  }
});

test("bucket mode renders active/closed lists without bank review and supports archived history", () => {
  const harness = reviewHarness(); let tree = harness.render();
  assert.match(text(tree), /Holiday.*Closed trip/); assert.doesNotMatch(text(tree), /Match the bank|Bank charge|You’re caught up/);
  const labels = flatten(tree).map(node => node.props.accessibilityLabel);
  assert.ok(labels.includes("Create spending bucket")); assert.ok(labels.includes("Edit Holiday bucket"));
  for (const node of flatten(tree).filter(node => /^(Edit |Close |Reopen |Delete |Show archived)/.test(node.props.accessibilityLabel ?? ""))) {
    const style = typeof node.props.style === "function" ? node.props.style({ pressed: false }) : node.props.style;
    assert.ok([style].flat(Infinity).some((value: any) => value?.minHeight >= 44));
  }
  flatten(tree).find(node => node.props.accessibilityLabel === "Show archived spending buckets").props.onPress();
  tree = harness.render(); assert.match(text(tree), /Archived trip/);
});

test("empty bucket mode remains actionable and standalone creation retains affordability checks", async () => {
  const harness = reviewHarness([]); let tree = harness.render();
  assert.match(text(tree), /No spending buckets yet/);
  flatten(tree).find(node => node.props.accessibilityLabel === "Create spending bucket").props.onPress();
  tree = harness.render(); const modal = flatten(tree).find(node => node.type === "GoalModal");
  assert.equal(modal.props.visible, true); assert.equal(modal.props.lockedMode, "budget"); assert.equal(modal.props.skipAffordabilityCheck, false);
  const { id, ...draft } = open;
  await modal.props.onSave(draft); assert.equal(harness.added(), 1);
});

test("viewers see bucket balances without mutation controls; review mode still requires an editor", () => {
  const harness = reviewHarness([open], false), tree = harness.render();
  assert.match(text(tree), /Holiday.*Planned.*Spent/);
  assert.equal(flatten(tree).some(node => /^(Create spending|Edit |Close |Reopen |Delete |Archive |Restore )/.test(node.props.accessibilityLabel ?? "")), false);
  assert.match(text(harness.render("review")), /Review Center is read-only/);
});

test("Flo offers only Keep available unless the full difference fits a scheduled Snowball payment", () => {
  const harness = reviewHarness([{ ...open, target_date: "2026-10-20" }]);
  const modal = harness.surplusRenderer();
  const choices = (props: any) => {
    const view = modal(props);
    assert.doesNotMatch(text(view), /pick a date|choose a date|when would you/i);
    return flatten(view).filter(node => node.props?.accessibilityRole === "button").map(node => text(node).trim());
  };
  const bill = { visible: true, billName: "Discover", actual: 86, budgeted: 90, snowballEnabled: true };
  const offer = { targetDebt: "Concert", paymentDate: "2026-10-26" };
  assert.deepEqual(choices(bill), ["Keep $4.00 available"]);
  assert.deepEqual(choices({ ...bill, offer, snowballEnabled: false }), ["Keep $4.00 available"]);
  assert.deepEqual(choices({ ...bill, offer }), ["Keep $4.00 available", "Add $4.00 to Concert"]);

  const { budget } = harness;
  budget.settings.debtPayoffEnabled = true;
  let date = "", amount = 150;
  budget.getRemainingDebtPlanForMonth = () => ({
    allocations: date ? [{ targetBillId: "concert", targetBillName: "Concert", date, amount: 50, kind: "required" }] : [],
  });
  budget.previewDebtSnowball = (_m: number, _y: number, _total: number, _credit: number, paymentDate: string) => ({
    selectedExtra: amount, paymentDate, months: [{ targetName: "Concert" }],
    allocations: [{ billId: "concert", billName: "Concert", payment: amount, paymentDate }],
  });
  flatten(harness.render()).find(node => node.props.accessibilityLabel === "Close Holiday bucket").props.onPress();
  const bucket = () => flatten(harness.render()).find(node => node.type === "BillSurplusModal" && node.props.visible).props;
  const close = "Close bucket · keep $150.00 available";
  assert.deepEqual(choices(bucket()), [close]);
  date = "2026-10-23"; // Past, even though the bucket was already due.
  assert.deepEqual(choices(bucket()), [close]);
  date = "2026-10-26";
  amount = 149.99;
  assert.deepEqual(choices(bucket()), [close]);
  amount = 150;
  assert.deepEqual(choices(bucket()), [close, "Add $150.00 to Concert"]);
});

test("role downgrade closes bucket editing/remainder UI and rejects captured editor saves", async () => {
  const harness = reviewHarness([open]); let tree = harness.render();
  flatten(tree).find(node => node.props.accessibilityLabel === "Create spending bucket").props.onPress();
  tree = harness.render(); const save = flatten(tree).find(node => node.type === "GoalModal").props.onSave;
  flatten(tree).find(node => node.props.accessibilityLabel === "Close Holiday bucket").props.onPress();
  tree = harness.render(); assert.ok(flatten(tree).some(node => node.type === "BillSurplusModal" && node.props.itemType === "bucket" && node.props.visible));
  harness.budget.canEditHousehold = false;
  tree = harness.render(); assert.match(text(tree), /Holiday/);
  assert.equal(flatten(tree).some(node => ["GoalModal", "BillSurplusModal"].includes(node.type) && node.props.visible), false);
  await assert.rejects(save({ ...open, id: undefined }), /household or editing access changed/); assert.equal(harness.added(), 0);
});

test("ordinary review retains its transaction queue and collapsed bucket manager", () => {
  const tree = reviewHarness([open]).render("review");
  assert.match(text(tree), /Bank charge/);
  assert.doesNotMatch(text(tree), /Founding Free Review Center|Match the bank to your plan/i);
  assert.equal(flatten(tree).some(node => node.props.accessibilityLabel === "Edit Holiday bucket"), false);
  assert.ok(flatten(tree).some(node => node.props.accessibilityLabel === "Show spending bucket management"));
});

function earlyDepositReview(skipped = true) {
  const h = reviewHarness([]), calls: unknown[] = [];
  const account = h.budget.forecastAccounts[0].ref;
  const deposit = { ...pending, amount: 400, note: "Payroll", category: "Income" };
  const manual = { id: "entry", note: "Oak", category: "Income", amount: 400, date: "2026-10-28",
    forecast_account_ref: account, review_status: "legacy_reviewed" };
  h.budget.transactions = [deposit, manual];
  h.budget.incomes = [{ id: "salary", name: "Oak", amount: 400, frequency: "monthly", deposit_account_ref: account,
    start_date: "2026-11-04", next_payment_date: "2026-11-04", excluded_dates: skipped ? ["2026-11-04"] : [] }];
  h.budget.reconcileTransaction = async (input: unknown) => { calls.push(input); };
  const button = (label: RegExp) => flatten(h.render("review")).find(node => label.test(node.props.accessibilityLabel ?? ""));
  return { ...h, calls, deposit, manual, button };
}

test("next month shows the skipped payday only on request, with a separate choice before replacing manual income", async () => {
  const h = earlyDepositReview();
  const target = /to Oak on Nov 4, 2026/;
  assert.equal(h.button(target), undefined);
  h.button(/^Next month .*November 2026/).props.onPress();
  h.button(target).props.onPress();
  const cancelled = h.button(/^Replace Oct 28 entry$/);
  h.button(/^Cancel$/).props.onPress();
  h.button(target).props.onPress();
  const prompt = h.render("review");
  assert.match(text(prompt), /payday was skipped.*Oct 23, 2026.*same paycheck/);
  assert.doesNotMatch(text(prompt), /Unplanned income|Transfer between my accounts/);
  cancelled.props.onPress();
  assert.equal(h.calls.length, 0);
  const replace = h.button(/^Replace Oct 28 entry$/);
  replace.props.onPress();
  replace.props.onPress();
  await Promise.resolve();
  assert.deepEqual(h.calls, [{ transactionId: h.deposit.id, targetId: "salary", resolution: "income",
    occurrenceDate: "2026-11-04", plannedAmount: 400, settlement: "exact", extraCategory: undefined,
    earlyIncome: { bankDate: h.deposit.date, incomeName: "Oak", skipped: true, manualId: h.manual.id, manualDate: h.manual.date } }]);
});

test("a nearby early match also asks before replacing an entry, and keep both never sends a replacement", () => {
  const h = earlyDepositReview(false);
  h.button(/to Oak on Nov 4, 2026/).props.onPress();
  assert.equal(h.calls.length, 0);
  h.button(/^Keep both deposits$/).props.onPress();
  assert.deepEqual(h.calls, [{ transactionId: h.deposit.id, targetId: "salary", resolution: "income",
    occurrenceDate: "2026-11-04", plannedAmount: 400, settlement: "exact", extraCategory: undefined,
    earlyIncome: { bankDate: h.deposit.date, incomeName: "Oak", skipped: false } }]);
});

test("income confirmation expires when the manual entry changes or the review advances", () => {
  const h = earlyDepositReview();
  h.button(/^Next month/).props.onPress();
  h.button(/to Oak on Nov 4/).props.onPress();
  const replace = h.button(/^Replace Oct 28 entry$/);
  h.budget.transactions = [h.deposit, { ...h.manual, date: "2026-10-27" }];
  assert.equal(h.button(/^Replace/), undefined);
  replace.props.onPress();
  h.button(/to Oak on Nov 4/).props.onPress();
  const updated = h.button(/^Replace Oct 27 entry$/);
  h.budget.transactions = [{ ...h.deposit, id: "new" }, h.manual];
  assert.equal(h.button(/^Nearby$/).props.accessibilityState.selected, true);
  updated.props.onPress();
  assert.equal(h.calls.length, 0);
});

test("Review Center displays exact edited occurrence amounts after partial payments", () => {
  for (const [edited, reviewed, paid, settlement, remaining] of [
    [25, 25, 10, "partial", 15], [100, 100, 10, "partial", 90],
    [100, 100, 80, "full", 0], [100, 100, 80, "exact", 0], [100, 60, 25, "partial", 35],
  ] as const) {
    const h = reviewHarness([]), bill = { id: "weekly", name: "Weekly bill", category: "Bills", amount: 50, is_debt: false };
    h.budget.bills = [bill]; h.budget.getMonthlyBills = () => [bill];
    h.budget.getBillOccurrencesInMonth = (_bill: unknown, month: number, year: number) => year === 2026 && month === 9 ? [2, 9, 16, 23, 30] : [];
    h.budget.getBillOccurrenceAmount = (_bill: unknown, date: string) => date === "2026-10-23" ? edited : 50;
    h.budget.transactions = [{ ...pending, amount: -(remaining || 20), note: "Weekly bill" }, { id: "paid", source: "manual", date: "2026-10-23", amount: -paid, review_status: "matched", review_resolution: "bill", review_allocations: [{ type: "bill", targetId: bill.id, occurrenceDate: "2026-10-23", amount: paid, plannedAmount: reviewed, settlement }] }];
    let tree = h.render("review");
    flatten(tree).find(node => node.type === "MatchTypeFilters").props.onChange("bill");
    tree = h.render("review");
    const target = flatten(tree).find(node => node.props.accessibilityLabel === "Match Weekly bill to Weekly bill" && /Oct 23/.test(text(node)));
    if (!remaining) { assert.equal(target, undefined, "a user-closed occurrence must not reopen"); continue; }
    assert.ok(target, "edited dated target remains available");
    assert.match(text(target), new RegExp(`\\$${remaining}\\.00`));
    assert.match(text(target), /exact amount/i);
  }
});


test("Goal editor close requests return to the bucket list with the existing scoped payload", () => {
  const source = readFileSync("components/GoalModal.tsx", "utf8"), start = source.indexOf("  const openCloseBucket =");
  const body = source.slice(start, source.indexOf("  const [name", start));
  const routes: unknown[] = []; let closes = 0;
  const bindings = revealedPrivacyBindings({ SPENDING_BUCKETS_ROUTE, canCloseBucket: true, savingRef: { current: false }, closeNavigationRef: { current: false }, onClose: () => closes++, router: { push: (route: unknown) => routes.push(route) }, currentBucket: { id: "bucket" }, user: { id: "user" }, activeHousehold: { householdId: "home" } });
  const fn = new Function(...Object.keys(bindings), `${transpileModule(body, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText}; return openCloseBucket;`)(...Object.values(bindings));
  fn(); fn(); assert.equal(closes, 1); assert.equal(routes.length, 1);
  const route = routes[0] as any; assert.equal(route.params.section, "buckets"); assert.equal(route.params.closeBucketId, "bucket"); assert.equal(route.params.closeBucketScope, "user:home"); assert.ok(route.params.closeBucketAt);
});

test("changing bucket-list household clears old editing state before another household is shown", () => {
  const harness = reviewHarness([open]); let tree = harness.render();
  flatten(tree).find(node => node.props.accessibilityLabel === "Edit Holiday bucket").props.onPress();
  tree = harness.render(); assert.ok(flatten(tree).find(node => node.type === "GoalModal").props.visible);
  harness.budget.activeHousehold = { householdId: "other", budgetId: "other-budget", role: "owner" };
  harness.budget.goals = [];
  tree = harness.render(); assert.match(text(tree), /No spending buckets yet/); assert.doesNotMatch(text(tree), /Holiday/);
  assert.equal(flatten(tree).find(node => node.type === "GoalModal").props.visible, false);
});


test("Tools summaries count savings and active/closed buckets in their own visible lists", () => {
  const source = readFileSync("app/(tabs)/more.tsx", "utf8"), start = source.indexOf("  const hubStatuses =");
  const body = source.slice(start, source.indexOf("  const saveSubscriptionDecisions", start));
  const goals = [{ ...open, id: "savings", goal_type: "savings" }, open, closed, archived];
  const bindings = revealedPrivacyBindings({ goals, growthGoals: goals.filter(goal => goal.goal_type !== "planned_expense"), useMemo: (fn: () => unknown) => fn(), formatCountStatus, attentionCountStatus,
    activeAccounts: [], reviewTransactionCount: 0, subscriptions: [], smartReminders: [], setupIsComplete: true, setupComplete: 0, setupSteps: [], themeMode: "dark", presetName: "FlowLedger", backupExported: false, deletedTransactions: [], membershipStatusLabel: "Free", newFeedbackCount: 0 });
  const js = transpileModule(body, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText;
  const statuses = new Function(...Object.keys(bindings), `${js}; return hubStatuses;`)(...Object.values(bindings));
  assert.equal(statuses.goals.label, "1 goal"); assert.equal(statuses.buckets.label, "2 buckets");
  assert.equal(statuses.appearance.label, "FlowLedger");
});


test("closing the standalone bucket editor keeps its copy and affordability mode during dismissal", () => {
  const harness = reviewHarness([]); let tree = harness.render();
  flatten(tree).find(node => node.props.accessibilityLabel === "Create spending bucket").props.onPress();
  tree = harness.render(); let modal = flatten(tree).find(node => node.type === "GoalModal");
  assert.equal(modal.props.visible, true); modal.props.onClose();
  tree = harness.render(); modal = flatten(tree).find(node => node.type === "GoalModal");
  assert.equal(modal.props.visible, false); assert.equal(modal.props.title, "Create spending bucket");
  assert.equal(modal.props.saveLabel, "Create bucket"); assert.equal(modal.props.hint, undefined);
  assert.equal(modal.props.skipAffordabilityCheck, false);
  const editing = reviewHarness([open]); tree = editing.render();
  flatten(tree).find(node => node.props.accessibilityLabel === "Edit Holiday bucket").props.onPress();
  modal = flatten(editing.render()).find(node => node.type === "GoalModal");
  assert.equal(modal.props.editGoal.id, "open"); assert.equal(modal.props.title, undefined);
  assert.equal(modal.props.skipAffordabilityCheck, false);
});

function assignedBucketReview(goal = open) {
  const h = reviewHarness([goal]);
  const pendingCharge = {
    id: "assignment", status: "ready_review", target_type: "bucket", target_id: goal.id,
    target_name: "Former name", pending_plaid_transaction_id: "hold", pending_amount: 42,
    pending_account_id: "11111111-1111-4111-8111-111111111111", occurrence_date: "2026-10-21", pending_transaction_date: "2026-10-21",
    posted_transaction_id: pending.id, posted_plaid_transaction_id: "posted", posted_amount: 50,
  };
  h.budget.transactions = [{ ...pending, plaid_transaction_id: "posted" }];
  h.budget.pendingPlanMatches = [pendingCharge];
  const calls: unknown[] = [];
  h.budget.reconcileTransaction = async (input: unknown) => calls.push(input);
  return { ...h, pendingCharge, calls };
}

test("assigned charge requires explicit confirmation and uses its posted amount without closing the bucket", async () => {
  const h = assignedBucketReview();
  const tree = h.render("review");
  assert.match(text(tree), /Assigned while pending.*Holiday.*Pending\s+\$42.00.*Posted\s+\$50.00.*\$100.00 available after this charge/);
  assert.doesNotMatch(text(tree), /Former name|Flo suggests/);
  assert.equal(h.calls.length, 0);
  flatten(tree).find(node => node.props.accessibilityLabel === "Approve match for Holiday").props.onPress();
  await Promise.resolve();
  assert.deepEqual(h.calls, [{
    transactionId: pending.id, resolution: "goal", targetId: open.id, occurrenceDate: open.target_date,
    plannedAmount: 150, settlement: "partial", extraCategory: undefined,
  }]);
  assert.equal(h.added(), 0);
});

test("assignment respects the account filter and never exposes a closed or overcommitted bucket as confirmable", () => {
  const otherRef = "bank:22222222-2222-4222-8222-222222222222";
  const h = assignedBucketReview({ ...open, funding_account_ref: otherRef } as typeof open);
  h.budget.forecastAccounts.push({ ...h.budget.forecastAccounts[0], ref: otherRef, aliases: [otherRef], name: "Other account" });
  let tree = h.render("review");
  const confirmable = (tree: unknown) => flatten(tree).some(node => node.props.accessibilityLabel === "Approve match for Holiday");
  assert.match(text(tree), /belongs to another account/);
  assert.equal(confirmable(tree), false);
  flatten(tree).find(node => node.props.accessibilityRole === "checkbox" && /Include plans/.test(text(node))).props.onPress();
  tree = h.render("review");
  assert.ok(confirmable(tree));
  h.budget.pendingBankTransactions = [{ plaid_transaction_id: "second", amount: -101, plaid_account_id: h.pendingCharge.pending_account_id }];
  h.budget.pendingPlanMatches.push({ ...h.pendingCharge, id: "two", pending_plaid_transaction_id: "second", status: "active" });
  tree = h.render("review");
  assert.match(text(tree), /Only \$49.00 is available/);
  assert.equal(confirmable(tree), false);
  const manager = h.render("buckets");
  for (const action of ["Close", "Delete"]) {
    assert.ok(flatten(manager).find(node => node.props.accessibilityLabel === action + " Holiday bucket").props.disabled);
  }
  h.budget.goals = [{ ...open, closed_at: "2026-10-23" }];
  tree = h.render("review");
  assert.match(text(tree), /bucket is unavailable/);
  assert.equal(confirmable(tree), false);
  assert.equal(h.calls.length, 0);
});

function postedBillReview(isDebt = false, amount = 50) {
  const h = assignedBucketReview();
  const selected = { id: "saved", name: "Saved payment", amount, category: "Other", frequency: "weekly", is_debt: isDebt };
  const similar = { ...selected, id: "similar", name: "Bank charge", amount: 50 };
  h.budget.bills = [selected, similar];
  h.budget.getMonthlyBills = (month: number, year: number) => year === 2026 && month === 9 ? h.budget.bills : [];
  h.budget.getBillOccurrencesInMonth = (bill: typeof selected) => bill.id === selected.id ? [2, 9, 16, 23, 30] : [23];
  h.budget.getBillOccurrenceAmount = (bill: typeof selected, date: string) => date === "2026-10-02" ? bill.amount : 50;
  Object.assign(h.pendingCharge, { target_type: "bill", target_id: selected.id, occurrence_date: "2026-10-02",
    planned_amount: amount, pending_amount: 50, pending_transaction_date: "2026-10-03" });
  return h;
}

test("review shows only the saved bill or debt installment for approval, even when another payment is closer", async () => {
  for (const debt of [false, true]) {
    const h = postedBillReview(debt);
    let tree = h.render("review");
    assert.match(text(tree), /Matched while pending.*Saved payment.*Oct 2, 2026.*Pending\s+\$50.00.*Posted\s+\$50.00/);
    assert.match(text(tree), debt ? /Debt payment/ : /Bill/);
    assert.doesNotMatch(text(tree), /Choose a match type|What did this payment cover|Flo suggests|Other options/);
    assert.equal(flatten(tree).some(node => node.type === "MatchTypeFilters"), false);
    flatten(tree).find(node => node.props.accessibilityLabel === "Change match").props.onPress();
    tree = h.render("review");
    assert.equal(flatten(tree).some(node => node.type === "MatchTypeFilters"), true);
    assert.doesNotMatch(text(tree), /Approve match/);
    assert.equal(h.calls.length, 0);
    flatten(tree).find(node => node.props.accessibilityLabel === "Back to pending match").props.onPress();
    tree = h.render("review");
    const approve = flatten(tree).find(node => node.props.accessibilityLabel === "Approve match for Saved payment");
    approve.props.onPress();
    approve.props.onPress();
    await Promise.resolve();
    assert.deepEqual(h.calls, [{ transactionId: pending.id, resolution: "bill", targetId: "saved", occurrenceDate: "2026-10-02",
      plannedAmount: 50, settlement: "exact", extraCategory: undefined }]);
  }
});

test("approved manual matches replace the original entry once on the posted date without a false remainder", async () => {
  for (const plannedAmount of [42, 50, 55]) {
    const h = assignedBucketReview();
    h.budget.transactions.push({ id: "original", note: "Grocery receipt", date: "2026-10-21", source: "manual",
      category: "Other", amount: -plannedAmount });
    Object.assign(h.pendingCharge, { target_type: "manual", target_id: "original", planned_amount: plannedAmount });
    const tree = h.render("review");
    assert.match(text(tree), /Manual transaction.*Pending\s+\$42.00.*Posted\s+\$50.00.*Replaces/);
    assert.equal(h.calls.length, 0);
    flatten(tree).find(node => node.props.accessibilityLabel === "Approve match for Grocery receipt").props.onPress();
    await Promise.resolve();
    assert.deepEqual(h.calls, [{ transactionId: pending.id, resolution: "manual", targetId: "original", occurrenceDate: pending.date,
      plannedAmount, settlement: plannedAmount === 50 ? "exact" : "full", extraCategory: undefined }]);
  }
});

test("Flo never credits the paid bill a second time and rechecks the scheduled debt before saving", async () => {
  const h = postedBillReview(false, 74.44);
  h.budget.settings.debtPayoffEnabled = true;
  let room = 12.44;
  let debt = "concert";
  const credits: number[] = [];
  const applied: string[] = [];
  h.budget.getRemainingDebtPlanForMonth = () => ({
    allocations: [{ targetBillId: "concert", targetBillName: "Concert", date: "2026-10-26", amount: 50, kind: "required" }],
  });
  h.budget.previewDebtSnowball = (_m: number, _y: number, total: number, credit: number, paymentDate: string) => {
    credits.push(credit);
    const payment = Math.min(total, room + credit);
    return {
      selectedExtra: payment, paymentDate, months: [{ targetName: "Concert" }],
      allocations: [{ billId: debt, billName: "Concert", payment, paymentDate }],
    };
  };
  h.budget.applyDebtSnowballPayment = async (preview: any) => applied.push(preview.paymentDate);
  flatten(h.render("review")).find(node => node.props.accessibilityLabel === "Approve match for Saved payment").props.onPress();
  flatten(h.render("review")).find(node => node.type === "Pressable" && text(node).trim() === "Yes, this was the full amount").props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  const prompt = () => flatten(h.render("review")).find(node => node.type === "BillSurplusModal" && node.props.visible).props;
  assert.equal(prompt().offer, null);
  room = 24.44;
  const ready = prompt();
  assert.equal(ready.offer.targetDebt, "Concert");
  debt = "other";
  ready.onSnowball();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, []);
  debt = "concert";
  prompt().onSnowball();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, ["2026-10-26"]);
  assert.ok(credits.length >= 4 && credits.every(credit => credit === 0));
});

test("approving a changed amount still asks how to settle the bill and discards a stale payment choice", async () => {
  const h = postedBillReview(true, 65);
  const tree = h.render("review");
  const approve = flatten(tree).find(node => node.props.accessibilityLabel === "Approve match for Saved payment");
  approve.props.onPress();
  const choice = h.render("review");
  assert.match(text(choice), /Was \$50.00 the full payment for Saved payment/);
  const partial = flatten(choice).find(node => node.type === "Pressable" && text(node).trim() === "No, keep the rest open");
  assert.equal(h.calls.length, 0);
  h.budget.transactions = [{ ...h.budget.transactions[0], amount: -49 }];
  const updated = h.render("review");
  assert.doesNotMatch(text(updated), /Was \$50.00 the full payment|Approve match/);
  partial.props.onPress();
  approve.props.onPress();
  await Promise.resolve();
  assert.equal(h.calls.length, 0);
  h.pendingCharge.posted_amount = 49;
  const refreshed = h.render("review");
  flatten(refreshed).find(node => node.props.accessibilityLabel === "Approve match for Saved payment").props.onPress();
  flatten(h.render("review")).find(node => node.type === "Pressable" && text(node).trim() === "No, keep the rest open").props.onPress();
  await Promise.resolve();
  assert.deepEqual(h.calls, [{ transactionId: pending.id, resolution: "bill", targetId: "saved", occurrenceDate: "2026-10-02",
    plannedAmount: 65, settlement: "partial", extraCategory: undefined }]);
});

test("missing or moved targets, other users and duplicates do not get an approval shortcut", () => {
  const h = postedBillReview();
  const original = h.render("review");
  const captured = flatten(original).find(node => node.props.accessibilityLabel === "Approve match for Saved payment");
  const cannotApprove = () => {
    assert.doesNotMatch(text(h.render("review")), /Approve match/);
    captured.props.onPress();
    assert.equal(h.calls.length, 0);
  };
  h.budget.canEditHousehold = false;
  cannotApprove();
  h.budget.canEditHousehold = true;
  h.budget.pendingPlanMatches.push({ ...h.pendingCharge, id: "duplicate" });
  cannotApprove();
  h.budget.pendingPlanMatches.pop();
  h.budget.getBillOccurrencesInMonth = () => [23];
  cannotApprove();
  h.budget.bills = [];
  cannotApprove();
});

test("a prior-month manual approval requires the exact payer and cannot fall back to a cross-account suggestion", async () => {
  const h = assignedBucketReview();
  const bank = h.pendingCharge.pending_account_id;
  h.budget.transactions.push({ id: "prev", note: "September receipt", date: "2026-09-30", source: "manual",
    category: "Other", amount: -50 });
  Object.assign(h.pendingCharge, { target_type: "manual", target_id: "prev", occurrence_date: "2026-09-30",
    pending_transaction_date: "2026-09-30", planned_amount: 50, pending_account_id: "wrong-bank" });
  let tree = h.render("review");
  assert.doesNotMatch(text(tree), /September receipt|Approve match/);
  flatten(tree).find(node => node.type === "MatchTypeFilters").props.onChange("manual");
  tree = h.render("review");
  assert.doesNotMatch(text(tree), /September receipt|Approve match/);
  h.pendingCharge.pending_account_id = bank;
  tree = h.render("review");
  flatten(tree).find(node => node.props.accessibilityLabel === "Approve match for September receipt").props.onPress();
  await Promise.resolve();
  assert.deepEqual(h.calls, [{ transactionId: pending.id, resolution: "manual", targetId: "prev", occurrenceDate: pending.date,
    plannedAmount: 50, settlement: "exact", extraCategory: undefined }]);
});

test("a legacy payment on the selected date reduces or retires that installment without shifting approval to next week", () => {
  const h = postedBillReview(false, 90);
  h.budget.getOverride = (id: string) => id === "saved" ? { paid_amount: 90, paid_date: "2026-10-02" } : undefined;
  const paid = h.render("review");
  assert.doesNotMatch(text(paid), /Approve match/);
  assert.match(text(paid), /This match is unavailable/);
  h.budget.getOverride = (id: string) => id === "saved" ? { paid_amount: 40, paid_date: "2026-10-02" } : undefined;
  const partial = h.render("review");
  flatten(partial).find(node => node.props.accessibilityLabel === "Approve match for Saved payment").props.onPress();
  assert.deepEqual(h.calls, [{ transactionId: pending.id, resolution: "bill", targetId: "saved", occurrenceDate: "2026-10-02",
    plannedAmount: 50, settlement: "exact", extraCategory: undefined }]);
});

test("a manual amount edited after the pending choice must be reviewed again", () => {
  const h = assignedBucketReview();
  h.budget.transactions.push({ id: "original", note: "Grocery receipt", date: "2026-10-21", source: "manual",
    category: "Other", amount: -45 });
  Object.assign(h.pendingCharge, { target_type: "manual", target_id: "original", planned_amount: 42 });
  const tree = h.render("review");
  assert.doesNotMatch(text(tree), /Approve match/);
  assert.match(text(tree), /This match is unavailable|Change match/);
  assert.equal(h.calls.length, 0);
});
