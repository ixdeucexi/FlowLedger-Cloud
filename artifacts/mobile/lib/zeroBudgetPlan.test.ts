import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import { parseCategoryBudgetChanges } from "./categoryBudgetRules";
import {
  buildCategoryPlan,
  buildZeroBudgetSummary,
  type CategoryPlanRow,
  type ZeroBudgetSummary,
} from "./categoryPlanning";
import { revealedPrivacyModule } from "./privacyTestHarness";

// Keep the test suite rooted in lib while exercising the production presentation and editor.
function load<T>(file: string, dependencies: Record<string, unknown> = {}): T {
  const output = ts.transpileModule(readFileSync(`components/zeroBudget/${file}`, "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  new Function("exports", "require", output)(exports, (name: string) => {
    const value = dependencies[name] ?? revealedPrivacyModule(name);
    if (!value) throw new Error(`Unexpected dependency: ${name}`);
    return value;
  });
  return exports as T;
}

const presentation = load<{
  allocationProgress(summary: ZeroBudgetSummary): { fraction: number; percent: number | null };
  visibleBudgetRows(
    rows: CategoryPlanRow[],
    filter: "all" | CategoryPlanRow["status"],
    query: string,
  ): CategoryPlanRow[];
}>("presentation.ts");

function row(category: string, budgeted: number, spent = 0) {
  return buildCategoryPlan([category], [], [{ category, amount: -spent }], [{ category, amount: budgeted }])[0];
}

test("only exact allocation of positive income reaches 100%, even within one cent of the target", () => {
  const progress = (assigned: number, income = 100) =>
    presentation.allocationProgress(buildZeroBudgetSummary(income, [row("Housing", assigned)]));
  assert.deepEqual(progress(0, 0), { fraction: 0, percent: null });
  assert.deepEqual(progress(10, 0), { fraction: 0, percent: null });
  assert.deepEqual(progress(0), { fraction: 0, percent: 0 });
  assert.deepEqual(progress(73), { fraction: 0.73, percent: 73 });
  assert.equal(progress(99.99).percent, 99);
  assert.ok(progress(99.99).fraction < 1);
  assert.deepEqual(progress(100), { fraction: 1, percent: 100 });
  assert.deepEqual(progress(100.01), { fraction: 1, percent: 101 });
  assert.deepEqual(progress(130), { fraction: 1, percent: 130 });
});

test("category search combines with urgency filters without mutating the plan or its totals", () => {
  const plan = [
    row("Other", 0),
    row("Food", 100, 85),
    row("Home", 200),
    row("Car", 25, 34),
    row("Coffee", 10, 14.19),
    row("Childcare", 250, 230),
    row("Insurance", 200),
  ];
  const original = structuredClone(plan);
  const names = (filter: "all" | CategoryPlanRow["status"], query = "") =>
    presentation.visibleBudgetRows(plan, filter, query).map((item) => item.category);
  assert.deepEqual(names("all"), ["Car", "Coffee", "Childcare", "Food", "Home", "Insurance", "Other"]);
  assert.deepEqual(names("over"), ["Car", "Coffee"]);
  assert.deepEqual(names("watch"), ["Childcare", "Food"]);
  assert.deepEqual(names("available"), ["Home", "Insurance", "Other"]);
  assert.deepEqual(names("all", "  CaR "), ["Car", "Childcare"]);
  assert.deepEqual(names("watch", "caR"), ["Childcare"]);
  assert.deepEqual(names("over", "insurance"), []);
  assert.deepEqual(plan, original);
});

function nodes(child: React.ReactNode): React.ReactElement<any>[] {
  return React.Children.toArray(child).flatMap((item) =>
    React.isValidElement<any>(item) ? [item, ...nodes((item.props as React.PropsWithChildren).children)] : [],
  );
}

function editor(category = "Food", initialValue = "45.15") {
  const actions: string[] = [];
  const state: unknown[] = [];
  let hook = 0;
  let hidden = false;
  const { BudgetEditor } = load<{ BudgetEditor: (props: object) => React.ReactElement<any> }>("BudgetEditor.tsx", {
    react: {
      ...React,
      useState(initial: unknown) {
        const index = hook++;
        if (!(index in state)) state[index] = initial;
        return [
          state[index],
          (value: unknown) => {
            state[index] = value;
          },
        ];
      },
    },
    "react-native": { Keyboard: { dismiss() {} }, StyleSheet: { create: (styles: unknown) => styles } },
    "@expo/vector-icons/Feather": "Icon",
    "@/hooks/useColors": { useColors: () => ({}) },
    "@/context/MoneyPrivacyContext": { useMoneyPrivacy: () => ({ hidden }) },
    "@/lib/categoryBudgetRules": { parseCategoryBudgetChanges },
    "./BudgetSheet": { BudgetSheet: "Sheet" },
    "./presentation": presentation,
  });
  function render() {
    hook = 0;
    return BudgetEditor({
      row: row(category, initialValue ? Number(initialValue) : 10, 58.05),
      initialValue,
      billTotal: 10,
      unassigned: 35,
      monthLabel: "January 2027",
      onApply: (value: string) => actions.push(`apply:${value}`),
      onMove: () => actions.push("move"),
      onClose: () => actions.push("cancel"),
    });
  }
  const find = (label: string) => nodes(render()).find((node) => node.props.accessibilityLabel === label)?.props;
  const copy = () =>
    nodes(render())
      .filter((node) => node.type === "Text")
      .flatMap((node) => node.props.children)
      .join("");
  return {
    actions,
    find,
    copy,
    hide: () => {
      hidden = true;
    },
    cancel: () => render().props.onClose(),
    type: (value: string) => find(`Budget for ${category}`).onChangeText(value),
    press: (label: string) => find(label).onPress(),
  };
}

