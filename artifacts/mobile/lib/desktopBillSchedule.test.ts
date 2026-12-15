import assert from "node:assert/strict";
import test from "node:test";
import { billCalendarEntries, buildDesktopBillSchedule, isoDate } from "./desktopBillSchedule";
import { createFinancialProjection } from "./financialProjection";
import { DEFAULT_SETTINGS } from "./financialProjectionInput";
import type { Bill, FinancialProjectionSnapshot, Transaction } from "./financialProjectionTypes";

const weekly: Bill = {
  id: "weekly", name: "After school", amount: 150, category: "Childcare", priority: 99,
  due_day: 6, day_of_week: 3, frequency: "weekly", is_recurring: true,
  start_date: "2027-01-01", end_date: "2027-04-30", created_at: "2026-12-01",
  is_debt: false, balance: 0, interest_rate: 0,
};
function payment(occurrenceDate: string, amount: number, settlement: "full" | "exact" | "partial"): Transaction {
  return {
    id: occurrenceDate, date: occurrenceDate, category: weekly.category, note: weekly.name,
    amount: -amount, review_status: "matched", review_resolution: "bill",
    review_allocations: [{ type: "bill", targetId: weekly.id, occurrenceDate, amount, plannedAmount: 150, settlement }],
  };
}
function schedule(today: string, values: Partial<FinancialProjectionSnapshot> = {}) {
  const snapshot: FinancialProjectionSnapshot = {
    bills: [weekly], settings: DEFAULT_SETTINGS, transactions: [], deletedTransactions: [],
    overrides: [], billDateMoves: [], incomes: [], goals: [], extraPayments: [], decisions: [],
    accounts: [], connectedBankAccounts: [], transactionAccountIdentities: [],
    pendingBankTransactions: [], pendingPlanMatches: [], ...values,
  };
  const projection = createFinancialProjection(snapshot, { now: new Date(today + "T23:59:00Z"), timeZone: "UTC" });
  const result = buildDesktopBillSchedule({
    ...projection, today, bills: snapshot.bills, transactions: snapshot.transactions,
    nextOccurrence: (bill, getDays) => {
      const [startYear, startMonth] = today.split("-").map(Number);
      for (let offset = 0; offset < 2; offset++) {
        const date = new Date(startYear, startMonth - 1 + offset, 1);
        const month = date.getMonth(), year = date.getFullYear();
        for (const day of getDays(bill, month, year)) {
          const iso = isoDate(year, month, day);
          if (iso >= today) return { day, month, year, iso };
        }
      }
      return null;
    },
  });
  return { ...result, projection };
}

const monthly: Bill = { ...weekly, frequency: "monthly", due_day: 5, amount: 100 };
const manual = { id: "manual", bill_id: monthly.id, month: 0, year: 2027, paid_date: "2027-01-03" };

test("demo rent and utilities paid together on January 4 agree with the mobile total", () => {
  const bills = [
    { ...monthly, id: "demo-rent", due_day: 1, amount: 1450 },
    { ...monthly, id: "demo-utilities", due_day: 10, amount: 185 },
  ];
  const { currentRows, dueNextSeven } = schedule("2027-01-04", {
    bills,
    overrides: bills.map(bill => ({
      ...manual, id: bill.id, bill_id: bill.id, paid_date: "2027-01-04",
      paid_amount: bill.amount, actual_amount: bill.amount,
    })),
  });
  assert.equal(currentRows.reduce((sum, row) => sum + row.paidAmount, 0), 1635);
  assert.equal(currentRows.reduce((sum, row) => sum + row.remainingAmount, 0), 0);
  assert.deepEqual(dueNextSeven, []);
  assert.deepEqual(billCalendarEntries(currentRows).get(4), { amount: 1635, paid: true });
});

test("a monthly finalization replaces the obligation, even at zero, and cannot reopen on its old date", () => {
  for (const actual of [80, 120, 0]) {
    for (const today of ["2027-01-04", "2027-01-10"]) {
      const { currentRows, tableRows, dueNextSeven, projection } = schedule(today, {
        bills: [monthly],
        overrides: [{ ...manual, paid_amount: actual, actual_amount: actual }],
      });
      const forecast = projection.getCashFlow(0, 2027);
      assert.equal(forecast.totalPaid, actual);
      assert.equal(currentRows.reduce((sum, row) => sum + row.paidAmount, 0), forecast.totalPaid);
      assert.equal(currentRows.reduce((sum, row) => sum + row.remainingAmount, 0), forecast.totalBillsDue);
      assert.deepEqual(currentRows.map(row => [row.day, row.status, row.scheduledAmount]),
        actual ? [[3, "Paid", actual]] : []);
      assert.deepEqual(billCalendarEntries(currentRows).get(3), actual ? { amount: actual, paid: true } : undefined);
      assert.equal(tableRows.some(row => row.iso === "2027-01-05"), false);
      assert.deepEqual(dueNextSeven, []);
      assert.equal(tableRows.at(-1)?.iso, "2027-02-05");
    }
  }
});

test("a zero custom amount leaves no overdue or upcoming obligation for the month", () => {
  const { currentRows, tableRows } = schedule("2027-01-10", {
    bills: [monthly], overrides: [{ ...manual, custom_amount: 0, paid_amount: 0 }],
  });
  assert.deepEqual(currentRows, []);
  assert.deepEqual(tableRows.map(row => row.iso), ["2027-02-05"]);
});

