import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import golden from "./financialProjection.golden.json";
import { createFinancialProjection } from "./financialProjection";
import { singlePartialBillMatch } from "./billOccurrencePayment";
import { previewCanonicalDebtSnowball } from "./debtSnowballPreview";
import { createFinancialProjectionReader } from "./financialProjectionReader";
import type { FinancialProjectionSnapshot } from "./financialProjectionTypes";
import { debtOccurrenceProgress } from "./debtPlanDomain";
import { buildForecastBillNotifications } from "./forecastBillNotifications";
import { buildBillPaymentHistory } from "./billPaymentHistory";
import { applyBillDateMovesToOccurrenceDays, resolveBillDateMoves } from "./schedule";
import {
  accountAwareTransactionCollections,
  normalizeBillRow,
  normalizeConnectedBankRows,
  normalizeMonthlyOverrideRow,
  normalizeStoredBillDateMoves,
  normalizeTransactionRow,
} from "./financialProjectionInput";

function bankObligationFixture(anchorDate = "2026-10-02"): FinancialProjectionSnapshot {
  const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.bills = [{ ...snapshot.bills[0], id: "bill", name: "Bill", amount: 100, due_day: 2, start_date: "2026-01-01" }];
  snapshot.incomes = [];
  snapshot.goals = [];
  snapshot.decisions = [];
  snapshot.transactions = [];
  snapshot.overrides = [];
  snapshot.billDateMoves = [];
  snapshot.extraPayments = [];
  snapshot.accounts = [];
  snapshot.connectedBankAccounts = [{ id: "bank", name: "Checking", current_balance: 1000, is_active: true, account_type: "depository", account_subtype: "checking", updated_at: `${anchorDate}T12:00:00Z` }];
  snapshot.settings.starting_balance = 1000;
  snapshot.settings.starting_balance_date = "2026-01-01";
  snapshot.settings.debtPayoffEnabled = false;
  return snapshot;
}

