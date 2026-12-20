import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { purchaseOutlook } from "./purchaseOutlook";
import type { FinancialEvent } from "./forecast";
import {
  buildCanonicalPlanSimulationBaseline,
  debtPayoffCadenceForMonth,
  decodePlanSimulationChanges,
  firstNegativeBalanceDay,
  normalizePlanSimulationRow,
  planSimulationStorageKey,
  planSimulationStoragePrefix,
  projectPlanSimulation,
  recurringSimulationDates,
  simulationPauseChoices,
  type CanonicalPlanSimulationDay,
  type PlanSimulationChange,
  type PlanSimulationReferences,
} from "./planSimulator";

function event(input: Partial<FinancialEvent> & Pick<FinancialEvent, "id" | "date" | "amount">): FinancialEvent {
  return {
    sourceType: "bill",
    sourceId: "bill-1",
    kind: "bill",
    status: "scheduled",
    name: "Bill",
    ...input,
  };
}

function baselineDays(): CanonicalPlanSimulationDay[] {
  return [
    { date: "2026-08-12", inflow: 1000, outflow: 100, net: 900, balance: 1900, events: [event({ id: "income:income-1:1", sourceType: "income", sourceId: "income-1", kind: "scheduled_income", date: "2026-08-12", amount: 1000, name: "Pay" }), event({ id: "bill:bill-1:1", date: "2026-08-12", amount: -100 })] },
    { date: "2026-08-13", inflow: 0, outflow: 0, net: 0, balance: 1900, events: [] },
    { date: "2026-08-14", inflow: 0, outflow: 0, net: 0, balance: 1900, events: [] },
    { date: "2026-08-15", inflow: 500, outflow: 80, net: 420, balance: 2320, events: [event({ id: "income:income-1:2", sourceType: "income", sourceId: "income-1", kind: "scheduled_income", date: "2026-08-15", amount: 500, name: "Pay" }), event({ id: "bill:bill-1:2", date: "2026-08-15", amount: -80 })] },
    { date: "2026-08-16", inflow: 0, outflow: 0, net: 0, balance: 2320, events: [] },
  ];
}

const references = {
  incomes: [{ id: "income-1", name: "Pay", amount: 500 }],
  bills: [{ id: "bill-1", name: "Bill", amount: 100, frequency: "monthly" as const, isDebt: false }],
  debts: [
    { id: "camera", name: "Camera", balance: 42.81, minimum: 103, apr: 0, dueDay: 11, included: true },
    { id: "concert", name: "Concert", balance: 60.19, minimum: 35, apr: 0, dueDay: 29, included: true },
  ],
  debtMethod: "snowball" as const,
};
const metrics = { flowScore: 85, flowScoreRequiredAmountDue: 500, flowScoreRequiredAmountCovered: 500, protectedDays: 18, requiredMonthlyOutflow: 1000, forecastConfidence: "high" as const, currentDebtFreeDate: "2026-11" };

test("recurring additions require an actual occurrence in the working forecast", () => {
  const days = baselineDays();
  const input = { baseline: { days, startDate: days[0].date, endDate: days.at(-1)!.date, openingBalance: 1000 }, references, metrics, safetyFloor: 0 };
  for (const type of ["income_add", "bill_add"] as const) {
    const apply = (startDate: string) => projectPlanSimulation({ ...input, changes: [{ id: "change", type, name: "Example", frequency: "monthly", amount: 20, startDate }] });
    for (const date of ["2026-09-12", "2026-07-17"]) {
      const result = apply(date);
      assert.equal(result.complete, false);
      assert.deepEqual(result.issues.map(issue => issue.changeId), ["change"]);
      assert.match(result.issues[0].message, /forecast range/);
      assert.equal(result.endingBalance, 2320);
      assert.equal(result.requiredMonthlyOutflow, 1000);
    }
    for (const date of ["2026-07-12", "2026-08-16"]) {
      const result = apply(date);
      assert.equal(result.complete, true);
      assert.equal(result.endingBalance, type === "income_add" ? 2340 : 2300);
      assert.equal(result.requiredMonthlyOutflow, type === "income_add" ? 1000 : 1020);
    }
  }
});

test("strictly decodes every supported version-one change and rejects loose or duplicate definitions", () => {
  const changes: PlanSimulationChange[] = [
    { id: "1", type: "income_add", name: "Side job", amount: 100, frequency: "weekly", startDate: "2026-08-12" },
    { id: "2", type: "income_edit", incomeId: "income-1", amount: 550, effectiveDate: "2026-08-12" },
    { id: "3", type: "income_pause", incomeId: "income-1", effectiveDate: "2026-09-01" },
    { id: "4", type: "income_once", name: "Refund", amount: 30, date: "2026-08-14" },
    { id: "5", type: "bill_add", name: "Storage", amount: 25, frequency: "monthly", startDate: "2026-08-13" },
    { id: "6", type: "bill_edit", billId: "bill-1", amount: 90, effectiveDate: "2026-08-12" },
    { id: "7", type: "bill_pause", billId: "bill-1", effectiveDate: "2026-09-01" },
    { id: "8", type: "bill_move", billId: "bill-1", occurrenceDate: "2026-08-15", newDate: "2026-08-16" },
    { id: "9", type: "spending_once", name: "Trip", amount: 200, date: "2026-08-14" },
    { id: "10", type: "savings_once", name: "Emergency fund", amount: 50, date: "2026-08-14" },
    { id: "11", type: "debt_extra", amount: 100, date: "2026-08-14" },
    { id: "12", type: "debt_payoff", debtId: "concert", date: "2026-08-14" },
  ];
  assert.deepEqual(decodePlanSimulationChanges(changes), changes);
  assert.equal(decodePlanSimulationChanges([{ ...changes[0], unexpected: true }]), null);
  assert.equal(decodePlanSimulationChanges([changes[0], { ...changes[0] }]), null);
  assert.equal(decodePlanSimulationChanges([{ id: "bad", type: "income_once", name: "Bad", amount: 1, date: "2026-02-31" }]), null);
  assert.equal(normalizePlanSimulationRow({ id: "s", household_id: "h", name: "Test", horizon_months: 6, changes, schema_version: 1, version: 0 }), null);
  assert.equal(normalizePlanSimulationRow({ id: "s", household_id: "h", name: "Test", horizon_months: 6, changes, schema_version: 2, version: 1 })?.invalidDefinition, true);
});

