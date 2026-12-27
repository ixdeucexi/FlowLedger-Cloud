import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DASHBOARD_DECISION_FORECAST_MONTHS,
  dashboardDecisionForecastMonthLimit,
  buildDashboardSavingsAccounts,
  dashboardPaymentsDue,
  buildDashboardFinancialModel,
  type DashboardAccount as Account,
  type DashboardBill as Bill,
  type DashboardConnectedBankAccount as ConnectedBankAccount,
  type DashboardDailyBalance as DailyBalance,
  type DashboardGoal as Goal,
  type DashboardIncome as IncomeItem,
  type DashboardPendingTransaction as PendingBankTransaction,
  type DashboardSettings as Settings,
  type DashboardTransaction as Transaction,
} from "./dashboardFinancialModel";
import {
  buildDashboardFinancialSnapshot,
  dashboardFinancialSnapshotKey,
  errorDashboardFinancialSnapshot,
  isDashboardFinancialSnapshotReadyForScope,
  pendingDashboardFinancialSnapshot,
  selectRecentDashboardActivity,
  sumPostedDashboardIncome,
  type DashboardFinancialSnapshotBuildInput,
  type DashboardFinancialSnapshotIdentity,
} from "./dashboardFinancialSnapshot";
import { countReviewQueue } from "./reviewCenter";
import { billSavingsReserves, savedForLaterPayments } from "./billSavingsReserves";
import { applyCategoryBudgetMove, buildZeroBudgetSummary } from "./categoryPlanning";
import type { ExtraPayment } from "./financialProjectionTypes";

const settings: Settings = {
  zeroBasedBudgetEnabled: true,
  debtPayoffEnabled: true,
  paymentMethod: "snowball",
  starting_balance: 0,
  safety_floor: 200,
  forecast_horizon_months: 2,
  onboarding_completed: true,
};

const bill: Bill = {
  id: "rent",
  name: "Rent",
  amount: 1_000,
  category: "Housing",
  priority: 1,
  is_debt: false,
  balance: 0,
  interest_rate: 0,
  due_day: 15,
  is_recurring: true,
  frequency: "monthly",
  created_at: "2026-01-01T00:00:00.000Z",
};

const closedDebt: Bill = {
  ...bill,
  id: "closed-debt",
  name: "Tia Kohls",
  amount: 29,
  category: "Debt",
  is_debt: true,
  balance: 0,
};

const activeGoal: Goal = {
  id: "emergency",
  name: "Emergency fund",
  target_amount: 2_000,
  target_date: "2026-12-31",
  current_amount: 500,
  created_at: "2026-01-01T00:00:00.000Z",
  goal_type: "savings",
};

const closedGoal: Goal = {
  ...activeGoal,
  id: "closed",
  name: "Closed goal",
  closed_at: "2026-06-30T00:00:00.000Z",
};

const income: IncomeItem = {
  id: "salary",
  name: "Salary",
  amount: 3_000,
  frequency: "monthly",
};

const transactions: Transaction[] = [
  {
    id: "food",
    date: "2026-07-03",
    amount: -125,
    category: "Food",
    note: "Groceries",
  },
];

const balances: DailyBalance[] = [
  {
    day: 10,
    income: 3_000,
    expense: 125,
    bills: 0,
    net: 2_875,
    balance: 2_243,
  },
  {
    day: 15,
    income: 0,
    expense: 0,
    bills: 1_000,
    net: -1_000,
    balance: 1_243,
  },
];

const snapshotIdentity: DashboardFinancialSnapshotIdentity = {
  userId: "user:one",
  householdId: "household|one",
  budgetId: "budget:one",
  dataRevision: "financial:42",
  planInputRevision: "2026-07-10:budgets-3",
};

function dashboardSnapshotBuildInput(): DashboardFinancialSnapshotBuildInput {
  const snapshotTransactions: Transaction[] = [
    {
      id: "review-me",
      date: "2026-07-10",
      amount: -25,
      category: "Other",
      note: "Needs review",
      source: "plaid",
      review_status: "needs_review",
      plaid_account_id: "connected-checking",
    },
    {
      id: "posted-income",
      date: "2026-07-10",
      amount: 750,
      category: "Income",
      note: "Deposit",
      source: "plaid",
      review_status: "categorized",
      plaid_account_id: "connected-checking",
    },
  ];
  const snapshotBalances: DailyBalance[] = [
    { day: 10, income: 0, expense: 25, bills: 0, net: -25, balance: 1_975 },
    { day: 15, income: 3_000, expense: 0, bills: 1_000, net: 2_000, balance: 3_975 },
  ];
  return {
    now: new Date(2026, 6, 10, 12),
    selectedYear: 2026,
    settings,
    forecastConfidence: { level: "high", label: "High", reasons: [] },
    accounts: [],
    connectedBankAccounts: [{
      id: "connected-checking",
      plaid_account_id: "connected-checking",
      name: "Checking",
      account_type: "depository",
      account_subtype: "checking",
      current_balance: 2_000,
      is_active: true,
    }],
    pendingBankTransactions: [],
    pendingPlanMatches: [],
    categories: ["Housing", "Other"],
    categoryBudgets: { Housing: 1_000 },
    goals: [activeGoal],
    incomes: [income],
    allBills: [bill],
    allTransactions: snapshotTransactions,
    getCashFlow: () => ({
      monthlyIncome: 3_000,
      totalBillsDue: 1_000,
      totalPaid: 0,
      netTransactions: 725,
      goalAllocations: 0,
      remaining: 2_725,
    }),
    getMonthlyBills: () => [bill],
    getMonthlyIncome: () => 3_000,
    getTransactionsForMonth: () => snapshotTransactions,
    getDailyBalances: () => snapshotBalances,
    getBillMonthlyTotal: () => 1_000,
    getPaidAmount: () => 0,
    getBillOccurrencesInMonth: () => [15],
    getDebtMonthSettlements: () => new Map(),
    getRemainingDebtPlanForMonth: () => null,
  };
}

