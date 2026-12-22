import { ALGORITHM_CATALOG, type AlgorithmId, type AlgorithmSettingsShape } from "./algorithmCatalog";
import { buildStabilityProgress, STABILITY_POLICY, type StabilityProgress } from "./stability";
import { isRequiredBill, normalizeBillImportance, type BillImportance } from "./billImportance";
import { isBillEligibleForUpcomingPlan } from "./billEligibility";
import { isDebtPaymentPaused, type DebtPaymentPause } from "./debtPaymentPause";
import {
  calculateFlowScore,
  type FlowScoreComponent,
} from "./flowScorePolicy";

export interface AlgorithmDailyBalance {
  /** Only funds reserved for payments *after* this day. */
  reservedForSnowball?: number;
  day: number;
  income: number;
  bills: number;
  expense: number;
  net: number;
  balance: number;
}

export interface AlgorithmForecastBalance {
  date: string;
  balance: number;
  income: number;
}

export interface AlgorithmBill {
  id: string;
  name: string;
  amount: number;
  monthlyMinimum?: number;
  /** Existing snowball money planned above the lender-required minimum. */
  snowballRollover?: number;
  frequency?: "monthly" | "quarterly" | "yearly" | "biweekly" | "weekly";
  includeInSnowball?: boolean;
  debt_payment_pauses?: DebtPaymentPause[];
  category: string;
  due_day: number;
  is_debt: boolean;
  is_recurring: boolean;
  balance?: number;
  interest_rate?: number;
  paidAmount?: number;
  occurrenceDays?: number[];
  occurrenceSettlements?: Array<{
    day: number;
    requiredAmount: number;
    paidAmount: number;
  }>;
  pendingDays?: number[];
  importance?: BillImportance;
}

export interface AlgorithmTransaction {
  id: string;
  date: string;
  amount: number;
  category: string;
  note?: string;
}

export interface AlgorithmIncome {
  id: string;
  name: string;
  amount: number;
  frequency: "monthly" | "biweekly" | "weekly";
}

export interface AlgorithmGoal {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  target_date: string;
  goal_type: "savings" | "planned_expense";
}

export interface AlgorithmCategoryRow {
  category: string;
  budgeted: number;
  spent: number;
  remaining: number;
  status: "available" | "watch" | "over";
}

export interface AlgorithmSuiteInput {
  month: number;
  year: number;
  todayDay: number;
  safetyFloor: number;
  cashFlow: {
    monthlyIncome: number;
    totalBillsDue: number;
    totalPaid: number;
    netTransactions: number;
    remaining: number;
    goalAllocations: number;
  };
  dailyBalances: AlgorithmDailyBalance[];
  todayDate?: string;
  forecastBalances?: AlgorithmForecastBalance[];
  nextPaycheckForecast?: { label: string; lowestBalance: number } | null;
  bills: AlgorithmBill[];
  transactions: AlgorithmTransaction[];
  incomes: AlgorithmIncome[];
  goals: AlgorithmGoal[];
  categoryPlan?: AlgorithmCategoryRow[];
  forecastConfidence: { level: "high" | "medium" | "low"; label: string; reasons: string[] };
  settings: AlgorithmSettingsShape;
}

export interface AlgorithmInsight {
  id: string;
  title: string;
  detail: string;
  tone: "safe" | "watch" | "risk" | "info";
  algorithm: string;
}

export type AlgorithmStatus = "safe" | "watch" | "risk";

export interface AlgorithmSourceNumber {
  label: string;
  value: string;
  tone?: "safe" | "watch" | "risk" | "info";
}

export interface AlgorithmDecisionDetail {
  id: AlgorithmId;
  status: AlgorithmStatus;
  headline: string;
  whatIFound: string;
  whyItMatters: string;
  nextAction: string;
  floPrompt: string;
  sourceNumbers: AlgorithmSourceNumber[];
}

export interface AlgorithmSuiteResult {
  activeCount: number;
  algorithmDetails: Record<AlgorithmId, AlgorithmDecisionDetail>;
  stability: StabilityProgress;
  flowScore: {
    score: number;
    grade: string;
    label: string;
    topReason: string;
    topAction: string;
    positiveFactors: string[];
    negativeFactors: string[];
    breakdownItems: { label: string; value: string; tone: "safe" | "watch" | "risk" | "info" }[];
    components: FlowScoreComponent[];
    coverageWindowLabel: string;
    safeCoverageDays: number;
    coverageDays: number;
    requiredAmountDue: number;
    requiredAmountCovered: number;
    confidence: "high" | "medium" | "low";
    factors: string[];
  };
  safeCushion: {
    amount: number;
    label: string;
    status: "safe" | "watch" | "risk";
    lowestBalance: number;
    lowestDay: number | null;
    safetyFloor: number;
    reservedAmount: number;
    reservedLabel: string;
    compactReason: string;
    calendarHint: string;
    topReason: string;
    topAction: string;
    breakdownItems: { label: string; value: string; tone: "safe" | "watch" | "risk" | "info" }[];
  };
  purchaseDecision: {
    safeNowLimit: number;
    action: "safe" | "wait" | "split" | "avoid";
    detail: string;
    nextMove: string;
    bestDay: number | null;
    confidence: "high" | "medium" | "low";
  };
  billPriority: {
    bills: { id: string; name: string; amount: number; dueDay: number; score: number; reason: string; urgency: "now" | "soon" | "planned"; importance: BillImportance }[];
    nextBill: { id: string; name: string; amount: number; dueDay: number; score: number; reason: string; urgency: "now" | "soon" | "planned"; importance: BillImportance } | null;
    summary: string;
    nextMove: string;
  };
  paydaySplit: {
    bills: number;
    spending: number;
    savings: number;
    debt: number;
    goals: number;
    dollars: { bills: number; spending: number; savings: number; debt: number; goals: number };
    summary: string;
    nextMove: string;
  };
  debtPayoff: {
    nextDebtName: string | null;
    snowballBalance: number;
    avalancheName: string | null;
    cashFlowReliefName: string | null;
    cashFlowReliefAmount: number;
    safeExtraAmount: number;
    rolloverAmount: number;
    currentRolloverExtra: number;
    nextDebtNameAfterTarget: string | null;
    totalMonthlyMinimum: number;
    nextMove: string;
    status: "ready" | "hold" | "done";
    detail: string;
    whyItMatters: string;
    sourceNumbers: AlgorithmSourceNumber[];
    comparison: { method: "snowball" | "avalanche" | "cashFlow"; targetName: string | null; reason: string }[];
  };
  forecastConfidence: { score: number; label: string; reason: string };
  lowBalanceWarning: { status: "safe" | "watch" | "risk"; day: number | null; balance: number | null; message: string };
  subscriptionCreep: { count: number; items: string[] };
  goalAcceleration: { amount: number; goalName: string | null; detail: string };
  spendingPattern: { topCategory: string | null; spikeCount: number; detail: string };
  billShock: { count: number; items: string[] };
  cashFlowGap: {
    startDay: number | null;
    endDay: number | null;
    lowestBalance: number;
    detail: string;
    causes: { label: string; amount: number; type: "bill" | "spending" | "debt" }[];
  };
  incomeStability: { score: number; label: string; detail: string };
  extraMoneyRouter: {
    amount: number;
    detail: string;
    recommendation: "debt" | "savings" | "bill" | "available";
    targetLabel: string;
    nextMove: string;
    options: { route: "debt" | "savings" | "bill" | "available"; label: string; amount: number; reason: string }[];
  };
  riskDay: { safe: number; watch: number; risk: number };
  smartReminder: { reminders: string[] };
  monthlyHealth: { score: number; grade: string; summary: string };
  spendingLimit: { daily: number; weekly: number; detail: string; status: "safe" | "watch" | "risk"; paceLabel: string; remainingDays: number };
  planDelay: { day: number | null; detail: string };
  insights: AlgorithmInsight[];
}

export function buildAlgorithmSuite(input: AlgorithmSuiteInput): AlgorithmSuiteResult {
  return buildAlgorithmSuiteForEligibleBills({
    ...input,
    bills: input.bills.filter(isBillEligibleForUpcomingPlan),
  });
}