test("saved monthly plans return to their original March date after February", () => {
  const snapshot = bankObligationFixture("2027-01-01");
  snapshot.bills = [];
  snapshot.decisions = [{ id: "monthly-plan", name: "Monthly plan", decision_type: "recurring_bill", scenario: { type: "recurring_bill", name: "Monthly plan", amount: 50, date: "2027-01-31", frequency: "monthly" }, result: {} as any, status: "planned", created_at: "2027-01-01" }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2027-01-01T12:00:00Z"), timeZone: "UTC" });
  const dates = [0, 1, 2, 3, 4].flatMap(month => projection.getDailyBalances(month, 2027).flatMap(day => (day.events ?? []).filter(event => event.sourceId === "monthly-plan").map(event => event.date)));
  assert.deepEqual(dates, ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
});

function debtPreviewFixture(): FinancialProjectionSnapshot {
  const snapshot = bankObligationFixture("2026-10-01");
  snapshot.settings.debtPayoffEnabled = true;
  snapshot.settings.safety_floor = 200;
  snapshot.settings.forecast_horizon_months = 1;
  snapshot.bills[0] = { ...snapshot.bills[0], is_debt: true, balance: 1000, interest_rate: 0, due_day: 15, include_in_snowball: true };
  snapshot.connectedBankAccounts[0].current_balance = 100000;
  return snapshot;
}
const previewClock = { now: new Date("2026-10-01T12:00:00Z"), timeZone: "America/Chicago" };

test("payoff months follow saved dated allocations across year boundaries, including overrides and pauses", () => {
  const snapshot = debtPreviewFixture();
  const clock = { now: new Date("2026-12-20T12:00:00Z"), timeZone: "UTC" };
  const bill = snapshot.bills[0];
  Object.assign(bill, { amount: 30, balance: 140, snowball_minimum_boost: 50, due_day: 29 });
  snapshot.overrides = [{ id: "exact", bill_id: bill.id, month: 11, year: 2026, planned_debt_amount: 31, paid_amount: 0 }];
  const projection = createFinancialProjectionReader(snapshot, { now: () => clock.now, timeZone: clock.timeZone });
  const expected = { month: 1, year: 2027 };
  assert.deepEqual(projection.getDebtPayoffMonths().get(bill.id), expected);
  assert.deepEqual([11, 0, 1].map(month =>
    projection.getDebtPlanForMonth(month, month === 11 ? 2026 : 2027)?.payments[0].totalPayment), [31, 80, 29]);
  // Mutating a returned result must not alter future reads or the underlying debt plan.
  const result = projection.getDebtPayoffMonths().get(bill.id)!;
  result.month = 10;
  assert.deepEqual(projection.getDebtPayoffMonths().get(bill.id), expected);
  bill.debt_payment_pauses = [{ id: "pause", start_date: "2027-01-01", resume_date: "2027-02-01", redirect_payment: false }];
  assert.deepEqual(createFinancialProjection(snapshot, clock).getDebtPayoffMonths().get(bill.id), { month: 2, year: 2027 });
});

test("payoff months use committed principal, include APR and omit paid or unprojected balances", () => {
  const snapshot = debtPreviewFixture();
  const bill = snapshot.bills[0];
  Object.assign(bill, { amount: 50, balance: 40 });
  snapshot.overrides = [{ id: "partial", bill_id: bill.id, month: 9, year: 2026, paid_amount: 30 }];
  const projection = createFinancialProjection(snapshot, previewClock);
  assert.equal(projection.getDebtPlanForMonth(9, 2026)?.balances.get(bill.id), 0, "unadjusted plan would count the paid amount twice");
  assert.deepEqual(projection.getDebtPayoffMonths().get(bill.id), { month: 10, year: 2026 });
  snapshot.overrides = [];
  Object.assign(bill, { balance: 100, interest_rate: 12 });
  snapshot.bills.push({ ...bill, id: "same-name", balance: 50, interest_rate: 0, include_in_snowball: false });
  snapshot.bills.push({ ...bill, id: "long", balance: 100000 });
  snapshot.bills.push({ ...bill, id: "paid", balance: 0 });
  const payoffs = createFinancialProjection(snapshot, previewClock).getDebtPayoffMonths();
  assert.deepEqual(payoffs.get(bill.id), { month: 11, year: 2026 });
  assert.deepEqual(payoffs.get("same-name"), { month: 9, year: 2026 });
  assert.equal(payoffs.size, 2);
  snapshot.settings.debtPayoffEnabled = false;
  assert.equal(createFinancialProjection(snapshot, previewClock).getDebtPayoffMonths().size, 0);
});

test("a direct calendar jump applies each long-term debt payment exactly once across month 240", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills[0].balance = 400000;
  const sequential = createFinancialProjection(snapshot, previewClock);
  sequential.getDailyBalances(7, 2046);
  for (const [month, paymentNumber] of [[8, 240], [9, 241], [10, 242]]) {
    const direct = createFinancialProjection(snapshot, previewClock);
    const date = `2046-${String(month + 1).padStart(2, "0")}-15`;
    const remaining = direct.getRemainingDebtPlanForMonth(month, 2046);
    assert.deepEqual(remaining?.allocations.map(item => [item.date, item.amount]), [[date, 100]]);
    const days = direct.getDailyBalances(month, 2046);
    assert.deepEqual(days.flatMap(day => day.events ?? []).map(event => [event.date, event.amount]), [[date, -100]]);
    assert.equal(days.at(-1)?.balance, 100000 - paymentNumber * 100);
    assert.equal(direct.getDebtPlanForMonth(month, 2046)?.endingDebt, 400000 - paymentNumber * 100);
    assert.deepEqual(days, sequential.getDailyBalances(month, 2046));
    assert.equal(direct.getRemainingDebtPlanForMonth(month, 2046), remaining);
    assert.equal(direct.getDebtPlanForMonth(8, 2026), null, "pre-start history never borrows a future plan");
  }
});

test("invalid calendar targets and opening months cannot start an unbounded projection", () => {
  const projection = createFinancialProjection(debtPreviewFixture(), previewClock);
  for (const [month, year] of [[-1, 2027], [12, 2027], [0.5, 2027], [0, NaN], [0, Infinity], [0, 999999]]) {
    assert.equal(projection.getRemainingDebtPlanForMonth(month, year), null);
    assert.deepEqual(projection.getDailyBalances(month, year), []);
  }
  assert.equal(projection.getDailyBalances(9, 2026).at(-1)?.balance, 99900);
  for (const date of ["invalid", "2026-00-01", "2026-13-01", "2026-02-30", "0001-01-01", "9999-01-01"]) {
    const snapshot = bankObligationFixture();
    snapshot.connectedBankAccounts = [];
    snapshot.settings.starting_balance_date = date;
    const malformed = createFinancialProjection(snapshot, previewClock);
    assert.equal(malformed.getDailyBalances(9, 2026).at(-1)?.balance, 800, "use the default opening month");
    snapshot.settings.starting_balance_date = "2026-10-01";
    snapshot.accounts = [{ id: "manual", name: "Checking", account_type: "checking", current_balance: 50000,
      balance_as_of: date, is_active: true, created_at: "2026-01-01" }];
    const invalidBank = createFinancialProjection(snapshot, previewClock);
    assert.equal(invalidBank.getDailyBalances(9, 2026).at(-1)?.balance, 900, "preserve the valid plan opening");
  }
});

function crossMonthDebtPostingFixture(occurrenceDate = "2026-11-28", paidDate = "2026-12-01"): FinancialProjectionSnapshot {
  const snapshot = bankObligationFixture(paidDate);
  snapshot.settings.debtPayoffEnabled = true;
  snapshot.settings.starting_balance = 10000;
  snapshot.settings.starting_balance_date = `${paidDate.slice(0, 7)}-01`;
  snapshot.accounts = [];
  snapshot.connectedBankAccounts = [];
  const debt = { ...snapshot.bills[0], id: "late-debt", name: "Car payment", amount: 700,
    balance: 10000, interest_rate: 0, is_debt: true, due_day: 28,
    start_date: "2026-06-28", next_payment_date: "2026-06-28", include_in_snowball: false };
  snapshot.bills = [debt, { ...debt, id: "paused-other", name: "Other debt", amount: 50,
    balance: 1000, due_day: 15, debt_payment_pauses: [{ id: "pause-other",
      start_date: `${paidDate.slice(0, 7)}-01`, resume_date: "2027-04-01", redirect_payment: false }] }];
  snapshot.overrides = [{ id: "posted-override", bill_id: debt.id,
    year: Number(paidDate.slice(0, 4)), month: Number(paidDate.slice(5, 7)) - 1,
    custom_amount: 695.6, paid_amount: 695.6, actual_amount: 695.6, paid_date: paidDate }];
  snapshot.transactions = [{ id: "posted-debt", date: paidDate, amount: -695.6,
    category: "Debt", note: "Car payment", source: "statement", review_status: "matched",
    review_resolution: "bill", review_allocations: [{ type: "bill", targetId: debt.id,
      occurrenceDate, amount: 695.6, plannedAmount: 700, settlement: "full" }] }];
  return snapshot;
}

test("a late posted reviewed debt counts cash once and leaves the next cycle unpaid", () => {
  for (const otherPaused of [false, true]) {
    const snapshot = crossMonthDebtPostingFixture();
    if (!otherPaused) snapshot.bills = snapshot.bills.slice(0, 1);
    const before = structuredClone(snapshot);
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-12-03T12:00:00Z"), timeZone: "UTC" });
    const paidDay = projection.getDailyBalances(11, 2026)[0];
    assert.equal(paidDay.net, -695.6, `other pause ${otherPaused}: posted cash once`);
    assert.deepEqual(paidDay.events?.map(event => event.id), ["transaction:posted-debt"]);
    assert.equal(projection.getUnanchoredCashEvents(11, 2026).some(event => event.id.startsWith("debt-pause-paid:")), false);
    const current = projection.getDebtMonthSettlements(11, 2026).get("late-debt")!;
    assert.equal(current.paidAmount, 0);
    assert.equal(current.remainingRequired, 700);
    assert.equal(current.status, "scheduled");
    const next = projection.getRemainingDebtPlanForMonth(11, 2026)?.allocations.filter(item => item.sourceBillId === "late-debt");
    assert.deepEqual(next?.map(item => [item.date, item.amount]), [["2026-12-28", 700]]);
    const prior = projection.getDebtMonthSettlements(10, 2026).get("late-debt")!;
    assert.equal(prior.paidAmount, 695.6);
    assert.equal(prior.remainingRequired, 0);
    assert.equal(prior.status, "settled");
    assert.equal(projection.getCashFlow(11, 2026).totalBillsDue, 700);
    assert.equal(projection.getCashFlow(11, 2026).totalPaid, 0, "the old cycle's paid amount stays in its occurrence month");
    assert.equal(projection.getCashFlow(11, 2026).netTransactions, -695.6);
    assert.deepEqual(snapshot, before, "effective override resolution must not mutate saved data");
  }
});

test("cross-month reviewed cash stays settled through bank anchors and year boundaries", () => {
  for (const [occurrenceDate, paidDate] of [["2026-11-28", "2026-12-01"], ["2026-12-28", "2027-01-01"], ["2027-01-28", "2026-12-01"]]) {
    const snapshot = crossMonthDebtPostingFixture(occurrenceDate, paidDate);
    const month = Number(paidDate.slice(5, 7)) - 1, year = Number(paidDate.slice(0, 4));
    const anchorDate = `${paidDate.slice(0, 7)}-03`;
    snapshot.accounts = [{ id: "manual", name: "Checking", account_type: "checking",
      current_balance: 10000, balance_as_of: anchorDate, is_active: true, created_at: "2026-01-01" }];
    const projection = createFinancialProjection(snapshot, { now: new Date(`${anchorDate}T12:00:00Z`), timeZone: "UTC" });
    const days = projection.getDailyBalances(month, year);
    assert.equal(days[2].balance, 10000, `${occurrenceDate}: paid cash is already in the anchor`);
    assert.equal(days.at(-1)?.balance, 9300, `${occurrenceDate}: native cycle still reserves 700`);
    assert.equal(days[0].events?.some(event => event.id.startsWith("debt-pause-paid:")), false);
    assert.equal(projection.getDebtMonthSettlements(month, year).get("late-debt")?.remainingRequired, 700);
    const reviewedMonth = Number(occurrenceDate.slice(5, 7)) - 1, reviewedYear = Number(occurrenceDate.slice(0, 4));
    assert.equal(projection.getDebtMonthSettlements(reviewedMonth, reviewedYear).get("late-debt")?.remainingRequired, 0);
  }
});

test("cross-month posting preserves independent planned debt and custom amount edits", () => {
  for (const plan of [{ custom_amount: 850 }, { planned_debt_amount: 900 }]) {
    const snapshot = crossMonthDebtPostingFixture();
    snapshot.bills[0].include_in_snowball = true;
    Object.assign(snapshot.overrides[0], plan);
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-12-03T12:00:00Z"), timeZone: "UTC" });
    assert.equal(projection.getDebtMonthSettlements(11, 2026).get("late-debt")?.paidAmount, 0);
    const allocations = projection.getRemainingDebtPlanForMonth(11, 2026)?.allocations.filter(item => item.targetBillId === "late-debt") ?? [];
    assert.equal(allocations.reduce((sum, item) => sum + item.amount, 0), plan.planned_debt_amount ?? plan.custom_amount);
  }
});

test("multiple late payments do not reuse a payment-derived custom amount for the next cycle", () => {
  const snapshot = crossMonthDebtPostingFixture();
  snapshot.transactions = [400, 295.6].map((amount, index) => ({ ...snapshot.transactions[0],
    id: `posted-${index}`, date: `2026-12-0${index + 1}`, amount: -amount,
    review_allocations: [{ ...snapshot.transactions[0].review_allocations![0], amount }] }));
  Object.assign(snapshot.overrides[0], { custom_amount: 295.6, paid_date: "2026-12-02" });
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-12-03T12:00:00Z"), timeZone: "UTC" });
  assert.equal(projection.getDailyBalances(11, 2026)[0].net, -400);
  assert.equal(projection.getDailyBalances(11, 2026)[1].net, -295.6);
  assert.equal(projection.getAmount(snapshot.bills[0], 11, 2026), 700);
  assert.equal(projection.getDebtMonthSettlements(10, 2026).get("late-debt")?.remainingRequired, 0);
  assert.equal(projection.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 700);
});

test("a late partial payment keeps its old-cycle remainder and the new cycle independent", () => {
  const snapshot = crossMonthDebtPostingFixture();
  snapshot.transactions[0].amount = -400;
  Object.assign(snapshot.transactions[0].review_allocations![0], { amount: 400, settlement: "partial" });
  Object.assign(snapshot.overrides[0], { paid_amount: 400, actual_amount: 400, custom_amount: undefined });
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-12-03T12:00:00Z"), timeZone: "UTC" });
  const previous = projection.getDebtMonthSettlements(10, 2026).get("late-debt")!;
  assert.equal(previous.paidAmount, 400);
  assert.equal(previous.remainingRequired, 300);
  assert.equal(previous.status, "partial");
  assert.equal(projection.getDebtMonthSettlements(11, 2026).get("late-debt")?.remainingRequired, 700);
  const events = projection.getUnanchoredCashEvents(11, 2026);
  assert.equal(events.filter(event => event.id === "transaction:posted-debt").length, 1);
  assert.equal(events.some(event => event.id.startsWith("debt-pause-paid:")), false);
});

test("same-month partial reviews and unmatched legacy paid cash keep their authority", () => {
  const partial = crossMonthDebtPostingFixture("2026-12-28");
  partial.transactions[0].amount = -400;
  Object.assign(partial.transactions[0].review_allocations![0], { amount: 400, settlement: "partial" });
  Object.assign(partial.overrides[0], { paid_amount: 400, actual_amount: 400, custom_amount: undefined });
  const clock = { now: new Date("2026-12-03T12:00:00Z"), timeZone: "UTC" };
  const reviewed = createFinancialProjection(partial, clock);
  assert.equal(reviewed.getDebtMonthSettlements(11, 2026).get("late-debt")?.remainingRequired, 300);
  assert.equal(reviewed.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 300);
  assert.equal(reviewed.getDailyBalances(11, 2026)[0].net, -400);

  const manual = crossMonthDebtPostingFixture();
  manual.transactions = [];
  Object.assign(manual.overrides[0], { paid_amount: 700, actual_amount: 700, custom_amount: undefined });
  const legacy = createFinancialProjection(manual, clock);
  assert.equal(legacy.getDebtMonthSettlements(11, 2026).get("late-debt")?.remainingRequired, 0);
  assert.equal(legacy.getDailyBalances(11, 2026)[0].net, -700);
  assert.equal(legacy.getDailyBalances(11, 2026)[0].events?.filter(event => event.id.startsWith("debt-pause-paid:")).length, 1);
});

test("a saved monthly due day stays inside the series and preserves a valid historical payment", () => {
  const snapshot = bankObligationFixture("2026-10-01");
  const bill = snapshot.bills[0];
  Object.assign(bill, { due_day: 2, start_date: "2026-10-15", end_date: "2026-11-12" });
  snapshot.overrides = [8, 9, 10, 11].map(month => ({
    id: String(month), bill_id: bill.id, month, year: 2026, paid_amount: 0, custom_due_day: 20,
  }));
  const projection = createFinancialProjection(snapshot, previewClock);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 8, 2026), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 9, 2026), [20], "the original date is after the start even though the new due day isn't");
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 10, 2026), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 11, 2026), []);
  assert.equal(projection.getDailyBalances(11, 2026).at(-1)?.balance, 900);
  assert.equal(projection.getCashFlow(10, 2026).totalBillsDue, 0);
});

test("quarterly due-day overrides preserve the cycle and keep explicit moves into other months", () => {
  const snapshot = bankObligationFixture("2026-10-01");
  const bill = snapshot.bills[0];
  Object.assign(bill, { frequency: "quarterly", due_day: 15, start_date: "2026-10-15", next_payment_date: "2026-10-15" });
  snapshot.overrides = [9, 10, 11].map(month => ({
    id: String(month), bill_id: bill.id, month, year: 2026, paid_amount: 0, custom_due_day: 20,
  }));
  snapshot.billDateMoves = [{ id: "move", bill_id: bill.id, from_date: "2026-10-20", to_date: "2026-11-01", created_at: "2026-10-01" }];
  const projection = createFinancialProjection(snapshot, previewClock);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 9, 2026), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 10, 2026), [1]);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 11, 2026), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(bill, 0, 2027), [15]);
  assert.equal(projection.getCashFlow(10, 2026).totalBillsDue, 100);
  assert.equal(projection.getDailyBalances(0, 2027).at(-1)?.balance, 800);
});