test("builds the one financial model consumed by desktop and mobile dashboards", () => {
  const accounts: Account[] = [{
    id: "manual-checking",
    name: "Manual checking",
    account_type: "checking",
    current_balance: 999,
    balance_as_of: "2026-07-10",
    is_active: true,
    created_at: "2026-01-01T00:00:00.000Z",
  }];
  const connectedBankAccounts: ConnectedBankAccount[] = [
    {
      id: "connected-checking",
      persistent_account_id: "bank-checking-1",
      name: "Primary checking",
      account_type: "depository",
      account_subtype: "checking",
      current_balance: 2_243,
      available_balance: 2_100,
      is_active: true,
      updated_at: "2026-07-10T12:00:00.000Z",
    },
    {
      id: "older-connected-checking",
      persistent_account_id: "bank-checking-1",
      name: "Primary checking",
      account_type: "depository",
      account_subtype: "checking",
      current_balance: 1_800,
      available_balance: 1_700,
      is_active: true,
      updated_at: "2026-07-09T12:00:00.000Z",
    },
    {
      id: "connected-savings",
      name: "Savings",
      account_type: "depository",
      account_subtype: "savings",
      current_balance: 900,
      is_active: true,
    },
  ];
  const pendingBankTransactions: PendingBankTransaction[] = [{
    plaid_transaction_id: "pending-1",
    transaction_date: "2026-07-10",
    amount: -143,
    name: "Pending charge",
    category: "Shopping",
    plaid_account_id: "connected-checking",
  }];

  const modelInput: Parameters<typeof buildDashboardFinancialModel>[0] = {
    now: new Date(2026, 6, 10, 12),
    selectedYear: 2026,
    settings,
    forecastConfidence: { level: "high", label: "High", reasons: [] },
    accounts,
    connectedBankAccounts,
    pendingBankTransactions,
    pendingPlanMatches: [],
    categories: ["Housing", "Food"],
    categoryBudgets: { Food: 500 },
    goals: [closedGoal, activeGoal],
    incomes: [income],
    cashFlow: {
      monthlyIncome: 3_000,
      totalBillsDue: 1_000,
      totalPaid: 0,
      netTransactions: -125,
      goalAllocations: 0,
      remaining: 1_875,
    },
    currentMonthBalances: balances,
    getMonthlyBills: (month) => month === 6 ? [bill, closedDebt] : [],
    getMonthlyIncome: (month) => month === 6 ? 3_000 : 0,
    getTransactionsForMonth: (month) => month === 6 ? transactions : [],
    getDailyBalances: (month) => month === 6 ? balances : [],
    getBillMonthlyTotal: () => 1_000,
    getPaidAmount: () => 0,
    getBillOccurrencesInMonth: () => [15],
  };
  const model = buildDashboardFinancialModel(modelInput);

  assert.equal(model.checkingAccountBalance, 2_243);
  assert.equal(model.bankCurrentCheckingBalance, 2_243);
  assert.equal(model.connectedCheckingAccounts.length, 1);
  assert.equal(model.savingsAccountBalance, 900);
  assert.deepEqual(model.savingsAccounts, [{
    id: "connected-savings",
    name: "Savings",
    balance: 900,
    providerName: "Savings",
    source: "connected",
  }]);
  assert.equal(model.pendingCheckingSummary?.availableBalance, 2_100);
  assert.equal(model.monthlyIncome, 3_000);
  assert.equal(model.unpaidTotal, 1_000);
  assert.equal(model.unpaidCount, 1);
  assert.deepEqual(model.monthlyBills.map((item) => item.id), ["rent"]);
  assert.deepEqual(model.currentGoals.map((goal) => goal.id), ["emergency"]);
  assert.deepEqual(model.goalTotals, { current: 500, target: 2_000 });
  assert.equal(model.goalPercent, 25);
  const withSpendingBucket = buildDashboardFinancialModel({
    ...modelInput,
    goals: [...modelInput.goals, {
      ...modelInput.goals[0],
      id: "spending-bucket",
      name: "Weekend spending",
      goal_type: "planned_expense",
      current_amount: 50,
      target_amount: 200,
    }],
  });
  assert.deepEqual(withSpendingBucket.goalTotals, { current: 500, target: 2_000 });
  assert.equal(withSpendingBucket.goalPercent, 25);
  assert.equal(model.categoryPlan.find((row) => row.category === "Food")?.budgeted, 500);
  assert.equal(model.categoryPlan.find((row) => row.category === "Food")?.spent, 125);
  assert.ok(Number.isFinite(model.algorithmSuite.flowScore.score));

  const unavailableBankModel = buildDashboardFinancialModel({
    ...modelInput,
    connectedBankAccounts: [{
      ...connectedBankAccounts[0],
      current_balance: 0,
      current_balance_available: false,
      available_balance: undefined,
    }],
    pendingBankTransactions: [],
  });
  assert.equal(unavailableBankModel.pendingCheckingSummary, null);
  assert.equal(unavailableBankModel.checkingAccountBalance, 999);
  assert.equal(unavailableBankModel.bankCurrentCheckingBalance, 999);

  const unavailableWithoutManualModel = buildDashboardFinancialModel({
    ...modelInput,
    accounts: [],
    connectedBankAccounts: [{
      ...connectedBankAccounts[0],
      current_balance: 0,
      current_balance_available: false,
      available_balance: undefined,
    }],
    pendingBankTransactions: [],
  });
  assert.equal(unavailableWithoutManualModel.pendingCheckingSummary, null);
  assert.equal(unavailableWithoutManualModel.checkingAccountBalance, null);
  assert.equal(unavailableWithoutManualModel.bankCurrentCheckingBalance, null);
});

test("bounds Dashboard render-time forecast work independently of the full Forecast horizon", () => {
  let dailyBalanceCalls = 0;
  const dailyBalancesForMonth = (month: number, year: number): DailyBalance[] => Array.from(
    { length: new Date(year, month + 1, 0).getDate() },
    (_, index) => ({
      day: index + 1,
      income: 0,
      expense: 0,
      bills: 0,
      net: 0,
      balance: 2_000,
    }),
  );
  const januaryBalances = dailyBalancesForMonth(0, 2026);

  const modelInput: Parameters<typeof buildDashboardFinancialModel>[0] = {
    now: new Date(2026, 0, 31, 12),
    selectedYear: 2026,
    settings: { ...settings, forecast_horizon_months: 24 },
    forecastConfidence: { level: "high", label: "High", reasons: [] },
    accounts: [],
    connectedBankAccounts: [],
    pendingBankTransactions: [],
    pendingPlanMatches: [],
    categories: [],
    categoryBudgets: {},
    goals: [],
    incomes: [income],
    cashFlow: {
      monthlyIncome: 3_000,
      totalBillsDue: 0,
      totalPaid: 0,
      netTransactions: 0,
      goalAllocations: 0,
      remaining: 3_000,
    },
    currentMonthBalances: januaryBalances,
    getMonthlyBills: () => [],
    getMonthlyIncome: () => 3_000,
    getTransactionsForMonth: () => [],
    getDailyBalances: (month, year) => {
      dailyBalanceCalls += 1;
      return dailyBalancesForMonth(month, year);
    },
    getBillMonthlyTotal: () => 0,
    getPaidAmount: () => 0,
    getBillOccurrencesInMonth: () => [],
  };
  const model = buildDashboardFinancialModel(modelInput);

  assert.equal(DASHBOARD_DECISION_FORECAST_MONTHS, 3);
  assert.equal(dashboardDecisionForecastMonthLimit(24), 3);
  assert.equal(dailyBalanceCalls, 2);
  assert.ok(model.decisionForecastDays.length >= 30);
  assert.ok(Number.isFinite(model.algorithmSuite.flowScore.score));

  dailyBalanceCalls = 0;
  buildDashboardFinancialModel({
    ...modelInput,
    settings: { ...settings, forecast_horizon_months: 1 },
  });
  assert.equal(dashboardDecisionForecastMonthLimit(1), 2);
  assert.equal(dailyBalanceCalls, 1);
});

test("builds an exact-scope provider Dashboard snapshot", () => {
  let cashFlowCalls = 0;
  let dailyBalanceCalls = 0;
  const input = dashboardSnapshotBuildInput();
  const ready = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...input,
    getCashFlow: (month, year) => {
      cashFlowCalls += 1;
      return input.getCashFlow(month, year);
    },
    getDailyBalances: (month, year) => {
      dailyBalanceCalls += 1;
      return input.getDailyBalances(month, year);
    },
  });

  assert.equal(cashFlowCalls, 1);
  assert.equal(dailyBalanceCalls, 1);
  assert.equal(ready.key, dashboardFinancialSnapshotKey(snapshotIdentity));
  assert.equal(ready.value.reviewCenterCount, 1);
  assert.equal(ready.value.postedIncome, 750);
  assert.deepEqual(ready.value.categoryBudgets, { Housing: 1_000 });
  assert.ok(ready.value.model.activePendingMatchIds instanceof Set);
  assert.ok(ready.value.todayDecisions.length > 0);
  assert.ok(ready.value.desktopTodayDecisions.length > 0);
  assert.equal(ready.value.upcoming[0]?.id, bill.id);
  assert.equal(ready.value.recentActivity.length, 2);
  assert.equal(ready.value.recentActivity[0]?.id, "review-me");
  assert.equal(
    isDashboardFinancialSnapshotReadyForScope(
      ready,
      snapshotIdentity.userId,
      snapshotIdentity.householdId,
      snapshotIdentity.budgetId,
    ),
    true,
  );
  assert.equal(
    isDashboardFinancialSnapshotReadyForScope(
      ready,
      snapshotIdentity.userId,
      snapshotIdentity.householdId,
      "another-budget",
    ),
    false,
  );
});

