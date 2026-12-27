import type { DailyBalance } from "./financialProjectionTypes";

export type DashboardForecastLow =
  | { status: "loading" | "unavailable" }
  | {
      status: "ready";
      startDate: string;
      endDate: string;
      lowDate: string;
      balance: number;
      floor: number;
      gap: number;
    };

type ForecastDay = Pick<DailyBalance, "day" | "balanceDate" | "balance" | "balanceSource" | "balanceUnavailableReason">;

type ForecastWindow = {
  startDate: string;
  startingBalanceDate?: string;
  horizonMonths: number;
  floor: number;
  getDailyBalances: (month: number, year: number) => readonly ForecastDay[];
  getPlannedTransferIssues: (month: number, year: number) => readonly unknown[];
};

const unavailable = { status: "unavailable" } as const;

// Each step reads one cached calendar month. Only publish the result once
// every day from household today through the last month has a usable close.
export function* scanDashboardForecastLow({
  startDate, startingBalanceDate, horizonMonths, floor, getDailyBalances, getPlannedTransferIssues,
}: ForecastWindow): Generator<void, DashboardForecastLow> {
  const start = new Date(startDate + "T00:00:00Z");
  const floorCents = Math.round(floor * 100);
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== startDate
    || (startingBalanceDate && startingBalanceDate > startDate)
    || !Number.isInteger(horizonMonths) || horizonMonths < 1 || horizonMonths > 24
    || !Number.isSafeInteger(floorCents) || floor < 0) return unavailable;

  let minCents = Infinity;
  let lowDate = "";
  let endDate = "";
  for (let offset = 0; offset < horizonMonths; offset++) {
    if (offset > 0) yield;
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset + 1, 0));
    const month = end.getUTCMonth();
    const year = end.getUTCFullYear();
    endDate = end.toISOString().slice(0, 10);
    // A carried transfer can affect this month even when its original date is in the past.
    if (getPlannedTransferIssues(month, year).length) return unavailable;

    // The projection already includes scheduled cash flows. This is the actual
    // projected balance, before comparison with the floor, with no extra deductions.
    const days = getDailyBalances(month, year);
    const byDay = new Map(days.map(row => [row.day, row]));
    if (byDay.size !== days.length) return unavailable;
    for (let day = offset === 0 ? start.getUTCDate() : 1; day <= end.getUTCDate(); day++) {
      const row = byDay.get(day);
      const date = endDate.slice(0, 8) + String(day).padStart(2, "0");
      if (!row || row.balanceDate !== date || row.balanceSource === "unavailable"
        || row.balanceUnavailableReason || !Number.isFinite(row.balance)) return unavailable;
      const cents = Math.round(row.balance * 100);
      if (!Number.isSafeInteger(cents)) return unavailable;
      if (cents < minCents) {
        minCents = cents;
        lowDate = date;
      }
    }
  }

  return {
    status: "ready", startDate, endDate, lowDate,
    balance: minCents === 0 ? 0 : minCents / 100,
    floor: floorCents / 100,
    gap: (minCents - floorCents) / 100,
  };
}