test("recurrence clamps month end, handles leap year, and preserves weekly cadence", () => {
  assert.deepEqual(recurringSimulationDates("2028-01-31", "2028-03-31", "monthly"), ["2028-01-31", "2028-02-29", "2028-03-31"]);
  assert.deepEqual(recurringSimulationDates("2026-01-31", "2026-04-30", "quarterly"), ["2026-01-31", "2026-04-30"]);
  assert.deepEqual(recurringSimulationDates("2026-08-12", "2026-08-26", "weekly"), ["2026-08-12", "2026-08-19", "2026-08-26"]);
});

test("yearly simulation dates retain the anniversary and recover leap day without monthly payments", () => {
  assert.deepEqual(recurringSimulationDates("2027-01-15", "2028-01-15", "yearly"), ["2027-01-15", "2028-01-15"]);
  assert.deepEqual(recurringSimulationDates("2028-02-29", "2032-02-29", "yearly"), ["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
  assert.deepEqual(recurringSimulationDates("2026-11-06", "2027-11-05", "yearly"), ["2026-11-06"]);
  assert.deepEqual(recurringSimulationDates("2026-11-06", "2027-11-06", "yearly"), ["2026-11-06", "2027-11-06"]);
  assert.deepEqual(recurringSimulationDates("", "2027-11-06", "yearly"), []);
  const annual = { id: "annual", type: "bill_add", name: "Insurance", amount: 600, frequency: "yearly", startDate: "2026-11-06" };
  assert.deepEqual(decodePlanSimulationChanges([annual]), [annual]);
  for (const startDate of ["", "2027-02-29", "tomorrow"]) assert.equal(decodePlanSimulationChanges([{ ...annual, startDate }]), null);
  assert.equal(decodePlanSimulationChanges([{ ...annual, type: "income_add" }]), null);
  assert.equal(decodePlanSimulationChanges([{ ...annual, type: "debt_add", balance: 1200, apr: 0 }]), null);
});

test("a yearly hypothetical bill charges the full amount only on each anniversary", () => {
  const days: CanonicalPlanSimulationDay[] = [];
  for (const cursor = new Date("2026-11-01T00:00:00Z"); cursor.toISOString().slice(0, 10) <= "2027-11-30"; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    days.push({ date: cursor.toISOString().slice(0, 10), inflow: 0, outflow: 0, net: 0, balance: 2000, events: [] });
  }
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-11-01", endDate: "2027-11-30", openingBalance: 2000, days },
    changes: [{ id: "annual", type: "bill_add", name: "Insurance", amount: 600, frequency: "yearly", startDate: "2026-11-06" }],
    references: { ...references, debts: [] }, metrics, safetyFloor: 0,
  });
  assert.deepEqual(result.days.flatMap(day => day.events.map(item => [item.date, item.amount])), [["2026-11-06", -600], ["2027-11-06", -600]]);
  assert.equal(result.endingBalance, 800);
  assert.equal(result.requiredMonthlyOutflow, metrics.requiredMonthlyOutflow + 600);
  assert.equal(result.complete, true);
  assert.deepEqual(days.flatMap(day => day.events), [], "the canonical baseline remains unchanged");
});

test("zero-change baseline exactly preserves canonical Forecast totals, event dates, and balances", () => {
  const source = baselineDays();
  const baseline = buildCanonicalPlanSimulationBaseline({
    startDate: "2026-08-12",
    horizonMonths: 3,
    getDailyBalances: (month, year) => month === 7 && year === 2026
      ? source.map(day => ({ day: Number(day.date.slice(8)), net: day.net, balance: day.balance, projectedInflow: day.inflow, projectedOutflow: day.outflow, events: day.events }))
      : [],
  });
  const result = projectPlanSimulation({ baseline: { ...baseline, endDate: "2026-08-16" }, changes: [], references, metrics, safetyFloor: 200 });
  assert.deepEqual(result.days.map(day => ({ date: day.date, net: day.net, balance: day.balance })), source.map(day => ({ date: day.date, net: day.net, balance: day.balance })));
  assert.equal(result.flowScore, metrics.flowScore);
  assert.equal(result.protectedDays, 18);
  assert.equal(result.endingBalance, 2320);
});

test("all hypothetical cash changes overlay cloned Forecast days without mutating the live baseline", () => {
  const days = baselineDays();
  const original = structuredClone(days);
  const changes: PlanSimulationChange[] = [
    { id: "income-edit", type: "income_edit", incomeId: "income-1", amount: 600, effectiveDate: "2026-08-15" },
    { id: "bill-edit", type: "bill_edit", billId: "bill-1", amount: 60, effectiveDate: "2026-08-15" },
    { id: "spend", type: "spending_once", name: "Trip", amount: 200, date: "2026-08-14" },
    { id: "save", type: "savings_once", name: "Emergency", amount: 50, date: "2026-08-14" },
    { id: "debt", type: "debt_extra", amount: 500, date: "2026-08-14" },
  ];
  // These baseline days have no required debt rows: isolate hypothetical extra
  // cash from the required-payment lifecycle exercised by the debt tests.
  const extraOnlyReferences = { ...references, debts: references.debts.map(debt => ({ ...debt, minimum: 0 })) };
  const result = projectPlanSimulation({ baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days }, changes, references: extraOnlyReferences, metrics, safetyFloor: 200 });
  assert.deepEqual(days, original);
  assert.equal(result.savingsAdded, 50);
  assert.equal(result.debtExtraApplied, 103);
  assert.deepEqual(result.debtAllocations.map(item => [item.billId, item.amount]), [["camera", 42.81], ["concert", 60.19]]);
  assert.equal(result.days.find(day => day.date === "2026-08-15")?.net, 540);
  assert.equal(result.complete, true);
});