test("Dashboard snapshot rolls December 31 into the next local year", () => {
  const base = dashboardSnapshotBuildInput();
  const requestedBillMonths: Array<[number, number]> = [];
  const december = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...base,
    now: new Date(2026, 11, 31, 12),
    selectedYear: 2026,
    goals: [],
    incomes: [],
    getMonthlyBills: (month, year) => {
      requestedBillMonths.push([month, year]);
      return [bill];
    },
    getTransactionsForMonth: () => [],
    getDailyBalances: () => [{
      day: 31,
      income: 0,
      expense: 0,
      bills: 0,
      net: 0,
      balance: 1_000,
    }],
    preparedCashFlow: base.getCashFlow(11, 2026),
    preparedCurrentMonthBalances: [{
      day: 31,
      income: 0,
      expense: 0,
      bills: 0,
      net: 0,
      balance: 1_000,
    }],
    reviewCenterCount: 0,
    postedIncome: 0,
  });

  assert.equal(december.value.model.todayIso, "2026-12-31");
  assert.ok(requestedBillMonths.some(([month, year]) => month === 0 && year === 2027));
  assert.equal(december.value.upcoming[0]?.month, 0);
  assert.equal(december.value.upcoming[0]?.year, 2027);

  const january = buildDashboardFinancialSnapshot(
    { ...snapshotIdentity, planInputRevision: "2027-01-01:budgets-3" },
    {
      ...base,
      now: new Date(2027, 0, 1, 12),
      selectedYear: 2027,
      goals: [],
      incomes: [],
      getTransactionsForMonth: () => [],
      preparedCashFlow: base.getCashFlow(0, 2027),
      preparedCurrentMonthBalances: [{
        day: 1,
        income: 0,
        expense: 0,
        bills: 0,
        net: 0,
        balance: 1_000,
      }],
      reviewCenterCount: 0,
      postedIncome: 0,
    },
  );
  assert.equal(january.value.model.todayIso, "2027-01-01");
  assert.equal(january.value.upcoming[0]?.year, 2027);
});

test("snapshot Upcoming preserves the canonical remaining debt occurrence", () => {
  const debt: Bill = {
    ...bill,
    id: "mortgage",
    name: "Mortgage",
    category: "Debt",
    is_debt: true,
    amount: 100,
    balance: 42_000,
  };
  const base = dashboardSnapshotBuildInput();
  const ready = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...base,
    settings: { ...base.settings, debtPayoffEnabled: false },
    allBills: [debt],
    getMonthlyBills: () => [debt],
    getBillMonthlyTotal: () => 100,
    getPaidAmount: () => 67.13,
    getDebtMonthSettlements: (month, year) => new Map([[debt.id, {
      configuredObligation: 100,
      paidAmount: 67.13,
      occurrences: [{
        occurrenceDate: `${year}-${String(month + 1).padStart(2, "0")}-15`,
        configuredObligation: 100,
        paidAmount: 67.13,
        remainingRequired: 32.87,
      }],
    }]]),
    getRemainingDebtPlanForMonth: () => null,
  });

  assert.equal(ready.value.upcoming[0]?.id, debt.id);
  assert.equal(ready.value.upcoming[0]?.amount, 32.87);
});

test("builds the prepared snapshot in bounded work without rescanning a production-shaped ledger", () => {
  const ambiguousLeft: DashboardFinancialSnapshotIdentity = {
    userId: "a:b",
    householdId: "c",
    budgetId: null,
    dataRevision: "d",
    planInputRevision: "e",
  };
  const ambiguousRight: DashboardFinancialSnapshotIdentity = {
    userId: "a",
    householdId: "b:c",
    budgetId: null,
    dataRevision: "d",
    planInputRevision: "e",
  };
  assert.notEqual(
    dashboardFinancialSnapshotKey(ambiguousLeft),
    dashboardFinancialSnapshotKey(ambiguousRight),
  );

  const productionLedger: Transaction[] = Array.from({ length: 20_000 }, (_, index) => ({
    id: `transaction-${index}`,
    date: `2026-${String((index % 12) + 1).padStart(2, "0")}-${String((index % 28) + 1).padStart(2, "0")}`,
    amount: index % 2 ? -19.95 : 2_500,
    category: index % 2 ? "Spending" : "Income",
    note: `Ledger item ${index}`,
    source: "plaid",
    review_status: index % 19 === 0 ? "needs_review" : "categorized",
    plaid_account_id: "connected-checking",
  }));
  let ledgerReads = 0;
  const trappedLedger: Transaction[] = new Proxy(productionLedger, {
    get(target, property, receiver) {
      ledgerReads += 1;
      return Reflect.get(target, property, receiver);
    },
  });
  const base = dashboardSnapshotBuildInput();
  const calls = {
    cashFlow: 0,
    dailyBalances: 0,
    debtSettlements: 0,
    debtPlan: 0,
    monthlyBills: 0,
  };
  const ready = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...base,
    allTransactions: trappedLedger,
    // These values are prepared in separate provider stages. The atomic final
    // snapshot stage must not walk the full ledger again.
    reviewCenterCount: 1_053,
    postedIncome: 25_000_000,
    preparedCashFlow: base.getCashFlow(6, 2026),
    preparedCurrentMonthBalances: base.getDailyBalances(6, 2026),
    getCashFlow: (month, year) => {
      calls.cashFlow += 1;
      return base.getCashFlow(month, year);
    },
    getDailyBalances: (month, year) => {
      calls.dailyBalances += 1;
      return base.getDailyBalances(month, year);
    },
    getDebtMonthSettlements: (month, year) => {
      calls.debtSettlements += 1;
      return base.getDebtMonthSettlements?.(month, year) ?? new Map();
    },
    getRemainingDebtPlanForMonth: (month, year) => {
      calls.debtPlan += 1;
      return base.getRemainingDebtPlanForMonth(month, year);
    },
    getMonthlyBills: (month, year) => {
      calls.monthlyBills += 1;
      return base.getMonthlyBills(month, year);
    },
  });
  assert.equal(ledgerReads, 0);
  assert.equal(ready.value.reviewCenterCount, 1_053);
  assert.equal(ready.value.postedIncome, 25_000_000);
  assert.deepEqual(calls, {
    cashFlow: 0,
    dailyBalances: 0,
    debtSettlements: 3,
    debtPlan: 2,
    monthlyBills: 3,
  });
  const pending = pendingDashboardFinancialSnapshot(snapshotIdentity);
  assert.equal(
    isDashboardFinancialSnapshotReadyForScope(
      pending,
      snapshotIdentity.userId,
      snapshotIdentity.householdId,
      snapshotIdentity.budgetId,
    ),
    false,
  );
  assert.equal(
    isDashboardFinancialSnapshotReadyForScope(
      errorDashboardFinancialSnapshot(snapshotIdentity, "retry"),
      snapshotIdentity.userId,
      snapshotIdentity.householdId,
      snapshotIdentity.budgetId,
    ),
    false,
  );
});

test("prepared final snapshot builds correctly with 20k current-month rows", () => {
  const denseCurrentMonth: Transaction[] = Array.from(
    { length: 20_000 },
    (_, index) => ({
      id: `dense-current-${index}`,
      date: `2026-07-${String((index % 28) + 1).padStart(2, "0")}`,
      amount: index % 5 === 0 ? 2_500 : -19.95,
      category: index % 5 === 0 ? "Income" : index % 2 ? "Food" : "Other",
      note: `Current month row ${index}`,
      source: "plaid",
      review_status: "needs_review",
      plaid_account_id: "connected-checking",
    }),
  );
  const base = dashboardSnapshotBuildInput();
  const preparedReviewCenterCount = countReviewQueue(
    denseCurrentMonth,
    "2026-07-10",
  );
  const preparedPostedIncome = sumPostedDashboardIncome(
    denseCurrentMonth,
    base.connectedBankAccounts,
  );
  const preparedRecentActivity = selectRecentDashboardActivity(denseCurrentMonth);
  const ready = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...base,
    allTransactions: denseCurrentMonth,
    getTransactionsForMonth: (month, year) => (
      month === 6 && year === 2026 ? denseCurrentMonth : []
    ),
    preparedCashFlow: base.getCashFlow(6, 2026),
    preparedCurrentMonthBalances: base.getDailyBalances(6, 2026),
    reviewCenterCount: preparedReviewCenterCount,
    postedIncome: preparedPostedIncome,
    recentActivity: preparedRecentActivity,
  });
  assert.equal(ready.value.model.monthTransactions.length, 20_000);
  assert.equal(ready.value.recentActivity.length, 4);
  assert.equal(ready.value.reviewCenterCount, 20_000);
  assert.equal(ready.value.postedIncome, 10_000_000);
});