test("quick amounts preview available dollars to the cent and stay local until applied", () => {
  const ui = editor();
  assert.ok(ui.find("Apply amount").disabled);
  ui.press("Cover spending in Food");
  assert.equal(ui.find("Budget for Food").value, "58.05");
  assert.match(ui.copy(), /Left to budget\$22\.10/);
  assert.equal(ui.find("Move budget to Food"), undefined);
  ui.type("80.16");
  assert.match(ui.copy(), /Over income by\$0\.01/);
  ui.press("Add remaining to Food");
  assert.match(ui.copy(), /Left to budget\$0\.00/);
  assert.deepEqual(ui.actions, []);
  ui.press("Apply amount");
  assert.deepEqual(ui.actions, ["apply:80.15"]);
});

test("an explicit zero is distinct from reverting to planned bills, including custom category names", () => {
  const ui = editor();
  ui.press("Use planned bills for Food");
  assert.match(ui.copy(), /Left to budget\$70\.15/);
  ui.press("Apply amount");
  assert.deepEqual(ui.actions, ["apply:"]);
  const inherited = editor("__proto__", "");
  inherited.type("0");
  assert.match(inherited.copy(), /Left to budget\$45\.00/);
  inherited.press("Apply amount");
  assert.deepEqual(inherited.actions, ["apply:0.00"]);
});

test("invalid amounts never apply, and cancelling a valid edit leaves the plan untouched", () => {
  const ui = editor();
  for (const invalid of ["-1", "18.015", "1,00", "1000000000000", "1e4"]) {
    ui.type(invalid);
    assert.equal(ui.find("Apply amount").disabled, true);
    assert.equal(ui.find("Move budget to Food"), undefined);
    ui.press("Apply amount");
  }
  ui.type("1,200.50");
  assert.equal(ui.find("Apply amount").disabled, false);
  ui.cancel();
  assert.deepEqual(ui.actions, ["cancel"]);
});

test("Move requires an unchanged amount and privacy mode blocks staged edits", () => {
  const ui = editor();
  ui.press("Move budget to Food");
  assert.deepEqual(ui.actions, ["move"]);
  const privateEditor = editor();
  privateEditor.type("75");
  privateEditor.hide();
  assert.equal(privateEditor.find("Budget for Food").sensitive, true);
  assert.equal(privateEditor.find("Add remaining to Food"), undefined);
  assert.equal(privateEditor.find("Apply amount").disabled, true);
  privateEditor.press("Apply amount");
  assert.deepEqual(privateEditor.actions, []);
});

test("a failed refresh immediately hides unconfirmed amounts, even with a guide and draft already open", () => {
  const state: unknown[] = [];
  let hook = 0;
  const { ZeroBudgetPlan } = load<{ ZeroBudgetPlan: (props: object) => React.ReactElement }>(
    "ZeroBudgetPlan.tsx",
    {
      react: {
        ...React,
        useEffect: () => {},
        useRef: (current: unknown) => ({ current }),
        useState(initial: unknown) {
          const i = hook++;
          if (!(i in state)) state[i] = initial;
          return [
            state[i],
            (value: unknown) => {
              state[i] = value;
            },
          ];
        },
      },
      "react-native": {
        StyleSheet: { create: (styles: unknown) => styles },
        Platform: { OS: "web" },
        ScrollView: "Scroll",
        KeyboardAvoidingView: "Container",
        useWindowDimensions: () => ({ width: 320, height: 568 }),
      },
      "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      "@expo/vector-icons/Feather": "Icon",
      "@/hooks/useColors": { useColors: () => ({}) },
      "@/hooks/useDesktopExperience": { useDesktopExperience: () => false },
      "@/components/PlanViewSelector": { PlanViewSelector: "Selector" },
      "@/components/PremiumBackdrop": { PremiumBackdrop: "Backdrop" },
      "./BudgetCategories": { BudgetCategories: "Categories" },
      "./MonthlyOverview": { MonthlyOverview: "Overview" },
      "./BudgetSheet": { BudgetSheet: "Sheet" },
      "./BudgetEditor": { BudgetEditor: "Editor" },
      "./DraftBar": { DraftBar: "Draft" },
      "./presentation": presentation,
    },
  );
  const render = (ready: boolean) => {
    hook = 0;
    return nodes(
      ZeroBudgetPlan({
        ready,
        error: ready ? "" : "Could not confirm saved budgets.",
        canEdit: ready,
        summary: buildZeroBudgetSummary(2123, [row("Food", 300)]),
        dirty: new Set(["Food"]),
        monthLabel: "January 2027",
        embedded: true,
        rows: [],
        amounts: {},
        bank: null,
        move: null,
      }),
    );
  };
  const guide = (ready: boolean) =>
    render(ready).find((n) => n.props.accessibilityLabel === "How Zero Budget works")!.props;
  guide(true).onPress();
  const active = render(true);
  const failed = render(false);
  for (const panel of ["Overview", "Draft", "Categories", "Sheet"]) {
    assert.ok(
      active.some((n) => n.type === panel),
      panel,
    );
    assert.ok(!failed.some((n) => n.type === panel), panel);
  }
  assert.equal(guide(false).disabled, true);
  assert.ok(failed.some((n) => n.props.children === "Retry loading budgets"));
});