test("extra debt uses the debt remaining after earlier canonical payments and keeps cash equal to allocations", () => {
  const days = baselineDays();
  days[0].events.push(event({
    id: "camera-required",
    sourceType: "extra_payment",
    sourceId: "camera",
    kind: "debt_payment",
    debtPlanSource: "canonical",
    debtTargetBillId: "camera",
    date: "2026-08-12",
    amount: -42.81,
  }));
  days[0].outflow += 42.81;
  days[0].net -= 42.81;
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days },
    changes: [{ id: "debt", type: "debt_extra", amount: 500, date: "2026-08-14" }],
    references,
    metrics,
    safetyFloor: 200,
  });
  assert.equal(result.debtExtraApplied, 60.19);
  assert.deepEqual(result.debtAllocations.map(item => [item.billId, item.amount]), [["concert", 60.19]]);
  assert.equal(result.days.find(day => day.date === "2026-08-14")?.outflow, 60.19);
});

test("negative balance alert selects the first projected day and preserves the exact amount", () => {
  const days = [
    { date: "2026-09-01", balance: 12.5 },
    { date: "2026-09-02", balance: -0.01 },
    { date: "2026-09-03", balance: -100 },
  ];
  assert.deepEqual(firstNegativeBalanceDay(days), { date: "2026-09-02", balance: -0.01 });
  assert.equal(firstNegativeBalanceDay([{ date: "2026-09-01", balance: 0 }]), null);
});

test("payoff cadence applies rollover once per month instead of once per occurrence", () => {
  assert.equal(debtPayoffCadenceForMonth({
    id: "weekly-card",
    name: "Weekly card",
    balance: 1_000,
    minimum: 10,
    monthlyRolloverExtra: 29,
    apr: 0,
    dueDay: 2,
    dayOfWeek: 0,
    frequency: "weekly",
    included: true,
  }, 7, 2026), 79);
});

test("targeted payoff closes only the selected open debt at its remaining balance", () => {
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days: baselineDays() },
    changes: [{ id: "payoff", type: "debt_payoff", debtId: "concert", date: "2026-08-14" }],
    references: { ...references, debts: references.debts.map(debt => ({ ...debt, minimum: 0 })) },
    metrics,
    safetyFloor: 200,
  });
  assert.equal(result.debtExtraApplied, 60.19);
  assert.deepEqual(result.debtAllocations, [{ changeId: "payoff", billId: "concert", billName: "Concert", amount: 60.19, date: "2026-08-14" }]);
  assert.equal(result.days.find(day => day.date === "2026-08-14")?.outflow, 60.19);
  assert.ok(result.days.find(day => day.date === "2026-08-14")?.events.some(item => item.name === "Pay off Concert"));
});

test("targeted payoff fails closed for a closed or missing debt", () => {
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days: baselineDays() },
    changes: [{ id: "payoff", type: "debt_payoff", debtId: "missing", date: "2026-08-14" }],
    references,
    metrics,
    safetyFloor: 200,
  });
  assert.equal(result.debtExtraApplied, 0);
  assert.equal(result.complete, false);
  assert.match(result.issues[0]?.message ?? "", /closed, inactive, or no longer exists/i);
});

test("actual, finalized, and pending occurrences are immutable and stale references need attention", () => {
  const days = baselineDays();
  days[0].events[0] = { ...days[0].events[0], status: "actual" };
  days[0].events[1] = { ...days[0].events[1], status: "pending" };
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days },
    changes: [
      { id: "income", type: "income_edit", incomeId: "income-1", amount: 700, effectiveDate: "2026-08-12" },
      { id: "bill", type: "bill_pause", billId: "missing", effectiveDate: "2026-08-12" },
      { id: "move", type: "bill_move", billId: "bill-1", occurrenceDate: "2026-08-12", newDate: "2026-08-14" },
    ],
    references,
    metrics,
    safetyFloor: 200,
  });
  assert.ok(result.days[0].events.some(item => item.id === "income:income-1:1"));
  assert.ok(result.days[0].events.some(item => item.id === "bill:bill-1:1"));
  assert.equal(result.complete, false);
  assert.equal(result.issues.length, 2);
});

test("saved definitions recompute against changed live balances and viewer drafts are household isolated", () => {
  const change: PlanSimulationChange = { id: "spend", type: "spending_once", name: "Trip", amount: 50, date: "2026-08-14" };
  const first = projectPlanSimulation({ baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days: baselineDays() }, changes: [change], references, metrics, safetyFloor: 200 });
  const updatedDays = baselineDays().map(day => ({ ...day, balance: day.balance + 100 }));
  const second = projectPlanSimulation({ baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1100, days: updatedDays }, changes: [change], references, metrics, safetyFloor: 200 });
  assert.equal(second.endingBalance - first.endingBalance, 100);
  assert.notEqual(planSimulationStorageKey("user", "household-a"), planSimulationStorageKey("user", "household-b"));
  assert.ok(planSimulationStorageKey("user", "household-a").startsWith(planSimulationStoragePrefix("user")));
});

