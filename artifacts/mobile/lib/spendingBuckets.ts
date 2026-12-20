import type { PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";
import { isInferredPendingBankHold } from "./plaidActivity";

type BucketReservation = {
  id: string;
  bucketId: string;
  name: string;
  date: string;
  amount: number;
  postedId?: string;
};

/** A link alone is never a charge. Derive the hold from the live debit, and
 * only for as long as the exact replacement is waiting for review. */
export function bucketReservations(
  matches: readonly PendingPlanMatch[] = [],
  pending: readonly PendingBankTransaction[] = [],
  transactions: readonly Transaction[] = [],
): BucketReservation[] {
  if (!matches.some(m => m.target_type === "bucket" && (m.status === "active" || m.status === "ready_review"))) return [];
  const live = matches.filter(m => m.status === "active" || m.status === "ready_review");
  const seen = new Set<string>();
  const duplicate = new Set<string>();
  for (const m of live) {
    if (seen.has(m.pending_plaid_transaction_id)) duplicate.add(m.pending_plaid_transaction_id);
    seen.add(m.pending_plaid_transaction_id);
  }
  const charges = new Map(pending.map(p => [p.plaid_transaction_id, p]));
  const review = live.filter(m => m.target_type === "bucket" && m.status === "ready_review");
  const byId = new Map<string, Transaction>();
  const byPlaid = new Map<string, Transaction>();
  if (review.length) {
    const ids = new Set(review.map(m => m.posted_transaction_id));
    const providerIds = new Set(review.map(m => m.posted_plaid_transaction_id));
    for (const t of transactions) {
      if (ids.has(t.id)) byId.set(t.id, t);
      if (t.plaid_transaction_id && providerIds.has(t.plaid_transaction_id)) byPlaid.set(t.plaid_transaction_id, t);
    }
  }
  const usedPosted = new Set<string>();
  const rows: BucketReservation[] = [];
  for (const m of live) {
    if (m.target_type !== "bucket" || duplicate.has(m.pending_plaid_transaction_id)) continue;
    const row = { id: m.pending_plaid_transaction_id, bucketId: m.target_id };
    if (m.status === "active") {
      const p = charges.get(row.id);
      if (!p || !Number.isFinite(p.amount) || p.amount >= -0.005 || isInferredPendingBankHold(p)
        || (m.pending_account_id && p.plaid_account_id !== m.pending_account_id)) continue;
      rows.push({ ...row, amount: Math.abs(p.amount), name: p.merchant_name || p.name, date: p.transaction_date });
    } else {
      // The pending account column is an internal UUID. A posted transaction
      // carries the provider account ID instead. Use the exact transaction
      // identities attached by sync, never a merchant or amount approximation.
      const t = m.posted_transaction_id ? byId.get(m.posted_transaction_id) : byPlaid.get(m.posted_plaid_transaction_id ?? "");
      if (!t || usedPosted.has(t.id) || (t.source && t.source !== "plaid") || t.review_status !== "needs_review" || t.pending || t.removed_at || t.deleted_at
        || !Number.isFinite(t.amount) || t.amount >= -0.005 || !t.plaid_transaction_id
        || (m.posted_plaid_transaction_id && t.plaid_transaction_id !== m.posted_plaid_transaction_id)) continue;
      usedPosted.add(t.id);
      rows.push({ ...row, amount: Math.abs(t.amount), name: t.merchant_name || t.note || t.category, date: t.date, postedId: t.id });
    }
  }
  return rows;
}

export function sumBucketHolds(rows: readonly BucketReservation[], excludePendingPlaidId?: string): ReadonlyMap<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.id === excludePendingPlaidId) continue;
    const cents = Math.round((totals.get(row.bucketId) ?? 0) * 100) + Math.round(row.amount * 100);
    totals.set(row.bucketId, cents / 100);
  }
  return totals;
}

export function bucketHolds(
  matches: readonly PendingPlanMatch[],
  pending: readonly PendingBankTransaction[],
  transactions: readonly Transaction[],
  excludePendingPlaidId?: string,
): ReadonlyMap<string, number> {
  return sumBucketHolds(bucketReservations(matches, pending, transactions), excludePendingPlaidId);
}

/** Keep gross unspent dollars separate from the amount free for new purchases. */
export function bucketAvailability(
  goal: SpendingBucketAmounts & { id: string; archived_at?: string | null },
  holds: ReadonlyMap<string, number>,
) {
  const summary = spendingBucketSummary(goal);
  const held = goal.archived_at || summary.closed ? 0 : holds.get(goal.id) ?? 0;
  const available = Math.max(0, Math.round(summary.remaining * 100) - Math.round(held * 100)) / 100;
  return { ...summary, held, available };
}