function buildAlgorithmSuiteForEligibleBills(input: AlgorithmSuiteInput): AlgorithmSuiteResult {
  const balances = input.dailyBalances.slice().sort((a, b) => a.day - b.day);
  const remainingBalances = balances.filter(day => day.day >= input.todayDay);
  const lowest = minBy(remainingBalances.length ? remainingBalances : balances, day => day.balance);
  const lowestBalance = lowest?.balance ?? 0;
  const lowestDay = lowest?.day ?? null;
  // After a payment is reflected in the forecast it must not be deducted a second time.
  const spendableLow = remainingBalances.reduce((low, day) =>
    Math.min(low, day.balance - (day.reservedForSnowball ?? 0)), lowestBalance);
  const safeCushionAmount = roundCurrency(Math.max(0, spendableLow - input.safetyFloor));
  const billSchedule = input.bills.map(bill => ({ bill, ...buildBillScheduleStatus(bill, input.todayDay) }));
  const requiredBillSchedule = billSchedule.filter(({ bill }) => isRequiredBill(bill.importance, bill.is_debt));
  const overdueBills = requiredBillSchedule
    .filter(status => status.overdueAmount > 0.005)
    .sort((left, right) => (left.firstOverdueDay ?? 99) - (right.firstOverdueDay ?? 99) || right.overdueAmount - left.overdueAmount);
  const requiredAmountDue = roundCurrency(requiredBillSchedule.reduce((sum, status) => sum + status.requiredThroughToday, 0));
  const requiredAmountCovered = roundCurrency(requiredBillSchedule.reduce((sum, status) => sum + status.coveredThroughToday, 0));
  const incomeStability = scoreIncomeStability(input.incomes, input.transactions);
  const confidenceScore = input.forecastConfidence.level === "high" ? 92 : input.forecastConfidence.level === "medium" ? 68 : 42;
  const debtTotal = input.bills.filter(bill => bill.is_debt).reduce((sum, bill) => sum + Math.max(0, bill.balance ?? bill.amount), 0);
  const monthlyNonDebtBills = input.bills
    .filter(bill => !bill.is_debt)
    .reduce((sum, bill) => sum + Math.max(0, bill.amount), 0);
  const monthlyDebtMinimums = input.bills
    .filter(bill => bill.is_debt && (bill.balance ?? bill.amount) > 0)
    .reduce((sum, bill) => sum + Math.max(0, bill.amount), 0);
  const monthlyRequiredOutflow = estimateMonthlyRequiredOutflow(input);
  const nextPaycheck = balances.find(day => day.day > input.todayDay && day.income > 0.005) ?? null;
  const stability = buildStabilityProgress({
    balances,
    todayDay: input.todayDay,
    safetyFloor: input.safetyFloor,
    monthlyRequiredOutflow,
    overdueBills: overdueBills.length,
    attentionBill: overdueBills[0]
      ? {
          name: overdueBills[0].bill.name,
          overdueAmount: overdueBills[0].overdueAmount,
          dueLabel: formatMonthDay(input, overdueBills[0].firstOverdueDay ?? overdueBills[0].bill.due_day),
          frequency: overdueBills[0].bill.frequency,
          overdueOccurrenceCount: overdueBills[0].overdueOccurrenceCount,
        }
      : null,
    forecastConfidence: input.forecastConfidence.level,
    nextPaycheckLabel: nextPaycheck ? formatMonthDay(input, nextPaycheck.day) : null,
    nextPaycheckForecast: input.nextPaycheckForecast,
  });
  const riskDayCounts = remainingBalances.reduce(
    (counts, day) => {
      if (day.balance < input.safetyFloor) counts.risk += 1;
      else if (day.balance < input.safetyFloor + STABILITY_POLICY.watchCushion) counts.watch += 1;
      else counts.safe += 1;
      return counts;
    },
    { safe: 0, watch: 0, risk: 0 },
  );
  const coverage = buildFlowScoreCoverageWindow(input, remainingBalances);
  const flowCalculation = calculateFlowScore({
    safeForecastDays: coverage.safeDays,
    forecastDays: coverage.days.length,
    requiredAmountDue,
    requiredAmountCovered,
    protectedDays: stability.protectedDays,
  });
  const flowScore = flowCalculation.score;
  const flowGrade = scoreGrade(flowScore);
  const flowLabel = flowCalculation.label;
  const lowBalanceWarning = buildLowBalanceWarning(lowestBalance, lowestDay, input.safetyFloor, input);
  const billPriority = prioritizeBills(input.bills, input.todayDay, input.safetyFloor, lowestDay, input);
  const activeDebts = input.bills.filter(bill => bill.is_debt && bill.includeInSnowball !== false && (bill.balance ?? 0) > 0.009);
  const payoffDate = input.todayDate ?? `${input.year}-${String(input.month + 1).padStart(2, "0")}-${String(input.todayDay).padStart(2, "0")}`;
  const eligibleDebts = activeDebts.filter(bill => !isDebtPaymentPaused(bill, payoffDate));
  const topDebtSnowball = eligibleDebts.slice().sort((a, b) => (a.balance ?? 0) - (b.balance ?? 0) || a.name.localeCompare(b.name))[0] ?? null;
  const topDebtAvalanche = eligibleDebts.slice().sort((a, b) => (b.interest_rate ?? 0) - (a.interest_rate ?? 0) || (a.balance ?? 0) - (b.balance ?? 0) || a.name.localeCompare(b.name))[0] ?? null;
  const topDebtCashFlow = eligibleDebts.slice().sort((a, b) => {
    const aMinimum = Math.max(0.01, a.amount);
    const bMinimum = Math.max(0.01, b.amount);
    const aMonths = (a.balance ?? 0) / aMinimum;
    const bMonths = (b.balance ?? 0) / bMinimum;
    return aMonths - bMonths || bMinimum - aMinimum || (a.balance ?? 0) - (b.balance ?? 0) || a.name.localeCompare(b.name);
  })[0] ?? null;
  const remainingDays = Math.max(1, remainingBalances.length || 1);
  const monthlyFreeCash = roundCurrency(Math.max(0, input.cashFlow.remaining));
  const decisionRoom = roundCurrency(Math.min(safeCushionAmount, monthlyFreeCash));
  const spendingLimits = buildSpendingLimitDetails(decisionRoom, remainingDays, input.forecastConfidence.level);
  const planDelayDay = findPlanDelayDay(remainingBalances, input.safetyFloor);
  const subscriptionCreep = findSubscriptionCreep(input.bills);
  const billShock = findBillShock(input.bills, input.cashFlow.monthlyIncome);
  const spendingPattern = summarizeSpendingPattern(input.categoryPlan ?? [], input.transactions);
  const goalAcceleration = buildGoalAcceleration(input.goals, input.forecastConfidence.level === "low" ? 0 : safeCushionAmount);
  const rawExtraMoneyAmount = decisionRoom > STABILITY_POLICY.extraMoneyRoomMinimum
    ? Math.min(decisionRoom * 0.35, monthlyFreeCash * 0.25)
    : 0;
  const extraMoneyAmount = input.forecastConfidence.level === "low"
    ? 0
    : roundCurrency(rawExtraMoneyAmount >= STABILITY_POLICY.extraMoneyMinimum ? rawExtraMoneyAmount : 0);
  const priorityBillNeedsProtection = Boolean(billPriority.nextBill && billPriority.nextBill.urgency === "now");
  const extraMoneyRecommendation = priorityBillNeedsProtection
      ? "bill" as const
      : debtTotal > 0
        ? "debt" as const
        : input.goals.some(goal => goal.goal_type === "savings" && goal.current_amount < goal.target_amount)
          ? "savings" as const
          : "available" as const;
  const paydaySplit = buildPaydaySplit(
    input.cashFlow.monthlyIncome,
    monthlyNonDebtBills,
    input.cashFlow.goalAllocations,
    monthlyDebtMinimums,
    debtTotal,
    stability,
  );
  const cashFlowGap = findCashFlowGap(remainingBalances, input.safetyFloor, input);
  const purchaseDecision = buildPurchaseDecisionDetails(decisionRoom, planDelayDay, input.forecastConfidence.level, monthlyFreeCash, safeCushionAmount, input);

  const reminders = buildSmartReminders(lowBalanceWarning, billPriority.bills, goalAcceleration.goalName, input);
  const safeCushionDetails = buildSafeCushionDetails(input, {
    safeCushionAmount,
    lowestBalance,
    lowestDay,
    lowBalanceWarning,
  });
  const flowScoreDetails = buildFlowScoreDetails(input, {
    overdueBillsCount: overdueBills.length,
    lowBalanceWarning,
    stability,
    components: flowCalculation.components,
    coverageWindowLabel: coverage.label,
    safeCoverageDays: coverage.safeDays,
    coverageDays: coverage.days.length,
    requiredAmountDue,
    requiredAmountCovered,
  });
  const insights = buildInsights({
    flowScore,
    flowGrade,
    flowLabel,
    safeCushionAmount,
    lowBalanceWarning,
    billPriority,
    extraMoneyAmount,
    extraMoneyRecommendation,
    spendingLimits,
    subscriptionCreep,
    billShock,
  });
  const debtPayoff = buildDebtPayoffDetails({
    debts: activeDebts,
    snowball: topDebtSnowball,
    avalanche: topDebtAvalanche,
    cashFlow: topDebtCashFlow,
    safeCushionAmount,
    forecastConfidence: input.forecastConfidence.level,
  });
  const extraMoneyRouter = buildExtraMoneyRouterDetails({
    amount: extraMoneyAmount,
    recommendation: extraMoneyRecommendation,
    debtTargetName: topDebtSnowball?.name ?? null,
    savingsTargetName: input.goals.find(goal => goal.goal_type === "savings" && goal.current_amount < goal.target_amount)?.name ?? null,
    priorityBillName: billPriority.nextBill?.name ?? null,
    forecastConfidence: input.forecastConfidence.level,
  });
  const algorithmDetails = buildAlgorithmDecisionDetails(input, {
    flowScore,
    flowLabel,
    flowScoreDetails,
    flowScoreComponents: flowCalculation.components,
    safeCushionAmount,
    safeCushionDetails,
    purchaseDecision,
    billPriority,
    paydaySplit,
    cashFlowGap,
    debtPayoff,
    spendingLimits,
    extraMoneyRouter,
    monthlyFreeCash,
    decisionRoom,
    monthlyDebtMinimums,
    debtTotal,
    lowestBalance,
    lowestDay,
    riskDayCounts,
  });

  return {
    activeCount: ALGORITHM_CATALOG.length,
    algorithmDetails,
    stability,
    flowScore: {
      score: flowScore,
      grade: flowGrade,
      label: flowLabel,
      topReason: flowScoreDetails.topReason,
      topAction: flowScoreDetails.topAction,
      positiveFactors: flowScoreDetails.positiveFactors,
      negativeFactors: flowScoreDetails.negativeFactors,
      breakdownItems: flowScoreDetails.breakdownItems,
      components: flowCalculation.components,
      coverageWindowLabel: coverage.label,
      safeCoverageDays: coverage.safeDays,
      coverageDays: coverage.days.length,
      requiredAmountDue,
      requiredAmountCovered,
      confidence: input.forecastConfidence.level,
      factors: [
        coverage.days.length
          ? `${coverage.safeDays}/${coverage.days.length} forecast days protected ${coverage.label}`
          : "Plan-to-payday coverage needs Forecast days",
        requiredAmountDue > 0.005 ? `$${requiredAmountCovered.toFixed(2)} of $${requiredAmountDue.toFixed(2)} Must Pay money covered` : "Must Pay money is current",
        `${stability.protectedDays} Protected Days`,
        `Forecast confidence: ${input.forecastConfidence.label} (not scored)`,
      ],
    },
    safeCushion: {
      ...safeCushionDetails,
      amount: safeCushionAmount,
    },
    purchaseDecision,
    billPriority,
    paydaySplit,
    debtPayoff,
    forecastConfidence: { score: confidenceScore, label: input.forecastConfidence.label, reason: input.forecastConfidence.reasons[0] ?? "Forecast inputs look current." },
    lowBalanceWarning,
    subscriptionCreep,
    goalAcceleration,
    spendingPattern,
    billShock,
    cashFlowGap,
    incomeStability,
    extraMoneyRouter,
    riskDay: riskDayCounts,
    smartReminder: { reminders },
    monthlyHealth: { score: flowScore, grade: flowGrade, summary: `${flowLabel} plan based on payday coverage, Must Pay money, and Protected Days.` },
    spendingLimit: spendingLimits,
    planDelay: { day: planDelayDay, detail: planDelayDay ? `The next safer purchase window appears around ${formatMonthDay(input, planDelayDay)}.` : "No safer date appears inside this month yet." },
    insights: insights.slice(0, 4),
  };
}