test("future debt extras use their actual month in one comparable payoff engine", () => {
  const debtReferences: PlanSimulationReferences = {
    incomes: [],
    bills: [],
    debts: [{ id: "loan", name: "Loan", balance: 5000, minimum: 100, apr: 24, dueDay: 12, included: true, frequency: "monthly" }],
    debtMethod: "snowball",
    payoffStrategyExtrasByMonth: { "2026-11": 25, "2027-02": 40 },
  };
  const dates = ["2026-08-12", "2026-09-12", "2026-10-12", "2026-11-12", "2026-12-12", "2027-01-12", "2027-02-12", "2027-03-12", "2027-04-12", "2027-05-12", "2027-06-12", "2027-07-12"];
  let balance = 5000;
  const days = dates.map(date => {
    balance -= 100;
    return {
      date,
      inflow: 0,
      outflow: 100,
      net: -100,
      balance,
      events: [event({ id: `loan:${date}`, sourceType: "extra_payment", sourceId: "loan", kind: "debt_payment", debtPlanSource: "canonical", debtTargetBillId: "loan", date, amount: -100 })],
    } satisfies CanonicalPlanSimulationDay;
  });
  const baseline = { startDate: dates[0], endDate: dates.at(-1)!, openingBalance: 5000, days };
  const today = projectPlanSimulation({ baseline, changes: [{ id: "extra-now", type: "debt_extra", amount: 1000, date: "2026-08-12" }], references: debtReferences, metrics, safetyFloor: 200 });
  const monthSix = projectPlanSimulation({ baseline, changes: [{ id: "extra-later", type: "debt_extra", amount: 1000, date: "2027-01-12" }], references: debtReferences, metrics, safetyFloor: 200 });
  const multiple = projectPlanSimulation({ baseline, changes: [{ id: "extra-one", type: "debt_extra", amount: 400, date: "2026-08-12" }, { id: "extra-two", type: "debt_extra", amount: 600, date: "2027-01-12" }], references: debtReferences, metrics, safetyFloor: 200 });
  const baselineResult = projectPlanSimulation({ baseline, changes: [], references: debtReferences, metrics, safetyFloor: 200 });

  assert.equal(today.debtExtraApplied, 1000);
  assert.equal(monthSix.debtExtraApplied, 1000);
  assert.equal(multiple.debtExtraApplied, 1000);
  assert.ok(today.potentialDebtFreeDate && monthSix.potentialDebtFreeDate && today.potentialDebtFreeDate < monthSix.potentialDebtFreeDate);
  assert.deepEqual(multiple.debtAllocations.map(item => item.date), ["2026-08-12", "2027-01-12"]);
  assert.equal(baselineResult.payoffImpactMonths, 0);
  assert.equal(baselineResult.potentialDebtFreeDate, projectPlanSimulation({ baseline, changes: [{ id: "future-spend", type: "spending_once", name: "Later", amount: 1, date: "2027-01-12" }], references: debtReferences, metrics, safetyFloor: 200 }).potentialDebtFreeDate);
});

test("debt extras honor active dates while inactive balances remain available for later months", () => {
  const activeReferences: PlanSimulationReferences = {
    incomes: [],
    bills: [],
    debts: [
      { id: "ended", name: "Ended", balance: 10, minimum: 10, apr: 0, dueDay: 1, included: true, frequency: "monthly", endDate: "2026-07-31" },
      { id: "future", name: "Future", balance: 20, minimum: 0, apr: 0, dueDay: 12, included: true, frequency: "monthly", startDate: "2026-09-01" },
      { id: "active", name: "Active", balance: 100, minimum: 0, apr: 0, dueDay: 12, included: true, frequency: "monthly", startDate: "2026-01-01" },
    ],
    debtMethod: "snowball",
  };
  const baseline = { startDate: "2026-08-12", endDate: "2026-09-12", openingBalance: 1000, days: [
    { date: "2026-08-12", inflow: 0, outflow: 0, net: 0, balance: 1000, events: [] },
    { date: "2026-09-12", inflow: 0, outflow: 0, net: 0, balance: 1000, events: [] },
  ] };
  const result = projectPlanSimulation({
    baseline,
    changes: [
      { id: "aug-extra", type: "debt_extra", amount: 50, date: "2026-08-12" },
      { id: "sep-extra", type: "debt_extra", amount: 30, date: "2026-09-12" },
    ],
    references: activeReferences,
    metrics,
    safetyFloor: 200,
  });
  assert.deepEqual(result.debtAllocations.map(item => [item.changeId, item.billId, item.amount]), [
    ["aug-extra", "active", 50],
    ["sep-extra", "future", 20],
    ["sep-extra", "active", 10],
  ]);
  assert.ok(result.debtAllocations.every(item => item.billId !== "ended"));
});

test("payoff comparison waits for a future-start debt and never routes strategy money to an ended debt", () => {
  const payoffReferences: PlanSimulationReferences = {
    incomes: [], bills: [], debtMethod: "snowball", payoffStrategyExtrasByMonth: { "2026-08": 50 },
    debts: [
      { id: "ended", name: "Ended", balance: 10, minimum: 10, apr: 0, dueDay: 1, included: true, frequency: "monthly", endDate: "2026-07-31" },
      { id: "active", name: "Active", balance: 50, minimum: 0, apr: 0, dueDay: 12, included: true, frequency: "monthly" },
      { id: "future", name: "Future", balance: 100, minimum: 100, apr: 0, dueDay: 12, included: true, frequency: "monthly", startDate: "2026-09-01" },
    ],
  };
  const futurePayment = event({ id: "future-required", sourceType: "extra_payment", sourceId: "future", kind: "debt_payment", debtPlanSource: "canonical", debtTargetBillId: "future", date: "2026-09-12", amount: -100 });
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-09-12", openingBalance: 1000, days: [
      { date: "2026-08-12", inflow: 0, outflow: 0, net: 0, balance: 1000, events: [] },
      { date: "2026-09-12", inflow: 0, outflow: 100, net: -100, balance: 900, events: [futurePayment] },
    ] },
    changes: [], references: payoffReferences, metrics, safetyFloor: 200,
  });
  assert.equal(result.potentialDebtFreeDate, "2026-09");
});

