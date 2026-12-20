import type { PendingPlanMatch } from "./pendingPlanMatches";

/** Resolve one bank-confirmed replacement. Both sides of the posting identity
 * must agree, even when the institution changes the final amount. */
export function pendingApprovalIdentity(
  transaction: {
    id: string; amount: number; source?: string | null; plaid_transaction_id?: string | null;
    review_status?: string | null; pending?: boolean | null; removed_at?: string | null; deleted_at?: string | null;
  } | null | undefined,
  matches: readonly PendingPlanMatch[],
): PendingPlanMatch | undefined {
  if (!transaction?.id || transaction.source !== "plaid" || transaction.review_status !== "needs_review"
    || !transaction.plaid_transaction_id || transaction.pending || transaction.removed_at || transaction.deleted_at
    || !Number.isFinite(transaction.amount) || transaction.amount >= -0.005) return;
  const links = matches.filter(link => link.status === "ready_review" && (
    link.posted_transaction_id === transaction.id || link.posted_plaid_transaction_id === transaction.plaid_transaction_id
  ));
  if (links.length !== 1) return;
  const link = links[0];
  if (link.posted_transaction_id !== transaction.id || link.posted_plaid_transaction_id !== transaction.plaid_transaction_id
    || !link.target_id || !link.pending_plaid_transaction_id || link.pending_plaid_transaction_id.startsWith("pending-hold:")
    || !Number.isFinite(link.pending_amount) || link.pending_amount < 0.005
    || (link.posted_amount != null && Math.round(link.posted_amount * 100) !== Math.round(-transaction.amount * 100))) return;
  return link;
}