function prioritizeBills(bills: AlgorithmBill[], todayDay: number, safetyFloor: number, lowestDay: number | null, input: AlgorithmSuiteInput) {
  const ranked = bills
    .map(bill => ({ bill, status: buildBillScheduleStatus(bill, todayDay) }))
    .filter(({ bill, status }) =>
      isBillEligibleForUpcomingPlan(bill)
      && status.remainingAmount > 0.005
      && status.nextDueDay !== null
    )
    .map(({ bill, status }) => {
      const dueDay = status.nextDueDay ?? bill.due_day;
      const daysUntilDue = Math.max(0, dueDay - todayDay);
      const unpaid = status.nextOccurrenceAmount;
      const urgencyScore = daysUntilDue <= 0 ? 45 : daysUntilDue <= 3 ? 34 : daysUntilDue <= 7 ? 22 : 8;
      const urgency: "now" | "soon" | "planned" = daysUntilDue <= 0 ? "now" : daysUntilDue <= 7 ? "soon" : "planned";
      const size = Math.min(28, unpaid / 45);
      const risk = lowestDay !== null && dueDay <= lowestDay ? 18 : 0;
      const debt = bill.is_debt ? 8 : 0;
      const importance = normalizeBillImportance(bill.importance, bill.is_debt);
      const importanceScore = importance === "must" ? 30 : importance === "flexible" ? 10 : 0;
      const score = Math.round(urgencyScore + size + risk + debt + importanceScore);
      const timingReason = daysUntilDue <= 0
        ? "due now"
        : daysUntilDue <= 7
          ? `due in ${daysUntilDue} day${daysUntilDue === 1 ? "" : "s"}`
          : unpaid > safetyFloor
            ? "large impact"
            : "planned";
      const importanceLabel = importance === "must" ? "Must Pay" : importance === "flexible" ? "Flexible" : "Optional";
      return { id: bill.id, name: bill.name, amount: unpaid, dueDay, score, reason: `${importanceLabel} · ${timingReason}`, urgency, importance };
    })
    .sort((a, b) => b.score - a.score || a.dueDay - b.dueDay)
    .slice(0, 5);
  const nextBill = ranked[0] ?? null;
  const dueNow = ranked.filter(item => item.urgency === "now").length;
  const summary = nextBill
    ? dueNow > 0
      ? `${dueNow} bill${dueNow === 1 ? "" : "s"} need attention now.`
      : `${nextBill.name} is the next priority bill.`
    : "No unpaid bills need priority attention.";
  const nextMove = nextBill
    ? nextBill.urgency === "now"
      ? `Clear or confirm ${nextBill.name} first.`
      : `Keep ${nextBill.name} visible before ${formatMonthDay(input, nextBill.dueDay)}.`
    : "No bill action needed right now.";
  return { bills: ranked, nextBill, summary, nextMove };
}

interface BillScheduleStatus {
  dueAmount: number;
  overdueAmount: number;
  remainingAmount: number;
  requiredThroughToday: number;
  coveredThroughToday: number;
  nextOccurrenceAmount: number;
  nextDueDay: number | null;
  firstOverdueDay: number | null;
  overdueOccurrenceCount: number;
}

function buildBillScheduleStatus(bill: AlgorithmBill, todayDay: number): BillScheduleStatus {
  const configuredOccurrences = (bill.occurrenceDays ?? [])
    .filter(day => Number.isInteger(day) && day > 0)
    .sort((left, right) => left - right);
  const occurrences = Array.from(new Set(configuredOccurrences.length ? configuredOccurrences : [bill.due_day]));
  const exactOccurrences = (bill.occurrenceSettlements ?? [])
    .filter(occurrence => Number.isInteger(occurrence.day) && occurrence.day > 0)
    .sort((left, right) => left.day - right.day);
  const totalAmount = exactOccurrences.length
    ? roundCurrency(exactOccurrences.reduce((sum, occurrence) => sum + Math.max(0, occurrence.requiredAmount), 0))
    : Math.max(0, Number(bill.amount) || 0);
  const paidAmount = exactOccurrences.length
    ? roundCurrency(exactOccurrences.reduce((sum, occurrence) => sum + Math.max(0, occurrence.paidAmount), 0))
    : Math.max(0, Number(bill.paidAmount) || 0);
  const remainingAmount = roundCurrency(Math.max(0, totalAmount - paidAmount));
  if (occurrences.length === 0 || totalAmount <= 0.005) {
    return { dueAmount: 0, overdueAmount: 0, remainingAmount, requiredThroughToday: 0, coveredThroughToday: 0, nextOccurrenceAmount: 0, nextDueDay: null, firstOverdueDay: null, overdueOccurrenceCount: 0 };
  }

  const pendingDays = new Set((bill.pendingDays ?? []).filter(day => occurrences.includes(day)));
  let paidRemaining = exactOccurrences.length ? 0 : paidAmount;
  const exactByDay = new Map(exactOccurrences.map(occurrence => [occurrence.day, occurrence]));
  const occurrenceAmount = exactOccurrences.length ? 0 : totalAmount / occurrences.length;
  const occurrenceStatus = occurrences.map(day => {
    const exact = exactByDay.get(day);
    const required = exact ? Math.max(0, exact.requiredAmount) : occurrenceAmount;
    const paidForOccurrence = exact
      ? Math.min(required, Math.max(0, exact.paidAmount))
      : Math.min(required, paidRemaining);
    if (!exact) paidRemaining = Math.max(0, paidRemaining - paidForOccurrence);
    return {
      day,
      required,
      paid: paidForOccurrence,
      remaining: Math.max(0, required - paidForOccurrence),
      pending: pendingDays.has(day),
    };
  });
  const throughToday = occurrenceStatus.filter(occurrence => occurrence.day <= todayDay);
  const requiredThroughToday = roundCurrency(throughToday.reduce(
    (sum, occurrence) => sum + occurrence.required,
    0,
  ));
  const coveredThroughToday = roundCurrency(throughToday.reduce(
    (sum, occurrence) => sum + (occurrence.pending ? occurrence.required : occurrence.paid),
    0,
  ));
  const dueAmount = roundCurrency(occurrenceStatus
    .filter(occurrence => occurrence.day <= todayDay && !occurrence.pending)
    .reduce((sum, occurrence) => sum + occurrence.remaining, 0));
  const overdue = occurrenceStatus
    .filter(occurrence => occurrence.day < todayDay && !occurrence.pending && occurrence.remaining > 0.005);
  const overdueAmount = roundCurrency(overdue.reduce((sum, occurrence) => sum + occurrence.remaining, 0));
  const nextDue = occurrenceStatus.find(occurrence => !occurrence.pending && occurrence.remaining > 0.005);

  return {
    dueAmount,
    overdueAmount,
    remainingAmount,
    requiredThroughToday,
    coveredThroughToday,
    nextOccurrenceAmount: roundCurrency(nextDue?.remaining ?? 0),
    nextDueDay: nextDue?.day ?? null,
    firstOverdueDay: overdue[0]?.day ?? null,
    overdueOccurrenceCount: overdue.length,
  };
}

function buildFlowScoreCoverageWindow(input: AlgorithmSuiteInput, fallbackDays: AlgorithmDailyBalance[]) {
  const todayDate = input.todayDate
    ?? `${input.year}-${String(input.month + 1).padStart(2, "0")}-${String(input.todayDay).padStart(2, "0")}`;
  const supplied = (input.forecastBalances ?? [])
    .filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day.date))
    .map(day => ({ date: day.date, balance: day.balance, income: day.income }));
  const fallback = fallbackDays.map(day => ({
    date: `${input.year}-${String(input.month + 1).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`,
    balance: day.balance,
    income: day.income,
  }));
  const future = (supplied.length ? supplied : fallback)
    .filter(day => day.date >= todayDate)
    .sort((left, right) => left.date.localeCompare(right.date));
  const nextPaycheck = future.find(day => day.date > todayDate && day.income > 0.005);
  const days = nextPaycheck
    ? future.filter(day => day.date <= nextPaycheck.date)
    : future.slice(0, 30);
  return {
    days,
    safeDays: days.filter(day => day.balance >= input.safetyFloor).length,
    label: nextPaycheck ? `through ${shortIsoDate(nextPaycheck.date)}` : "across the next 30 forecast days",
  };
}

function shortIsoDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function buildLowBalanceWarning(lowestBalance: number, lowestDay: number | null, safetyFloor: number, input: AlgorithmSuiteInput): AlgorithmSuiteResult["lowBalanceWarning"] {
  const dateLabel = lowestDay ? formatMonthDay(input, lowestDay) : "the tightest forecast point";
  if (lowestBalance < 0) {
    return { status: "risk", day: lowestDay, balance: lowestBalance, message: `Build $${Math.abs(lowestBalance).toFixed(0)} more breathing room by ${dateLabel}.` };
  }
  if (lowestBalance < safetyFloor) {
    return { status: "risk", day: lowestDay, balance: lowestBalance, message: `Add $${(safetyFloor - lowestBalance).toFixed(0)} of breathing room by ${dateLabel} to protect your $${safetyFloor.toFixed(0)} safety floor.` };
  }
  if (lowestBalance < safetyFloor + STABILITY_POLICY.watchCushion) {
    return { status: "watch", day: lowestDay, balance: lowestBalance, message: `Your tightest forecast point keeps less than $${STABILITY_POLICY.watchCushion} of breathing room.` };
  }
  return { status: "safe", day: lowestDay, balance: lowestBalance, message: "Your current month keeps your safety floor protected." };
}

