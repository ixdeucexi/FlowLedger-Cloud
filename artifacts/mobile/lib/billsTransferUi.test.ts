import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import React from "react";
import ts from "typescript";
import { buildForecastAccountCatalog, resolveForecastAccountReference } from "./accountForecasts";
import { validPlannedTransferDate, plannedTransferOccurrenceDates, plannedTransferHasOutstandingReview } from "./plannedAccountTransfers";
import { billEditablePatch, changedBillEditableFields } from "./billEditPersistence";
import { parseMoneyInput, parseDecimalInput } from "./moneyFormInput";
import { addDateOnlyDays, dateOnlyToLocalDate, MONTH_NAMES } from "./dateLabels";

type Node = { type: any; props: any; children: Array<Node | string> };
const sourceBill = { id: "bill-1", household_id: "home", budget_id: "budget", name: "Kids Transfer", amount: 50,
  is_debt: false, is_recurring: true, frequency: "monthly", due_day: 4, start_date: "2026-07-04", end_date: undefined,
  funding_account_ref: "manual:checking", balance: 0, interest_rate: 0, category: "Other", priority: 99, day_of_week: 0, next_payment_date: undefined, smart_priority: "must", include_in_snowball: false, debt_payment_pauses: [], created_at: "2026-07-01" };
function harness(props: any = {}, pending?: () => Promise<unknown>, component = "PlannedTransferModal") {
  let slots: any[] = [], index = 0;
  const effects: Array<() => void> = [];
  const state = { user: { id: "actor" }, closed: 0, saved: 0, back: 0, backHandler: (() => {}) as () => void, errors: [] as string[], calls: [] as any[],
    budget: { activeHousehold: { householdId: "home", budgetId: "budget" }, canEditHousehold: true,
      bills: [sourceBill], categories: ["Other"], settings: { debtPayoffEnabled: false }, plannedAccountTransfers: [] as any[], plannedTransferOccurrences: [] as any[],
      accountForecastReady: true, plannedTransfersReady: true, plannedTransfersError: null as string | null, demoMode: false, retryBudgetLoad: () => state.calls.push({ type: "retry", args: [] }), householdTimeZone: "America/Chicago",
      forecastAccounts: buildForecastAccountCatalog({ accounts: [
        { id: "checking", name: "Bills", account_type: "checking", current_balance: 1000, is_active: true },
        { id: "savings", name: "Spending", account_type: "savings", current_balance: 200, is_active: true },
      ] as any[], bankAccounts: [] }),
    },
    props: { visible: true, onClose: () => state.closed++, onSaved: () => state.saved++, onBackToBill: () => state.back++, onSave: (...args: any[]) => state.calls.push({ type: "bill", args }), ...props },
  };
  const changed = (a?: any[], b?: any[]) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const useState = (initial: any) => { const i = index++; if (!(i in slots)) slots[i] = { value: typeof initial === "function" ? initial() : initial };
    return [slots[i].value, (next: any) => { slots[i].value = typeof next === "function" ? next(slots[i].value) : next; }]; };
  const useRef = (initial: any) => { const i = index++; return slots[i] ?? (slots[i] = { current: initial }); };
  const useEffect = (fn: () => void, deps: any[]) => { const i = index++; if (!(i in slots) || changed(slots[i].deps, deps)) { slots[i] = { deps }; effects.push(fn); } };
  const primitive = (type: string) => ({ children, ...p }: any) => React.createElement(type, p, children);
  const mutation = async (type: string, ...args: any[]) => { state.calls.push({ type, args }); if (pending) return pending(); return {}; };
  const deps: Record<string, unknown> = {
    react: { ...React, useState, useRef, useEffect, useMemo: (fn: () => unknown) => fn() },
    "react-native": { KeyboardAvoidingView: "KeyboardAvoidingView", Modal: ({ visible, children, ...p }: any) => visible ? React.createElement("Modal", p, children) : null,
      Keyboard: { dismiss: () => {} }, Switch: "Switch",
      Platform: { OS: "web" }, ScrollView: "ScrollView", StyleSheet: { create: (x: any) => x, absoluteFillObject: {} } },
    "@expo/vector-icons/Feather": primitive("Icon"), "expo-crypto": { randomUUID: () => "stable-new-id" },
    "@/components/privacy/PrivacyPrimitives": { PrivacyView: "View", PrivacyPressable: "Pressable", PrivacyText: "Text", PrivacyTextInput: "Input" },
    "@/components/AccountForecastPicker": { AccountForecastPicker: primitive("AccountPicker"), accountForecastLabel: (a: any) => a.name },
    "@/components/DatePickerField": { DatePickerField: primitive("DatePicker") },
    "@/context/AuthContext": { useAuth: () => ({ user: state.user }) },
    "@/context/BudgetContext": { useBudget: () => ({ ...state.budget, savePlannedAccountTransfer: (...args: any[]) => mutation("save", ...args),
      convertBillToPlannedTransfer: (...args: any[]) => mutation("convert", ...args) }) },
    "@/hooks/useBackDismiss": { useBackDismiss: (_visible: boolean, handler: () => void) => { state.backHandler = handler; } }, "@/hooks/useColors": { useColors: () => ({ primary: "#a855f7", foreground: "#fff", mutedForeground: "#aaa", card: "#101528", border: "#334155", background: "#030712", success: "#22c55e", warning: "#ffb400", destructive: "#f43f5e" }) },
    "@/lib/accountForecasts": { resolveForecastAccountReference }, "@/lib/financialProjection": { safeLocalDateInTimeZone: () => "2026-11-12" },
    "@/lib/moneyFormInput": { parseMoneyInput, parseDecimalInput }, "@/lib/dateLabels": { addDateOnlyDays, dateOnlyToLocalDate, MONTH_NAMES },
    "@/hooks/usePrivacyAlerts": { usePrivacyAlerts: () => ({ formError: (title: string) => state.errors.push(title), alert: (title: string) => state.errors.push(title) }) },
    "@/lib/haptics": { impactAsync: () => {}, ImpactFeedbackStyle: { Medium: "medium", Light: "light" } },
    "@/constants/colors": { radius: 12 }, "@/components/ConfirmActionModal": { ConfirmActionOverlay: primitive("ConfirmActionOverlay") },
    "@/components/PlannedTransferModal": { PlannedTransferModal: primitive("TransferEditor") },
    "@/components/PlannedTransferOccurrenceModal": { PlannedTransferOccurrenceModal: primitive("TransferDateEditor") },
    "@/components/BillLogoPicker": { BillLogoButton: primitive("BillLogoButton"), BillLogoPicker: primitive("BillLogoPicker") },
    "@/components/BillFrequencyPicker": { BillFrequencyPicker: primitive("FrequencyPicker") },
    "@/components/BillPaymentHistoryPanel": { BillPaymentHistoryPanel: primitive("BillHistory") },
    "@/components/DebtPaymentPauseModal": { DebtPaymentPauseModal: primitive("PauseEditor") },
    "@/hooks/useDesktopExperience": { useDesktopExperience: () => false }, "@/hooks/useLocalDay": { useLocalDay: () => "2026-11-12" },
    "@/lib/dailyCheckingClose": { localDateInTimeZone: () => "2026-11-12" },
    "@/lib/debtPaymentPause": { activeDebtPaymentPause: () => undefined }, "@/lib/desktopModal": {},
    "@/lib/billImportance": { BILL_IMPORTANCE_OPTIONS: [], normalizeBillImportance: (v: unknown) => v ?? "must" },
    "@/lib/billEditPersistence": { billEditablePatch, changedBillEditableFields }, "@/lib/plannedAccountTransfers": { validPlannedTransferDate, plannedTransferOccurrenceDates, plannedTransferHasOutstandingReview },
  };
  const code = ts.transpileModule(readFileSync(`components/${component}.tsx`, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  const mod = { exports: {} as any };
  new Function("require", "module", "exports", code)((name: string) => { if (!(name in deps)) throw Error(`Unexpected dependency ${name}`); return deps[name]; }, mod, mod.exports);
  const expand = (v: any): Array<Node | string> => { if (v == null || v === false || v === true) return []; if (typeof v === "string" || typeof v === "number") return [String(v)];
    if (Array.isArray(v)) return v.flatMap(expand); if (v.type === React.Fragment) return expand(v.props.children); if (typeof v.type === "function") return expand(v.type(v.props));
    return [{ type: v.type, props: v.props, children: expand(v.props.children) }]; };
  let tree: Array<Node | string> = [];
  const render = () => { for (let count = 0; count < 3; count++) { index = 0; tree = expand(mod.exports[component](state.props)); if (!effects.length) break; while (effects.length) effects.shift()!(); } return tree; };
  const all = (nodes = tree): Node[] => nodes.flatMap(v => typeof v === "string" ? [] : [v, ...all(v.children)]);
  const find = (label: string) => { const node = all().find(n => n.props.accessibilityLabel === label || n.type === "DatePicker" && n.props.label === label || n.type === "AccountPicker" && n.props.label === label); assert.ok(node, label); return node; };
  render();
  return { state, render, find, all, text: () => JSON.stringify(tree) };
}
async function pressSave(h: ReturnType<typeof harness>, label = "Change to transfer") { h.find(label).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); h.render(); }
test("actual transfer editor keeps a new Bill draft, leaves destination explicit and returns without saving", () => {
  const h = harness({ initialValues: { name: "Kids", amount: "50.00", fromAccountRef: "manual:checking", frequency: "once" } });
  assert.equal(h.find("Transfer plan name").props.value, "Kids"); assert.equal(h.find("Transfer plan amount").props.value, "50.00");
  assert.equal(h.find("From account").props.value, "manual:checking"); assert.equal(h.find("To account").props.value, null);
  h.find("Back to bill").props.onPress(); assert.equal(h.state.back, 1); assert.equal(h.state.calls.length, 0);
});
test("actual conversion editor requires an explicit future date, account and confirmation before its one atomic mutation", async () => {
  const h = harness({ conversionBill: sourceBill });
  assert.equal(h.find("First transfer date").props.value, ""); assert.equal(h.find("First transfer date").props.minDate, "2026-11-13");
  assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Pause this transfer plan" || n.props.accessibilityLabel === "Transfer frequency"));
  h.find("To account").props.onChange("manual:savings"); h.find("First transfer date").props.onChange("2026-11-12"); h.render();
  await pressSave(h); assert.equal(h.state.calls.length, 0); assert.match(h.text(), /after today/);
  h.find("First transfer date").props.onChange("2026-11-20"); h.render(); await pressSave(h); assert.equal(h.state.calls.length, 0); assert.match(h.text(), /Confirm that future/);
  h.find("Confirm changing future bill payments to a transfer").props.onPress(); h.render(); await pressSave(h);
  assert.equal(h.state.calls.length, 1); assert.equal(h.state.calls[0].type, "convert"); assert.equal(h.state.calls[0].args[0], sourceBill);
  assert.deepEqual(h.state.calls[0].args[1], { name: "Kids Transfer", amount: 50, from_account_ref: "manual:checking", to_account_ref: "manual:savings",
    frequency: "monthly", start_date: "2026-11-20", end_date: null, status: "active" }); assert.equal(h.state.saved, 1);
});
test("conversion rejection keeps the draft visible and never falls back to ordinary plan or Bill writes", async () => {
  const h = harness({ conversionBill: sourceBill }, async () => { throw Error("Finish reviewing this bill before changing it to a transfer."); });
  h.find("To account").props.onChange("manual:savings"); h.find("First transfer date").props.onChange("2026-11-20"); h.find("Confirm changing future bill payments to a transfer").props.onPress(); h.render();
  await pressSave(h); assert.equal(h.state.saved, 0); assert.equal(h.state.closed, 0); assert.equal(h.state.calls[0].type, "convert"); assert.match(h.text(), /Finish reviewing/);
  assert.equal(h.find("First transfer date").props.value, "2026-11-20");
});
test("held old-household conversion cannot close or save a new household editor", async () => {
  let resolve!: (v: unknown) => void; const gate = new Promise(r => { resolve = r; });
  const h = harness({ conversionBill: sourceBill }, () => gate); h.find("To account").props.onChange("manual:savings");
  h.find("First transfer date").props.onChange("2026-11-20"); h.find("Confirm changing future bill payments to a transfer").props.onPress(); h.render();
  h.find("Change to transfer").props.onPress(); await new Promise(r => setTimeout(r, 0));
  h.state.budget.activeHousehold.householdId = "other"; h.render(); resolve({}); await new Promise(r => setTimeout(r, 0)); h.render();
  assert.equal(h.state.saved, 0); assert.equal(h.state.closed, 0); assert.equal(h.find("Transfer plan name").props.value, "");
  assert.equal(h.find("Change to transfer").props.disabled, true); assert.match(h.text(), /household changed/);
});

test("new bill and debt forms stay in their chosen type and existing bills can still be corrected", () => {
  for (const forceDebt of [false, true]) {
    const h = harness({ forceDebt, lockNewType: true }, undefined, "AddBillModal");
    h.find(forceDebt ? "Debt name" : "Bill name");
    h.find(forceDebt ? "Required minimum payment" : "Payment amount");
    h.find(forceDebt ? "Add Debt" : "Add Bill");
    h.find("More bill settings").props.onPress(); h.render();
    assert.doesNotMatch(h.text(), /This is a Debt/);
  }
  const saved = harness({ editBill: sourceBill, forceDebt: false, lockNewType: true }, undefined, "AddBillModal");
  saved.find("More bill settings").props.onPress(); saved.render();
  assert.match(saved.text(), /This is a Debt/);
});

test("actual Bill chooser suspends one modal and returns to its untouched draft without a write", () => {
  const h = harness({}, undefined, "AddBillModal");
  h.find("Bill name").props.onChangeText("Trip money"); h.find("Payment amount").props.onChangeText("125.50"); h.render();
  h.find("Transfer").props.onPress(); h.render();
  assert.equal(h.all().filter(n => n.type === "Modal").length, 0);
  const editor = h.all().find(n => n.type === "TransferEditor")!; assert.equal(editor.props.visible, true);
  assert.equal(editor.props.initialValues.name, "Trip money"); assert.equal(editor.props.initialValues.amount, "125.50"); assert.equal(editor.props.conversionBill, null);
  editor.props.onClose(); h.render(); assert.equal(h.find("Bill name").props.value, "Trip money"); assert.equal(h.find("Payment amount").props.value, "125.50"); assert.equal(h.state.calls.length, 0);
});
test("actual saved Bill conversion captures its unchanged source and leaves unsupported schedules in Bill editor", () => {
  const h = harness({ editBill: sourceBill }, undefined, "AddBillModal"); h.find("Bill name").props.onChangeText("Updated transfer name"); h.render();
  h.find("More bill settings").props.onPress(); h.render();
  h.find("Change to transfer").props.onPress(); h.render(); const editor = h.all().find(n => n.type === "TransferEditor")!;
  assert.deepEqual(editor.props.conversionBill, JSON.parse(JSON.stringify(sourceBill))); assert.notEqual(editor.props.conversionBill, sourceBill); assert.equal(editor.props.initialValues.name, "Updated transfer name");
  editor.props.onBackToBill(); h.render(); h.find("Back to bill editor").props.onPress(); h.render(); assert.equal(h.find("Bill name").props.value, "Updated transfer name"); assert.equal(h.state.calls.length, 0);
  const unsupported = harness({ editBill: { ...sourceBill, frequency: "yearly" } }, undefined, "AddBillModal");
  unsupported.find("More bill settings").props.onPress(); unsupported.render();
  assert.ok(!unsupported.all().some(n => n.props.accessibilityLabel === "Change to transfer")); assert.match(unsupported.text(), /monthly and one-time bills/);
});
test("converted source Bill is history-only even if the linked transfer is soft-deleted", () => {
  const h = harness({ editBill: sourceBill, onResume: () => {}, onDelete: () => {} }, undefined, "AddBillModal");
  h.state.budget.plannedAccountTransfers = [{ id: "plan", source_bill_id: sourceBill.id, deleted_at: "2026-11-12" }]; h.render();
  assert.match(h.text(), /Changed to transfer/); assert.ok(h.all().some(n => n.type === "BillHistory"));
  assert.ok(!h.all().some(n => ["Bill name", "More bill actions", "Change to transfer"].includes(n.props.accessibilityLabel)));
  assert.doesNotMatch(h.text(), /Update Bill|Resume payments/); assert.equal(h.state.calls.length, 0);
});

test("future end dates allow Pause while this month's cutoff allows Resume and neither allows conversion", () => {
  for (const [end_date, action] of [["2026-12-01", "Pause"], ["2026-11-30", "Resume"], ["2026-10-31", "Resume"]]) {
    const h = harness({ editBill: { ...sourceBill, end_date }, onResume() {}, onStopFuture() {} }, undefined, "AddBillModal");
    h.find("More bill actions").props.onPress(); h.render();
    h.find(`${action} ${sourceBill.name}`);
    assert.ok(!h.all().some(n => n.props.accessibilityLabel === `${action === "Pause" ? "Resume" : "Pause"} ${sourceBill.name}`));
    h.find("More bill actions").props.onPress(); h.render();
    h.find("More bill settings").props.onPress(); h.render();
    assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Change to transfer"));
    assert.equal(h.state.calls.length, 0);
  }
});

test("choosing the end before a later start cannot save, but a same-day range can", async () => {
  const h = harness({ initialValues: { name: "Short schedule", amount: 50 } }, undefined, "AddBillModal");
  h.find("More bill settings").props.onPress(); h.render();
  h.find("End Date (optional)").props.onChange("2027-01-01"); h.render();
  h.find("Start Date (optional)").props.onChange("2027-01-02"); h.render();
  await pressSave(h, "Add Bill");
  assert.deepEqual(h.state.errors, ["Check bill dates"]);
  assert.equal(h.state.calls.length, 0);
  h.find("More bill settings").props.onPress(); h.render();
  h.find("Start Date (optional)").props.onChange("2027-01-01"); h.render();
  await pressSave(h, "Add Bill");
  assert.equal(h.state.calls.length, 1);
  assert.equal(h.state.calls[0].args[0].start_date, "2027-01-01");
  assert.equal(h.state.calls[0].args[0].end_date, "2027-01-01");
});

test("pausing a bill with a future cutoff explains that resuming will need a new end date", () => {
  const h = harness({ editBill: { ...sourceBill, end_date: "2027-03-01" }, onStopFuture() {} }, undefined, "AddBillModal");
  h.find("More bill actions").props.onPress(); h.render();
  h.find(`Pause ${sourceBill.name}`).props.onPress(); h.render();
  const request = h.all().find(n => n.type === "ConfirmActionOverlay")?.props.request;
  assert.match(request.message, /replaces the end date/);
  assert.match(request.message, /set that date again/);
  assert.equal(h.state.calls.length, 0);
});

test("editing a stopped future bill preserves its original cutoff but rejects a newly reversed date range", async () => {
  const editBill = { ...sourceBill, start_date: "2027-01-02", end_date: "2026-11-30" };
  const h = harness({ editBill }, undefined, "AddBillModal");
  h.find("Bill name").props.onChangeText("Renamed"); h.render();
  await pressSave(h, "Update Bill");
  assert.equal(h.state.calls.length, 1);
  assert.deepEqual(h.state.calls[0].args[1], ["name"]);
  const edited = harness({ editBill }, undefined, "AddBillModal");
  edited.find("More bill settings").props.onPress(); edited.render();
  edited.find("Start Date (optional)").props.onChange("2027-01-03"); edited.render();
  await pressSave(edited, "Update Bill");
  assert.deepEqual(edited.state.errors, ["Check bill dates"]);
  assert.equal(edited.state.calls.length, 0);
});

test("existing Bill editing waits for transfer status but new Bills remain available during a failed read", async () => {
  const h = harness({ editBill: sourceBill }, undefined, "AddBillModal"); h.state.budget.plannedTransfersReady = false; h.render();
  assert.match(h.text(), /Loading bill details/); assert.ok(h.all().some(n => n.type === "BillHistory"));
  assert.ok(!h.all().some(n => ["Bill name", "Update Bill", "More bill actions", "Change to transfer"].includes(n.props.accessibilityLabel)));
  h.state.budget.plannedTransfersError = "unavailable"; h.render(); assert.match(h.text(), /Couldn’t load bill details/);
  h.find("Retry loading bill details").props.onPress(); assert.equal(h.state.calls[0].type, "retry");
  const fresh = harness({}, undefined, "AddBillModal"); fresh.state.budget.plannedTransfersReady = false; fresh.render();
  fresh.find("Bill name").props.onChangeText("Electric"); fresh.find("Payment amount").props.onChangeText("75"); fresh.render(); fresh.find("Add Bill").props.onPress();
  await new Promise(r => setTimeout(r, 0)); fresh.render(); assert.equal(fresh.state.calls.length, 1); assert.equal(fresh.state.calls[0].type, "bill");
});

test("Bill-status read guards leave demo Bills and debt editing available", () => {
  const demo = harness({ editBill: sourceBill }, undefined, "AddBillModal"); demo.state.budget.plannedTransfersReady = false; demo.state.budget.demoMode = true; demo.render();
  assert.equal(demo.find("Bill name").props.value, "Kids Transfer"); assert.ok(demo.find("Update Bill"));
  const debt = harness({ editBill: { ...sourceBill, is_debt: true, balance: 300, interest_rate: 0 }, forceDebt: true }, undefined, "AddBillModal");
  debt.state.budget.plannedTransfersReady = false; debt.render(); assert.ok(debt.find("Debt name")); assert.ok(debt.find("Update Debt"));
});

const convertedPlan = { id: "converted-plan", household_id: "home", budget_id: "budget", name: "Kids Transfer", amount: 50,
  from_account_ref: "manual:checking", to_account_ref: "manual:savings", frequency: "monthly", start_date: "2026-12-04", end_date: null,
  status: "active", deleted_at: null, revision: 1, source_bill_id: sourceBill.id };
test("converted plan editor opens its original Bill history and returns to its unchanged transfer draft", () => {
  const h = harness({ transfer: convertedPlan }); h.find("Transfer plan name").props.onChangeText("Children spending"); h.render();
  h.find("Earlier bill payments").props.onPress(); h.render(); const panel = h.all().find(n => n.type === "BillHistory")!;
  assert.equal(panel.props.billId, sourceBill.id); assert.equal(panel.props.billName, sourceBill.name);
  assert.equal(h.all().filter(n => n.type === "Modal").length, 1);
  assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Save transfer plan" || n.props.accessibilityLabel === "Transfer plan name"));
  h.find("Back to transfer").props.onPress(); h.render(); assert.equal(h.find("Transfer plan name").props.value, "Children spending"); assert.equal(h.state.calls.length, 0);
});
test("old household or actor cannot mount linked Bill history after a transfer editor scope change", () => {
  for (const changed of ["household", "actor"]) {
    const h = harness({ transfer: convertedPlan }); h.find("Earlier bill payments").props.onPress(); h.render();
    assert.ok(h.all().some(n => n.type === "BillHistory"));
    if (changed === "household") h.state.budget.activeHousehold.householdId = "other";
    else h.state.user.id = "other-actor";
    h.render(); assert.ok(!h.all().some(n => n.type === "BillHistory"));
    assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Earlier bill payments")); assert.equal(h.state.calls.length, 0);
  }
});
test("retired linked transfer has a lightweight history entry and never shows editable or nominal plan money", () => {
  const retired = { ...convertedPlan, deleted_at: "2026-11-12" }; const h = harness({}, undefined, "PlannedTransferManager");
  h.state.budget.plannedAccountTransfers = [retired]; h.render(); h.find("Earlier bill payments for Kids Transfer").props.onPress(); h.render();
  const editor = h.all().find(n => n.type === "TransferEditor")!; assert.equal(editor.props.visible, true); assert.equal(editor.props.initialHistory, true); assert.equal(editor.props.historyOnly, true);
  assert.equal(editor.props.transfer, retired); assert.ok(!h.text().includes("$50.00")); assert.doesNotMatch(h.text(), /Resume plan|Confirm delete transfer plan/);
  const modal = harness({ transfer: retired, initialHistory: true, historyOnly: true }); assert.ok(modal.all().some(n => n.type === "BillHistory"));
  assert.ok(!modal.all().some(n => ["Back to transfer", "Save transfer plan", "Transfer plan name", "Pause this transfer plan"].includes(n.props.accessibilityLabel)));
  h.state.budget.activeHousehold.householdId = "other"; h.render(); assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Earlier bill payments for Kids Transfer")); assert.equal(h.state.calls.length, 0);
});

test("dedicated transfer page keeps create/read-only guards and performs no writes on open", () => {
  const h = harness({ presentation: "page", title: "Transfers" }, undefined, "PlannedTransferManager");
  assert.match(h.text(), /Plans only. Move the money in your bank app./);
  assert.ok(h.all().some(n => n.props.accessibilityRole === "header" && n.children.includes("Transfers")));
  h.find("Plan a transfer").props.onPress(); h.render();
  assert.equal(h.all().find(n => n.type === "TransferEditor")!.props.visible, true);
  assert.equal(h.state.calls.length, 0);
  h.state.budget.canEditHousehold = false; h.render();
  assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Plan a transfer"));
  assert.equal(h.state.calls.length, 0);
});

test("transfer page loading disables create and failed reads offer a scoped retry", () => {
  const h = harness({ presentation: "page" }, undefined, "PlannedTransferManager");
  h.state.budget.plannedTransfersReady = false; h.render();
  assert.equal(h.find("Plan a transfer").props.disabled, true);
  h.state.budget.plannedTransfersError = "Plans unavailable"; h.render();
  assert.ok(h.all().some(n => n.props.accessibilityRole === "alert" && n.children.includes("Plans unavailable")));
  h.find("Retry loading transfer plans").props.onPress();
  assert.deepEqual(h.state.calls, [{ type: "retry", args: [] }]);
  h.state.budget.plannedTransfersReady = true; h.state.budget.plannedTransfersError = null; h.render();
  assert.equal(h.find("Plan a transfer").props.disabled, false);
});


test("bill settings retain drafts through Back and save only a deliberate classification", async () => {
  const baseline = { ...sourceBill, is_subscription: null };
  const h = harness({ editBill: baseline }, undefined, "AddBillModal");
  assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Bill type"));
  h.find("Bill name").props.onChangeText("Custom studio"); h.render();
  h.find("More bill settings").props.onPress(); h.render();
  assert.equal(h.find("Automatic").props.accessibilityState.checked, true);
  h.find("Subscription").props.onPress(); h.render();
  h.state.backHandler(); h.render();
  assert.equal(h.find("Bill name").props.value, "Custom studio");
  assert.equal(h.find("Payment amount").props.value, "50");
  h.find("More bill settings").props.onPress(); h.render();
  assert.equal(h.find("Subscription").props.accessibilityState.checked, true);
  await pressSave(h, "Update Bill");
  assert.equal(h.state.calls.length, 1);
  const [saved, fields, expected] = h.state.calls[0].args;
  assert.equal(saved.is_subscription, true); assert.equal(expected.is_subscription, null);
  assert.deepEqual(fields, ["name", "is_subscription"]);
  assert.equal(saved.amount, baseline.amount); assert.equal(saved.due_day, baseline.due_day);
  assert.equal(saved.start_date, baseline.start_date); assert.equal(saved.frequency, baseline.frequency);
});

test("an unrelated rename preserves Automatic; reopening discards unsubmitted settings", async () => {
  const baseline = { ...sourceBill, is_subscription: undefined };
  const h = harness({ editBill: baseline }, undefined, "AddBillModal");
  h.find("More bill settings").props.onPress(); h.render();
  h.find("Regular bill").props.onPress(); h.render();
  h.find("Close bill editor").props.onPress();
  h.state.props.visible = false; h.render(); h.state.props.visible = true; h.render();
  assert.ok(!h.all().some(n => n.props.accessibilityLabel === "Bill type"));
  h.find("Bill name").props.onChangeText("Renamed only"); h.render();
  await pressSave(h, "Update Bill");
  assert.equal(h.state.calls[0].args[0].is_subscription, null);
  assert.deepEqual(h.state.calls[0].args[1], ["name"]);
});

test("new bills default Regular and subscription-origin drafts stay explicitly marked", () => {
  for (const [initialValues, label] of [[undefined, "Regular bill"], [{ name: "Annual studio", amount: 120, frequency: "yearly", isSubscription: true }, "Subscription"]] as const) {
    const h = harness({ initialValues }, undefined, "AddBillModal");
    h.find("More bill settings").props.onPress(); h.render();
    assert.equal(h.find(label).props.accessibilityState.checked, true);
  }
});

test("settings save reveals invalid essentials and cannot persist across scope or viewer changes", async () => {
  const h = harness({ editBill: { ...sourceBill, is_subscription: true } }, undefined, "AddBillModal");
  h.find("Payment amount").props.onChangeText("bad"); h.render();
  h.find("More bill settings").props.onPress(); h.render();
  await pressSave(h, "Update Bill");
  assert.ok(h.state.errors.includes("Check bill amounts")); assert.equal(h.state.calls.length, 0);
  assert.ok(h.find("Payment amount"));
  h.find("Payment amount").props.onChangeText("50"); h.render();
  h.find("More bill settings").props.onPress(); h.render();
  h.state.budget.canEditHousehold = false; h.render();
  assert.equal(h.find("Regular bill").props.disabled, true);
  assert.equal(h.find("Update Bill").props.disabled, true);
  await pressSave(h, "Update Bill"); assert.equal(h.state.calls.length, 0);
  h.state.budget.canEditHousehold = true;
  h.state.budget.activeHousehold = { householdId: "other", budgetId: "other-budget" }; h.render();
  await pressSave(h, "Update Bill"); assert.equal(h.state.calls.length, 0);
  assert.ok(h.state.errors.includes("Reopen this editor"));
});


test("classification-only edits preserve legacy priority and nullable schedule fields", async () => {
  const baseline = { ...sourceBill, priority: 3, end_date: null, next_payment_date: null, is_subscription: null };
  const h = harness({ editBill: baseline }, undefined, "AddBillModal");
  h.find("More bill settings").props.onPress(); h.render();
  h.find("Regular bill").props.onPress(); h.render();
  await pressSave(h, "Update Bill");
  const [saved, fields, expected] = h.state.calls[0].args;
  assert.equal(saved.priority, 3);
  assert.deepEqual(fields, ["is_subscription"]);
  assert.deepEqual(expected, { is_subscription: null });
});

test("logo selection stays in the editor draft until saved and updates only this bill’s logo", async () => {
  const editBill = { ...sourceBill, frequency: "yearly", include_in_snowball: true, merchant_logo_ref: null };
  const h = harness({ editBill }, undefined, "AddBillModal");
  const button = () => h.all().find(n => n.type === "BillLogoButton")!;
  const picker = () => h.all().find(n => n.type === "BillLogoPicker")!;
  assert.equal(button().props.value, null);
  button().props.onPress(); h.render();
  assert.ok(picker());
  h.state.backHandler(); h.render();
  assert.equal(button().props.value, null);
  assert.equal(h.state.closed, 0);
  button().props.onPress(); h.render();
  picker().props.onChange("builtin:chatgpt"); h.render();
  assert.equal(button().props.value, "builtin:chatgpt");
  assert.equal(h.state.calls.length, 0);
  await pressSave(h, "Update Bill");
  const [saved, fields, expected] = h.state.calls[0].args;
  assert.deepEqual(fields, ["merchant_logo_ref"]);
  assert.deepEqual(expected, { merchant_logo_ref: null });
  assert.equal(saved.merchant_logo_ref, "builtin:chatgpt");
  assert.equal(saved.amount, editBill.amount);
  assert.equal(saved.due_day, editBill.due_day);
  assert.equal(saved.name, editBill.name);
  h.state.props.editBill = saved; h.render();
  assert.equal(button().props.value, "builtin:chatgpt");
  button().props.onPress(); h.render();
  picker().props.onChange(null); h.render();
  await pressSave(h, "Update Bill");
  const [cleared, clearFields, oldValue] = h.state.calls[1].args;
  assert.deepEqual(clearFields, ["merchant_logo_ref"]);
  assert.deepEqual(oldValue, { merchant_logo_ref: "builtin:chatgpt" });
  assert.equal(cleared.merchant_logo_ref, null);
});

test("new bills can save a shared logo reference and viewers cannot open the picker", async () => {
  const ref = "shared:bc92e838-4faa-462e-9048-1b761c359125";
  const h = harness({ initialValues: { name: "Home", amount: 45 } }, undefined, "AddBillModal");
  h.all().find(n => n.type === "BillLogoButton")!.props.onPress(); h.render();
  h.all().find(n => n.type === "BillLogoPicker")!.props.onChange(ref); h.render();
  await pressSave(h, "Add Bill");
  assert.equal(h.state.calls[0].args[0].merchant_logo_ref, ref);
  h.state.budget.canEditHousehold = false; h.render();
  assert.equal(h.all().find(n => n.type === "BillLogoButton")!.props.disabled, true);
});
