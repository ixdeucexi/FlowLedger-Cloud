import type { PlanSimulationBaseline } from "./planSimulator";

const cents = (amount: number) => Math.round(amount * 100);

/**
 * Preview one cash purchase against the simulator's daily closes. All later
 * days lose the same number of cents, even when income or bills land that day.
 * A missing day invalidates the comparison rather than implying a safe period.
 */
export function purchaseOutlook(plan: PlanSimulationBaseline, amount: number, safetyFloor: number, afterIncome: boolean) {
  const { days, startDate, endDate } = plan;
  if (!days.length || days[0].date !== startDate || days[days.length - 1].date !== endDate
    || !Number.isSafeInteger(cents(amount)) || cents(amount) <= 0 || !Number.isSafeInteger(cents(safetyFloor))) return null;
  const start = Date.parse(startDate);
  const firstIncome = days.find(day => day.date > startDate && day.events.some(event =>
    event.sourceType === "income" && event.amount > 0.005 && (event.status === "planned" || event.status === "scheduled")));
  const purchaseDate = afterIncome && firstIncome ? firstIncome.date : startDate;
  const floor = Math.max(0, cents(safetyFloor));
  const cost = cents(amount);
  const projection = [];
  let lastUnsafe = -1;
  let alreadyUnder = false;
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (Date.parse(day.date) !== start + i * 86400000 || !Number.isSafeInteger(cents(day.balance))) return null;
    const before = cents(day.balance);
    const next = day.date >= purchaseDate ? before - cost : before;
    if (!Number.isSafeInteger(next)) return null;
    if (before < floor) alreadyUnder = true;
    if (before - cost < floor) lastUnsafe = i;
    projection.push({ date: day.date, before: before / 100, balance: next / 100 });
  }
  const lowest = projection.reduce((min, day) => day.balance < min.balance ? day : min);
  const firstShortfall = projection.find(day => cents(day.balance) < floor);
  const firstNegative = projection.find(day => day.balance < 0);
  const beforeIncome = firstIncome && projection.find(day => Date.parse(day.date) === Date.parse(firstIncome.date) - 86400000);
  const firstPossible = !alreadyUnder && lastUnsafe >= 0 ? projection[lastUnsafe + 1]?.date : undefined;
  return { projection, purchaseDate, lowest, firstShortfall, firstNegative, firstPossible, alreadyUnder,
    beforeIncome, incomeDate: firstIncome?.date, end: projection[projection.length - 1], floor: floor / 100 };
}