function buildPaydaySplit(
  monthlyIncome: number,
  bills: number,
  goals: number,
  monthlyDebtMinimums: number,
  debtTotal: number,
  stability: StabilityProgress,
) {
  const income = Math.max(0, monthlyIncome);
  if (income <= 0) {
    return {
      bills: 0,
      spending: 0,
      savings: 0,
      debt: 0,
      goals: 0,
      dollars: { bills: 0, spending: 0, savings: 0, debt: 0, goals: 0 },
      summary: "Add income so I can show where each paycheck should go.",
      nextMove: "Add your next paycheck date and amount first.",
    };
  }
  let unassignedShare = 100;
  const billShare = Math.min(unassignedShare, 85, Math.round((bills / income) * 100));
  unassignedShare -= billShare;
  const minimumDebtShare = debtTotal > 0 ? Math.min(unassignedShare, 35, Math.round((monthlyDebtMinimums / income) * 100)) : 0;
  unassignedShare -= minimumDebtShare;
  const goalsShare = Math.min(unassignedShare, 20, Math.round((goals / income) * 100));
  unassignedShare -= goalsShare;
  const reserveShareTarget = stability.protectedDays < STABILITY_POLICY.reserveGoalDays ? 10 : 5;
  const savingsShare = Math.min(unassignedShare, reserveShareTarget);
  unassignedShare -= savingsShare;
  const extraDebtShareTarget = debtTotal > 0
    ? stability.protectedDays >= STABILITY_POLICY.reserveGoalDays ? 8 : stability.protectedDays >= 14 ? 4 : 0
    : 0;
  const extraDebtShare = Math.min(unassignedShare, extraDebtShareTarget);
  unassignedShare -= extraDebtShare;
  const debtShare = minimumDebtShare + extraDebtShare;
  const spendingShare = unassignedShare;
  const billDollars = roundCurrency(Math.min(income, Math.max(0, bills)));
  const debtDollars = roundCurrency(Math.min(Math.max(0, income - billDollars), Math.max(monthlyDebtMinimums, income * debtShare / 100)));
  const goalDollars = roundCurrency(Math.min(Math.max(0, income - billDollars - debtDollars), Math.max(0, goals)));
  const savingsDollars = roundCurrency(Math.min(Math.max(0, income - billDollars - debtDollars - goalDollars), income * savingsShare / 100));
  const dollars = {
    bills: billDollars,
    spending: roundCurrency(Math.max(0, income - billDollars - debtDollars - goalDollars - savingsDollars)),
    savings: savingsDollars,
    debt: debtDollars,
    goals: goalDollars,
  };
  const summary = `Protect ${billShare}% for bills, ${debtShare}% for debt, ${savingsShare}% for your stability reserve, ${goalsShare}% for goals, and leave ${spendingShare}% for spending.`;
  const nextMove = billShare >= 60
    ? "Cover bills first. Spend only after those are protected."
    : stability.protectedDays < 7
      ? "Build enough breathing room to reach the next paycheck safely."
      : debtTotal > 0
        ? "After bills are safe, send extra money to the next debt."
        : "After bills are safe, send extra money to savings or goals.";
  return { bills: billShare, spending: spendingShare, savings: savingsShare, debt: debtShare, goals: goalsShare, dollars, summary, nextMove };
}

function buildPurchaseDecisionDetails(
  decisionRoom: number,
  planDelayDay: number | null,
  confidence: AlgorithmSuiteResult["purchaseDecision"]["confidence"],
  monthlyFreeCash: number,
  safeCushionAmount: number,
  input: AlgorithmSuiteInput,
): AlgorithmSuiteResult["purchaseDecision"] {
  if (confidence === "low") {
    return {
      safeNowLimit: 0,
      action: "wait",
      confidence,
      bestDay: planDelayDay,
      detail: decisionRoom > 0
        ? `The current estimate shows about $${decisionRoom.toFixed(0)} of room, but the forecast needs verification before I call any of it safe.`
        : "The forecast needs verification before I can approve new spending.",
      nextMove: "Reconcile checking, then confirm income and Must Pay bills.",
    };
  }
  if (monthlyFreeCash <= 0) {
    return {
      safeNowLimit: 0,
      action: "avoid",
      confidence,
      bestDay: planDelayDay,
      detail: "Your plan already uses this month’s money. The balance may look okay, but that money already has a job.",
      nextMove: "Wait, lower another planned expense, or ask Flo what is squeezing the month.",
    };
  }
  if (decisionRoom >= STABILITY_POLICY.purchaseSafeMinimum) {
    return {
      safeNowLimit: decisionRoom,
      action: "safe",
      confidence,
      bestDay: planDelayDay,
      detail: `Up to $${decisionRoom.toFixed(0)} fits right now. That is the smaller of this month's free cash and your protected breathing room.`,
      nextMove: "Check the exact amount and date before you commit.",
    };
  }
  if (decisionRoom >= STABILITY_POLICY.purchaseSplitMinimum) {
    return {
      safeNowLimit: decisionRoom,
      action: "split",
      confidence,
      bestDay: planDelayDay,
      detail: `A small purchase may work, but I would keep it at $${decisionRoom.toFixed(0)} or less so your cushion stays protected.`,
      nextMove: planDelayDay ? `Try it after ${formatMonthDay(input, planDelayDay)}, or split it into smaller pieces.` : "Split it smaller or wait for more breathing room.",
    };
  }
  if (decisionRoom > 0) {
    return {
      safeNowLimit: decisionRoom,
      action: "wait",
      confidence,
      bestDay: planDelayDay,
      detail: `This month has little room. I only see about $${decisionRoom.toFixed(0)} that is not already needed by the plan.`,
      nextMove: planDelayDay ? `Check again around ${formatMonthDay(input, planDelayDay)}.` : "Hold the purchase until the forecast improves.",
    };
  }
  return {
    safeNowLimit: 0,
    action: "avoid",
    confidence,
    bestDay: planDelayDay,
    detail: safeCushionAmount <= 0 ? "I would not add new spending until the forecast improves." : "You have some cushion, but this month’s money is already spoken for.",
    nextMove: "Protect the safety floor first.",
  };
}

function buildSpendingLimitDetails(
  safeCushionAmount: number,
  remainingDays: number,
  confidence: AlgorithmSuiteInput["forecastConfidence"]["level"],
): AlgorithmSuiteResult["spendingLimit"] {
  if (confidence === "low") {
    return {
      daily: 0,
      weekly: 0,
      status: "watch",
      paceLabel: "verify first",
      remainingDays,
      detail: "I need a reconciled checking balance and confirmed income before setting a safe spending pace.",
    };
  }
  const daily = roundCurrency(safeCushionAmount / remainingDays);
  const weekly = roundCurrency(daily * 7);
  const status: AlgorithmSuiteResult["spendingLimit"]["status"] = safeCushionAmount <= 0 ? "risk" : daily < STABILITY_POLICY.spendingWatchPerDay ? "watch" : "safe";
  const paceLabel = status === "safe" ? "safe pace" : status === "watch" ? "building pace" : "protect the plan";
  const detail = status === "risk"
    ? "Keep extra spending on hold while you build more breathing room."
    : `To stay safe, keep extra spending near $${daily.toFixed(0)}/day or $${weekly.toFixed(0)}/week.`;
  return { daily, weekly, status, paceLabel, remainingDays, detail };
}

function buildExtraMoneyRouterDetails(args: {
  amount: number;
  recommendation: AlgorithmSuiteResult["extraMoneyRouter"]["recommendation"];
  debtTargetName: string | null;
  savingsTargetName: string | null;
  priorityBillName: string | null;
  forecastConfidence: AlgorithmSuiteInput["forecastConfidence"]["level"];
}): AlgorithmSuiteResult["extraMoneyRouter"] {
  const needsVerification = args.forecastConfidence === "low";
  const amount = needsVerification ? 0 : roundCurrency(Math.max(0, args.amount));
  const targetLabel = args.recommendation === "debt"
    ? args.debtTargetName ?? "next debt"
    : args.recommendation === "bill"
      ? args.priorityBillName ?? "upcoming bills"
      : args.recommendation === "savings"
        ? args.savingsTargetName ?? "savings"
        : "available cash";
  const detail = needsVerification
    ? "I can show the current estimate, but I will not route extra money until checking, income, and Must Pay bills are verified."
    : amount > 0
    ? args.recommendation === "debt"
      ? `I can safely send up to $${amount.toFixed(0)} to ${targetLabel} without breaking your floor.`
      : args.recommendation === "bill"
        ? `I can safely hold up to $${amount.toFixed(0)} for ${targetLabel} before extra spending.`
        : args.recommendation === "savings"
          ? `I can safely move up to $${amount.toFixed(0)} toward ${targetLabel} after the plan is protected.`
          : `I would keep up to $${amount.toFixed(0)} available without crossing your floor.`
    : args.recommendation === "bill"
      ? `I do not see safe leftover money yet. I’m holding cash for ${targetLabel} because it is a required bill.`
      : "I do not see safe leftover money yet.";
  const nextMove = needsVerification
    ? "Reconcile checking before moving extra money."
    : amount > 0
    ? args.recommendation === "debt"
      ? `Preview adding $${amount.toFixed(0)} to ${targetLabel}.`
      : args.recommendation === "bill"
        ? `Hold it for ${targetLabel} before spending it.`
        : args.recommendation === "savings"
          ? `Preview moving $${amount.toFixed(0)} toward ${targetLabel}.`
          : "Keep it available until the lowest-balance forecast day passes."
    : args.recommendation === "bill"
      ? `Keep extra cash available for ${targetLabel} until I see safe room.`
      : "Keep extra cash available until I see safe room.";
  const options = amount > 0 ? [
    { route: "debt" as const, label: args.debtTargetName ? `Debt: ${args.debtTargetName}` : "Debt payoff", amount, reason: "Fastest path away from paycheck-to-paycheck when debt is active." },
    { route: "savings" as const, label: args.savingsTargetName ? `Savings: ${args.savingsTargetName}` : "Savings cushion", amount, reason: "Builds protection before investing or larger plans." },
    { route: "bill" as const, label: args.priorityBillName ? `Bill: ${args.priorityBillName}` : "Upcoming bills", amount, reason: "Prevents bill timing from squeezing the next paycheck." },
    { route: "available" as const, label: "Keep available", amount, reason: "Best when the forecast is close to the safety floor." },
  ] : [];
  return { amount, recommendation: args.recommendation, targetLabel, detail, nextMove, options };
}

