import type { Goal, PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import type { PendingPlanMatch } from "./pendingPlanMatches";
import type { ReviewTarget } from "./reviewCenter";
import { bucketAvailability, bucketReservations, isEligibleSpendingBucketMatch, sumBucketHolds } from "./spendingBuckets";

/** Only an exact, live bank replacement may use its own reservation during review. */
export function reviewBucketTargets(
  current: Transaction | null,
  goals: readonly Goal[],
  matches: PendingPlanMatch[],
  pending: readonly PendingBankTransaction[],
  transactions: readonly Transaction[],
) {
  const reservations = bucketReservations(matches, pending, transactions);
  const own = current && current.amount < 0 ? reservations.find(row => row.postedId === current.id) : undefined;
  const assignment = own ? matches.find(row => row.status === "ready_review" && row.target_type === "bucket"
    && row.pending_plaid_transaction_id === own.id) : undefined;
  const allHolds = sumBucketHolds(reservations);
  const otherHolds = own ? sumBucketHolds(reservations, own.id) : allHolds;
  const options: ReviewTarget[] = [];
  const amounts = new Map<string, ReturnType<typeof bucketAvailability>>();
  if (current && current.amount < 0) {
    for (const goal of goals) {
      if (!isEligibleSpendingBucketMatch(goal)) continue;
      const summary = bucketAvailability(goal, otherHolds);
      amounts.set(goal.id, summary);
      // A split or a full settlement must never release a different purchase's funds.
      if (summary.held > 0 && Math.abs(current.amount) > summary.available + 0.005) continue;
      options.push({
        type: "goal", id: goal.id, name: goal.name, category: "Planned spending",
        // The reconciliation RPC compares against the entire unspent budget, including other holds.
        plannedAmount: summary.remaining, occurrenceDate: goal.target_date.slice(0, 10),
      });
    }
  }
  const rankingMatches = assignment && current
    ? [{ ...assignment, posted_transaction_id: current.id }]
    : matches.filter(match => match.target_type !== "bucket");
  return { allHolds, otherHolds, options, amounts, assignment, rankingMatches };
}