test("yearly bills reserve the full anniversary amount and ignore off-month due overrides", () => {
  const snapshot = bankObligationFixture("2026-11-01");
  snapshot.bills[0] = { ...snapshot.bills[0], frequency: "yearly", amount: 1200, due_day: 15, next_payment_date: "2026-11-15", start_date: "2026-11-15" };
  snapshot.overrides = [{ id: "off-month", bill_id: "bill", month: 0, year: 2027, paid_amount: 0, custom_due_day: 5 }, { id: "annual-date", bill_id: "bill", month: 10, year: 2026, paid_amount: 0, custom_due_day: 20 }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-11-01T12:00:00Z"), timeZone: "UTC" });
  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 10, 2026), [20]);
  assert.equal(projection.getCashFlow(10, 2026).totalBillsDue, 1200);
  assert.deepEqual(projection.getDailyBalances(10, 2026).flatMap(day => day.events ?? []).filter(event => event.sourceId === "bill").map(event => [event.date, event.amount]), [["2026-11-20", -1200]]);
  assert.deepEqual(projection.getMonthlyBills(0, 2027), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 0, 2027), []);
  assert.equal(projection.getCashFlow(0, 2027).totalBillsDue, 0);
  assert.equal(projection.getCashFlow(10, 2027).totalBillsDue, 1200);
  const reminders = buildForecastBillNotifications({ today: "2026-11-14", bills: snapshot.bills, getDailyBalances: projection.getDailyBalances, getDebtMonthSettlements: projection.getDebtMonthSettlements });
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].id, "bill-due:bill:2026-11-20");
  assert.match(reminders[0].body, /1,200/);
});

test("an unpaid annual bill remains reserved across a fresh bank anchor outside the forecast window", () => {
  for (const manual of [false, true]) {
    for (const state of ["unpaid", "partial", "paid", "finalized", "skipped", "moved", "matched"] as const) {
      const snapshot = bankObligationFixture("2027-01-05");
      snapshot.bills[0] = { ...snapshot.bills[0], frequency: "yearly", amount: 1200, due_day: 15, next_payment_date: "2026-11-15", start_date: "2026-11-15" };
      if (manual) {
        snapshot.connectedBankAccounts = [];
        snapshot.accounts = [{ id: "manual", name: "Checking", account_type: "checking", current_balance: 2000, balance_as_of: "2027-01-05", is_active: true, created_at: "2026-01-01" }];
      } else snapshot.connectedBankAccounts[0].current_balance = 2000;
      if (["partial", "paid", "finalized"].includes(state)) snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 10, year: 2026, paid_amount: state === "partial" ? 400 : 1200, ...(state === "finalized" ? { actual_amount: 900 } : {}), paid_date: "2026-11-15" }];
      if (state === "skipped") snapshot.billDateMoves = [{ id: "skip", created_at: "2026-11-01", bill_id: "bill", from_date: "2026-11-15", to_date: "2026-11-15", is_skipped: true }];
      if (state === "moved") snapshot.billDateMoves = [{ id: "move", created_at: "2026-11-01", bill_id: "bill", from_date: "2026-11-15", to_date: "2026-12-10", custom_amount: 1000 }];
      if (state === "matched") snapshot.transactions = [{ id: "matched", date: "2026-11-15", amount: -1200, category: "Bills", note: "Annual bill", source: "statement", review_status: "matched", review_resolution: "bill", review_allocations: [{ type: "bill", targetId: "bill", occurrenceDate: "2026-11-15", amount: 1200, plannedAmount: 1200, settlement: "full" }] }];
      const projection = createFinancialProjection(snapshot, { now: new Date("2027-01-05T12:00:00Z"), timeZone: "UTC" });
      const expectedReserve = state === "unpaid" ? 1200 : state === "partial" ? 800 : state === "moved" ? 1000 : 0;
      // Seed a future month first to exercise carryover; next annual is in November.
      assert.equal(projection.getDailyBalances(2, 2027).at(-1)?.balance, 2000 - expectedReserve, `${manual}:${state}`);
      const january = projection.getDailyBalances(0, 2027);
      assert.equal(january.at(-1)?.balance, 2000 - expectedReserve, `${manual}:${state}`);
      assert.equal(january.flatMap(day => day.events ?? []).filter(event => event.sourceId === "bill").length, 0);
      assert.equal(january.flatMap(day => day.projectionEvents ?? []).filter(event => event.sourceId === "bill").length, expectedReserve > 0 ? 1 : 0);
      assert.equal(projection.getCashFlow(10, 2027).totalBillsDue, 1200, `${manual}:${state}: next anniversary remains open`);
    }
  }
});

test("cash flow counts finalized manual actuals once and releases the settled bill", () => {
  for (const actual of [0, 80, 100, 120]) {
    const snapshot = bankObligationFixture();
    snapshot.connectedBankAccounts = [];
    snapshot.settings.starting_balance_date = "2026-10-01";
    snapshot.bills[0].due_day = 5;
    snapshot.overrides = [{ id: "finalized", bill_id: "bill", month: 9, year: 2026, paid_amount: actual, actual_amount: actual, paid_date: "2026-10-05" }];
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-06T12:00:00Z"), timeZone: "UTC" });
    const cash = projection.getCashFlow(9, 2026);
    assert.equal(cash.totalBillsDue, 0, `actual ${actual}: the occurrence is finalized`);
    assert.equal(cash.totalPaid, actual);
    assert.equal(cash.remaining, 0 - actual);
    assert.equal(projection.getDailyBalances(9, 2026).at(-1)?.balance, 1000 - actual);
  }
});

test("cash flow preserves manual partial and weekly sibling obligations", () => {
  for (const frequency of ["monthly", "weekly"] as const) {
    for (const paid of [40, 100, 500]) {
      const snapshot = bankObligationFixture();
      snapshot.bills[0] = { ...snapshot.bills[0], frequency, due_day: 2, day_of_week: 5, start_date: "2026-10-02", next_payment_date: "2026-10-02" };
      snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: paid, paid_date: "2026-10-02" }];
      const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-09T12:00:00Z"), timeZone: "UTC" });
      const cash = projection.getCashFlow(9, 2026);
      const applied = frequency === "weekly" ? Math.min(100, paid) : paid;
      const expectedDue = (frequency === "weekly" ? 400 : 0) + Math.max(0, 100 - paid);
      assert.equal(cash.totalBillsDue, expectedDue);
      assert.equal(cash.totalPaid, applied);
      assert.equal(cash.remaining, -expectedDue - applied);
    }
  }
});

test("cash flow lets reviewed settlements supersede manual snapshots without double counting cash", () => {
  for (const settlement of ["partial", "full", "exact"] as const) {
    const snapshot = bankObligationFixture();
    snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: 100, actual_amount: 100, paid_date: "2026-10-02" }];
    snapshot.transactions = [{ id: "matched", date: "2026-10-02", amount: -80, category: "Bills", note: "Bill", source: "statement", review_status: "matched", review_resolution: "bill", review_allocations: [{ type: "bill", targetId: "bill", occurrenceDate: "2026-10-02", amount: 80, plannedAmount: 100, settlement }] }];
    const cash = createFinancialProjection(snapshot, previewClock).getCashFlow(9, 2026);
    assert.equal(cash.totalBillsDue, settlement === "partial" ? 20 : 0);
    assert.equal(cash.totalPaid, 80);
    assert.equal(cash.netTransactions, -80);
    assert.equal(cash.remaining, settlement === "partial" ? -100 : -80);
  }
});

test("cash flow retains canonical debt remainders and settled manual cash", () => {
  for (const paid of [40, 100, 120]) {
    const snapshot = bankObligationFixture();
    snapshot.settings.debtPayoffEnabled = true;
    snapshot.bills[0] = { ...snapshot.bills[0], is_debt: true, balance: 500, interest_rate: 0 };
    snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: paid, actual_amount: paid, required_debt_amount: 100, paid_date: "2026-10-02" }];
    const cash = createFinancialProjection(snapshot, previewClock).getCashFlow(9, 2026);
    assert.equal(cash.totalBillsDue, Math.max(0, 100 - paid));
    assert.equal(cash.totalPaid, paid);
    assert.equal(cash.remaining, -Math.max(100, paid));
  }
});

test("manual bill cash stays separate from neutral account transfers", () => {
  const snapshot = bankObligationFixture();
  snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: 80, actual_amount: 80, paid_date: "2026-10-02" }];
  snapshot.transactions = [-250, 250].map((amount, index) => ({ id: `transfer-${index}`, date: "2026-10-02", amount, category: "Transfer", note: "Move money", source: "manual", review_status: "transfer" as const }));
  const cash = createFinancialProjection(snapshot, previewClock).getCashFlow(9, 2026);
  assert.equal(cash.totalBillsDue, 0);
  assert.equal(cash.totalPaid, 80);
  assert.equal(cash.netTransactions, 0);
  assert.equal(cash.remaining, -80);
});

test("open bucket reserves survive observed balances and roll forward exactly once", () => {
  for (const manual of [false, true]) {
    for (const targetDate of ["2026-10-01", "2026-09-01", "2025-12-31"]) {
      const snapshot = bankObligationFixture();
      snapshot.bills = [];
      snapshot.goals = [{ id: "bucket", name: "Trip", target_amount: 250, current_amount: 40, target_date: targetDate, goal_type: "planned_expense", created_at: "2025-01-01" }];
      if (manual) {
        snapshot.connectedBankAccounts = [];
        snapshot.accounts = [{ id: "manual", name: "Checking", account_type: "checking", current_balance: 1000, balance_as_of: "2026-10-02", is_active: true, created_at: "2025-01-01" }];
      }
      const before = structuredClone(snapshot);
      const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
      // Request a future month first to exercise anchor-month carryover seeding.
      assert.equal(projection.getDailyBalances(11, 2026).at(-1)?.balance, 790);
      const october = projection.getDailyBalances(9, 2026);
      assert.equal(october[1].balance, 790);
      assert.equal(october.at(-1)?.balance, 790);
      assert.equal(projection.getDailyBalances(10, 2026)[0].balance, 790);
      assert.strictEqual(projection.getDailyBalances(9, 2026), october);
      assert.equal(october.flatMap(day => day.projectionEvents ?? []).filter(event => event.sourceId === "bucket").length, 1);
      const display = october.flatMap(day => day.events ?? []).filter(event => event.sourceId === "bucket");
      assert.deepEqual(display.map(event => event.date), targetDate.startsWith("2026-10") ? [targetDate] : []);
      assert.deepEqual(snapshot, before);
    }
  }
});