function buildDebtPayoffDetails(targets: {
  debts: AlgorithmBill[];
  snowball: AlgorithmBill | null;
  avalanche: AlgorithmBill | null;
  cashFlow: AlgorithmBill | null;
  safeCushionAmount: number;
  forecastConfidence: AlgorithmSuiteInput["forecastConfidence"]["level"];
}): AlgorithmSuiteResult["debtPayoff"] {
  const orderedDebts = targets.debts
    .slice()
    .filter(debt => (debt.balance ?? 0) > 0.009)
    .sort((a, b) => (a.balance ?? 0) - (b.balance ?? 0) || a.name.localeCompare(b.name));
  const totalMonthlyMinimum = roundCurrency(orderedDebts.reduce((sum, debt) => sum + Math.max(0, debt.monthlyMinimum ?? debt.amount), 0));
  const currentRolloverExtra = roundCurrency(orderedDebts.reduce(
    (sum, debt) => sum + Math.max(0, debt.snowballRollover ?? 0),
    0,
  ));

  if (!targets.snowball) {
    return {
      nextDebtName: null,
      snowballBalance: 0,
      avalancheName: null,
      cashFlowReliefName: null,
      cashFlowReliefAmount: 0,
      safeExtraAmount: 0,
      rolloverAmount: 0,
      currentRolloverExtra,
      nextDebtNameAfterTarget: null,
      totalMonthlyMinimum,
      status: orderedDebts.length ? "hold" : "done",
      nextMove: orderedDebts.length ? "Resume a paused debt before adding payoff money." : "No active debt is left to attack.",
      detail: orderedDebts.length ? "Your debts remain open while their planned payments are paused." : "No active debt is left to attack.",
      whyItMatters: orderedDebts.length ? "Pausing the plan keeps balances and lender requirements in view until payments resume." : "Once active debts are gone, I stop pushing payoff moves and help send money toward savings and goals.",
      sourceNumbers: [
        { label: "Active debts", value: String(orderedDebts.length), tone: orderedDebts.length ? "watch" : "safe" },
        { label: "Required minimums", value: `$${totalMonthlyMinimum.toFixed(0)}/mo`, tone: "safe" },
        ...(currentRolloverExtra > 0
          ? [{ label: "Snowball rollover extra", value: `$${currentRolloverExtra.toFixed(0)}/mo`, tone: "info" as const }]
          : []),
      ],
      comparison: [
        { method: "snowball", targetName: null, reason: "No active debt balance found." },
        { method: "avalanche", targetName: null, reason: "No active debt balance found." },
        { method: "cashFlow", targetName: null, reason: "No active debt balance found." },
      ],
    };
  }

  const cashFlowReliefAmount = roundCurrency(targets.cashFlow?.amount ?? 0);
  const snowballMinimum = roundCurrency(Math.max(0, targets.snowball.monthlyMinimum ?? targets.snowball.amount));
  const nextDebtNameAfterTarget = orderedDebts.find(debt => debt.id !== targets.snowball?.id)?.name ?? null;
  const safeExtraAmount = targets.forecastConfidence === "low" ? 0 : roundCurrency(Math.max(0, targets.safeCushionAmount));
  const status: AlgorithmSuiteResult["debtPayoff"]["status"] = safeExtraAmount > 0 ? "ready" : "hold";
  const nextMove = status === "ready"
    ? `Attack ${targets.snowball.name} first with any safe extra money.`
    : targets.forecastConfidence === "low"
      ? `Reconcile checking before adding extra to ${targets.snowball.name}.`
      : `Hold extra debt payments until your cushion is safe, then attack ${targets.snowball.name}.`;
  const detail = `I’d attack ${targets.snowball.name} first because it has the smallest balance. Avalanche would chase ${targets.avalanche?.name ?? targets.snowball.name} for interest, and cash-flow relief would close ${targets.cashFlow?.name ?? targets.snowball.name} to free monthly room.`;
  const whyItMatters = nextDebtNameAfterTarget
    ? `When ${targets.snowball.name} is paid off, its $${snowballMinimum.toFixed(0)}/mo minimum rolls into ${nextDebtNameAfterTarget} as extra payoff money instead of disappearing.`
    : `When ${targets.snowball.name} is paid off, its $${snowballMinimum.toFixed(0)}/mo minimum becomes cash-flow room for the next goal.`;

  return {
    nextDebtName: targets.snowball.name,
    snowballBalance: roundCurrency(targets.snowball.balance ?? 0),
    avalancheName: targets.avalanche?.name ?? targets.snowball.name,
    cashFlowReliefName: targets.cashFlow?.name ?? targets.snowball.name,
    cashFlowReliefAmount,
    safeExtraAmount,
    rolloverAmount: snowballMinimum,
    currentRolloverExtra,
    nextDebtNameAfterTarget,
    totalMonthlyMinimum,
    status,
    nextMove,
    detail,
    whyItMatters,
    sourceNumbers: [
      { label: "Current target", value: targets.snowball.name, tone: "info" },
      { label: "Target balance", value: `$${(targets.snowball.balance ?? 0).toFixed(0)}`, tone: "watch" },
      { label: "Safe extra", value: `$${safeExtraAmount.toFixed(0)}`, tone: safeExtraAmount > 0 ? "safe" : "watch" },
      { label: "Next rollover extra", value: `$${snowballMinimum.toFixed(0)}/mo`, tone: "safe" },
      { label: "Required minimums", value: `$${totalMonthlyMinimum.toFixed(0)}/mo`, tone: "info" },
      ...(currentRolloverExtra > 0
        ? [{ label: "Snowball rollover extra", value: `$${currentRolloverExtra.toFixed(0)}/mo`, tone: "safe" as const }]
        : []),
    ],
    comparison: [
      {
        method: "snowball",
        targetName: targets.snowball.name,
        reason: `Smallest balance ($${(targets.snowball.balance ?? 0).toFixed(0)}) gives the fastest win.`,
      },
      {
        method: "avalanche",
        targetName: targets.avalanche?.name ?? targets.snowball.name,
        reason: `${(targets.avalanche?.interest_rate ?? targets.snowball.interest_rate ?? 0).toFixed(2)}% APR has the highest interest pressure.`,
      },
      {
        method: "cashFlow",
        targetName: targets.cashFlow?.name ?? targets.snowball.name,
        reason: `Closing it frees about $${cashFlowReliefAmount.toFixed(0)}/month the fastest.`,
      },
    ],
  };
}