test("future-only changes and longer horizons do not change current Flow Score or Protected Days", () => {
  const currentDay: CanonicalPlanSimulationDay = { date: "2026-08-12", inflow: 0, outflow: 0, net: 0, balance: 1900, events: [] };
  const futureDay: CanonicalPlanSimulationDay = { date: "2026-09-12", inflow: 0, outflow: 0, net: 0, balance: 1900, events: [] };
  const change: PlanSimulationChange = { id: "future", type: "spending_once", name: "Future purchase", amount: 900, date: futureDay.date };
  const short = projectPlanSimulation({ baseline: { startDate: currentDay.date, endDate: "2026-10-31", openingBalance: 1900, days: [currentDay, futureDay] }, changes: [change], references: { ...references, debts: [] }, metrics, safetyFloor: 200 });
  const long = projectPlanSimulation({ baseline: { startDate: currentDay.date, endDate: "2028-07-31", openingBalance: 1900, days: [currentDay, futureDay] }, changes: [change], references: { ...references, debts: [] }, metrics, safetyFloor: 200 });

  assert.equal(short.flowScore, metrics.flowScore);
  assert.equal(short.protectedDays, metrics.protectedDays);
  assert.equal(long.flowScore, short.flowScore);
  assert.equal(long.protectedDays, short.protectedDays);
});

test("simulator baseline uses only post-anchor projection events and cannot revive an absorbed plan", () => {
  const plannedBill = event({ id: "absorbed-bill", sourceType: "bill", sourceId: "bill-1", date: "2026-08-12", amount: -100 });
  const bankEvent = event({ id: "bank-anchor", sourceType: "reconciliation", sourceId: "2026-08-12", kind: "bank_adjustment", status: "actual", date: "2026-08-12", amount: -100 });
  const baseline = buildCanonicalPlanSimulationBaseline({
    startDate: "2026-08-12",
    horizonMonths: 3,
    getDailyBalances: () => [{ day: 12, net: -100, balance: 900, projectedInflow: 0, projectedOutflow: 100, events: [plannedBill], projectionEvents: [bankEvent] }],
  });
  assert.deepEqual(baseline.days[0].events.map(item => item.id), ["bank-anchor"]);
  const result = projectPlanSimulation({ baseline: { ...baseline, endDate: "2026-08-12" }, changes: [{ id: "pause", type: "bill_pause", billId: "bill-1", effectiveDate: "2026-08-12" }], references: { ...references, debts: [] }, metrics, safetyFloor: 200 });
  assert.equal(result.days[0].net, -100);
  assert.deepEqual(result.days[0].events.map(item => item.id), ["bank-anchor"]);
  assert.equal(result.complete, false);
});

test("partial settlements stay immutable while edits replace only the remaining occurrence", () => {
  const actualIncome = event({ id: "actual-income", sourceType: "transaction", sourceId: "tx-income", kind: "transaction_income", status: "actual", date: "2026-08-15", amount: 40 });
  const remainingIncome = event({ id: "remaining-income", sourceType: "income", sourceId: "income-1", kind: "scheduled_income", status: "scheduled", date: "2026-08-15", amount: 60, configuredOccurrenceAmount: 100, settledOccurrenceAmount: 40 });
  const actualBill = event({ id: "actual-bill", sourceType: "transaction", sourceId: "tx-bill", kind: "transaction_expense", status: "actual", date: "2026-08-15", amount: -30 });
  const remainingBill = event({ id: "remaining-bill", sourceType: "bill", sourceId: "bill-1", kind: "bill", status: "scheduled", date: "2026-08-15", amount: -70, configuredOccurrenceAmount: 100, settledOccurrenceAmount: 30 });
  const baseline = { startDate: "2026-08-12", endDate: "2026-08-15", openingBalance: 1000, days: [{ date: "2026-08-15", inflow: 100, outflow: 100, net: 0, balance: 1000, events: [actualIncome, remainingIncome, actualBill, remainingBill] }] };
  const edited = projectPlanSimulation({ baseline, changes: [{ id: "income-edit", type: "income_edit", incomeId: "income-1", amount: 120, effectiveDate: "2026-08-15" }, { id: "bill-edit", type: "bill_edit", billId: "bill-1", amount: 120, effectiveDate: "2026-08-15" }], references: { ...references, debts: [] }, metrics, safetyFloor: 200 });
  const editedEvents = edited.days[0].events;
  assert.equal(editedEvents.find(item => item.id === "actual-income")?.amount, 40);
  assert.equal(editedEvents.find(item => item.id === "actual-bill")?.amount, -30);
  assert.equal(editedEvents.find(item => item.sourceType === "income" && item.sourceId === "income-1")?.amount, 80);
  assert.equal(editedEvents.find(item => item.sourceType === "bill" && item.sourceId === "bill-1")?.amount, -90);
  assert.equal(edited.days[0].inflow, 120);
  assert.equal(edited.days[0].outflow, 120);
  assert.equal(edited.requiredMonthlyOutflow, 1020);

  const paused = projectPlanSimulation({ baseline, changes: [{ id: "income-pause", type: "income_pause", incomeId: "income-1", effectiveDate: "2026-08-15" }, { id: "bill-pause", type: "bill_pause", billId: "bill-1", effectiveDate: "2026-08-15" }], references: { ...references, debts: [] }, metrics, safetyFloor: 200 });
  assert.deepEqual(paused.days[0].events.map(item => item.id).sort(), ["actual-bill", "actual-income"]);
  assert.equal(paused.days[0].inflow, 40);
  assert.equal(paused.days[0].outflow, 30);
});