test("a reviewed settlement overrides a stale manual finalization for that bill month", () => {
  const { currentRows, projection } = schedule("2027-01-10", {
    bills: [monthly], overrides: [{ ...manual, paid_amount: 80, actual_amount: 80 }],
    transactions: [payment("2027-01-05", 93.25, "full")],
  });
  assert.deepEqual(currentRows.map(row => [row.iso, row.scheduledAmount, row.paidAmount, row.remainingAmount]),
    [["2027-01-05", 93.25, 93.25, 0]]);
  assert.equal(projection.getCashFlow(0, 2027).totalPaid, 93.25);
});

test("only a manually finalized whole month distributes its actual among multiple dates", () => {
  const overrides = [{ ...manual, paid_amount: 480, actual_amount: 480 }];
  const finalized = schedule("2027-01-10", { overrides });
  assert.deepEqual(finalized.currentRows.map(row => [row.day, row.paidAmount, row.remainingAmount]),
    [[6, 120, 0], [13, 120, 0], [20, 120, 0], [27, 120, 0]]);
  const reviewed = schedule("2027-01-10", { overrides, transactions: [payment("2027-01-06", 150, "exact")] });
  assert.deepEqual(reviewed.currentRows.map(row => row.remainingAmount), [0, 150, 150, 150]);
});

test("manual finalizations distribute whole cents in calendar order and preserve a single cent", () => {
  for (const actual of [100.01, 0.01]) {
    const { currentRows } = schedule("2027-01-10", {
      overrides: [{ ...manual, paid_amount: actual, actual_amount: actual }],
    });
    assert.deepEqual(currentRows.map(row => [row.day, row.paidAmount]),
      actual === 0.01 ? [[6, 0.01]] : [[6, 25.01], [13, 25], [20, 25], [27, 25]]);
    assert.equal(currentRows.reduce((sum, row) => sum + row.scheduledAmount, 0), actual);
  }
});

test("paid, overdue and upcoming dates of the same weekly bill stay distinct and use the moved amount", () => {
  const { currentRows, tableRows, upcomingRows, dueNextSeven } = schedule("2027-01-20", {
    transactions: [payment("2027-01-06", 150, "exact")],
    billDateMoves: [{ id: "move", bill_id: weekly.id, from_date: "2027-01-27",
      to_date: "2027-01-26", custom_amount: 72.25, created_at: "2027-01-02" }],
  });
  assert.deepEqual(tableRows, currentRows);
  assert.deepEqual(tableRows.map(row => [row.day, row.scheduledAmount, row.paidAmount, row.status]), [
    [6, 150, 150, "Paid"], [13, 150, 0, "Overdue"], [20, 150, 0, "Upcoming"], [26, 72.25, 0, "Upcoming"],
  ]);
  assert.deepEqual(upcomingRows.map(row => row.day), [20, 26]);
  assert.equal(dueNextSeven.reduce((sum, row) => sum + row.remainingAmount, 0), 222.25);
  assert.equal(currentRows.reduce((sum, row) => sum + row.remainingAmount, 0), 372.25);
  const entries = billCalendarEntries(currentRows);
  assert.deepEqual(entries.get(6), { amount: 150, paid: true });
  assert.deepEqual(entries.get(26), { amount: 72.25, paid: false });
  assert.equal(entries.has(27), false);
});

test("early settlement closes at the actual amount and a partial match only reduces its own balance", () => {
  const { currentRows, dueNextSeven } = schedule("2027-01-06", {
    transactions: [payment("2027-01-06", 145, "full"), payment("2027-01-13", 50, "partial")],
    bills: [weekly, { ...weekly, id: "other", frequency: "monthly", due_day: 6, amount: 20 }],
  });
  assert.deepEqual(currentRows.filter(row => row.bill.id === weekly.id)
    .map(row => [row.scheduledAmount, row.remainingAmount, row.isPaid]), [
    [145, 0, true], [150, 100, false], [150, 150, false], [150, 150, false],
  ]);
  assert.deepEqual(dueNextSeven.map(row => row.remainingAmount), [20, 100]);
  assert.deepEqual(billCalendarEntries(currentRows).get(6), { amount: 165, paid: false });
});

test("a dated legacy override cannot leak into adjacent weeks or hide next month's payment", () => {
  const { currentRows, tableRows, dueNextSeven } = schedule("2027-01-27", {
    overrides: [{ id: "legacy", bill_id: weekly.id, month: 0, year: 2027,
      paid_amount: 300, paid_date: "2027-01-27" }],
  });
  assert.deepEqual(currentRows.map(row => row.paidAmount), [0, 0, 0, 150]);
  assert.deepEqual(dueNextSeven.map(row => row.iso), ["2027-02-03"]);
  assert.equal(tableRows.length, 5);
});

test("the last allowed occurrence remains visible without adding ended schedules, debts or skipped dates", () => {
  const { tableRows, rowsForMonth } = schedule("2027-01-20", {
    bills: [{ ...weekly, end_date: "2027-01-20" }, { ...weekly, id: "ended", end_date: "2026-12-31" },
      { ...weekly, id: "debt", is_debt: true, balance: 1000 }],
    billDateMoves: [{ id: "skip", bill_id: weekly.id, from_date: "2027-01-13",
      to_date: "2027-01-13", is_skipped: true, created_at: "2027-01-02" }],
  });
  assert.deepEqual(tableRows.map(row => row.iso), ["2027-01-06", "2027-01-20"]);
  assert.deepEqual(rowsForMonth(1, 2027), []);
});
