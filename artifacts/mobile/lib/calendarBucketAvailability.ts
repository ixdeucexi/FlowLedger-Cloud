import type { PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";
import {
  bucketAvailability, bucketReservations, sumBucketHolds, type SpendingBucketCandidate,
} from "./spendingBuckets";

export type CalendarBucketAvailability = ReturnType<typeof bucketAvailability> & {
  holdLabel: "Pending" | "To review" | "Pending or in review";
};

/** The day inspector shows spendable money. The forecast's cash reserve
 * accounts for unposted purchases separately and must remain unchanged. */
export function calendarBucketAvailability(
  goals: readonly (SpendingBucketCandidate & { id: string })[],
  matches: readonly PendingPlanMatch[],
  pending: readonly PendingBankTransaction[],
  transactions: readonly Transaction[],
): ReadonlyMap<string, CalendarBucketAvailability> {
  const reservations = bucketReservations(matches, pending, transactions);
  const holds = sumBucketHolds(reservations);
  const pendingIds = new Set<string>();
  const reviewIds = new Set<string>();
  for (const row of reservations) {
    (row.postedId ? reviewIds : pendingIds).add(row.bucketId);
  }

  const summaries = new Map<string, CalendarBucketAvailability>();
  for (const goal of goals) {
    if (goal.goal_type !== "planned_expense" || goal.archived_at) continue;
    summaries.set(goal.id, {
      ...bucketAvailability(goal, holds),
      holdLabel: !reviewIds.has(goal.id) ? "Pending"
        : pendingIds.has(goal.id) ? "Pending or in review" : "To review",
    });
  }
  return summaries;
}
