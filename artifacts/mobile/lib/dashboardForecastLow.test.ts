import assert from "node:assert/strict";
import test from "node:test";
import { scanDashboardForecastLow } from "./dashboardForecastLow";

type Input = Parameters<typeof scanDashboardForecastLow>[0];
type Day = ReturnType<Input["getDailyBalances"]>[number];

function monthDays(month: number, year: number, amounts: Record<string, number> = {}): Day[] {
  return Array.from({ length: new Date(Date.UTC(year, month + 1, 0)).getUTCDate() }, (_, i) => {
    const balanceDate = new Date(Date.UTC(year, month, i + 1)).toISOString().slice(0, 10);
    return { day: i + 1, balanceDate, balance: amounts[balanceDate] ?? 5038.34, balanceSource: "projected" };
  });
}

const base: Input = {
  startDate: "2026-12-27", horizonMonths: 2, floor: 500,
  getPlannedTransferIssues: () => [],
  getDailyBalances: (month, year) => monthDays(month, year, {
    "2026-12-26": -1000, "2026-12-28": 4107.34, "2027-01-20": -192.35, "2027-02-26": -342.04,
  }),
};

function result(overrides: Partial<Input> = {}) {
  const scan = scanDashboardForecastLow({ ...base, ...overrides });
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value;
}

test("the selected window extends beyond month end and payday, excluding history and later months", () => {
  assert.deepEqual(result({ horizonMonths: 1 }), {
    status: "ready", startDate: base.startDate, endDate: "2026-12-31", lowDate: "2026-12-28",
    balance: 4107.34, floor: 500, gap: 3607.34,
  });
  assert.deepEqual(result(), {
    status: "ready", startDate: base.startDate, endDate: "2027-01-31", lowDate: "2027-01-20",
    balance: -192.35, floor: 500, gap: -692.35,
  });
  assert.deepEqual(result({ horizonMonths: 3 }), {
    status: "ready", startDate: base.startDate, endDate: "2027-02-28", lowDate: "2027-02-26",
    balance: -342.04, floor: 500, gap: -842.04,
  });
});

test("includes today, keeps the earliest tie and compares balances with the floor in cents", () => {
  for (const [balance, gap] of [[0, -500], [500, 0], [499.99, -0.01], [500.01, 0.01]]) {
    const value = result({ getDailyBalances: (month, year) => monthDays(month, year, {
      "2026-12-27": balance, "2027-01-31": balance,
    }) });
    assert.equal(value.status, "ready");
    assert.deepEqual([value.balance, value.gap, value.lowDate], [balance, gap, base.startDate]);
  }
});

test("checks the last day of a leap month at the full 24-month boundary", () => {
  const value = result({
    startDate: "2026-03-31", horizonMonths: 24, floor: 0,
    getDailyBalances: (month, year) => monthDays(month, year, { "2028-02-29": -0.01 }),
  });
  assert.equal(value.status, "ready");
  assert.deepEqual([value.endDate, value.lowDate, value.balance, value.gap], ["2028-02-29", "2028-02-29", -0.01, -0.01]);
});

test("a missing, duplicate, stale, or unavailable close never produces an optimistic partial result", () => {
  for (const damage of [
    (days: Day[]) => days.pop(),
    (days: Day[]) => days.push(days[0]),
    (days: Day[]) => days[0].balanceDate = "2026-01-01",
    (days: Day[]) => days[0].balanceSource = "unavailable",
    (days: Day[]) => days[0].balanceUnavailableReason = "history_error",
    (days: Day[]) => days[0].balance = NaN,
    (days: Day[]) => days[0].balance = Infinity,
  ]) {
    const value = result({ getDailyBalances: (month, year) => {
      const days = monthDays(month, year);
      if (year === 2027) damage(days);
      return days;
    } });
    assert.equal(value.status, "unavailable");
  }
  assert.equal(result({ getDailyBalances: (m, y) => monthDays(m, y).filter(row => row.balanceDate >= base.startDate) }).status, "ready");
});

test("rejects invalid settings, future starting dates and gaps in planned transfers", () => {
  for (const overrides of [
    { startDate: "2026-02-29" }, { startingBalanceDate: "2026-12-28" }, { floor: NaN }, { floor: -1 },
    { horizonMonths: 0 }, { horizonMonths: 1.5 }, { horizonMonths: 25 }, { horizonMonths: NaN },
    { getPlannedTransferIssues: () => [{}] }, { getPlannedTransferIssues: () => [{ occurrenceDate: "2027-01-01" }] },
  ]) assert.equal(result(overrides).status, "unavailable");
  // A partial transfer originally scheduled in the past can carry into a future month.
  assert.equal(result({
    getPlannedTransferIssues: month => month === 0 ? [{ occurrenceDate: "2026-12-26" }] : [],
  }).status, "unavailable");
});

test("yields between months so an interrupted scan cannot show a partial low or continue reading", () => {
  const calls: number[] = [];
  const scan = scanDashboardForecastLow({ ...base, horizonMonths: 24, getDailyBalances: (month, year) => {
    calls.push(month);
    return monthDays(month, year);
  } });
  assert.deepEqual(calls, []);
  assert.deepEqual(scan.next(), { done: false, value: undefined });
  assert.deepEqual(calls, [11]);
  scan.return({ status: "unavailable" });
  assert.equal(scan.next().done, true);
  assert.deepEqual(calls, [11]);
});
