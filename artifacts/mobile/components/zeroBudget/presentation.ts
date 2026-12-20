import type { CategoryPlanRow, ZeroBudgetSummary } from "@/lib/categoryPlanning";

export function money(amount: number) {
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type BudgetFilter = "all" | CategoryPlanRow["status"];

// Keep amounts rounded to cents by the plan model. A rounded percentage
// must never suggest a household has finished allocating its last cents.
export function allocationProgress(summary: ZeroBudgetSummary) {
  const { plannedIncome, assigned, leftToAssign } = summary;
  if (plannedIncome <= 0) return { fraction: 0, percent: null };
  const ratio = assigned / plannedIncome;
  const percent =
    leftToAssign > 0
      ? Math.min(99, Math.round(ratio * 100))
      : leftToAssign < 0
        ? Math.max(101, Math.round(ratio * 100))
        : 100;
  return { fraction: Math.min(1, ratio), percent };
}

export function visibleBudgetRows(rows: CategoryPlanRow[], filter: BudgetFilter, search: string) {
  const query = search.trim().toLowerCase();
  const rank = { over: 0, watch: 1, available: 2 };
  return rows
    .filter((row) => (filter === "all" || row.status === filter) && row.category.toLowerCase().includes(query))
    .sort(
      (a, b) =>
        rank[a.status] - rank[b.status] ||
        (a.status === "over" ? a.remaining - b.remaining : b.budgeted - a.budgeted) ||
        a.category.localeCompare(b.category),
    );
}
