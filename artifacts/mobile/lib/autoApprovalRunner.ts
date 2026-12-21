import type { PendingPlanMatch } from "./pendingPlanMatches";
import type { autoPendingApprovals } from "./autoPendingApproval";
import { normalizePendingPlanMatchRow } from "./financialProjectionInput";

type Scope = { householdId?: string | null; budgetId?: string | null };
type Work = ReturnType<typeof autoPendingApprovals>;

// Only a complete live plan may trigger a write. Ordinary normalization,
// including disk-cache hydration and partial bank reads, drops these fields.
export function livePendingMatches(rows: any[], uid: string, scope?: Scope | null, attempted?: ReadonlySet<string>) {
  return rows.map(row => {
    const match = normalizePendingPlanMatchRow(row);
    if (!scope?.householdId || !scope.budgetId || !uid
      || row.household_id !== scope.householdId || row.budget_id !== scope.budgetId
      || row.auto_approval_user_id !== uid || row.auto_approval_ready !== true || attempted?.has(match.id)
      || match.status !== "ready_review" || !match.posted_transaction_id || !match.posted_plaid_transaction_id
      || !["bill", "manual", "bucket"].includes(row.target_type)) return match;
    return { ...match, auto_approval_user_id: uid, auto_approval_ready: true };
  });
}

// Presentation only. Keep live cash and reservations in the ledger while a
// verified pending choice is being checked. Never treat this set as approval.
export function matchingPostedIds(matches: readonly PendingPlanMatch[], uid: string): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const match of matches) {
    if (match.status === "ready_review" && match.auto_approval_ready && match.auto_approval_user_id === uid
      && match.posted_transaction_id && match.pending_amount === match.posted_amount
      && match.pending_amount > 0 && Number.isFinite(match.pending_amount)) {
      ids.add(match.posted_transaction_id);
    }
  }
  return ids;
}

export async function submitPendingApprovals(
  work: Work,
  scope: { householdId: string; budgetId: string },
  attempted: Set<string>,
  current: () => boolean,
  submit: (args: Record<string, unknown>) => PromiseLike<{ error: unknown }>,
) {
  for (const { link, transaction, eligible, plannedAmount } of work) {
    if (!current()) return;
    if (attempted.has(link.id)) continue;
    // Claim locally before yielding, even on a lost response. The database
    // atomically consumes the posting across tabs, including manual fallbacks.
    attempted.add(link.id);
    const { error } = await submit({
      p_match_id: link.id,
      p_household_id: scope.householdId,
      p_budget_id: scope.budgetId,
      p_posted_transaction_id: link.posted_transaction_id,
      p_target_type: link.target_type,
      p_target_id: link.target_id,
      p_occurrence_date: link.occurrence_date,
      p_amount: transaction ? -transaction.amount : link.posted_amount,
      p_planned_amount: eligible ? plannedAmount : null,
      p_eligible: eligible,
    });
    if (error) throw error;
  }
}