function buildAlgorithmDecisionDetails(
  input: AlgorithmSuiteInput,
  facts: {
    flowScore: number;
    flowLabel: string;
    flowScoreDetails: Pick<AlgorithmSuiteResult["flowScore"], "topReason" | "topAction" | "breakdownItems">;
    flowScoreComponents: FlowScoreComponent[];
    safeCushionAmount: number;
    safeCushionDetails: Omit<AlgorithmSuiteResult["safeCushion"], "amount">;
    purchaseDecision: AlgorithmSuiteResult["purchaseDecision"];
    billPriority: AlgorithmSuiteResult["billPriority"];
    paydaySplit: AlgorithmSuiteResult["paydaySplit"];
    cashFlowGap: AlgorithmSuiteResult["cashFlowGap"];
    debtPayoff: AlgorithmSuiteResult["debtPayoff"];
    spendingLimits: AlgorithmSuiteResult["spendingLimit"];
    extraMoneyRouter: AlgorithmSuiteResult["extraMoneyRouter"];
    monthlyFreeCash: number;
    decisionRoom: number;
    monthlyDebtMinimums: number;
    debtTotal: number;
    lowestBalance: number;
    lowestDay: number | null;
    riskDayCounts: AlgorithmSuiteResult["riskDay"];
  },
): Record<AlgorithmId, AlgorithmDecisionDetail> {
  const lowestDate = facts.lowestDay ? formatMonthDay(input, facts.lowestDay) : "this month";
  const flowStatus = statusFromScore(facts.flowScore);
  const bill = facts.billPriority.nextBill;
  const billStatus: AlgorithmStatus = bill?.urgency === "now" ? "risk" : bill?.urgency === "soon" ? "watch" : "safe";
  const purchaseStatus: AlgorithmStatus = facts.purchaseDecision.action === "safe" ? "safe" : facts.purchaseDecision.action === "avoid" ? "risk" : "watch";
  const paydayStatus: AlgorithmStatus = input.cashFlow.monthlyIncome <= 0 ? "risk" : facts.paydaySplit.spending <= 8 ? "watch" : "safe";
  const gapStatus: AlgorithmStatus = facts.lowestBalance < input.safetyFloor ? "risk" : facts.safeCushionAmount < 250 ? "watch" : "safe";
  const debtStatus: AlgorithmStatus = facts.debtPayoff.status === "done" ? "safe" : facts.debtPayoff.status === "hold" ? "watch" : "safe";
  const routerStatus: AlgorithmStatus = facts.extraMoneyRouter.amount > 0 ? "safe" : facts.safeCushionAmount <= 0 ? "risk" : "watch";
  const routerIsHoldingForBill = facts.extraMoneyRouter.amount <= 0 && facts.extraMoneyRouter.recommendation === "bill";
  const routerHeadline = facts.extraMoneyRouter.amount > 0
    ? `Next Dollar: ${facts.extraMoneyRouter.targetLabel}`
    : routerIsHoldingForBill
      ? "Next Dollar: Hold cash"
      : "Next Dollar: No extra route yet";
  const routerSourceNumbers: AlgorithmDecisionDetail["sourceNumbers"] = [
    { label: "Safe extra", value: money(facts.extraMoneyRouter.amount), tone: routerStatus },
    { label: "Best use", value: facts.extraMoneyRouter.amount > 0 ? capitalize(facts.extraMoneyRouter.recommendation) : "Hold cash", tone: "info" },
    ...(facts.extraMoneyRouter.amount > 0
      ? [{ label: "Target", value: facts.extraMoneyRouter.targetLabel, tone: "info" as const }]
      : routerIsHoldingForBill
        ? [{ label: "Protecting", value: facts.extraMoneyRouter.targetLabel, tone: "info" as const }]
        : []),
  ];

  return {
    flowScore: {
      id: "flowScore",
      status: flowStatus,
      headline: `${facts.flowScore} - ${facts.flowLabel}`,
      whatIFound: facts.flowScoreDetails.topReason,
      whyItMatters: "This score uses only three things: your plan through payday, Must Pay money due through today, and Protected Days. Forecast confidence is shown separately and does not change the number.",
      nextAction: facts.flowScoreDetails.topAction,
      floPrompt: `Why is my Flow Score ${facts.flowScore}?`,
      sourceNumbers: [
        { label: "Flow Score", value: `${facts.flowScore}`, tone: flowStatus },
        ...facts.flowScoreComponents.map(component => ({
          label: component.label,
          value: `${component.earned}/${component.maximum}`,
          tone: component.earned === component.maximum ? "safe" as const : component.earned / component.maximum >= 0.6 ? "watch" as const : "risk" as const,
        })),
        { label: "Forecast confidence", value: input.forecastConfidence.label, tone: input.forecastConfidence.level === "high" ? "safe" : input.forecastConfidence.level === "medium" ? "watch" : "risk" },
      ],
    },
    safeCushion: {
      id: "safeCushion",
      status: facts.safeCushionDetails.status,
      headline: `Breathing Room: ${money(facts.safeCushionAmount)}`,
      whatIFound: facts.safeCushionDetails.topReason,
      whyItMatters: "This is the money I’m protecting for you. As it grows, FlowLedger can safely open more options for spending, debt payments, and savings.",
      nextAction: facts.safeCushionDetails.topAction,
      floPrompt: `Why is my breathing room ${money(facts.safeCushionAmount)}?`,
      sourceNumbers: [
        { label: "Tightest forecast point", value: `${money(facts.lowestBalance)} on ${lowestDate}`, tone: facts.lowestBalance < input.safetyFloor ? "watch" : "info" },
        { label: "Safety floor", value: money(input.safetyFloor), tone: "info" },
        { label: "Protected room", value: money(facts.safeCushionAmount), tone: facts.safeCushionDetails.status },
        { label: "Reserved plan", value: money(facts.safeCushionDetails.reservedAmount), tone: "info" },
      ],
    },
    purchaseDecision: {
      id: "purchaseDecision",
      status: purchaseStatus,
      headline: `Purchase Decision: ${capitalize(facts.purchaseDecision.action)}`,
      whatIFound: facts.purchaseDecision.detail,
      whyItMatters: "This keeps a purchase from using money that already belongs to bills, debt, goals, or your safety floor.",
      nextAction: facts.purchaseDecision.nextMove,
      floPrompt: "Can I afford this purchase?",
      sourceNumbers: [
        { label: "Safe now", value: money(facts.purchaseDecision.safeNowLimit), tone: purchaseStatus },
        { label: "Monthly free cash", value: money(facts.monthlyFreeCash), tone: facts.monthlyFreeCash > 0 ? "safe" : "risk" },
        { label: "Breathing room", value: money(facts.safeCushionAmount), tone: facts.safeCushionDetails.status },
        { label: "Safer date", value: facts.purchaseDecision.bestDay ? formatMonthDay(input, facts.purchaseDecision.bestDay) : "Not found", tone: facts.purchaseDecision.bestDay ? "info" : "watch" },
      ],
    },
    billPriority: {
      id: "billPriority",
      status: billStatus,
      headline: bill ? `Bill Priority: ${bill.name}` : "Bill Priority: On track",
      whatIFound: facts.billPriority.summary,
      whyItMatters: "Bills are normal. I show which one to handle first so the forecast stays prepared and cash is ready.",
      nextAction: facts.billPriority.nextMove,
      floPrompt: bill ? `Why is ${bill.name} my priority bill?` : "What bills need attention?",
      sourceNumbers: [
        { label: "Priority bill", value: bill?.name ?? "None", tone: billStatus },
        { label: "Unpaid amount", value: bill ? money(bill.amount) : money(0), tone: billStatus },
        { label: "Due date", value: bill ? formatMonthDay(input, bill.dueDay) : "None", tone: "info" },
        { label: "Ranked bills", value: `${facts.billPriority.bills.length}`, tone: facts.billPriority.bills.length ? "watch" : "safe" },
      ],
    },
    paydaySplit: {
      id: "paydaySplit",
      status: paydayStatus,
      headline: "Paycheck Plan",
      whatIFound: facts.paydaySplit.summary,
      whyItMatters: "This gives every paycheck a job: bills first, debt and goals next, then only the spending your cushion can handle.",
      nextAction: facts.paydaySplit.nextMove,
      floPrompt: "How should I split my next paycheck?",
      sourceNumbers: [
        { label: "Bills", value: money(facts.paydaySplit.dollars.bills), tone: "info" },
        { label: "Debt", value: money(facts.paydaySplit.dollars.debt), tone: facts.paydaySplit.dollars.debt > 0 ? "watch" : "info" },
        { label: "Savings", value: money(facts.paydaySplit.dollars.savings), tone: "safe" },
        { label: "Spending", value: money(facts.paydaySplit.dollars.spending), tone: paydayStatus },
      ],
    },
    cashFlowGap: {
      id: "cashFlowGap",
      status: gapStatus,
      headline: facts.cashFlowGap.startDay === facts.cashFlowGap.endDay && facts.cashFlowGap.startDay
        ? `Cash Flow Gap: ${formatMonthDay(input, facts.cashFlowGap.startDay)}`
        : "Cash Flow Gap",
      whatIFound: facts.cashFlowGap.detail,
      whyItMatters: "The tightest cash-flow days show where small timing changes can create more breathing room and help you move beyond paycheck-to-paycheck cycles.",
      nextAction: gapStatus === "safe" ? "Keep this schedule and review again after new bills or plans are added." : "Review the bills, plans, or debt moves around the tightest cash-flow stretch.",
      floPrompt: "How can I build more breathing room in my plan?",
      sourceNumbers: [
        { label: "Tightest point", value: money(facts.cashFlowGap.lowestBalance), tone: gapStatus },
        { label: "Safety floor", value: money(input.safetyFloor), tone: "info" },
        { label: "Start", value: facts.cashFlowGap.startDay ? formatMonthDay(input, facts.cashFlowGap.startDay) : "None", tone: "info" },
        { label: "End", value: facts.cashFlowGap.endDay ? formatMonthDay(input, facts.cashFlowGap.endDay) : "None", tone: "info" },
        ...(facts.cashFlowGap.causes.length
          ? [{ label: "Main pressure", value: facts.cashFlowGap.causes.map(cause => cause.label).join(", "), tone: "watch" as const }]
          : []),
      ],
    },
    debtPayoff: {
      id: "debtPayoff",
      status: debtStatus,
      headline: facts.debtPayoff.nextDebtName ? `Debt Payoff: ${facts.debtPayoff.nextDebtName}` : "Debt Payoff: Complete",
      whatIFound: facts.debtPayoff.detail,
      whyItMatters: facts.debtPayoff.whyItMatters,
      nextAction: facts.debtPayoff.nextMove,
      floPrompt: "Explain my debt payoff plan.",
      sourceNumbers: facts.debtPayoff.sourceNumbers,
    },
    spendingLimit: {
      id: "spendingLimit",
      status: facts.spendingLimits.status,
      headline: `Spending Pace: ${money(facts.spendingLimits.daily)}/day`,
      whatIFound: facts.spendingLimits.detail,
      whyItMatters: "This gives everyday spending a safe line so groceries, gas, and small purchases do not use the cushion before the lowest-balance day passes.",
      nextAction: facts.spendingLimits.status === "risk" ? "Pause extra spending until the forecast has room again." : "Use this as the flexible spending pace until the next paycheck or lowest-balance day.",
      floPrompt: "What can I spend until payday?",
      sourceNumbers: [
        { label: "Daily limit", value: money(facts.spendingLimits.daily), tone: facts.spendingLimits.status },
        { label: "Weekly limit", value: money(facts.spendingLimits.weekly), tone: facts.spendingLimits.status },
        { label: "Remaining days", value: `${facts.spendingLimits.remainingDays}`, tone: "info" },
        { label: "Decision room", value: money(facts.decisionRoom), tone: facts.decisionRoom > 0 ? "safe" : "risk" },
      ],
    },
    extraMoneyRouter: {
      id: "extraMoneyRouter",
      status: routerStatus,
      headline: routerHeadline,
      whatIFound: facts.extraMoneyRouter.detail,
      whyItMatters: "Every extra dollar needs a job. I protect the floor first, then choose debt, savings, bills, or cash based on what helps you escape paycheck-to-paycheck fastest.",
      nextAction: facts.extraMoneyRouter.nextMove,
      floPrompt: "Where should extra money go?",
      sourceNumbers: routerSourceNumbers,
    },
  };
}

function estimateMonthlyRequiredOutflow(input: AlgorithmSuiteInput) {
  const billTotalsByCategory = new Map<string, number>();
  const requiredBills = input.bills.filter(bill => isRequiredBill(bill.importance, bill.is_debt)).reduce((sum, bill) => {
    const amount = Math.max(0, bill.amount);
    const category = (bill.category || "Other").toLowerCase();
    billTotalsByCategory.set(category, (billTotalsByCategory.get(category) ?? 0) + amount);
    return sum + amount;
  }, 0);
  const essentialCategories = new Set([
    "food", "groceries", "transportation", "gas", "health", "medical", "childcare", "household",
  ]);
  const essentialFlexible = (input.categoryPlan ?? []).reduce((sum, row) => {
    const category = row.category.toLowerCase();
    if (!essentialCategories.has(category)) return sum;
    const planned = Math.max(0, row.budgeted, row.spent);
    const categoryBills = billTotalsByCategory.get(category) ?? 0;
    return sum + Math.max(0, planned - categoryBills);
  }, 0);
  const billBaseline = requiredBills > 0 ? requiredBills : Math.max(0, input.cashFlow.totalBillsDue);
  return roundCurrency(billBaseline + essentialFlexible);
}

function scoreIncomeStability(incomes: AlgorithmIncome[], transactions: AlgorithmTransaction[]) {
  if (!incomes.length) return { score: 20, label: "Not set up", detail: "Add recurring income so the forecast knows when money arrives." };
  const deposits = transactions
    .filter(transaction => transaction.amount > 0)
    .map(transaction => ({ date: transaction.date.slice(0, 10), amount: transaction.amount }))
    .sort((left, right) => left.date.localeCompare(right.date));

  if (deposits.length < 3) {
    return {
      score: 55,
      label: "Building history",
      detail: "Income is scheduled, but three or more actual deposits are needed to measure consistency.",
    };
  }

  const amounts = deposits.map(deposit => deposit.amount);
  const averageAmount = amounts.reduce((sum, amount) => sum + amount, 0) / amounts.length;
  const amountVariation = averageAmount > 0
    ? amounts.reduce((sum, amount) => sum + Math.abs(amount - averageAmount), 0) / amounts.length / averageAmount
    : 1;
  const gaps = deposits.slice(1).map((deposit, index) => {
    const previous = new Date(`${deposits[index].date}T00:00:00Z`).getTime();
    const current = new Date(`${deposit.date}T00:00:00Z`).getTime();
    return Math.max(0, Math.round((current - previous) / 86_400_000));
  });
  const averageGap = gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length);
  const gapVariation = averageGap > 0
    ? gaps.reduce((sum, gap) => sum + Math.abs(gap - averageGap), 0) / Math.max(1, gaps.length) / averageGap
    : 1;
  const score = clamp(Math.round(100 - amountVariation * 70 - gapVariation * 30), 0, 100);
  return {
    score,
    label: score >= 80 ? "Steady" : score >= 60 ? "Moderate" : "Variable",
    detail: score >= 80
      ? "Recent deposit dates and amounts look consistent."
      : "Recent deposits vary, so review the forecast when income arrives.",
  };
}