test("bucket anchors preserve future targets and release closed, archived or fully spent reserves", () => {
  for (const changes of [{ closed_at: "2026-10-01" }, { archived_at: "2026-10-01" }, { current_amount: 250 }, { goal_type: "savings" as const }]) {
    const snapshot = bankObligationFixture(); snapshot.bills = [];
    snapshot.goals = [{ id: "bucket", name: "Trip", target_amount: 250, current_amount: 0, target_date: "2026-09-01", goal_type: "planned_expense", created_at: "2026-01-01", ...changes }];
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
    assert.equal(projection.getDailyBalances(9, 2026).at(-1)?.balance, 1000);
    assert.equal(projection.getDailyBalances(0, 2027)[0].balance, 1000);
  }
  const snapshot = bankObligationFixture(); snapshot.bills = [];
  snapshot.goals = [{ id: "future", name: "Future trip", target_amount: 250, current_amount: 0, target_date: "2026-10-03", goal_type: "planned_expense", created_at: "2026-01-01" }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
  assert.equal(projection.getDailyBalances(9, 2026)[1].balance, 1000);
  assert.equal(projection.getDailyBalances(9, 2026)[2].balance, 750);
  assert.equal(projection.getDailyBalances(10, 2026)[0].balance, 750);
});

test("full matched moved debt closes only its occurrence across schedule, forecast, notifications and history", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills[0] = { ...snapshot.bills[0], name: "Tesla", amount: 700, due_day: 28, balance: 10000 };
  snapshot.billDateMoves = [
    { id: "m1", bill_id: "bill", from_date: "2026-09-28", to_date: "2026-09-30", created_at: "2026-09-01T12:00:00Z" },
    { id: "m2", bill_id: "bill", from_date: "2026-09-30", to_date: "2026-10-01", created_at: "2026-09-02T12:00:00Z" },
  ];
  snapshot.transactions = [{ id: "paid", date: "2026-09-30", amount: -695.60,
    source: "statement", category: "Debt", note: "Tesla", review_status: "matched",
    review_resolution: "bill", review_allocations: [{ type: "bill", targetId: "bill",
      occurrenceDate: "2026-10-01", amount: 695.60, plannedAmount: 700, settlement: "full" }] }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-05T12:00:00Z"), timeZone: "America/Chicago" });
  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 8, 2026), []);
  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 9, 2026), [1, 28]);
  const settlement = projection.getDebtMonthSettlements(9, 2026).get("bill")!;
  assert.deepEqual(settlement.occurrences?.map(item => [item.occurrenceDate, item.paidAmount, item.remainingRequired, item.status]), [
    ["2026-10-01", 695.60, 0, "settled"], ["2026-10-28", 0, 700, "scheduled"],
  ]);
  assert.equal(settlement.paidAmount, 695.60);
  assert.equal(settlement.remainingRequired, 700);
  assert.equal(debtOccurrenceProgress(settlement).label, "1 payment complete · next due Oct 28");
  const alerts = buildForecastBillNotifications({ today: "2026-10-05", bills: snapshot.bills,
    getDailyBalances: projection.getDailyBalances, getDebtMonthSettlements: projection.getDebtMonthSettlements });
  assert.equal(alerts.length, 0);
  const history = buildBillPaymentHistory({ billId: "bill", today: "2026-10-05", transactions: snapshot.transactions.map(item => ({ ...item })), overrides: [] });
  assert.equal(history.paymentCount, 1);
  assert.equal(history.recordedPaidTotal, 695.60);
  assert.deepEqual(history.entries[0].occurrenceDates, ["2026-10-01"]);
  const events = projection.getDailyBalances(9, 2026).flatMap(day => day.events ?? []).filter(event => event.sourceId === "bill" && event.amount < 0);
  assert.ok(events.every(event => event.date !== "2026-09-30"));
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2026-10-28"), 700);
  const remainingPlan = projection.getRemainingDebtPlanForMonth(9, 2026)!;
  assert.equal(remainingPlan.plannedPayment, 700);
  assert.ok(remainingPlan.allocations.every(item => item.date === "2026-10-28"));
  assert.equal(projection.getDebtPlanForMonth(10, 2026)?.payments[0].balanceBefore, 9300);
});

test("reviewed moved-in debt does not split a native cycle's monthly snapshot", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills[0] = { ...snapshot.bills[0], amount: 700, due_day: 28 };
  snapshot.billDateMoves = [{ id: "move", bill_id: "bill", from_date: "2026-09-28", to_date: "2026-10-01", created_at: "2026-09-20" }];
  snapshot.overrides = [{ id: "snapshot", bill_id: "bill", month: 9, year: 2026, paid_amount: 0, required_debt_amount: 700 }];
  snapshot.transactions = [{ id: "full", date: "2026-09-30", amount: -695.6, source: "statement", review_status: "matched", review_resolution: "bill", category: "Debt", note: "Tesla", review_allocations: [{ type: "bill", targetId: "bill", occurrenceDate: "2026-10-01", amount: 695.6, plannedAmount: 700, settlement: "full" }] }];
  const projection = createFinancialProjection(snapshot, previewClock);
  const settlement = projection.getDebtMonthSettlements(9, 2026).get("bill")!;
  assert.equal(settlement.remainingRequired, 700);
  assert.deepEqual(settlement.occurrences?.map(item => item.remainingRequired), [0, 700]);
});

test("repeat edits retain the chain root and update its terminal edge without phantom branches", () => {
  const bill = { frequency: "monthly" as const, due_day: 28 };
  const moves = [
    { id: "root", bill_id: "bill", from_date: "2026-09-28", to_date: "2026-09-30", created_at: "2026-09-01" },
    { id: "tail", bill_id: "bill", from_date: "2026-09-30", to_date: "2026-10-01", created_at: "2026-09-02" },
  ];
  const resolved = resolveBillDateMoves("bill", moves, bill)[0];
  assert.equal(resolved.from_date, "2026-09-28");
  assert.equal(resolved.to_date, "2026-10-01");
  assert.equal(resolved.edit_from_date, "2026-09-30");
  assert.equal(resolved.id, "tail");
  assert.deepEqual(resolved.source_dates, ["2026-09-28", "2026-09-30"]);
  const restored = moves.filter(move => !resolved.source_dates.includes(move.from_date));
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 8, 2026, [28], restored, bill), [28]);
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 9, 2026, [28], restored, bill), [28]);
  const edited = moves.map(move => move.from_date === resolved.edit_from_date ? { ...move, to_date: "2026-10-02", updated_at: "2026-09-03" } : move);
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 9, 2026, [28], edited, bill), [2, 28]);
  const history = [...moves, { ...moves[0], id: "root-new", to_date: "2026-10-02", updated_at: "2026-09-03" }];
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 9, 2026, [28], history, bill), [2, 28]);
  const amountEdit = moves.map(move => move.from_date === resolved.edit_from_date ? { ...move, to_date: resolved.to_date, custom_amount: 123.45 } : move);
  assert.equal(resolveBillDateMoves("bill", amountEdit, bill)[0].custom_amount, 123.45);
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 9, 2026, [28], amountEdit, bill), [1, 28]);
});

test("move chains inherit custom amounts, skip terminal payments and keep weekly siblings independent", () => {
  const moves = [
    { bill_id: "bill", from_date: "2026-12-25", to_date: "2027-01-02", custom_amount: 90 },
    { bill_id: "bill", from_date: "2027-01-02", to_date: "2027-01-03" },
    { bill_id: "bill", from_date: "2027-01-08", to_date: "2027-01-08", custom_amount: 120 },
  ];
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 11, 2026, [25], moves), []);
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 0, 2027, [8, 15], moves), [3, 8, 15]);
  assert.equal(resolveBillDateMoves("bill", moves)[0].custom_amount, 90);
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 0, 2027, [8, 15], [...moves,
    { bill_id: "bill", from_date: "2027-01-03", to_date: "2027-01-03", is_skipped: true }]), [8, 15]);
  const snapshot = bankObligationFixture("2027-01-01");
  snapshot.bills[0] = { ...snapshot.bills[0], frequency: "weekly", day_of_week: 5 };
  snapshot.billDateMoves = moves.map((move, index) => ({ ...move, id: String(index), created_at: "2026-12-01T12:00:00Z" }));
  const projection = createFinancialProjection(snapshot, { now: new Date("2027-01-01T12:00:00Z"), timeZone: "America/Chicago" });
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2027-01-03"), 90);
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2027-01-08"), 120);
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2027-01-15"), 100);
  assert.equal(resolveBillDateMoves("bill", [
    { bill_id: "bill", from_date: "2026-12-30", to_date: "2027-01-01" },
    { bill_id: "bill", from_date: "2027-01-01", to_date: "2026-12-30" },
  ]).length, 1);
  const independent = [{ bill_id: "bill", from_date: "2026-09-01", to_date: "2026-09-08" },
    { bill_id: "bill", from_date: "2026-09-08", to_date: "2026-09-15" }];
  assert.deepEqual(applyBillDateMovesToOccurrenceDays("bill", 8, 2026, [1, 8], independent,
    { frequency: "weekly", due_day: 1, day_of_week: 2 } as import("./schedule").ScheduledBill), [8, 15]);
});

test("dated debt preview applies intervening minimums and agrees with Forecast including year transition", () => {
  const snapshot = debtPreviewFixture();
  const before = JSON.stringify(snapshot);
  const preview = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 100, 0, "2026-12-20");
  assert.equal(preview.months[0].endingDebt, 600);
  assert.equal(preview.months[0].minimumPayments, 100);
  assert.equal(preview.allocations[0].balanceBefore, 700);
  assert.equal(preview.debtFreeDate, "2027-06");
  const canonical = createFinancialProjection({ ...snapshot, extraPayments: [{ id: "candidate", month: 11, year: 2026, amount: 100, payment_date: "2026-12-20", allocations: [{ billId: "bill", billName: "Bill", payment: 100, balanceBefore: 1000, balanceAfter: 900, paidOff: false }] }] }, previewClock);
  assert.equal(preview.months[0].endingDebt, canonical.getDebtPlanForMonth(11, 2026)?.endingDebt);
  assert.equal(preview.months[0].interest, canonical.getDebtPlanForMonth(11, 2026)?.interest);
  assert.equal(JSON.stringify(snapshot), before);
});

test("dated preview preserves interest and already paid settlements exactly once", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills[0].interest_rate = 12;
  const preview = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 0, 0, "2026-12-20");
  const canonical = createFinancialProjection(snapshot, previewClock).getDebtPlanForMonth(11, 2026)!;
  assert.equal(preview.months[0].endingDebt, canonical.endingDebt);
  assert.ok(preview.months[0].interest > 0);
  snapshot.bills[0].interest_rate = 0;
  snapshot.bills[0].balance = 900;
  snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: 100, paid_date: "2026-10-01" }];
  const settled = previewCanonicalDebtSnowball(snapshot, previewClock, 9, 2026, 0, 0, "2026-10-20");
  assert.equal(settled.months[0].endingDebt, 900);
});