test("recent Dashboard activity is newest-first, stable, and excludes deleted rows", () => {
  const rows: Transaction[] = [
    { id: "same-a", date: "2026-08-28", amount: -1, category: "Other", note: "A" },
    { id: "old", date: "2026-08-01", amount: -1, category: "Other", note: "Old" },
    { id: "deleted", date: "2026-08-31", amount: -1, category: "Other", note: "Deleted", deleted_at: "2026-08-31T12:00:00.000Z" },
    { id: "same-b", date: "2026-08-28", amount: -1, category: "Other", note: "B" },
    { id: "new", date: "2026-08-30", amount: -1, category: "Other", note: "New" },
    { id: "middle", date: "2026-08-15", amount: -1, category: "Other", note: "Middle" },
  ];

  assert.deepEqual(
    selectRecentDashboardActivity(rows).map(transaction => transaction.id),
    ["new", "same-a", "same-b", "middle"],
  );
});

test("mobile Dashboard render consumes only a ready snapshot and never runs financial projection", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const contentStart = mobileDashboard.indexOf("function MobileDashboardContent");
  const contentEnd = mobileDashboard.indexOf("function ZeroBudgetStat", contentStart);
  const content = mobileDashboard.slice(contentStart, contentEnd);
  const outlookStart = content.indexOf("// ── 12-month negative schedule");
  const outlookEnd = content.indexOf("// First month (across all 12)", outlookStart);
  const renderWithoutExplicitOutlook = `${content.slice(0, outlookStart)}${content.slice(outlookEnd)}`;
  const pendingStage = readFileSync(
    "components/DashboardSnapshotStage.tsx",
    "utf8",
  );

  for (const forbidden of [
    /getCashFlow\(/,
    /getDailyBalances\(/,
    /getDebtMonthSettlements\(/,
    /getRemainingDebtPlanForMonth\(/,
    /buildDashboardFinancialModel\(/,
    /buildAlgorithmSuite\(/,
    /buildReviewQueue\(/,
    /countReviewQueue\(/,
  ]) {
    assert.doesNotMatch(renderWithoutExplicitOutlook, forbidden);
  }
  assert.doesNotMatch(mobileDashboard, /import \{[^}]*buildDashboardFinancialModel/);
  assert.doesNotMatch(mobileDashboard, /subscribeCategoryBudgets/);
  assert.match(mobileDashboard, /dashboardFinancialSnapshot/);
  assert.match(mobileDashboard, /isDashboardFinancialSnapshotReadyForScope/);
  assert.match(mobileDashboard, /householdId,[\s\S]*budgetId,/);
  assert.match(mobileDashboard, /model: dashboardModel/);

  assert.match(pendingStage, /pointerEvents="box-none"/);
  assert.match(pendingStage, /Preparing today's plan/);
  assert.match(pendingStage, /\/\(tabs\)\/monthly/);
  assert.match(pendingStage, /\/\(tabs\)\/transactions/);
  assert.match(
    pendingStage,
    /style=\{styles\.status\}[\s\S]*?accessibilityLiveRegion="polite"|accessibilityLiveRegion="polite"[\s\S]*?style=\{styles\.status\}/,
  );
  assert.match(
    pendingStage,
    /<\/View>\s*\{failed && onRetry \? \(\s*<Pressable\s+accessibilityRole="button"/,
  );
  assert.doesNotMatch(pendingStage, /<Modal|AppLoadingIntro|position:\s*"absolute"/);
});

test("both Dashboard render paths are projection-free and keep pending navigation interactive", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const desktopDashboard = readFileSync(
    "components/desktop/DesktopDashboard.tsx",
    "utf8",
  );
  const stage = readFileSync("components/DashboardSnapshotStage.tsx", "utf8");

  for (const source of [mobileDashboard, desktopDashboard]) {
    for (const forbidden of [
      /getCashFlow\(/,
      /getDebtMonthSettlements\(/,
      /getRemainingDebtPlanForMonth\(/,
      /buildDashboardFinancialModel\(/,
      /buildAlgorithmSuite\(/,
      /buildReviewQueue\(/,
      /countReviewQueue\(/,
    ]) {
      assert.doesNotMatch(source, forbidden);
    }
    assert.match(source, /isDashboardFinancialSnapshotReadyForScope/);
    assert.match(source, /dashboardFinancialSnapshot/);
    assert.match(source, /useDashboardFinancialSnapshot/);
    assert.match(source, /budgetId/);
  }
  // Mobile's only daily projection is the explicitly opened outlook effect;
  // Desktop has no projection getter at all.
  assert.doesNotMatch(desktopDashboard, /getDailyBalances\(/);
  assert.match(stage, /pointerEvents="box-none"/);
  assert.match(stage, /router\.push\("\/\(tabs\)\/monthly"/);
  assert.match(stage, /router\.push\("\/\(tabs\)\/transactions"/);
  assert.doesNotMatch(stage, /<Modal|pointerEvents="none"/);
});

test("ready mobile and lazy desktop content acknowledge their exact snapshot mount", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const desktopDashboard = readFileSync(
    "components/desktop/DesktopDashboard.tsx",
    "utf8",
  );

  for (const source of [mobileDashboard, desktopDashboard]) {
    assert.match(source, /acknowledgeDashboardSnapshotContentMounted/);
    assert.match(source, /snapshotKey=\{dashboardFinancialSnapshot\.key\}/);
    assert.match(
      source,
      /useEffect\(\s*\(\) => acknowledgeMounted\(snapshotKey\),\s*\[acknowledgeMounted, snapshotKey\],\s*\)/,
    );
    assert.match(
      source,
      /snapshotKey=\{exactScopeError \? dashboardFinancialSnapshot\.key : undefined\}/,
    );
  }
  const stage = readFileSync("components/DashboardSnapshotStage.tsx", "utf8");
  assert.match(
    stage,
    /if \(!acknowledgeMounted \|\| !snapshotKey\) return undefined;[\s\S]*return acknowledgeMounted\(snapshotKey\)/,
  );
  const lazyImport = mobileDashboard.indexOf("const DesktopDashboard = React.lazy");
  const desktopFallback = mobileDashboard.indexOf("<React.Suspense", lazyImport);
  assert.ok(lazyImport >= 0 && desktopFallback > lazyImport);
  assert.match(desktopDashboard, /function DesktopDashboardContent/);
});

test("snapshot publication is isolated from non-Dashboard Budget consumers", () => {
  const budgetContext = readFileSync("context/BudgetContext.tsx", "utf8");
  const snapshotContext = readFileSync(
    "context/DashboardFinancialSnapshotContext.tsx",
    "utf8",
  );
  const controllerStart = budgetContext.indexOf(
    "function DashboardFinancialSnapshotController",
  );
  const providerValueStart = budgetContext.indexOf(
    "const budgetContextValue: BudgetContextType",
  );
  const providerReturn = budgetContext.slice(providerValueStart, controllerStart);
  const controller = budgetContext.slice(controllerStart);

  assert.ok(providerValueStart > 0 && controllerStart > providerValueStart);
  assert.doesNotMatch(providerReturn, /dashboardFinancialSnapshot\s*[,}]/);
  assert.doesNotMatch(providerReturn, /setComputedSnapshot|setLoadedCategoryBudgets/);
  assert.match(providerReturn, /<BudgetContext\.Provider value=\{budgetContextValue\}>/);
  assert.match(providerReturn, /<DashboardFinancialSnapshotController/);
  assert.match(controller, /useState<DashboardFinancialSnapshotState \| null>/);
  assert.match(controller, /<DashboardFinancialSnapshotContextProvider/);
  assert.match(snapshotContext, /export function useDashboardFinancialSnapshot/);
});

test("hidden Dashboard editors and sheets do not mount on the ready first frame", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const desktopDashboard = readFileSync(
    "components/desktop/DesktopDashboard.tsx",
    "utf8",
  );

  for (const conditional of [
    /\{customizerOpen \? <DashboardCustomizer/,
    /\{addBillVisible \? <AddBillModal/,
    /\{goalModalVisible \? <GoalModal/,
    /\{savingsAccountNameTarget \? <SavingsAccountNameModal/,
    /\{flowScoreVisible \? <Modal/,
    /\{forecastLowVisible \? <ForecastLowModal/,
    /\{actionModalVisible \? <Modal/,
    /\{categoryBudgetModalVisible \? <Modal/,
    /\{moveMoneyVisible \? <Modal/,
    /\{negCalendarVisible \? <Modal/,
  ]) {
    assert.match(mobileDashboard, conditional);
  }
  for (const conditional of [
    /\{customizerOpen \? <DashboardCustomizer/,
    /\{billEditor !== null \? <AddBillModal/,
    /\{incomeEditorOpen \? <IncomeModal/,
    /\{forecastLowOpen \? <ForecastLowModal/,
    /\{goalEditor !== undefined \? <GoalModal/,
  ]) {
    assert.match(desktopDashboard, conditional);
  }
});

test("defers the full outlook on every mobile-responsive width until explicit open", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const outlookEffect = mobileDashboard.slice(
    mobileDashboard.indexOf("// ── 12-month negative schedule"),
    mobileDashboard.indexOf("// First month (across all 12)"),
  );

  assert.match(outlookEffect, /if \(!isFocused \|\| !negCalendarVisible\) return;/);
  assert.doesNotMatch(outlookEffect, /isCommandWide/);
  assert.match(outlookEffect, /nextSchedule\.push\(next\)/);
  assert.match(outlookEffect, /i < settings\.forecast_horizon_months/);
  assert.match(outlookEffect, /setYearNegSchedule\(nextSchedule\)/);
  assert.doesNotMatch(outlookEffect, /setYearNegSchedule\(previous =>/);

  assert.match(mobileDashboard, /accessibilityRole="progressbar"/);
  assert.match(mobileDashboard, /accessibilityLabel="Building the breathing room outlook"/);
  assert.match(mobileDashboard, /Building outlook\.\.\./);
  assert.match(mobileDashboard, /accessibilityLabel="Open the breathing room outlook"/);
  assert.match(mobileDashboard, /tap to calculate/);
});

test("dashboard treats rollover as planned extra without raising the required or overdue amount", () => {
  const debt: Bill = {
    ...bill,
    id: "active-card",
    name: "Active Card",
    amount: 85,
    category: "Debt",
    is_debt: true,
    balance: 1_000,
    due_day: 15,
    snowball_minimum_boost: 29,
  };
  const model = buildDashboardFinancialModel({
    now: new Date(2026, 7, 16, 12),
    selectedYear: 2026,
    settings,
    forecastConfidence: { level: "high", label: "High", reasons: [] },
    accounts: [],
    connectedBankAccounts: [],
    pendingBankTransactions: [],
    pendingPlanMatches: [],
    categories: ["Debt"],
    categoryBudgets: {},
    goals: [],
    incomes: [],
    cashFlow: {
      monthlyIncome: 0,
      totalBillsDue: 114,
      totalPaid: 85,
      netTransactions: 0,
      goalAllocations: 0,
      remaining: -29,
    },
    currentMonthBalances: [{
      day: 16,
      income: 0,
      expense: 0,
      bills: 29,
      net: -29,
      balance: 500,
    }],
    getMonthlyBills: month => month === 7 ? [debt] : [],
    getMonthlyIncome: () => 0,
    getTransactionsForMonth: () => [],
    getDailyBalances: month => month === 7 ? [{
      day: 16,
      income: 0,
      expense: 0,
      bills: 29,
      net: -29,
      balance: 500,
    }] : [],
    getBillMonthlyTotal: () => 114,
    getPaidAmount: () => 85,
    getBillOccurrencesInMonth: () => [15],
  });

  assert.equal(model.algorithmSuite.flowScore.requiredAmountDue, 85);
  assert.equal(model.algorithmSuite.flowScore.requiredAmountCovered, 85);
  assert.equal(model.unpaidTotal, 29);
  assert.ok(model.algorithmSuite.flowScore.negativeFactors.every(factor => !/overdue bill/i.test(factor)));
});

test("lists each canonical savings account once and uses manual savings as a fallback", () => {
  const manualSavings: Account[] = [{
    id: "manual-savings",
    name: "Rainy day",
    account_type: "savings",
    current_balance: 250,
    balance_as_of: "2026-07-10",
    is_active: true,
    created_at: "2026-01-01T00:00:00.000Z",
  }];
  const connectedSavings: ConnectedBankAccount[] = [
    {
      id: "current-savings",
      persistent_account_id: "bank-savings-1",
      name: "Emergency savings",
      display_name: "House fund",
      mask: "4321",
      account_subtype: "savings",
      current_balance: 900,
      is_active: true,
      updated_at: "2026-07-10T12:00:00.000Z",
    },
    {
      id: "reconnected-savings",
      persistent_account_id: "bank-savings-1",
      name: "Emergency savings",
      mask: "4321",
      account_subtype: "savings",
      current_balance: 850,
      is_active: true,
      updated_at: "2026-07-09T12:00:00.000Z",
    },
  ];

  assert.deepEqual(buildDashboardSavingsAccounts(manualSavings, connectedSavings), [{
    id: "current-savings",
    name: "House fund",
    balance: 900,
    mask: "4321",
    providerName: "Emergency savings",
    source: "connected",
  }]);
  assert.deepEqual(buildDashboardSavingsAccounts(manualSavings, []), [{
    id: "manual-savings",
    name: "Rainy day",
    balance: 250,
    source: "manual",
  }]);
});

test("keeps both Dashboard presentations on the provider snapshot", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const desktopDashboard = readFileSync(
    "components/desktop/DesktopDashboard.tsx",
    "utf8",
  );

  for (const source of [mobileDashboard, desktopDashboard]) {
    assert.doesNotMatch(source, /import \{ buildAlgorithmSuite/);
    assert.doesNotMatch(source, /connectedCheckingBalance\(/);
  }
  assert.doesNotMatch(mobileDashboard, /buildDashboardFinancialModel\(/);
  assert.doesNotMatch(desktopDashboard, /buildDashboardFinancialModel\(/);
  assert.match(mobileDashboard, /dashboardFinancialSnapshot/);
  assert.match(desktopDashboard, /dashboardFinancialSnapshot/);
  assert.match(desktopDashboard, /desktopTodayDecisions: todayDecisions/);
  assert.match(desktopDashboard, /upcoming,/);
  assert.match(desktopDashboard, /recentActivity,/);
  assert.doesNotMatch(desktopDashboard, /monthTransactions[\s\S]{0,160}\.sort\(/);
});

test("desktop Upcoming uses canonical debt occurrences when the payoff planner is disabled", () => {
  const desktopDashboard = readFileSync(
    "components/desktop/DesktopDashboard.tsx",
    "utf8",
  );
  const snapshotBuilder = readFileSync(
    "lib/dashboardFinancialSnapshot.ts",
    "utf8",
  );

  assert.match(desktopDashboard, /dashboardSnapshot[\s\S]*upcoming,/);
  assert.doesNotMatch(desktopDashboard, /getDebtMonthSettlements\(/);
  assert.match(snapshotBuilder, /buildDashboardUpcomingBills/);
  assert.match(snapshotBuilder, /exactDebtOccurrence\?\.configuredObligation/);
  assert.match(snapshotBuilder, /exactDebtOccurrence\?\.remainingRequired/);
  assert.match(snapshotBuilder, /getDebtMonthSettlements\?\.\(month, year\)/);
});

test("both dashboards resume the same canonical setup walkthrough", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const desktopDashboard = readFileSync("components/desktop/DesktopDashboard.tsx", "utf8");

  for (const source of [mobileDashboard, desktopDashboard]) {
    assert.match(source, /useSetupReadiness\(\)/);
    assert.match(source, /Continue setup with Flo/);
    assert.match(source, /router\.push\("\/setup"|go\("\/setup"/);
  }
  assert.doesNotMatch(mobileDashboard, /onboarding_completed: true/);
});

test("the flipped savings card lists canonical accounts and exposes the naming editor", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");

  assert.match(mobileDashboard, /savingsAccounts\.map/);
  assert.match(mobileDashboard, /SavingsAccountNameModal/);
  assert.match(mobileDashboard, /updateConnectedBankAccountDisplayName/);
  assert.match(mobileDashboard, /canEditHousehold \?/);
});

test("the dashboard flip keeps Flow Score on the animated checking face", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const checkingFace = mobileDashboard.indexOf('pointerEvents={flipped ? "none" : "auto"}');
  const checkingCard = mobileDashboard.indexOf("styles.referenceCommandHero,", checkingFace);
  const scorePanel = mobileDashboard.indexOf("styles.referenceScorePanel", checkingFace);
  const savingsFace = mobileDashboard.indexOf('pointerEvents={flipped ? "auto" : "none"}', checkingFace);
  const savingsCard = mobileDashboard.indexOf("styles.referenceCommandHero,", savingsFace);

  assert.ok(checkingFace >= 0);
  assert.ok(checkingCard > checkingFace);
  assert.ok(scorePanel > checkingFace);
  assert.ok(scorePanel < savingsFace);
  assert.ok(savingsCard > savingsFace);
  // Checking owns the responsive shell height even while its backface is hidden.
  const accounts = mobileDashboard.indexOf("accounts: (<AccountBalancesCard", savingsFace);
  assert.ok(accounts > savingsFace);
  const checkingMarkup = mobileDashboard.slice(checkingFace, savingsFace);
  const savingsMarkup = mobileDashboard.slice(savingsFace, accounts);
  assert.match(checkingMarkup, /isCommandWide \? styles\.referenceHeroFrontWide : styles\.referenceHeroFaceCompact/);
  assert.doesNotMatch(checkingMarkup, /referenceSavingsFace|referenceCommandHeroInactiveFace|absoluteFillObject/);
  assert.match(checkingMarkup, /aria-hidden=\{flipped\}/);
  assert.match(savingsMarkup, /styles\.referenceSavingsFace/);
  assert.match(savingsMarkup, /<ScrollView\s+style=\{styles\.referenceSavingsScroll\}\s+contentContainerStyle=\{styles\.savingsContent\}\s+nestedScrollEnabled\s*>/);
  // A short list should fill the frame through Ask Flo, without forcing
  // expanded goals to fit a fixed-height content container.
  assert.match(mobileDashboard, /savingsContent: \{ flexGrow: 1, gap: 15 \}/);
  assert.match(mobileDashboard, /savingsPanel: \{ flexGrow: 1,/);
  assert.match(mobileDashboard, /floLink: \{ flexGrow: 1,/);
  assert.match(mobileDashboard, /referenceSavingsFace:\s*\{\s*\.\.\.StyleSheet\.absoluteFillObject, minHeight: 0/);
  assert.match(mobileDashboard, /referenceSavingsScroll:\s*\{ flex: 1, minHeight: 0 \}/);
  assert.match(mobileDashboard, /referenceCommandHeroFlipShell:\s*\{ width: "100%", position: "relative", marginBottom: 6 \}/);
  assert.doesNotMatch(mobileDashboard, /referenceCommandHeroInactiveFace/);
});

test("the dashboard and review center link to the existing spending bucket manager", () => {
  const mobileDashboard = readFileSync("app/(tabs)/index.tsx", "utf8");
  const more = readFileSync("app/(tabs)/more.tsx", "utf8");
  const reviewCenter = readFileSync("components/ReviewCenter.tsx", "utf8");

  assert.match(mobileDashboard, /label: "Spending Buckets"/);
  assert.match(mobileDashboard, /action === "buckets"\)\s+router.push\(SPENDING_BUCKETS_ROUTE\)/);
  assert.match(more, /activeSettingsSection === "buckets"[\s\S]*?viewMode="buckets"/);
  assert.match(more, /onManageBuckets=\{scrollToBucketManager\}/);
  assert.match(more, /scrollTo\(\{ y: 0, animated: true \}\)/);
  assert.match(reviewCenter, /accessibilityLabel="Manage spending buckets"/);
});

test("uses one Plaid connection action and keeps syncing separate", () => {
  const plaidConnections = readFileSync("components/PlaidLinkButton.web.tsx", "utf8");
  const plaidOAuthResume = readFileSync("components/PlaidOAuthResume.web.tsx", "utf8");
  const desktopDashboard = readFileSync("components/desktop/DesktopDashboard.tsx", "utf8");

  assert.match(plaidConnections, /Connect account/);
  assert.match(plaidConnections, /connect\("bank"\)/);
  assert.match(plaidConnections, /Sync accounts/);
  assert.doesNotMatch(plaidConnections, /Add credit card/);
  assert.doesNotMatch(plaidConnections, /Add bank account/);
  assert.match(plaidConnections, /Attach to an existing debt/);
  assert.match(plaidConnections, /Create new Debt &amp; Snowball account/);
  assert.match(plaidConnections, /api\/plaid\/attach-credit-card/);
  assert.match(plaidConnections, /value == null[^\n]+Balance unavailable/);
  assert.match(plaidConnections, /OPEN_OAUTH/);
  assert.match(plaidConnections, /markPlaidOAuthAwaitingReturn/);
  assert.match(plaidOAuthResume, /receivedRedirectUri/);
  assert.match(plaidOAuthResume, /readPendingPlaidOAuthSession/);
  assert.match(plaidOAuthResume, /addEventListener\("focus"/);
  assert.match(plaidOAuthResume, /exchange-public-token/);
  assert.match(desktopDashboard, /Connections/);
  assert.match(desktopDashboard, /section: "plaid"/);
});

test("desktop dashboard presents the debt payoff planner as a first-class card", () => {
  const desktopDashboard = readFileSync("components/desktop/DesktopDashboard.tsx", "utf8");

  assert.match(desktopDashboard, /Debt Payoff Planner/);
  assert.match(desktopDashboard, /accessibilityLabel="Open Debt Payoff Planner"/);
  assert.match(desktopDashboard, /onPress=\{\(\) => go\("\/snowball-plan"\)\}/);
  assert.match(desktopDashboard, /CURRENT TARGET/);
});

test("activity surfaces use Inflows and Outflows wording across layouts", () => {
  const activitySources = [
    readFileSync("components/ActivityScreen.tsx", "utf8"),
    readFileSync("components/ReportsInsightsView.tsx", "utf8"),
    readFileSync("components/ReviewCenter.tsx", "utf8"),
    readFileSync("components/desktop/DesktopWorkspacePage.tsx", "utf8"),
  ];

  for (const source of activitySources) {
    assert.doesNotMatch(source, /Money in|Money out/);
  }
  assert.match(activitySources[0], /label: "Inflows"/);
  assert.match(activitySources[0], /label: "Outflows"/);
});

import { createFinancialProjection } from "./financialProjection";
import type { FinancialProjectionSnapshot } from "./financialProjectionTypes";
import goldenProjection from "./financialProjection.golden.json";

test("Dashboard planned income stays canonical through unmatched, partial, matched and unmatched-again paychecks", () => {
  const snapshot = structuredClone(goldenProjection.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.bills = []; snapshot.goals = []; snapshot.decisions = [];
  snapshot.incomes = [{ id: "pay", name: "Pay", amount: 2425.36, frequency: "biweekly", start_date: "2026-09-02", next_payment_date: "2026-09-02" }];
  const paychecks = ["2026-09-02", "2026-09-16", "2026-09-30"].map((date, index) => ({
    id: `pay-${index}`, date, amount: 2425.36, category: "Income", note: "Pay", source: "statement", review_status: "matched" as const, review_resolution: "income" as const,
    review_allocations: [{ type: "income" as const, targetId: "pay", occurrenceDate: date, amount: 2425.36, settlement: "exact" as const }],
  }));
  const partial = { ...paychecks[0], amount: 100, review_allocations: [{ ...paychecks[0].review_allocations[0], amount: 100, settlement: "partial" as const }] };
  const underpaid = paychecks.map(paycheck => ({ ...paycheck, amount: 100, review_allocations: [{ ...paycheck.review_allocations[0], amount: 100, settlement: "partial" as const }] }));
  for (const [transactions, remaining] of [[[], 7276.08], [[partial], 4850.72], [paychecks, 0], [underpaid, 0], [[], 7276.08]] as const) {
    snapshot.transactions = [...transactions];
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-09-15T12:00:00Z"), timeZone: "UTC" });
    const base = dashboardSnapshotBuildInput();
    const cashFlow = projection.getCashFlow(8, 2026);
    const model = buildDashboardFinancialModel({ ...base, now: new Date(2026, 8, 15, 12), selectedYear: 2026, incomes: snapshot.incomes,
      cashFlow, currentMonthBalances: projection.getDailyBalances(8, 2026), getMonthlyIncome: projection.getMonthlyIncome });
    assert.equal(model.monthlyIncome, 7276.08);
    if (transactions === underpaid) assert.equal(cashFlow.netTransactions, 300, "zero income still expected does not mean the planned amount was received");
    assert.ok(Math.abs(cashFlow.monthlyIncome - remaining) < 0.00001, `remaining ${cashFlow.monthlyIncome}, expected ${remaining}`);
  }
});

test("canonical planned income respects effective amounts, active start, excluded payday and month boundaries", () => {
  const snapshot = structuredClone(goldenProjection.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.bills = []; snapshot.goals = []; snapshot.decisions = []; snapshot.transactions = [];
  snapshot.incomes = [{ id: "pay", name: "Pay", amount: 2000, frequency: "biweekly", start_date: "2026-09-16", next_payment_date: "2026-09-16",
    amount_history: [{ effective_from: "2026-09-01", amount: 2500 }, { effective_from: "2026-10-01", amount: 2600 }], excluded_dates: ["2026-09-30"] }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-09-15T12:00:00Z"), timeZone: "UTC" });
  for (const [month, expected] of [[7, 0], [8, 2500], [9, 5200]]) {
    const model = buildDashboardFinancialModel({ ...dashboardSnapshotBuildInput(), now: new Date(2026, month, 15, 12), selectedYear: 2026,
      incomes: snapshot.incomes, cashFlow: projection.getCashFlow(month, 2026), currentMonthBalances: projection.getDailyBalances(month, 2026), getMonthlyIncome: projection.getMonthlyIncome });
    assert.equal(model.monthlyIncome, expected);
  }
});

import { dashboardMonthlyPlan } from "./dashboardMonthlyPlan";
test("monthly plan card separates full plan from remaining arithmetic and handles no-more-expected versus zero income", () => {
  const source = readFileSync("app/(tabs)/index.tsx", "utf8");
  const evaluate = (planned: number, expected: number, bills: number) => {
    const value = dashboardMonthlyPlan({ plannedIncome: planned, incomeStillExpected: expected, billsDue: bills, bucketAllocations: 0 });
    return { dashboardNoMoreIncomeExpected: value.noMoreIncomeExpected, dashboardPlanRemaining: value.remaining, dashboardCommitmentPercent: value.commitmentPercent, dashboardProgress: value.progress };
  };
  for (const surface of [source, readFileSync("components/desktop/DesktopDashboard.tsx", "utf8")]) {
    assert.match(surface, /dashboardMonthlyPlan\(\{/);
  }
  assert.deepEqual(evaluate(7276.08, 0, 1000), { dashboardNoMoreIncomeExpected: true, dashboardPlanRemaining: -1000, dashboardCommitmentPercent: 0, dashboardProgress: 0 });
  assert.equal(evaluate(0, 0, 1000).dashboardNoMoreIncomeExpected, false);
  assert.equal(evaluate(7276.08, 5000, 1000).dashboardPlanRemaining, 4000);
  assert.equal(evaluate(7276.08, 5000, 1000).dashboardCommitmentPercent, 20);
  const card = source.slice(source.indexOf('accessibilityLabel={`Open monthly plan.'), source.indexOf("<StabilityPathCard"));
  assert.match(card, />Planned income<\/AppText>[\s\S]*?formatDashboardCurrency\(dashboardModel.monthlyIncome\)/);
  assert.match(card, />Income still expected<\/AppText>[\s\S]*?formatDashboardCurrency\(cashFlow.monthlyIncome\)/);
  assert.match(card, /Remaining bills, debt and buckets/);
  assert.match(card, /dashboardModel.monthlyIncome <= 0 \? "No income planned" : dashboardNoMoreIncomeExpected \? "No more income expected"/);
  assert.match(card, /\{cashFlow.monthlyIncome > 0 \? \(/);
  assert.match(card, /% of income still expected committed/);
  assert.doesNotMatch(card, /All planned income received/);
});

test("Bills left and debt payments use separate open calendar events once each", () => {
  const expense = { id: "a", sourceId: "a", sourceType: "bill", date: "2026-07-11", kind: "bill", name: "Same name", amount: -125.35, status: "planned" } as const;
  const days: DailyBalance[] = [{
    day: 11, income: 0, expense: 0, bills: 0, net: 0, balance: 3000,
    events: [
      expense, expense,
      { ...expense, id: "b", amount: -6.19 },
      { ...expense, id: "partial", debtTargetBillId: "car", amount: -32.87 },
      { ...expense, id: "pending", kind: "debt_payment", status: "pending", amount: -45.91 },
      { ...expense, id: "extra", kind: "debt_payment", status: "scheduled", amount: -10 },
      { ...expense, id: "settled", status: "finalized" },
      { ...expense, id: "paid", kind: "debt_payment", status: "applied" },
      { ...expense, id: "actual", status: "actual" },
      { ...expense, id: "goal", kind: "goal" },
    ],
  }];
  assert.deepEqual(dashboardPaymentsDue(days), { bills: 131.54, debt: 88.78 });
  assert.deepEqual(dashboardPaymentsDue([]), { bills: 0, debt: 0 });
});

test("five early bills cannot hide the next loan payment and vice versa", () => {
  const source = dashboardSnapshotBuildInput();
  const entries = Array.from({length: 12}, (_, index) => ({
    ...bill, id: "test-" + index, name: "Test " + index, due_day: 11 + index,
    is_debt: index >= 6, balance: index >= 6 ? 1000 : 0, amount: 50,
  }));
  const { value } = buildDashboardFinancialSnapshot(snapshotIdentity, {
    ...source, allBills: entries, getMonthlyBills: () => entries,
    getBillOccurrencesInMonth: item => [item.due_day],
    getPaidAmount: () => 0, getBillMonthlyTotal: () => 50, getRemainingDebtPlanForMonth: () => null,
  });
  assert.deepEqual(value.upcomingBills.map(row => row.day), [11, 12, 13, 14, 15]);
  assert.deepEqual(value.upcomingDebt.map(row => row.day), [17, 18, 19, 20, 21]);
  assert.ok(value.upcomingBills.every(row => !row.isDebt));
  assert.ok(value.upcomingDebt.every(row => row.isDebt));
  assert.deepEqual(value.upcoming, value.upcomingBills);
});

test("a paused lender minimum stays out of upcoming debt while a protected bank hold stays visible", () => {
  const paused = { ...bill, id: "loan", is_debt: true, balance: 2000,
    debt_payment_pauses: [{id:"pause",start_date:"2026-07-01",resume_date:"2026-09-01",redirect_payment:false}] };
  const base = dashboardSnapshotBuildInput();
  for (const state of [undefined, "pending", "posted"] as const) {
    const date = "2026-07-15";
    const hold = Boolean(state);
    const { value } = buildDashboardFinancialSnapshot(snapshotIdentity, {
      ...base, allBills: [paused], getMonthlyBills: () => [paused],
      getRemainingDebtPlanForMonth: () => null,
      getDebtSourceCommitment: (sourceBillId, day) => sourceBillId === paused.id && day === date && state
        ? { sourceBillId, date, amount: 40, state } : undefined,
      pendingBankTransactions: hold ? [{ plaid_transaction_id: "hold", transaction_date: date, amount: -40, name: "Loan", category: "Debt" }] : [],
      pendingPlanMatches: hold ? [{
        id:"pending", pending_plaid_transaction_id:"hold", target_type:"bill", target_id:"loan",
        target_name:"Loan", occurrence_date:date, planned_amount:1000, pending_amount:40,
        pending_transaction_date:date, status:"active", created_at:date, updated_at:date,
      }] : [],
    });
    assert.deepEqual(value.upcomingBills, []);
    assert.deepEqual(value.upcomingDebt.map(entry => [entry.amount, entry.pending]), state === "pending" ? [[40, true]] : []);
  }
});

function rolloverPayment(date = "2026-08-04"): ExtraPayment {
  return {
    id: "rollover", payment_date: date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) - 1, amount: 24.44,
    allocations: [{ billId: "debt", billName: "Card", payment: 24.44, balanceBefore: 100, balanceAfter: 75.56, paidOff: false }],
    sources: [{ type: "bill_surplus", amount: 24.44, autoRollover: true, pendingBalanceApply: true,
      reviewTransactionId: "insurance-payment", billId: "insurance", debtId: "debt" }],
  };
}

test("next month's automatic rollover reduces only safe spending until release or posting", () => {
  const input = dashboardSnapshotBuildInput();
  const cushion = () => buildDashboardFinancialSnapshot(snapshotIdentity, input).value.model.algorithmSuite.safeCushion;
  const baseline = cushion();
  const payment = rolloverPayment();
  input.extraPayments = [payment];
  assert.equal(cushion().amount, 1750.56);
  assert.match(cushion().topReason, /\$24\.44 in bill savings/);
  assert.equal(cushion().lowestBalance, 1975);
  input.extraPayments = [];
  assert.deepEqual(cushion(), baseline);
  input.extraPayments = [payment];
  input.allTransactions.push({
    id: "paid-early", amount: -24.44, date: "2026-07-10", category: "Debt", note: "Card",
    review_status: "matched", review_resolution: "snowball",
    review_allocations: [{ type: "extra_principal", targetId: "debt", occurrenceDate: payment.payment_date,
      amount: 24.44, settlement: "exact" }],
  });
  assert.deepEqual(cushion(), baseline);
});

test("the daily forecast already includes the rollover on the payment date and thereafter", () => {
  const input = dashboardSnapshotBuildInput();
  input.extraPayments = [rolloverPayment("2026-07-15")];
  input.getDailyBalances = () => [{ ...balances[0], balance: 1975 }, { ...balances[1], balance: 1200 }];
  const { safeCushion } = buildDashboardFinancialSnapshot(snapshotIdentity, input).value.model.algorithmSuite;
  assert.equal(safeCushion.amount, 1000);
  assert.equal(safeCushion.lowestBalance, 1200);
  assert.equal(safeCushion.lowestDay, 15);
});

test("only active auto savings are held once, capped by unpaid principal across year-end", () => {
  const payment = rolloverPayment("2027-01-01");
  payment.sources!.push({ type: "manual", pendingBalanceApply: true, amount: 10 },
    { ...payment.sources![0], autoRollover: false, reviewTransactionId: "manual" },
    { ...payment.sources![0], pendingBalanceApply: false, reviewTransactionId: "closed" });
  payment.allocations[0].payment = 83.32;
  payment.amount = 83.32;
  const held = billSavingsReserves([payment, payment]);
  assert.equal(savedForLaterPayments(held, "2026-12-31"), 24.44);
  assert.equal(savedForLaterPayments(held, "2027-01-01"), 0);
  assert.deepEqual(billSavingsReserves([payment], [{ id: "linked", amount: -83.32, date: "2026-12-31",
    category: "Debt", note: "Card", linked_plan_id: payment.id }]), []);
  const partial = billSavingsReserves([payment], [{ id: "partial", amount: -80, date: "2026-12-31",
    category: "Debt", note: "Card", linked_plan_id: payment.id, review_status: "matched", review_resolution: "snowball",
    review_allocations: [{ type: "extra_principal", targetId: "debt", amount: 80, settlement: "partial",
      occurrenceDate: payment.payment_date }] }]);
  assert.equal(savedForLaterPayments(partial, "2026-12-31"), 3.32);
});

test("Zero Budget protects bill savings without spending them or assigning them twice", () => {
  const input = dashboardSnapshotBuildInput();
  input.extraPayments = [rolloverPayment()];
  input.categories = ["Insurance", "Other"];
  input.categoryBudgets = {};
  input.getMonthlyBills = () => [{ ...bill, id: "insurance", category: "Insurance", amount: 300 }];
  input.getBillMonthlyTotal = () => 275.56;
  input.allTransactions.push({
    id: "insurance-payment", amount: -275.56, date: "2026-07-10", note: "GEICO", category: "Other",
    review_status: "matched", review_resolution: "bill", review_allocations: [{
      type: "bill", targetId: "insurance", category: "Insurance", amount: 275.56,
      plannedAmount: 300, occurrenceDate: "2026-07-12", settlement: "full",
    }],
  });
  const plan = () => buildDashboardFinancialSnapshot(snapshotIdentity, input).value.model.categoryPlan;
  const row = () => plan().find(r => r.category === "Insurance")!;
  assert.equal(row().budgeted, 300);
  assert.equal(row().snowballReserve, 24.44);
  assert.equal(row().spent, 275.56);
  assert.equal(row().remaining, 0);
  assert.equal(buildZeroBudgetSummary(300, plan()).leftToAssign, 0);
  input.getBillMonthlyTotal = () => 300;
  assert.equal(row().budgeted, 300);
  input.categoryBudgets = { Insurance: 310 };
  assert.equal(row().remaining, 10);
  assert.deepEqual(applyCategoryBudgetMove(input.categoryBudgets, plan(), "Insurance", "Other", 10.01),
    input.categoryBudgets);
  input.extraPayments = [];
  assert.equal(row().remaining, 34.44);
  assert.equal(row().snowballReserve, undefined);

  const posted = rolloverPayment("2026-07-10");
  input.extraPayments = [posted];
  input.allTransactions.push({
    id: "posted-extra", amount: -24.44, category: "Debt", note: "Card", date: "2026-07-10",
    review_status: "matched", review_resolution: "snowball",
    review_allocations: [{ type: "extra_principal", targetId: "debt", occurrenceDate: posted.payment_date,
      amount: 24.44, settlement: "exact" }],
  });
  assert.equal(row().snowballReserve, undefined);
  assert.equal(row().spent, 275.56);
  assert.equal(plan().find(r => r.category === "Debt")?.spent, 24.44);
  assert.equal(buildZeroBudgetSummary(310, plan()).spent, 300);
});