function findSubscriptionCreep(bills: AlgorithmBill[]) {
  const recurring = bills.filter(bill => bill.is_recurring && !bill.is_debt);
  const byCategory = new Map<string, AlgorithmBill[]>();
  recurring.forEach(bill => {
    const key = (bill.category || "Other").toLowerCase();
    byCategory.set(key, [...(byCategory.get(key) ?? []), bill]);
  });
  const stacked = Array.from(byCategory.entries())
    .filter(([, items]) => items.length >= 3)
    .map(([category, items]) => `${capitalize(category)} has ${items.length} recurring bills`);
  const duplicateAmounts = recurring
    .filter((bill, _index, all) => all.findIndex(other => Math.round(other.amount) === Math.round(bill.amount) && other.id !== bill.id) !== -1)
    .slice(0, 2)
    .map(bill => `${bill.name} matches another recurring amount`);
  const items = [...stacked, ...duplicateAmounts].slice(0, 3);
  return { count: items.length, items };
}

function findBillShock(bills: AlgorithmBill[], monthlyIncome: number) {
  const nonDebt = bills.filter(bill => !bill.is_debt && bill.amount > 0);
  const avg = nonDebt.length ? nonDebt.reduce((sum, bill) => sum + bill.amount, 0) / nonDebt.length : 0;
  const threshold = Math.max(avg * 1.75, monthlyIncome * 0.18, 250);
  const items = nonDebt.filter(bill => bill.amount >= threshold).sort((a, b) => b.amount - a.amount).slice(0, 3).map(bill => `${bill.name} is $${bill.amount.toFixed(0)}`);
  return { count: items.length, items };
}

function summarizeSpendingPattern(categoryPlan: AlgorithmCategoryRow[], transactions: AlgorithmTransaction[]) {
  const pressure = categoryPlan.filter(row => row.status !== "available");
  if (pressure.length) {
    const top = pressure.sort((a, b) => a.remaining - b.remaining)[0];
    return { topCategory: top.category, spikeCount: pressure.length, detail: top.remaining < 0 ? `${top.category} can come back into the plan by adding $${Math.abs(top.remaining).toFixed(0)} of room.` : `${top.category} has $${Math.abs(top.remaining).toFixed(0)} left.` };
  }
  const spendByCategory = new Map<string, number>();
  transactions.filter(tx => tx.amount < 0).forEach(tx => {
    const category = tx.category || "Other";
    spendByCategory.set(category, (spendByCategory.get(category) ?? 0) + Math.abs(tx.amount));
  });
  const top = Array.from(spendByCategory.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;
  return { topCategory: top?.[0] ?? null, spikeCount: 0, detail: top ? `${top[0]} is the largest spending area this month.` : "No spending pattern detected yet." };
}

function buildGoalAcceleration(goals: AlgorithmGoal[], safeCushion: number) {
  const openSavings = goals
    .filter(goal => goal.goal_type === "savings" && goal.target_amount > goal.current_amount)
    .sort((a, b) => (a.target_amount - a.current_amount) - (b.target_amount - b.current_amount));
  const goal = openSavings[0] ?? null;
  const amount = goal ? roundCurrency(Math.min(Math.max(0, safeCushion * 0.25), goal.target_amount - goal.current_amount)) : 0;
  return {
    amount,
    goalName: goal?.name ?? null,
    detail: goal && amount > 0 ? `$${amount.toFixed(0)} extra would speed up ${goal.name}.` : "No safe goal acceleration available yet.",
  };
}

function findCashFlowGap(balances: AlgorithmDailyBalance[], safetyFloor: number, input: AlgorithmSuiteInput): AlgorithmSuiteResult["cashFlowGap"] {
  const sorted = balances.slice().sort((a, b) => a.day - b.day);
  const lowest = minBy(sorted, day => day.balance);
  let startDay: number | null = null;
  let endDay: number | null = null;
  let currentStart: number | null = null;
  let bestLength = 0;
  sorted.forEach(day => {
    if (day.balance < safetyFloor + STABILITY_POLICY.cashFlowGapBuffer) {
      if (currentStart === null) currentStart = day.day;
      const length = day.day - currentStart + 1;
      if (length >= bestLength) {
        bestLength = length;
        startDay = currentStart;
        endDay = day.day;
      }
    } else {
      currentStart = null;
    }
  });
  const stretchLabel = startDay && endDay
    ? startDay === endDay
      ? formatMonthDay(input, startDay)
      : `${formatMonthDay(input, startDay)} through ${formatMonthDay(input, endDay)}`
    : null;
  const causes = findCashFlowGapCauses(input, startDay, endDay);
  const causeLabel = causes.length
    ? ` Main pressure: ${causes.map(cause => `${cause.label} ${money(cause.amount)}`).join(", ")}.`
    : "";
  return {
    startDay,
    endDay,
    lowestBalance: lowest?.balance ?? 0,
    detail: stretchLabel
      ? startDay === endDay
        ? `Tightest point in your cash flow is ${stretchLabel}.${causeLabel}`
        : `Tightest cash-flow stretch runs ${stretchLabel}.${causeLabel}`
      : "Your current schedule keeps steady breathing room throughout the forecast.",
    causes,
  };
}

function findCashFlowGapCauses(input: AlgorithmSuiteInput, startDay: number | null, endDay: number | null) {
  if (!startDay || !endDay) return [];
  const inWindow = (day: number) => day >= startDay && day <= endDay;
  const billCauses = input.bills
    .filter(bill => inWindow(bill.due_day))
    .map(bill => ({
      label: bill.name,
      amount: roundCurrency(Math.max(0, bill.amount - (bill.paidAmount ?? 0))),
      type: bill.is_debt ? "debt" as const : "bill" as const,
    }))
    .filter(cause => cause.amount > 0);
  const spendingCauses = input.transactions
    .filter(tx => tx.amount < 0 && inWindow(dayFromDateString(tx.date, input) ?? -1))
    .map(tx => ({
      label: tx.note || tx.category || "Spending",
      amount: roundCurrency(Math.abs(tx.amount)),
      type: "spending" as const,
    }));
  return [...billCauses, ...spendingCauses]
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label))
    .slice(0, 3);
}