test("moving a preview removes original identity and destination conflict is unavailable", () => {
  const snapshot = debtPreviewFixture();
  snapshot.extraPayments = [{ id: "original", month: 9, year: 2026, amount: 100, payment_date: "2026-10-20", allocations: [{ billId: "bill", billName: "Bill", payment: 100, balanceBefore: 1000, balanceAfter: 900, paidOff: false }], sources: [{ type: "manual", amount: 100, pendingBalanceApply: true }] }];
  const moved = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 100, 0, "2026-12-20", "original");
  assert.equal(moved.months[0].endingDebt, 600);
  snapshot.extraPayments.push({ id: "conflict", month: 11, year: 2026, amount: 50, payment_date: "2026-12-20", allocations: [{ billId: "bill", billName: "Bill", payment: 50, balanceBefore: 1000, balanceAfter: 900, paidOff: false }] });
  assert.equal(previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 100, 0, "2026-12-20", "original").selectedExtra, 0);
});

test("safe dated preview protects same-day and earlier forecast floor and excludes paid-off/excluded targets", () => {
  const snapshot = debtPreviewFixture();
  snapshot.connectedBankAccounts[0].current_balance = 400;
  const bounded = previewCanonicalDebtSnowball(snapshot, previewClock, 9, 2026, 500, 0, "2026-10-20");
  assert.equal(bounded.selectedExtra, 100);
  assert.equal(bounded.months[0].lowestAccountBalance, 200);
  snapshot.connectedBankAccounts[0].current_balance = 150;
  assert.equal(previewCanonicalDebtSnowball(structuredClone(snapshot), previewClock, 9, 2026, 50, 0, "2026-10-20").safeMaximum, 0);
  snapshot.connectedBankAccounts[0].current_balance = 100000;
  snapshot.bills[0].balance = 100;
  assert.equal(previewCanonicalDebtSnowball(structuredClone(snapshot), previewClock, 9, 2026, 500, 0, "2026-10-20").safeMaximum, 0);
  snapshot.bills[0].include_in_snowball = false;
  assert.equal(previewCanonicalDebtSnowball(snapshot, previewClock, 9, 2026, 500).debtFreeDate, null);
});

test("canonical preview performance with eleven debts and six-month safety horizon", () => {
  const snapshot = debtPreviewFixture();
  snapshot.settings.forecast_horizon_months = 6;
  snapshot.bills = Array.from({ length: 11 }, (_, index) => ({ ...snapshot.bills[0], id: `debt-${index}`, name: `Debt ${index}`, balance: 1000 + index * 100, amount: 100, due_day: index + 10 }));
  const started = performance.now();
  const result = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 100, 0, "2026-12-20");
  assert.ok(result.months.length > 0);
  console.info(`canonical-preview-11-debts-ms=${Math.round(performance.now() - started)}`);
  const repeatStarted = performance.now();
  const repeat = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 101, 0, "2026-12-20");
  assert.equal(repeat.safeMaximum, result.safeMaximum);
  console.info(`canonical-preview-cached-room-ms=${Math.round(performance.now() - repeatStarted)}`);
});

test("preview restores an applied original before moving it and preserves canonical payoff rollover", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills[0].balance = 900;
  snapshot.extraPayments = [{ id: "applied", month: 9, year: 2026, amount: 100, payment_date: "2026-10-01", allocations: [{ billId: "bill", billName: "Bill", payment: 100, balanceBefore: 1000, balanceAfter: 900, paidOff: false }] }];
  const moved = previewCanonicalDebtSnowball(snapshot, previewClock, 11, 2026, 100, 0, "2026-12-20", "applied");
  assert.equal(moved.months[0].endingDebt, 600);
  const rollover = debtPreviewFixture();
  rollover.bills.push({ ...rollover.bills[0], id: "small", name: "Small", balance: 50, amount: 100 });
  const result = previewCanonicalDebtSnowball(rollover, previewClock, 9, 2026, 100, 0, "2026-10-20");
  const canonical = createFinancialProjection({ ...rollover, extraPayments: [{ id: "candidate", month: 9, year: 2026, amount: 100, payment_date: "2026-10-20", allocations: result.allocations }] }, previewClock);
  assert.equal(result.months[0].endingDebt, canonical.getDebtPlanForMonth(9, 2026)?.endingDebt);
  assert.equal(result.months[0].endingDebt, 750);
  assert.equal(result.allocations[0].billId, "bill");
});

test("same-day income can fund an extra only when earlier dates also stay safe", () => {
  const snapshot = debtPreviewFixture();
  snapshot.connectedBankAccounts[0].current_balance = 400;
  snapshot.incomes = [{ id: "pay", name: "Pay", amount: 500, frequency: "monthly", start_date: "2026-10-20", next_payment_date: "2026-10-20" }];
  const result = previewCanonicalDebtSnowball(snapshot, previewClock, 9, 2026, 600, 0, "2026-10-20");
  assert.equal(result.selectedExtra, 600);
  assert.equal(result.months[0].lowestAccountBalance, 200);
  const unsafe = structuredClone(snapshot);
  unsafe.connectedBankAccounts[0].current_balance = 250;
  assert.equal(previewCanonicalDebtSnowball(unsafe, previewClock, 9, 2026, 100, 0, "2026-10-20").selectedExtra, 0);
});

test("no active debts or dates beyond the canonical horizon do not invent a payoff date", () => {
  const snapshot = debtPreviewFixture();
  snapshot.bills = [];
  assert.equal(previewCanonicalDebtSnowball(snapshot, previewClock, 9, 2026, 100).debtFreeDate, null);
  const far = previewCanonicalDebtSnowball(debtPreviewFixture(), previewClock, 9, 2046, 100);
  assert.equal(far.debtFreeDate, null);
  assert.equal(far.months.length, 0);
  const stopped = debtPreviewFixture();
  stopped.bills[0].end_date = "2026-09-30";
  const stoppedResult = previewCanonicalDebtSnowball(stopped, previewClock, 9, 2026, 100);
  assert.equal(stoppedResult.debtFreeDate, null);
  assert.equal(stoppedResult.allocations.length, 0);
});

test("bank-month closing seeds following months including anchor-day obligations and year boundaries", () => {
  for (const [anchor, month, year, nextMonth, nextYear] of [["2026-10-02", 9, 2026, 10, 2026], ["2026-12-02", 11, 2026, 0, 2027]] as const) {
    const snapshot = bankObligationFixture(anchor);
    snapshot.incomes = [{ id: "pay", name: "Pay", amount: 200, frequency: "monthly", start_date: anchor, next_payment_date: anchor }];
    const projection = createFinancialProjection(snapshot, { now: new Date(`${anchor}T12:00:00Z`), timeZone: "America/Chicago" });
    const days = projection.getDailyBalances(month, year);
    assert.equal(days[1].balance, 1100);
    assert.equal(days.at(-1)?.balance, 1100);
    assert.equal(projection.getDailyBalances(nextMonth, nextYear)[0].balance, 1100);
    assert.equal(projection.getDailyBalances(nextMonth, nextYear).at(-1)?.balance, 1200);
  }
});

test("bank refresh keeps only unpaid occurrence remainder and preserves the original calendar day", () => {
  for (const [settlement, paid, expected] of [["partial", 40, 940], ["full", 40, 1000], ["exact", 100, 1000]] as const) {
    const snapshot = bankObligationFixture();
    snapshot.bills[0].due_day = 1;
    snapshot.transactions = [{ id: "paid", date: "2026-10-01", amount: -paid, category: "Bills", note: "Bill", source: "statement", review_status: "matched", review_resolution: "bill", review_allocations: [{ type: "bill", targetId: "bill", occurrenceDate: "2026-10-01", amount: paid, plannedAmount: 100, settlement }] }];
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
    const days = projection.getDailyBalances(9, 2026);
    assert.equal(days[1].balance, expected);
    assert.equal(projection.getDailyBalances(10, 2026)[0].balance, expected - 100);
    if (settlement === "partial") assert.ok(days[0].events?.some(item => item.kind === "bill" && item.amount === -60));
  }
});

test("legacy dated payment only closes its weekly occurrence and leaves later dates reserved", () => {
  const snapshot = bankObligationFixture("2026-10-09");
  snapshot.bills[0] = { ...snapshot.bills[0], frequency: "weekly", day_of_week: 5, start_date: "2026-10-02", next_payment_date: "2026-10-02" };
  snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: 500, paid_date: "2026-10-02" }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-09T12:00:00Z"), timeZone: "America/Chicago" });
  const days = projection.getDailyBalances(9, 2026);
  assert.equal(days[8].balance, 900);
  assert.equal(days.at(-1)?.balance, 600);
  assert.equal(projection.getDailyBalances(10, 2026)[0].balance, 600);
});