test("required outflow uses exact current occurrences, overrides, and only open mid-month events", () => {
  const billReferences: PlanSimulationReferences = {
    incomes: [], debts: [], debtMethod: "snowball",
    bills: [
      { id: "weekly", name: "Weekly", amount: 50, frequency: "weekly", isDebt: false, currentMonthConfiguredTotal: 250, currentMonthEffectiveTotal: 250, currentMonthOccurrenceCount: 5, currentMonthOpenOccurrenceCount: 3 },
      { id: "biweekly", name: "Biweekly", amount: 30, frequency: "biweekly", isDebt: false, currentMonthConfiguredTotal: 90, currentMonthEffectiveTotal: 90, currentMonthOccurrenceCount: 3, currentMonthOpenOccurrenceCount: 2 },
      { id: "override", name: "Override", amount: 100, frequency: "monthly", isDebt: false, currentMonthConfiguredTotal: 75, currentMonthEffectiveTotal: 75, currentMonthOccurrenceCount: 1, currentMonthOpenOccurrenceCount: 1 },
    ],
  };
  const makeDay = (date: string, events: FinancialEvent[]): CanonicalPlanSimulationDay => {
    const outflow = events.reduce((sum, item) => sum + Math.abs(item.amount), 0);
    return { date, inflow: 0, outflow, net: -outflow, balance: 2000 - outflow, events };
  };
  const days = [
    makeDay("2026-08-15", [event({ id: "weekly-15", sourceId: "weekly", date: "2026-08-15", amount: -50 }), event({ id: "biweekly-15", sourceId: "biweekly", date: "2026-08-15", amount: -30 })]),
    makeDay("2026-08-20", [event({ id: "override-20", sourceId: "override", date: "2026-08-20", amount: -75 })]),
    makeDay("2026-08-22", [event({ id: "weekly-22", sourceId: "weekly", date: "2026-08-22", amount: -50 })]),
    makeDay("2026-08-29", [event({ id: "weekly-29", sourceId: "weekly", date: "2026-08-29", amount: -50 }), event({ id: "biweekly-29", sourceId: "biweekly", date: "2026-08-29", amount: -30 })]),
    makeDay("2026-09-12", [event({ id: "weekly-september", sourceId: "weekly", date: "2026-09-12", amount: -50 })]),
  ];
  const baseline = { startDate: "2026-08-11", endDate: "2026-09-12", openingBalance: 2000, days };
  const edited = projectPlanSimulation({ baseline, changes: [
    { id: "weekly-edit", type: "bill_edit", billId: "weekly", amount: 60, effectiveDate: "2026-08-11" },
    { id: "biweekly-edit", type: "bill_edit", billId: "biweekly", amount: 40, effectiveDate: "2026-08-11" },
    { id: "override-edit", type: "bill_edit", billId: "override", amount: 100, effectiveDate: "2026-08-11" },
  ], references: billReferences, metrics, safetyFloor: 200 });
  assert.equal(edited.requiredMonthlyOutflow, 1075);

  const futureOnly = projectPlanSimulation({ baseline, changes: [{ id: "future-edit", type: "bill_edit", billId: "weekly", amount: 75, effectiveDate: "2026-09-01" }], references: billReferences, metrics, safetyFloor: 200 });
  assert.equal(futureOnly.requiredMonthlyOutflow, 1000);

  const paused = projectPlanSimulation({ baseline, changes: [{ id: "weekly-pause", type: "bill_pause", billId: "weekly", effectiveDate: "2026-08-11" }], references: billReferences, metrics, safetyFloor: 200 });
  assert.equal(paused.requiredMonthlyOutflow, 850);
});

test("new weekly and biweekly bills use five and three exact monthly occurrences", () => {
  const dates = ["2026-08-01", "2026-08-02", "2026-08-09", "2026-08-15", "2026-08-16", "2026-08-23", "2026-08-29", "2026-08-30"];
  const days = dates.map(date => ({ date, inflow: 0, outflow: 0, net: 0, balance: 2000, events: [] }));
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-01", endDate: "2026-08-31", openingBalance: 2000, days },
    changes: [
      { id: "weekly-add", type: "bill_add", name: "Weekly", amount: 50, frequency: "weekly", startDate: "2026-08-02" },
      { id: "biweekly-add", type: "bill_add", name: "Biweekly", amount: 30, frequency: "biweekly", startDate: "2026-08-01" },
    ],
    references: { incomes: [], bills: [], debts: [], debtMethod: "snowball" }, metrics, safetyFloor: 200,
  });
  assert.equal(result.requiredMonthlyOutflow, 1340);
  assert.equal(result.complete, true);
});

test("sequential edits retain canonical provenance so later edits and pauses compose", () => {
  const days: CanonicalPlanSimulationDay[] = [{ date: "2026-08-15", inflow: 100, outflow: 100, net: 0, balance: 1000, events: [
    event({ id: "income-open", sourceType: "income", sourceId: "income-1", kind: "scheduled_income", date: "2026-08-15", amount: 100 }),
    event({ id: "bill-open", sourceType: "bill", sourceId: "bill-1", kind: "bill", date: "2026-08-15", amount: -100 }),
  ] }];
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-15", openingBalance: 1000, days },
    changes: [
      { id: "income-first", type: "income_edit", incomeId: "income-1", amount: 120, effectiveDate: "2026-08-15" },
      { id: "income-second", type: "income_edit", incomeId: "income-1", amount: 150, effectiveDate: "2026-08-15" },
      { id: "bill-first", type: "bill_edit", billId: "bill-1", amount: 130, effectiveDate: "2026-08-15" },
      { id: "bill-pause", type: "bill_pause", billId: "bill-1", effectiveDate: "2026-08-15" },
    ],
    references: { ...references, debts: [] },
    metrics,
    safetyFloor: 200,
  });
  const remaining = result.days[0].events;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].sourceType, "income");
  assert.equal(remaining[0].sourceId, "income-1");
  assert.equal(remaining[0].amount, 150);
  assert.equal(result.complete, true);
});