export interface SpendingBucketAmounts {
  target_amount: number;
  current_amount: number;
  closed_at?: string | null;
}

export interface SpendingBucketSummary {
  planned: number;
  spent: number;
  remaining: number;
  released: number;
  closed: boolean;
}

export interface SpendingBucketMatch {
  settlement: "exact" | "partial" | "split";
  applied: number;
  extra: number;
}

export interface SpendingBucketCandidate extends SpendingBucketAmounts {
  goal_type: "savings" | "planned_expense";
  archived_at?: string | null;
}

export interface CreateSpendingBucketMatchInput {
  name: string;
  targetAmount: number;
  targetDate: string;
  transactionAmount: number;
}

export interface ValidSpendingBucketMatch {
  name: string;
  targetAmount: number;
  targetDate: string;
  transactionAmount: number;
  settlement: "exact" | "partial";
}

export function spendingBucketSummary(bucket: SpendingBucketAmounts): SpendingBucketSummary {
  const planned = Math.max(0, Number(bucket.target_amount) || 0);
  const spent = Math.max(0, Number(bucket.current_amount) || 0);
  const unused = Math.max(0, planned - spent);
  const closed = Boolean(bucket.closed_at);
  return {
    planned,
    spent,
    remaining: closed ? 0 : unused,
    released: closed ? unused : 0,
    closed,
  };
}

export function isOpenSpendingBucket(bucket: SpendingBucketAmounts): boolean {
  const summary = spendingBucketSummary(bucket);
  return !summary.closed && summary.remaining > 0.005;
}

export function isEligibleSpendingBucketMatch(bucket: SpendingBucketCandidate): boolean {
  return bucket.goal_type === "planned_expense" && !bucket.archived_at && isOpenSpendingBucket(bucket);
}

export function bucketEffectiveRouteDate(today: string, targetDate: string): string {
  const normalizedToday = today.slice(0, 10);
  const normalizedTarget = targetDate.slice(0, 10);
  if (!validIsoDate(normalizedToday)) throw new Error("Choose a valid current date.");
  if (!validIsoDate(normalizedTarget)) throw new Error("Choose a valid bucket target date.");
  return normalizedTarget > normalizedToday ? normalizedTarget : normalizedToday;
}

export function spendingBucketMatch(expenseAmount: number, remainingAmount: number): SpendingBucketMatch {
  const expense = Math.round(Math.max(0, Math.abs(Number(expenseAmount) || 0)) * 100) / 100;
  const remaining = Math.round(Math.max(0, Number(remainingAmount) || 0) * 100) / 100;
  if (Math.abs(expense - remaining) < 0.005) {
    return { settlement: "exact", applied: expense, extra: 0 };
  }
  if (expense < remaining) {
    return { settlement: "partial", applied: expense, extra: 0 };
  }
  return {
    settlement: "split",
    applied: remaining,
    extra: Math.round(Math.max(0, expense - remaining) * 100) / 100,
  };
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function validateCreateSpendingBucketMatch(
  input: CreateSpendingBucketMatchInput,
): ValidSpendingBucketMatch {
  const name = input.name.trim();
  if (!name) throw new Error("Enter a name for this spending bucket.");
  if (name.length > 120) throw new Error("Keep the spending bucket name to 120 characters or fewer.");
  if (!validIsoDate(input.targetDate)) throw new Error("Choose a valid target date.");

  const transactionAmount = Math.round(Math.abs(Number(input.transactionAmount)) * 100) / 100;
  const targetAmount = Math.round(Number(input.targetAmount) * 100) / 100;
  if (!Number.isFinite(transactionAmount) || transactionAmount <= 0) {
    throw new Error("This transaction does not have a valid money-out amount.");
  }
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    throw new Error("Enter a positive spending bucket amount.");
  }
  if (targetAmount + 0.005 < transactionAmount) {
    throw new Error(`Bucket amount must be at least $${transactionAmount.toFixed(2)} to include this transaction.`);
  }

  return {
    name,
    targetAmount,
    targetDate: input.targetDate,
    transactionAmount,
    settlement: Math.abs(targetAmount - transactionAmount) < 0.005 ? "exact" : "partial",
  };
}

/** A navigation request can open choices only for a live bucket in this exact loaded scope. */
export function requestedBucketCloseGoal<T extends SpendingBucketCandidate & { id: string }>(input: {
  bucketId?: string;
  requestedScope?: string;
  currentScope: string;
  ready: boolean;
  canEdit: boolean;
  goals: readonly T[];
}): T | null {
  if (!input.ready || !input.canEdit || !input.bucketId || input.requestedScope !== input.currentScope) return null;
  return input.goals.find(goal => goal.id === input.bucketId && goal.goal_type === "planned_expense" && !goal.closed_at && !goal.archived_at) ?? null;
}