test("finalized legacy paid bill is not reserved a second time after refresh", () => {
  const snapshot = bankObligationFixture();
  snapshot.bills[0].due_day = 1;
  snapshot.overrides = [{ id: "paid", bill_id: "bill", month: 9, year: 2026, paid_amount: 80, paid_date: "2026-10-01", actual_amount: 80 }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
  assert.equal(projection.getDailyBalances(9, 2026)[1].balance, 1000);
  assert.equal(projection.getDailyBalances(10, 2026)[0].balance, 900);
});

test("manual account observations preserve unpaid bills instead of silently paying them", () => {
  for (const [paid, expected] of [[0, 900], [40, 940], [100, 1000]] as const) {
    const snapshot = bankObligationFixture();
    snapshot.bills[0].due_day = 1;
    snapshot.connectedBankAccounts = [];
    snapshot.accounts = [{ id: "cash", name: "Checking", account_type: "checking", current_balance: 1000, balance_as_of: "2026-10-02", is_active: true, created_at: "2026-01-01T12:00:00Z" }];
    snapshot.overrides = [{ id: "legacy", bill_id: "bill", month: 9, year: 2026, paid_amount: paid, paid_date: "2026-10-01" }];
    const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
    assert.equal(projection.getDailyBalances(9, 2026)[1].balance, expected);
    assert.equal(projection.getDailyBalances(10, 2026)[0].balance, expected - 100);
  }
});

test("overdue canonical debt minimum remains reserved and rolls forward once", () => {
  const snapshot = bankObligationFixture();
  snapshot.settings.debtPayoffEnabled = true;
  snapshot.bills[0] = { ...snapshot.bills[0], is_debt: true, balance: 500, interest_rate: 0, due_day: 1 };
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
  const days = projection.getDailyBalances(9, 2026);
  assert.equal(days[1].balance, 900);
  assert.equal(days.at(-1)?.balance, 900);
  assert.equal(projection.getDailyBalances(10, 2026)[0].balance, 800);
  assert.ok(days[0].events?.some(item => item.debtPlanAllocationKind === "required" && item.amount === -100));
});

test("legacy partial payment in a future month agrees with subsequent carryover", () => {
  const snapshot = bankObligationFixture();
  snapshot.overrides = [{ id: "future-partial", bill_id: "bill", month: 10, year: 2026, paid_amount: 40, paid_date: "2026-11-02" }];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-10-02T12:00:00Z"), timeZone: "America/Chicago" });
  assert.equal(projection.getDailyBalances(10, 2026).at(-1)?.balance, 840);
  assert.equal(projection.getDailyBalances(11, 2026)[0].balance, 840);
});

test("edited John payday anchor counts September deposits once, not planned plus actual", () => {
  const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.bills = [];
  snapshot.goals = [];
  snapshot.decisions = [];
  snapshot.settings.starting_balance = 0;
  snapshot.incomes = [{
    id: "john", name: "John", amount: 2425.36, frequency: "biweekly",
    start_date: "2026-09-02", next_payment_date: "2026-09-02",
  }];
  snapshot.transactions = [
    ["2026-09-02", "2026-09-04"],
    ["2026-09-16", "2026-09-18"],
    ["2026-09-30", "2026-10-02"],
  ].map(([date, occurrenceDate], index) => ({
    id: `john-${index}`, date, amount: 2425.36, category: "Income", note: "John paycheck",
    source: "statement", review_status: "matched", review_resolution: "income",
    review_allocations: [{ type: "income", targetId: "john", occurrenceDate, amount: 2425.36, settlement: "exact" }],
  }));
  const before = JSON.stringify(snapshot.transactions);
  const projection = createFinancialProjection(snapshot, {
    now: new Date("2026-10-01T12:00:00Z"), timeZone: "America/Chicago",
  });
  const cashFlow = projection.getCashFlow(8, 2026);
  assert.equal(cashFlow.monthlyIncome, 0);
  assert.equal(projection.getMonthlyIncome(8, 2026), 7276.08, "full planned income is independent of received matches");
  assert.equal(cashFlow.netTransactions, 7276.08);
  assert.equal(cashFlow.remaining, 7276.08);
  const days = projection.getDailyBalances(8, 2026);
  const events = days.flatMap(day => day.events ?? []);
  assert.equal(days.at(-1)?.balance, 7276.08);
  assert.equal(events.filter(event => event.kind === "scheduled_income" && event.sourceId === "john").length, 0);
  assert.equal(events.filter(event => event.kind === "transaction_income" && event.sourceId.startsWith("john-")).length, 3);
  assert.equal(JSON.stringify(snapshot.transactions), before, "stored occurrence dates remain untouched");
});

test("explicit distant payday match stays in its selected month", () => {
  const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.bills = [];
  snapshot.goals = [];
  snapshot.decisions = [];
  snapshot.settings.starting_balance = 0;
  snapshot.incomes = [{ id: "pay", name: "Pay", amount: 100, frequency: "monthly", start_date: "2026-09-01", next_payment_date: "2026-09-01" }];
  snapshot.transactions = [{
    id: "deposit", date: "2026-09-20", amount: 100, category: "Income", note: "Pay",
    source: "statement", review_status: "matched", review_resolution: "income",
    review_allocations: [{ type: "income", targetId: "pay", occurrenceDate: "2026-09-01", amount: 100, settlement: "exact" }],
  }];
  const projection = createFinancialProjection(snapshot, {
    now: new Date("2026-09-21T12:00:00Z"), timeZone: "America/Chicago",
  });
  assert.equal(projection.getCashFlow(8, 2026).monthlyIncome, 0);
  assert.equal(projection.getCashFlow(9, 2026).monthlyIncome, 100);
  assert.equal(projection.getDailyBalances(8, 2026).flatMap(day => day.events ?? []).filter(event => event.kind === "scheduled_income" && event.sourceId === "pay").length, 0);
  assert.equal(projection.getDailyBalances(9, 2026).flatMap(day => day.events ?? []).filter(event => event.kind === "scheduled_income" && event.sourceId === "pay").length, 1);
});

test("malformed saved bill amounts cannot poison the forecast", () => {
  const bill = normalizeBillRow({
    id: "utility",
    name: "Utility",
    amount: "NaN",
    balance: "NaN",
    interest_rate: "NaN",
    category: "Utilities",
    priority: 1,
    is_debt: false,
    due_day: 10,
    is_recurring: true,
    created_at: "2026-09-01T00:00:00.000Z",
  });
  const override = normalizeMonthlyOverrideRow({
    id: "override",
    bill_id: bill.id,
    month: 9,
    year: 2026,
    custom_amount: "NaN",
    paid_amount: "NaN",
    actual_amount: "NaN",
  });

  assert.equal(bill.amount, 0);
  assert.equal(bill.balance, 0);
  assert.equal(override.custom_amount, undefined);
  assert.equal(override.paid_amount, 0);
});

test("cold-cache bill exceptions retain amount, skip and freshness fields", () => {
  const moves = normalizeStoredBillDateMoves([{
    id: "cached", bill_id: "weekly", from_date: "2026-09-09T00:00:00Z", to_date: "2026-09-10",
    custom_amount: "44.50", is_skipped: true, updated_at: "2026-09-08T12:00:00Z",
    created_at: "2026-09-01T12:00:00Z",
  }]);
  assert.deepEqual(moves, [{
    id: "cached", bill_id: "weekly", from_date: "2026-09-09", to_date: "2026-09-10",
    custom_amount: 44.5, is_skipped: true, move_reason: "manual",
    created_at: "2026-09-01T12:00:00Z", updated_at: "2026-09-08T12:00:00Z",
  }]);
});

test("weekly occurrence exceptions change one amount and skip one date without changing siblings", () => {
  const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.settings.starting_balance = 1000;
  snapshot.incomes = [];
  snapshot.transactions = [];
  snapshot.deletedTransactions = [];
  snapshot.goals = [];
  snapshot.decisions = [];
  snapshot.extraPayments = [];
  snapshot.overrides = [];
  snapshot.bills = [{
    id: "weekly", name: "Weekly bill", amount: 25, category: "Other", priority: 1,
    is_debt: false, balance: 0, interest_rate: 0, due_day: 2, day_of_week: 3,
    next_payment_date: "2026-09-02", start_date: "2026-09-02", is_recurring: true,
    frequency: "weekly", created_at: "2026-09-01T00:00:00Z",
  }];
  snapshot.billDateMoves = [
    { id: "amount", bill_id: "weekly", from_date: "2026-09-09", to_date: "2026-09-09", custom_amount: 40, created_at: "2026-09-01T00:00:00Z" },
    { id: "skip", bill_id: "weekly", from_date: "2026-09-16", to_date: "2026-09-16", is_skipped: true, created_at: "2026-09-01T00:00:00Z" },
  ];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-09-01T12:00:00Z"), timeZone: "America/Chicago" });

  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 8, 2026), [2, 9, 23, 30]);
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2026-09-09"), 40);
  assert.equal(projection.getBillOccurrenceAmount(snapshot.bills[0], "2026-09-23"), 25);
  assert.equal(projection.getBillMonthlyTotal(snapshot.bills[0], 8, 2026), 115);
  const billEvents = projection.getDailyBalances(8, 2026).flatMap(day => day.events ?? []).filter(event => event.sourceId === "weekly");
  assert.deepEqual(billEvents.map(event => [event.date, event.amount]), [
    ["2026-09-02", -25], ["2026-09-09", -40], ["2026-09-23", -25], ["2026-09-30", -25],
  ]);
});

test("resolved move chains stay local to the projection revision and the bill's active range", () => {
  const snapshot = bankObligationFixture();
  const bill = snapshot.bills[0];
  const edit = { bill_id: bill.id, created_at: "2026-09-10" };
  snapshot.billDateMoves = [
    { ...edit, id: "move", from_date: "2026-10-02", to_date: "2026-11-01", custom_amount: 125 },
    { ...edit, id: "again", from_date: "2026-11-01", to_date: "2026-11-03" },
    { ...edit, id: "skip", from_date: "2026-11-02", to_date: "2026-11-02", is_skipped: true },
  ];
  const original = createFinancialProjection(snapshot, previewClock);
  assert.deepEqual(original.getBillOccurrencesInMonth(bill, 9, 2026), []);
  assert.deepEqual(original.getBillOccurrencesInMonth(bill, 10, 2026), [3]);
  assert.equal(original.getBillMonthlyTotal(bill, 10, 2026), 125);
  const laterStart = { ...bill, start_date: "2026-11-01" };
  assert.deepEqual(original.getBillOccurrencesInMonth(laterStart, 10, 2026), []);
  const restored = createFinancialProjection({ ...snapshot, billDateMoves: [] }, previewClock);
  assert.deepEqual(restored.getBillOccurrencesInMonth(bill, 10, 2026), [2]);
  assert.equal(restored.getBillMonthlyTotal(bill, 10, 2026), 100);
  assert.equal(original.getBillMonthlyTotal(bill, 10, 2026), 125);
});

test("ending a series ignores moved and custom exceptions on the selected and later occurrences", () => {
  const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
  snapshot.settings.starting_balance = 500;
  snapshot.incomes = []; snapshot.transactions = []; snapshot.deletedTransactions = [];
  snapshot.goals = []; snapshot.decisions = []; snapshot.extraPayments = []; snapshot.overrides = [];
  snapshot.bills = [{
    id: "weekly", name: "Weekly", amount: 25, category: "Other", priority: 1, is_debt: false,
    balance: 0, interest_rate: 0, due_day: 2, day_of_week: 3, next_payment_date: "2026-09-02",
    start_date: "2026-09-02", end_date: "2026-09-08", is_recurring: true, frequency: "weekly",
    created_at: "2026-09-01T00:00:00Z",
  }];
  snapshot.billDateMoves = [
    { id: "selected", bill_id: "weekly", from_date: "2026-09-09", to_date: "2026-09-20", custom_amount: 40, created_at: "2026-09-01T00:00:00Z" },
    { id: "later", bill_id: "weekly", from_date: "2026-09-16", to_date: "2026-09-16", custom_amount: 55, created_at: "2026-09-01T00:00:00Z" },
  ];
  const projection = createFinancialProjection(snapshot, { now: new Date("2026-09-01T12:00:00Z"), timeZone: "America/Chicago" });
  assert.deepEqual(projection.getBillOccurrencesInMonth(snapshot.bills[0], 8, 2026), [2]);
  assert.equal(projection.getBillMonthlyTotal(snapshot.bills[0], 8, 2026), 25);
  assert.deepEqual(
    projection.getDailyBalances(8, 2026).flatMap(day => day.events ?? []).filter(event => event.sourceId === "weekly").map(event => event.date),
    ["2026-09-02"],
  );
});