test("unsupported saved definitions stay incomplete until explicitly reset", () => {
  const result = projectPlanSimulation({
    baseline: { startDate: "2026-08-12", endDate: "2026-08-16", openingBalance: 1000, days: baselineDays() },
    changes: [],
    references,
    metrics,
    safetyFloor: 200,
    definitionIssue: "Unsupported saved definition",
  });
  assert.equal(result.complete, false);
  assert.equal(result.issues[0]?.changeId, "definition");
  assert.equal(result.issues[0]?.message, "Unsupported saved definition");
});

test("migration enforces Pro household RLS, editor writes, immutable audit fields, and bounded definitions", () => {
  const sql = readFileSync(path.resolve(process.cwd(), "../../supabase/migrations/20260811204342_create_plan_simulations.sql"), "utf8");
  assert.match(sql, /create table public\.plan_simulations/i);
  assert.match(sql, /jsonb_array_length\(changes\) <= 50/i);
  assert.match(sql, /octet_length\(changes::text\) <= 65536/i);
  assert.match(sql, /schema_version smallint not null default 1 check \(schema_version = 1\)/i);
  assert.match(sql, /plan\.tier = 'pro'/i);
  assert.match(sql, /is_household_member\(household_id\)/i);
  assert.match(sql, /member\.role in \('owner', 'manager', 'editor'\)/i);
  assert.match(sql, /for update to authenticated[\s\S]*using[\s\S]*with check/i);
  assert.match(sql, /new\.version is distinct from old\.version \+ 1/i);
  assert.match(sql, /grant update \(name, horizon_months, changes, version\)/i);
  assert.match(sql, /revoke all on table public\.plan_simulations from public, anon, authenticated, service_role/i);
  assert.doesNotMatch(sql, /grant all on table public\.plan_simulations to service_role/i);
  assert.doesNotMatch(sql, /decisions/i);
});

