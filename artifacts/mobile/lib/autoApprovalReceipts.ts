import { compactDateOnly, dateOnlyToLocalDate } from "./dateLabels";
import type { AutoBillSaving } from "./autoBillSavings";
import type { Bill, Goal, Transaction } from "./financialProjectionTypes";
import { billSavingsNotice, type InAppNotification } from "./notificationCenter";

export interface AutoApprovalReceipt {
  transaction: Transaction;
  merchant: string;
  target: string;
  kind: "Bill" | "Debt" | "Bucket" | "Manual entry";
  money: string;
  date: string;
  savingText?: string;
  notice: InAppNotification;
}

type Scope = { userId: string; householdId: string; budgetId: string };

// The server stamps auto_matched only when the pending choice is actually
// reconciled. Neither a successful network request nor a suggestion is proof.
export function isAutoMatched(tx?: Transaction | null): boolean {
  return tx?.auto_matched === true
    && tx.source === "plaid"
    && tx.review_status === "matched"
    && !tx.pending && !tx.deleted_at && !tx.removed_at
    && Number.isFinite(tx.amount) && tx.amount < 0
    && (tx.review_resolution === "bill" || tx.review_resolution === "manual" || tx.review_resolution === "goal");
}

function confirmedFor(tx: Transaction, scope: Scope) {
  return isAutoMatched(tx) && !!scope.userId && !!scope.householdId && !!scope.budgetId
    && tx.household_id === scope.householdId && tx.budget_id === scope.budgetId
    && tx.reviewed_by === scope.userId && !!tx.id && !!tx.reviewed_at
    && Number.isFinite(Date.parse(tx.reviewed_at)) && !!dateOnlyToLocalDate(tx.date);
}

// The pop-up follows this session's live approval attempts only. History,
// including rows restored from a cache, is available separately in the bell.
export function confirmedApprovalIds(
  attempted: ReadonlySet<string>, transactions: readonly Transaction[], scope: Scope,
) {
  return transactions.filter(tx => attempted.has(tx.id) && confirmedFor(tx, scope)).map(tx => tx.id);
}

export function buildAutoApprovalReceipts(
  scope: Scope, transactions: readonly Transaction[],
  bills: readonly Pick<Bill, "id" | "name" | "is_debt">[],
  goals: readonly Pick<Goal, "id" | "name">[],
  savings: readonly AutoBillSaving[], now: Date,
): AutoApprovalReceipt[] {
  const receipts: AutoApprovalReceipt[] = [];
  const seen = new Set<string>();
  const earliest = now.getTime() - 90 * 86_400_000;
  const saved = new Map(savings.filter(s => s.household_id === scope.householdId
    && s.budget_id === scope.budgetId).map(s => [s.transaction_id, s]));
  const billById = new Map(bills.map(b => [b.id, b]));
  const goalById = new Map(goals.map(g => [g.id, g]));
  for (const transaction of transactions) {
    if (!confirmedFor(transaction, scope) || seen.has(transaction.id)) continue;
    const at = new Date(transaction.reviewed_at!);
    if (at.getTime() < earliest) continue;
    const isBill = transaction.review_resolution === "bill";
    const isGoal = transaction.review_resolution === "goal";
    const targetId = isBill ? transaction.linked_bill_id : transaction.linked_plan_id;
    const allocation = transaction.review_allocations?.find(a =>
      (isBill ? a.type === "bill" : a.source === (isGoal ? "goal" : "transaction"))
      && (!targetId || a.targetId === targetId));
    const bill = isBill ? billById.get(targetId ?? allocation?.targetId ?? "") : undefined;
    const goal = isGoal ? goalById.get(targetId ?? allocation?.targetId ?? "") : undefined;
    const kind = isBill ? (bill?.is_debt ? "Debt" : "Bill") : isGoal ? "Bucket" : "Manual entry";
    const target = allocation?.name?.trim() || bill?.name?.trim() || goal?.name?.trim() || kind;
    const merchant = transaction.merchant_name?.trim() || transaction.note?.trim() || target;
    const money = Math.abs(transaction.amount).toLocaleString("en-US", { style: "currency", currency: "USD" });
    const date = compactDateOnly(transaction.date) + ", " + transaction.date.slice(0, 4);
    const saving = saved.get(transaction.id);
    const details = saving && isBill && saving.bill_id === targetId ? billSavingsNotice(saving, transaction) : null;
    const destination = target === kind ? kind : kind + " · " + target;
    const notice: InAppNotification = {
      // Keep the same read/dismiss state as a savings notice even if its
      // routing finishes on a later refresh.
      id: isBill ? "bill-savings:" + transaction.id : "auto-approved:" + transaction.id,
      type: details ? "bill_savings" : "auto_approval",
      title: details?.title ?? ("Auto-approved · " + merchant),
      body: (details ? "Auto-approved · " : "") + money + " · " + date + "\n" + destination
        + (details ? "\n" + details.body : ""),
      timestamp: at.toISOString(),
      route: "/(tabs)/transactions",
      params: { activityId: transaction.id, activityDate: transaction.date },
      tone: "safe",
      rolloverTransactionId: details?.rolloverTransactionId,
    };
    seen.add(transaction.id);
    receipts.push({ transaction, merchant, target, kind, money, date, notice, savingText: details?.body });
  }
  return receipts.sort((a, b) => b.notice.timestamp.localeCompare(a.notice.timestamp));
}