// The original capture dropped unpaid Rent ($900) at bank refresh. Keep that
// provenance intact while auditing the corrected bank-anchored expectations.
const obligationReserveCorrections: Record<string, { hash: string; endings: number[] }> = {
  "connected-anchor-deleted-posted-reviewed-income": { hash: "178e8b438a8efca4a50326c2354ab546d82a1490cadc6927a8dfeb62848a49ee", endings: [1140, 3355, 5570] },
  "pending-matched-debt-no-double-charge": { hash: "a1a02d96a745b888f2ff189bf0247355fe480bd01a463ff3a273b5dd964fcb02", endings: [1140, 3355, 5570] },
  "manual-anchor-transfer-preservation": { hash: "0dd6daa375ecf9b924ffd72b76cb49218c023aa375f06e64f1ffe88adc3f9414", endings: [1348, 3563, 5778] },
  "reviewed-partial-required-snapshot-overrides": { hash: "73094e2f888c8a171c4db3331f0b53e5ab0782c941c3f9d87aa78527d3d724af", endings: [2835, 5050, 7265] },
};

for (const fixture of golden.cases) {
  test(`legacy BudgetContext parity: ${fixture.name}`, () => {
    const snapshot = structuredClone(
      fixture.snapshot,
    ) as unknown as FinancialProjectionSnapshot;
    const before = JSON.stringify(snapshot);
    const projection = createFinancialProjection(snapshot, {
      now: new Date(golden.now),
      timeZone: golden.timeZone,
    });
    const result = [8, 9, 10].map((month) => ({
      month,
      cashFlow: projection.getCashFlow(month, 2026),
      daily: projection.getDailyBalances(month, 2026),
      debtPlan: projection.getDebtPlanForMonth(month, 2026),
      remainingDebtPlan: projection.getRemainingDebtPlanForMonth(month, 2026),
      occurrences: snapshot.bills.map((bill) => [
        bill.id,
        projection.getBillOccurrencesInMonth(bill, month, 2026),
      ]),
    }));
    assert.equal(
      createHash("sha256").update(JSON.stringify(result)).digest("hex"),
      obligationReserveCorrections[fixture.name]?.hash ?? fixture.expectedHash,
    );
    const correction = obligationReserveCorrections[fixture.name];
    if (correction) assert.deepEqual(result.map(month => month.daily.at(-1)?.balance), correction.endings);
    if (fixture.name === "reviewed-partial-required-snapshot-overrides") {
      // $400 finalized rent + $35 reviewed debt are paid; $75 debt remains.
      // $3,000 income - $400 - $35 - $75 - $75 bucket - $80 trip = $2,335.
      assert.deepEqual(result[0].cashFlow, {
        monthlyIncome: 3000, totalBillsDue: 75, totalPaid: 435,
        netTransactions: -35, goalAllocations: 75, remaining: 2335,
      });
    }
    assert.equal(
      JSON.stringify(snapshot),
      before,
      "reads do not mutate household input",
    );
    assert.equal(
      projection.getDailyBalances(8, 2026),
      result[0].daily,
      "same revision reuses daily array",
    );
    assert.equal(projection.getCashFlow(8, 2026), result[0].cashFlow);
  });
}

test("ledger and amount reads defer the household clock and bank observation until needed", context => {
  const snapshot = debtPreviewFixture();
  const format = context.mock.method(Intl, "DateTimeFormat");
  const projection = createFinancialProjection(snapshot, previewClock);
  assert.deepEqual(projection.debtSourceCommitments, []);
  assert.deepEqual(projection.transactionLedger.cashTransactions, []);
  assert.equal(projection.getAmount(snapshot.bills[0], 9, 2026), 100);
  assert.equal(format.mock.callCount(), 0);

  assert.ok(projection.getDebtPlanForMonth(9, 2026));
  assert.equal(format.mock.callCount(), 1, "the debt plan only needs the household date");
  assert.equal(projection.getDailyBalances(9, 2026).at(-1)?.balance, 99900);
  assert.equal(format.mock.callCount(), 2, "the first balance also needs the bank observation date");
  assert.equal(projection.getDailyBalances(10, 2026).at(-1)?.balance, 99800);
  projection.getCashFlow(11, 2026);
  assert.equal(format.mock.callCount(), 2, "later months reuse the same dates");
});

test("one injected clock respects household month boundaries and does not drift", () => {
  const snapshot = structuredClone(
    golden.cases[0].snapshot,
  ) as unknown as FinancialProjectionSnapshot;
  const now = new Date("2026-10-01T02:00:00Z");
  const chicago = createFinancialProjection(snapshot, {
    now,
    timeZone: "America/Chicago",
  });
  const tokyo = createFinancialProjection(snapshot, {
    now,
    timeZone: "Asia/Tokyo",
  });
  now.setUTCFullYear(2030);
  assert.ok(chicago.getDebtPlanForMonth(8, 2026));
  assert.equal(tokyo.getDebtPlanForMonth(8, 2026), null);
  assert.throws(
    () =>
      createFinancialProjection(snapshot, {
        now: new Date(NaN),
        timeZone: "UTC",
      }),
    /valid projection clock/,
  );
});

test("lazy revision reader avoids startup work and advances only when an existing dated read crosses midnight", () => {
  const snapshot = structuredClone(
    golden.cases[0].snapshot,
  ) as unknown as FinancialProjectionSnapshot;
  let now = new Date("2026-10-01T02:00:00Z");
  let reads = 0;
  const reader = createFinancialProjectionReader(snapshot, {
    now: () => {
      reads++;
      return now;
    },
    timeZone: "America/Chicago",
  });
  assert.equal(reads, 0);
  const callback = reader.getDailyBalances;
  const september = callback(8, 2026);
  assert.equal(callback, reader.getDailyBalances);
  assert.equal(reader.getDailyBalances(8, 2026), september);
  const beforeAmountReads = reads;
  for (let i = 0; i < 50; i++) reader.getAmount(snapshot.bills[0], 8, 2026);
  assert.equal(
    reads,
    beforeAmountReads,
    "non-dated lookups do not format the timezone on each call",
  );
  now = new Date("2026-10-01T06:00:00Z");
  assert.equal(reader.getDebtPlanForMonth(8, 2026), null);
  assert.notEqual(reader.getDailyBalances(8, 2026), september);
});

test("shared normalizers preserve required snapshots, allocations, account identities and unknown bank flags", () => {
  assert.equal(
    normalizeMonthlyOverrideRow({
      paid_amount: "35",
      required_debt_amount: "35",
      planned_debt_amount: "60",
      custom_amount: null,
    }).required_debt_amount,
    35,
  );
  const transaction = normalizeTransactionRow({
    id: "review",
    amount: "-35",
    review_allocations: [
      {
        type: "bill",
        amount: "35",
        plannedAmount: "60",
        settlement: "partial",
      },
    ],
  });
  assert.equal(transaction.review_allocations?.[0].plannedAmount, 60);
  const identities = normalizeConnectedBankRows([
    {
      id: "bank",
      plaid_account_id: "pa",
      account_type: "depository",
      account_subtype: "checking",
      current_balance: null,
      is_active: false,
    },
  ]);
  assert.equal(identities[0].current_balance_available, false);
  const collections = accountAwareTransactionCollections(
    [
      {
        id: "old",
        date: "2026-09-01",
        amount: -10,
        source: "plaid",
        plaid_account_id: "pa",
        deleted_at: "2026-09-02",
      },
    ],
    identities,
  );
  assert.equal(collections.deleted.length, 1);
  assert.equal(collections.unknownPlaid.length, 0);
});