test("Plan Simulator is a direct Pro route launched only from mobile and desktop Forecast", () => {
  const route = readFileSync(path.resolve(process.cwd(), "app/plan-simulator.tsx"), "utf8");
  const dashboardModel = readFileSync(path.resolve(process.cwd(), "lib/dashboardFinancialModel.ts"), "utf8");
  const forecast = readFileSync(path.resolve(process.cwd(), "app/(tabs)/monthly.tsx"), "utf8");
  const desktopForecast = readFileSync(path.resolve(process.cwd(), "components/desktop/DesktopCalendarPage.tsx"), "utf8");
  const rootLayout = readFileSync(path.resolve(process.cwd(), "app/_layout.tsx"), "utf8");
  assert.match(route, /isFeatureLocked\("plan_simulator"\)/);
  assert.match(route, /getPlanSimulationBaseline/);
  assert.match(route, /projectPlanSimulation/);
  assert.match(route, /canEditHousehold/);
  assert.match(route, /scenarioDeviceKeys\(user\.id, householdId, demoMode\)/);
  assert.match(route, /Nothing changes your real plan/);
  const chips = readFileSync("components/SimulatorChoiceChips.tsx", "utf8");
  assert.match(chips, /chip:\s*\{ minHeight: 44/);
  assert.doesNotMatch(chips, /chip:\s*\{[^}]*minHeight:\s*40/);
  assert.match(route, /Reset unsupported changes/);
  assert.match(route, /Boolean\(draft\.invalidDefinition\)/);
  assert.match(route, /DatePickerField value=\{date\}/);
  assert.match(route, /label: "Pay off a debt"/);
  assert.match(route, /type: "debt_payoff"/);
  assert.match(route, /minimum:\s*Math\.max\(0, bill\.amount\)/);
  assert.match(route, /monthlyRolloverExtra:\s*Math\.max\(0, Number\(bill\.snowball_minimum_boost/);
  assert.match(route, /const scenarioNegativeDay = firstNegativeBalanceDay\(scenario\.days\)/);
  assert.match(route, /Below-zero warning/);
  assert.match(route, /This scenario first takes the account below \$0/);
  assert.match(dashboardModel, /monthlyMinimum:\s*bill\.is_debt \? requiredAmount/);
  assert.match(dashboardModel, /requiredDebtPlanTotal\(bill, occurrenceDays\.length\)/);
  assert.doesNotMatch(route, /label=["']Apply["']/);
  assert.match(forecast, /router\.push\("\/plan-simulator"\)/);
  assert.match(desktopForecast, /Plan Simulator/);
  assert.match(rootLayout, /name="plan-simulator"/);
});

import { buildSimulationEditorChange, simulationEditorFields } from "./planSimulationEditor";
test("payoff composer requires the explicitly chosen eligible debt and never substitutes another", () => {
  const fields = simulationEditorFields({ id: "selected", type: "debt_payoff", debtId: "concert", date: "2026-08-14" }, "2026-08-12");
  assert.equal(buildSimulationEditorChange(fields, "selected", references, "2026-08-12", "2026-08-31").change?.type, "debt_payoff");
  assert.equal((buildSimulationEditorChange(fields, "selected", references, "2026-08-12", "2026-08-31").change as { debtId: string }).debtId, "concert");
  for (const targetId of ["removed", ""]) assert.match(buildSimulationEditorChange({ ...fields, targetId }, "selected", references, "2026-08-12", "2026-08-31").error!, /Choose an eligible open debt/);
  assert.match(buildSimulationEditorChange(fields, "selected", { ...references, debts: [] }, "2026-08-12", "2026-08-31").error!, /Choose an eligible open debt/);
});

test("payoff choices remain conditional with desktop navigation and explicit selection", () => {
  const source = readFileSync("app/plan-simulator.tsx", "utf8");
  assert.match(source, /needsDebt \? references.debts.filter/);
  assert.match(source, /desktopDebtNavigation=\{needsDebt\}/);
  assert.doesNotMatch(source, /Choose a debt to pay off<\/FieldLabel>|styles.debtChoices/);
  assert.match(source, /selected=\{targetId\} onSelect=\{id => \{ const debt = needsDebt \? references\.debts\.find\(item => item\.id === id\)/);
  assert.match(source, /selectSimulationEditorDebt\(previous, debt,/);
  assert.match(source, /debt.balance > 0.005 && \(!debt.endDate \|\| debt.endDate.slice\(0, 10\) >= startDate\)/);
});

test("quick pauses use open dates, never include debt, and can reverse a pause in a shorter range", () => {
  const days = baselineDays();
  days[0].events[0].status = "actual";
  days[0].events.push(event({ id: "debt", sourceId: "loan", date: days[0].date, amount: -45 }));
  const refs = { ...references, bills: [...references.bills, { ...references.bills[0], id: "loan", isDebt: true }] };
  assert.equal(simulationPauseChoices(refs, [], days, "income", days[0].date)[0].event?.date, days[3].date);
  const bills = simulationPauseChoices(refs, [], days, "bill", days[1].date);
  assert.deepEqual(bills.map(b => [b.id, b.event?.amount]), [["bill-1", -80]]);
  assert.deepEqual(simulationPauseChoices(refs, [], days, "bill", days[4].date), []);
  const pause = { id: "skip", type: "bill_pause" as const, effectiveDate: days[3].date, billId: "bill-1" };
  assert.deepEqual(simulationPauseChoices(refs, [pause], [], "bill", days[1].date)[0].pauses, [pause]);
});

test("switching off one income and one bill uses the same projection and reverses to the original penny", () => {
  const days = baselineDays();
  const input = { baseline: { days, startDate: days[0].date, endDate: days.at(-1)!.date, openingBalance: 1000 }, references, metrics, safetyFloor: 0 };
  const changes: PlanSimulationChange[] = [
    { id: "pay", type: "income_pause", incomeId: "income-1", effectiveDate: days[1].date },
    { id: "childcare", type: "bill_pause", billId: "bill-1", effectiveDate: days[1].date },
  ];
  const project = (changes: PlanSimulationChange[]) => projectPlanSimulation({ ...input, changes });
  const result = project(changes);
  assert.equal(result.complete, true);
  assert.equal(result.endingBalance, 1900);
  assert.equal(result.days[0].balance, 1900);
  assert.equal(simulationPauseChoices(references, changes, result.days, "income", days[1].date)[0].pauses[0].id, "pay");
  assert.equal(project(changes.slice(0, 1)).endingBalance, 1820);
  assert.equal(project([]).endingBalance, 2320);
});

test("a dashboard purchase matches the full simulation every day, including when waiting for income", () => {
  const days = baselineDays();
  const baseline = { days, startDate: days[0].date, endDate: days.at(-1)!.date, openingBalance: 1000 };
  for (const wait of [false, true]) {
    const preview = purchaseOutlook(baseline, 1900.01, 200, wait)!;
    assert.equal(preview.incomeDate, "2026-08-15");
    assert.equal(preview.purchaseDate, wait ? "2026-08-15" : "2026-08-12");
    const result = projectPlanSimulation({ baseline, references, metrics, safetyFloor: 200,
      changes: [{ id: "trial", type: "spending_once", name: "Purchase", amount: 1900.01, date: preview.purchaseDate }] });
    assert.ok(result.complete);
    assert.deepEqual(preview.projection.map(day => day.balance), result.days.map(day => day.balance));
    assert.equal(preview.firstNegative?.date, wait ? undefined : "2026-08-12");
    assert.equal(preview.firstShortfall?.date, wait ? undefined : "2026-08-12");
    assert.equal(preview.beforeIncome?.balance, wait ? 1900 : -0.01);
    assert.equal(preview.firstPossible, "2026-08-15");
    assert.equal(preview.end.balance, 419.99);
    assert.equal(preview.lowest.balance, wait ? 419.99 : -0.01);
    assert.deepEqual(days, baselineDays());
  }
});

test("purchase preview respects exact limits and makes no recommendation on an unsafe plan or a gap", () => {
  const days = baselineDays();
  const baseline = { days, startDate: days[0].date, endDate: days.at(-1)!.date, openingBalance: 1000 };
  assert.equal(purchaseOutlook(baseline, 1700, 200, false)!.firstShortfall, undefined);
  assert.equal(purchaseOutlook(baseline, 1900, 0, false)!.firstNegative, undefined);
  assert.equal(purchaseOutlook(baseline, 1, 2000, false)!.alreadyUnder, true);
  assert.equal(purchaseOutlook(baseline, 1, 2000, false)!.firstPossible, undefined);
  assert.equal(purchaseOutlook(baseline, 2120.01, 200, false)!.firstPossible, undefined);
  assert.equal(purchaseOutlook({ ...baseline, days: days.map(d => ({ ...d, events: [] })) }, 50, 0, true)!.purchaseDate, days[0].date);
  for (const amount of [NaN, -1, 0, 0.001, Infinity]) assert.equal(purchaseOutlook(baseline, amount, 0, true), null);
  for (const partial of [days.slice(1), days.slice(0, -1), days.filter((_, i) => i !== 1), []]) {
    assert.equal(purchaseOutlook({ ...baseline, days: partial }, 200, 0, false), null);
  }
});