function dayFromDateString(date: string, input: Pick<AlgorithmSuiteInput, "month" | "year">) {
  const match = /(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return null;
  if (Number(match[1]) !== input.year || Number(match[2]) !== input.month + 1) return null;
  return Number(match[3]);
}

function findPlanDelayDay(balances: AlgorithmDailyBalance[], safetyFloor: number) {
  const day = balances.find(item => item.balance >= safetyFloor + STABILITY_POLICY.saferPurchaseBuffer);
  return day?.day ?? null;
}

function buildSmartReminders(lowBalance: AlgorithmSuiteResult["lowBalanceWarning"], bills: AlgorithmSuiteResult["billPriority"]["bills"], goalName: string | null, input: AlgorithmSuiteInput) {
  const reminders: string[] = [];
  if (lowBalance.status !== "safe" && lowBalance.day) reminders.push(`Build more breathing room before ${formatMonthDay(input, lowBalance.day)}.`);
  bills.slice(0, 2).forEach(bill => reminders.push(`Confirm ${bill.name} before ${formatMonthDay(input, bill.dueDay)}.`));
  if (goalName) reminders.push(`Check if extra savings can go to ${goalName}.`);
  return reminders.slice(0, 4);
}

function buildSafeCushionDetails(
  input: AlgorithmSuiteInput,
  facts: {
    safeCushionAmount: number;
    lowestBalance: number;
    lowestDay: number | null;
    lowBalanceWarning: AlgorithmSuiteResult["lowBalanceWarning"];
  },
): Omit<AlgorithmSuiteResult["safeCushion"], "amount"> {
  const remainingBills = Math.max(0, input.cashFlow.totalBillsDue - input.cashFlow.totalPaid);
  const plannedOutflow = Math.max(0, -input.cashFlow.netTransactions) + Math.max(0, input.cashFlow.goalAllocations);
  const reservedAmount = roundCurrency(remainingBills + plannedOutflow);
  const lowestLabel = facts.lowestDay ? formatMonthDay(input, facts.lowestDay) : "the tightest forecast point";
  const floorGap = roundCurrency(facts.lowestBalance - input.safetyFloor);
  const status: AlgorithmSuiteResult["safeCushion"]["status"] = facts.safeCushionAmount <= 0
    ? "risk"
    : facts.safeCushionAmount < STABILITY_POLICY.watchCushion
      ? "watch"
      : "safe";
  const label = status === "safe" ? "strong cushion" : status === "watch" ? "growing cushion" : "ready to build";
  const reservedLabel = reservedAmount > 0
    ? `$${reservedAmount.toFixed(0)} is already reserved for bills, spending, and goals in this month.`
    : "No remaining planned outflow is reserved in this month.";
  const compactReason = status === "safe"
    ? `${lowestLabel} stays protected`
    : status === "watch"
      ? `Build room by ${lowestLabel}`
      : `Protect the floor by ${lowestLabel}`;
  const calendarHint = facts.lowestDay
    ? `Forecast will point you to ${formatMonthDay(input, facts.lowestDay)}, where an adjustment can create the most breathing room.`
    : "Forecast will show the first date where an adjustment can strengthen your cushion.";
  const savingsHeld = input.dailyBalances.find(day => day.day === input.todayDay)?.reservedForSnowball ?? 0;
  const topReason = savingsHeld > 0
    ? `$${savingsHeld.toFixed(2)} in bill savings is set aside for your snowball. Safe to spend already accounts for that money.`
    : status === "safe"
    ? `Your tightest forecast point stays $${facts.safeCushionAmount.toFixed(0)} above the $${input.safetyFloor.toFixed(0)} floor.`
    : status === "watch"
      ? `Your plan keeps $${facts.safeCushionAmount.toFixed(0)} of breathing room above the $${input.safetyFloor.toFixed(0)} floor at its tightest point.`
      : facts.lowBalanceWarning.message;
  const topAction = status === "safe"
    ? "Use this as the limit before adding new spending, extra debt payments, or savings moves."
    : status === "watch"
      ? "Keep extra money available through the tightest forecast date, or choose a date that builds more room."
      : "Protect the floor now, then use Forecast to find the bill, plan, or debt move that can create more room.";
  return {
    label,
    status,
    lowestBalance: roundCurrency(facts.lowestBalance),
    lowestDay: facts.lowestDay,
    safetyFloor: input.safetyFloor,
    reservedAmount,
    reservedLabel,
    compactReason,
    calendarHint,
    topReason,
    topAction,
    breakdownItems: [
      { label: "Safe amount", value: `$${facts.safeCushionAmount.toFixed(0)}`, tone: status },
      { label: "Tightest forecast point", value: `$${facts.lowestBalance.toFixed(0)}${facts.lowestDay ? ` ${formatMonthDay(input, facts.lowestDay)}` : ""}`, tone: facts.lowestBalance < input.safetyFloor ? "risk" : "info" },
      { label: "Safety floor", value: `$${input.safetyFloor.toFixed(0)}`, tone: "info" },
      { label: "Room vs floor", value: floorGap >= 0 ? `+$${floorGap.toFixed(0)}` : `-$${Math.abs(floorGap).toFixed(0)}`, tone: floorGap > STABILITY_POLICY.watchCushion ? "safe" : floorGap > 0 ? "watch" : "risk" },
      { label: "Reserved plan", value: `$${reservedAmount.toFixed(0)}`, tone: reservedAmount > facts.safeCushionAmount ? "watch" : "info" },
    ],
  };
}

function buildFlowScoreDetails(
  input: AlgorithmSuiteInput,
  facts: {
    overdueBillsCount: number;
    lowBalanceWarning: AlgorithmSuiteResult["lowBalanceWarning"];
    stability: StabilityProgress;
    components: FlowScoreComponent[];
    coverageWindowLabel: string;
    safeCoverageDays: number;
    coverageDays: number;
    requiredAmountDue: number;
    requiredAmountCovered: number;
  },
) {
  const positiveFactors: string[] = [];
  const negativeFactors: string[] = [];
  const breakdownItems: AlgorithmSuiteResult["flowScore"]["breakdownItems"] = [];

  const coverageComponent = facts.components.find(component => component.id === "planCoverage")!;
  const mustPayComponent = facts.components.find(component => component.id === "requiredPayments")!;
  const backupComponent = facts.components.find(component => component.id === "backupProgress")!;

  if (facts.coverageDays === 0) {
    negativeFactors.push("Add planned income and bills so FlowLedger can measure the plan through payday.");
  } else if (coverageComponent.earned === coverageComponent.maximum) {
    positiveFactors.push(`Every forecast day is protected ${facts.coverageWindowLabel}.`);
  } else {
    negativeFactors.push(`${facts.safeCoverageDays}/${facts.coverageDays} forecast days protect your safety floor ${facts.coverageWindowLabel}; each additional protected day raises this part of the score.`);
  }
  if (facts.requiredAmountDue <= 0.005) {
    positiveFactors.push("Must Pay money due through today is current.");
  } else if (facts.requiredAmountCovered + 0.005 >= facts.requiredAmountDue) {
    positiveFactors.push(`All $${facts.requiredAmountDue.toFixed(2)} of Must Pay money due through today is covered.`);
  } else {
    negativeFactors.push(`$${facts.requiredAmountCovered.toFixed(2)} of $${facts.requiredAmountDue.toFixed(2)} in Must Pay money due through today is covered.`);
  }
  if (facts.stability.protectedDays >= STABILITY_POLICY.freedomGoalDays) {
    positiveFactors.push("A 180-day Must Pay backup is protected.");
  } else {
    negativeFactors.push(`${facts.stability.protectedDays} Protected Days are in place; the next milestone is ${facts.stability.nextMilestone}.`);
  }

  facts.components.forEach(component => breakdownItems.push({
    label: component.label,
    value: `${component.earned}/${component.maximum}`,
    tone: component.earned === component.maximum
      ? "safe"
      : component.earned / component.maximum >= 0.6
        ? "watch"
        : "risk",
  }));

  const topReason = negativeFactors[0] ?? positiveFactors[0] ?? "Your plan has enough information for a basic Flow Score.";
  const topAction = flowScoreAction({
    coverageComplete: coverageComponent.earned === coverageComponent.maximum,
    mustPayComplete: mustPayComponent.earned === mustPayComponent.maximum,
    backupComplete: backupComponent.earned === backupComponent.maximum,
    lowBalanceWarning: facts.lowBalanceWarning,
    overdueBillsCount: facts.overdueBillsCount,
    backupAction: facts.stability.nextAction,
  }, input);

  return {
    topReason,
    topAction,
    positiveFactors: positiveFactors.slice(0, 3),
    negativeFactors: negativeFactors.slice(0, 3),
    breakdownItems,
  };
}

function flowScoreAction(
  facts: {
    coverageComplete: boolean;
    mustPayComplete: boolean;
    backupComplete: boolean;
    lowBalanceWarning: AlgorithmSuiteResult["lowBalanceWarning"];
    overdueBillsCount: number;
    backupAction: string;
  },
  input: AlgorithmSuiteInput,
) {
  if (!facts.coverageComplete && facts.lowBalanceWarning.day) return `Open ${formatMonthDay(input, facts.lowBalanceWarning.day)} to see how you can protect another forecast day.`;
  if (!facts.coverageComplete) return "Open Forecast to protect the next day that needs more breathing room.";
  const priorityBill = prioritizeBills(input.bills, input.todayDay, input.safetyFloor, facts.lowBalanceWarning.day, input).bills[0];
  if (!facts.mustPayComplete && priorityBill) return `Review ${priorityBill.name} first.`;
  if (!facts.mustPayComplete || facts.overdueBillsCount > 0) return "Review the next Must Pay item first.";
  if (!facts.backupComplete) return facts.backupAction;
  return "No action needed right now.";
}

function buildInsights(
  facts: {
    flowScore: number;
    flowGrade: string;
    flowLabel: string;
    safeCushionAmount: number;
    lowBalanceWarning: AlgorithmSuiteResult["lowBalanceWarning"];
    billPriority: AlgorithmSuiteResult["billPriority"];
    extraMoneyAmount: number;
    extraMoneyRecommendation: "debt" | "savings" | "bill" | "available";
    spendingLimits: { daily: number; weekly: number };
    subscriptionCreep: { count: number; items: string[] };
    billShock: { count: number; items: string[] };
  },
): AlgorithmInsight[] {
  const insights: AlgorithmInsight[] = [
    {
      id: "flowScore",
      algorithm: "Flow Score",
      title: `${facts.flowScore} · ${facts.flowLabel}`,
      detail: "Plan health uses payday coverage, Must Pay money, and Protected Days.",
      tone: facts.flowScore >= 75 ? "safe" : facts.flowScore >= 40 ? "watch" : "risk",
    },
    {
      id: "safeCushion",
      algorithm: "Breathing Room",
      title: `$${facts.safeCushionAmount.toFixed(0)} safe cushion`,
      detail: facts.safeCushionAmount > 0 ? "This is the current extra room above your floor." : "No safe cushion is available yet.",
      tone: facts.safeCushionAmount > STABILITY_POLICY.watchCushion ? "safe" : facts.safeCushionAmount > 0 ? "watch" : "risk",
    },
  ];
  if (facts.lowBalanceWarning.status !== "safe") {
    insights.push({
      id: "lowBalanceWarning",
      algorithm: "Breathing Room Builder",
      title: "Build more breathing room",
      detail: facts.lowBalanceWarning.message,
      tone: facts.lowBalanceWarning.status === "risk" ? "risk" : "watch",
    });
  }
  const priority = facts.billPriority.bills[0];
  if (priority) {
    insights.push({
      id: "billPriority",
      algorithm: "Bill Priority",
      title: `${priority.name} is priority #1`,
      detail: `$${priority.amount.toFixed(0)} ${priority.reason}.`,
      tone: priority.score >= 65 ? "risk" : priority.score >= 40 ? "watch" : "info",
    });
  }
  if (facts.extraMoneyAmount > 0) {
    insights.push({
      id: "extraMoneyRouter",
      algorithm: "Next Dollar",
      title: `$${facts.extraMoneyAmount.toFixed(0)} can be routed safely`,
      detail: facts.extraMoneyRecommendation === "debt"
        ? "Debt payoff is the best first route while the safety floor stays protected."
        : facts.extraMoneyRecommendation === "bill"
          ? "Upcoming bills should be protected before extra spending."
          : facts.extraMoneyRecommendation === "savings"
            ? "Savings is a safe route after bills and the floor are protected."
            : "Keeping it available is safest right now.",
      tone: "safe",
    });
  }
  if (facts.spendingLimits.daily > 0) {
    insights.push({
      id: "spendingLimit",
      algorithm: "Spending Pace",
      title: `$${facts.spendingLimits.daily.toFixed(0)}/day safe spending`,
      detail: `Weekly safe limit is about $${facts.spendingLimits.weekly.toFixed(0)}.`,
      tone: "info",
    });
  }
  if (facts.subscriptionCreep.count) {
    insights.push({
      id: "subscriptionCreep",
      algorithm: "Subscription Creep",
      title: "Recurring stack detected",
      detail: facts.subscriptionCreep.items[0],
      tone: "watch",
    });
  }
  if (facts.billShock.count) {
    insights.push({
      id: "billShock",
      algorithm: "Bill Shock",
      title: "Bill shock watch",
      detail: facts.billShock.items[0],
      tone: "watch",
    });
  }
  return insights;
}

function scoreGrade(score: number) {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 60) return "C";
  if (score >= 40) return "D";
  return "F";
}

function minBy<T>(items: T[], selector: (item: T) => number): T | null {
  return items.reduce<T | null>((best, item) => !best || selector(item) < selector(best) ? item : best, null);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function roundCurrency(value: number) {
  return Math.round(value * 100) / 100;
}

function money(value: number) {
  const rounded = roundCurrency(value);
  const sign = rounded < 0 ? "-" : "";
  return `${sign}$${Math.abs(rounded).toFixed(Math.abs(rounded) >= 100 || Number.isInteger(rounded) ? 0 : 2)}`;
}

function statusFromScore(score: number): AlgorithmStatus {
  if (score >= 75) return "safe";
  if (score >= 40) return "watch";
  return "risk";
}

const MONTH_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatMonthDay(input: Pick<AlgorithmSuiteInput, "month" | "year">, day: number | null | undefined) {
  if (!day) return "the tightest forecast point";
  return `${MONTH_FULL[input.month] ?? "Month"} ${day}, ${input.year}`;
}

function capitalize(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}