test("shared engine has no React, auth, storage, network or un-injected current clock", () => {
  const source = readFileSync(
    join(process.cwd(), "lib", "financialProjection.ts"),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /from ["']react|supabase|recordDiagnostic|new Date\(\)|Date.now\(\)|useMemo|useCallback/,
  );
  assert.match(golden.capturedFrom, /Unmodified BudgetContext callbacks/);
  assert.match(golden.legacyCommit, /^316845d[0-9a-f]{33}$/);
});

test("an early January payday is cash only in December and leaves February intact", () => {
  for (const skipped of [false, true]) {
    const snapshot = structuredClone(golden.cases[0].snapshot) as unknown as FinancialProjectionSnapshot;
    snapshot.bills = [];
    snapshot.goals = [];
    snapshot.decisions = [];
    snapshot.settings.starting_balance = 0;
    snapshot.incomes = [{ id: "pay", name: "Pay", amount: 1500, frequency: "monthly",
      start_date: "2026-12-04", next_payment_date: "2027-01-04", excluded_dates: skipped ? ["2027-01-04"] : [] }];
    snapshot.transactions = ["2026-12-01", "2026-12-22"].map((date, index) => ({
      id: "deposit-" + index, date, amount: 1500, category: "Income", note: "Pay", source: "statement",
      review_status: "matched", review_resolution: "income",
      review_allocations: [{ type: "income", targetId: "pay", occurrenceDate: index ? "2027-01-04" : "2026-12-04",
        amount: 1500, plannedAmount: 1500, settlement: "exact", earlyIncome: skipped && index === 1 }],
    }));
    const projection = createFinancialProjection(snapshot, {
      now: new Date("2026-12-22T17:00:00Z"), timeZone: "America/Chicago",
    });
    assert.equal(projection.getCashFlow(11, 2026).netTransactions, 3000);
    assert.equal(projection.getCashFlow(11, 2026).monthlyIncome, 0);
    assert.equal(projection.getCashFlow(0, 2027).monthlyIncome, 0);
    assert.equal(projection.getCashFlow(1, 2027).monthlyIncome, 1500);
    assert.equal(projection.getDailyBalances(11, 2026).at(-1)?.balance, 3000);
    assert.equal(projection.getDailyBalances(0, 2027).at(-1)?.balance, 3000);
    assert.equal(projection.getDailyBalances(1, 2027).at(-1)?.balance, 4500);
  }
});

test("a quarterly first payment stays partial until its posted amount closes this occurrence only", () => {
  const snapshot = bankObligationFixture("2026-12-23");
  const date = "2026-12-22";
  const bill = snapshot.bills[0];
  Object.assign(bill, { name: "Phone", frequency: "quarterly", amount: 55, due_day: 22, next_payment_date: date, start_date: date });
  const clock = { now: new Date("2026-12-23T12:00:00Z"), timeZone: "America/Chicago" };
  snapshot.transactions = [{
    id: "posting", date, amount: -37.93, category: "Other", note: "Phone", source: "plaid",
    linked_bill_id: bill.id, matched_occurrence_date: date, review_status: "matched", review_resolution: "bill",
    review_allocations: [{ type: "bill", targetId: bill.id, occurrenceDate: date, amount: 37.93, plannedAmount: 55, settlement: "partial" }],
  }];
  const tx = snapshot.transactions[0];
  const allocation = tx.review_allocations![0];
  assert.equal(singlePartialBillMatch([tx], bill.id, date), tx);
  assert.equal(singlePartialBillMatch([tx], bill.id, "2027-03-22"), undefined);
  assert.equal(singlePartialBillMatch([tx, { ...tx, id: "another" }], bill.id, date), undefined);
  for (const patch of [{ pending: true }, { removed_at: date }, { deleted_at: date }, { amount: -55 }, { review_allocations: [allocation, allocation] }]) {
    assert.equal(singlePartialBillMatch([{ ...tx, ...patch }], bill.id, date), undefined);
  }
  // A legacy quick tap may have written the estimate without closing the posting.
  snapshot.overrides = [{ id: "override", bill_id: bill.id, month: 11, year: 2026,
    actual_amount: 37.93, paid_amount: 55, paid_date: date }];
  const partial = createFinancialProjection(structuredClone(snapshot), clock);
  assert.equal(partial.getPaidAmount(bill.id, 11, 2026), 37.93);
  assert.equal(partial.getDailyBalances(11, 2026).at(-1)?.balance, 982.93);

  allocation.settlement = "full";
  Object.assign(snapshot.overrides[0], { paid_amount: 37.93, custom_amount: 37.93 });
  assert.equal(singlePartialBillMatch([tx], bill.id, date), undefined);
  const closed = createFinancialProjection(snapshot, clock);
  assert.equal(closed.getPaidAmount(bill.id, 11, 2026), 37.93);
  assert.equal(closed.getBillMonthlyTotal(bill, 11, 2026), 37.93);
  assert.equal(closed.getDailyBalances(11, 2026).at(-1)?.balance, 1000);
  assert.deepEqual([0, 1, 2].map(month => closed.getBillOccurrencesInMonth(bill, month, 2027)), [[], [], [22]]);
  assert.equal(closed.getBillMonthlyTotal(bill, 2, 2027), 55);
  assert.equal(closed.getDailyBalances(2, 2027).at(-1)?.balance, 945);
});

test("closing an early posted payment on a moved debt frees only the remainder and preserves next month", () => {
  const snapshot = bankObligationFixture("2026-12-23");
  snapshot.settings.debtPayoffEnabled = true;
  snapshot.settings.paymentMethod = "snowball";
  const bill = snapshot.bills[0], occurrenceDate = "2026-12-28", date = "2026-12-23";
  Object.assign(bill, { name: "Discover", is_debt: true, include_in_snowball: true, frequency: "monthly", amount: 90,
    due_day: 22, balance: 914, interest_rate: 0, is_recurring: true });
  snapshot.billDateMoves = [{ id: "move", bill_id: bill.id, from_date: "2026-12-22", to_date: occurrenceDate, created_at: "2026-12-01" }];
  snapshot.transactions = [{
    id: "posted", date, amount: -86, category: "Debt", note: bill.name, source: "plaid",
    linked_bill_id: bill.id, matched_occurrence_date: occurrenceDate, review_status: "matched", review_resolution: "bill",
    debt_applied_bill_id: bill.id, debt_applied_amount: 86, match_reason: "confirmed_bill_match",
    review_allocations: [{ type: "bill", targetId: bill.id, occurrenceDate, amount: 86, plannedAmount: 90, settlement: "partial" }],
  }];
  snapshot.overrides = [{ id: "override", bill_id: bill.id, month: 11, year: 2026, actual_amount: 86, paid_amount: 86, paid_date: date }];
  const tx = snapshot.transactions[0];
  const verified = { ...tx, linked_bill_id: undefined };
  assert.equal(singlePartialBillMatch([verified], bill.id, occurrenceDate), verified);
  for (const patch of [{ match_reason: undefined }, { linked_bill_id: "other" }, { debt_applied_bill_id: "other" }]) {
    assert.equal(singlePartialBillMatch([{ ...verified, ...patch }], bill.id, occurrenceDate), undefined);
  }
  const clock = { now: new Date("2026-12-24T12:00:00Z"), timeZone: "America/Chicago" };
  const partial = createFinancialProjection(structuredClone(snapshot), clock);
  assert.equal(partial.getBillMonthlyTotal(bill, 11, 2026), 90);
  assert.equal(partial.getBillEffectiveMonthlyTotal(bill, 11, 2026), 90);
  assert.equal(partial.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 4);
  assert.equal(partial.getDailyBalances(11, 2026).at(-1)?.balance, 996);
  tx.review_allocations![0].settlement = "full";
  const closed = createFinancialProjection(snapshot, clock);
  assert.equal(closed.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment ?? 0, 0);
  assert.equal(closed.getDailyBalances(11, 2026).at(-1)?.balance, 1000);
  assert.equal(closed.getDebtPlanForMonth(0, 2027)?.payments[0].balanceBefore, 914);
  assert.equal(closed.getRemainingDebtPlanForMonth(0, 2027)?.plannedPayment, 90);
  assert.equal(closed.getDailyBalances(0, 2027).at(-1)?.balance, 910);

  for (const saved of [
    { planned_debt_amount: 90, required_debt_amount: 90 },
    { custom_amount: 90 },
  ]) {
    const savedPlan = structuredClone(snapshot);
    Object.assign(savedPlan.overrides[0], saved);
    savedPlan.transactions[0].auto_matched = true;
    const forecast = createFinancialProjection(savedPlan, clock);
    assert.equal(forecast.getBillMonthlyTotal(bill, 11, 2026), 86);
    assert.equal(forecast.getBillEffectiveMonthlyTotal(bill, 11, 2026), 86);
    assert.equal(forecast.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment ?? 0, 0);
    assert.equal(forecast.getDailyBalances(11, 2026).at(-1)?.balance, 1000);
    assert.equal(forecast.getDebtPlanForMonth(0, 2027)?.payments[0].balanceBefore, 914);
    assert.equal(forecast.getDailyBalances(0, 2027).at(-1)?.balance, 910);
  }
  for (const saved of [{ planned_debt_amount: 110 }, { custom_amount: 110 }]) {
    const savedPlan = structuredClone(snapshot);
    Object.assign(savedPlan.overrides[0], saved);
    const withExtra = createFinancialProjection(savedPlan, clock);
    assert.equal(withExtra.getBillMonthlyTotal(bill, 11, 2026), 106);
    assert.equal(withExtra.getBillEffectiveMonthlyTotal(bill, 11, 2026), 106);
    assert.equal(withExtra.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 20);
  }

  // Ordinary auto matches preserve the estimate in storage for undo.
  bill.is_debt = false;
  tx.auto_matched = true;
  delete tx.debt_applied_bill_id;
  delete tx.debt_applied_amount;
  snapshot.overrides[0].custom_amount = 90;
  for (const state of ["partial", "full"] as const) {
    tx.review_allocations![0].settlement = state;
    const projection = createFinancialProjection(structuredClone(snapshot), clock);
    const expected = state === "partial" ? 90 : 86;
    assert.equal(projection.getBillMonthlyTotal(bill, 11, 2026), expected);
    assert.equal(projection.getBillEffectiveMonthlyTotal(bill, 11, 2026), expected);
    assert.equal(projection.getPaidAmount(bill.id, 11, 2026), 86);
    assert.equal(projection.getBillMonthlyTotal(bill, 0, 2027), 90);
  }
});

test("a manually finalized payment takes precedence over that date's earlier estimate", () => {
  const snapshot = bankObligationFixture();
  const bill = snapshot.bills[0];
  const date = "2026-10-03";
  snapshot.billDateMoves = [{ id: "move", bill_id: bill.id, from_date: "2026-10-02",
    to_date: date, custom_amount: 55, created_at: "2026-10-01" }];
  const partial = { id: "paid", bill_id: bill.id, month: 9, year: 2026, paid_amount: 37, paid_date: date };
  const finalized = { ...partial, actual_amount: 37, custom_amount: 37 };
  snapshot.overrides = [partial];
  assert.equal(createFinancialProjection(snapshot, previewClock).getBillOccurrenceAmount(bill, date), 55);
  snapshot.overrides = [finalized];
  const closed = createFinancialProjection(snapshot, previewClock);
  assert.equal(closed.getBillOccurrenceAmount(bill, date), 37);
  assert.equal(closed.getBillMonthlyTotal(bill, 9, 2026), 37);
  assert.equal(closed.getBillMonthlyTotal(bill, 10, 2026), 100);
  snapshot.overrides = [{ ...finalized, paid_date: undefined, actual_amount: undefined, paid_amount: 0 }];
  assert.equal(createFinancialProjection(snapshot, previewClock).getBillOccurrenceAmount(bill, date), 55);
});

test("a lower weekly debt payment releases only the confirmed date's difference from a saved plan", () => {
  const date = "2026-12-04";
  const snapshot = bankObligationFixture(date);
  snapshot.settings.debtPayoffEnabled = true;
  snapshot.settings.paymentMethod = "snowball";
  const bill = snapshot.bills[0];
  Object.assign(bill, { is_debt: true, include_in_snowball: true, frequency: "weekly", amount: 90,
    day_of_week: 5, balance: 914, interest_rate: 0, is_recurring: true });
  snapshot.transactions = [{
    id: "posted", date, amount: -86, category: "Debt", note: bill.name, source: "plaid", auto_matched: true,
    linked_bill_id: bill.id, matched_occurrence_date: date, review_status: "matched", review_resolution: "bill",
    debt_applied_bill_id: bill.id, debt_applied_amount: 86,
    review_allocations: [{ type: "bill", targetId: bill.id, occurrenceDate: date, amount: 86, plannedAmount: 90, settlement: "partial" }],
  }];
  snapshot.overrides = [{ id: "override", bill_id: bill.id, month: 11, year: 2026, planned_debt_amount: 90,
    actual_amount: 86, paid_amount: 86, paid_date: date }];
  const clock = { now: new Date("2026-12-05T12:00:00Z"), timeZone: "America/Chicago" };
  for (const state of ["partial", "full"] as const) {
    snapshot.transactions[0].review_allocations![0].settlement = state;
    const projection = createFinancialProjection(structuredClone(snapshot), clock);
    const expected = state === "partial" ? 274 : 270;
    assert.equal(projection.getBillMonthlyTotal(bill, 11, 2026), 86 + expected);
    assert.equal(projection.getBillEffectiveMonthlyTotal(bill, 11, 2026), 86 + expected);
    assert.equal(projection.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, expected);
    assert.equal(projection.getDebtPlanForMonth(0, 2027)?.payments[0].balanceBefore, 914 - expected);
    assert.equal(projection.getDailyBalances(11, 2026).at(-1)?.balance, 1000 - expected);
  }
  snapshot.overrides[0].planned_debt_amount = 110;
  const withWeeklyExtra = createFinancialProjection(snapshot, clock);
  assert.equal(withWeeklyExtra.getBillMonthlyTotal(bill, 11, 2026), 436);
  assert.equal(withWeeklyExtra.getBillEffectiveMonthlyTotal(bill, 11, 2026), 436);
  assert.equal(withWeeklyExtra.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 350);
});
