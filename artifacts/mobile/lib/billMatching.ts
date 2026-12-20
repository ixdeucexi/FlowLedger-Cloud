import { pendingApprovalIdentity } from "./pendingApprovalIdentity";
import type { PendingPlanMatch } from "./pendingPlanMatches";
import { isBucketLinkedManualPurchase } from "./bucketPurchases";
export interface BillMatchTransaction {
  date: string;
  amount: number;
  description: string;
  category?: string;
}

export interface BillMatchCandidate {
  billId: string;
  name: string;
  category: string;
  plannedAmount: number;
  occurrenceDates: string[];
}

export interface ManualActivityMatchCandidate {
  id: string;
  date: string;
  amount: number;
  category: string;
  note?: string | null;
  source?: string | null;
  plaid_transaction_id?: string | null;
  plaid_account_id?: string | null;
  import_hash?: string | null;
  transfer_group_id?: string | null;
  pending?: boolean | null;
  removed_at?: string | null;
  deleted_at?: string | null;
  linked_bill_id?: string | null;
  debt_applied_bill_id?: string | null;
  debt_applied_amount?: number | null;
  linked_plan_id?: string | null;
  review_status?: string | null;
  linked_plan_type?: string | null;
  review_resolution?: string | null;
  review_allocations?: { type?: string | null; source?: string | null; targetId?: string | null; amount?: number | null }[] | null;
}

/**
 * Manual Activity can be replaced by the matching posted Plaid row. A debt
 * application is intentionally allowed: reconciliation transfers that audit
 * link to the bank-backed row without applying the balance change twice.
 */
export function manualActivityMatchCandidates(
  transactions: ManualActivityMatchCandidate[],
  transactionDate: string,
  excludedTransactionId?: string,
  bills: readonly { id: string; is_debt?: boolean | null }[] = [],
  includeBucketPurchases = false,
  pendingMatches: readonly PendingPlanMatch[] = [],
): BillMatchCandidate[] {
  const monthPrefix = transactionDate.slice(0, 7);
  // Posting in a later month is allowed only for this precise, unchanged
  // manual plan. Other prior-month entries stay out of the normal picker.
  const posted = excludedTransactionId && pendingMatches.length
    ? transactions.find(row => row.id === excludedTransactionId && row.date === transactionDate)
    : undefined;
  const link = pendingApprovalIdentity(posted, pendingMatches);
  const priorManual = link?.target_type === "manual" && link.pending_account_id && link.posted_amount != null
    && posted?.plaid_account_id && link.pending_transaction_date.slice(0, 7) === link.occurrence_date.slice(0, 7)
    ? link : undefined;
  const debtIds = new Set(bills.filter(bill => bill.is_debt).map(bill => bill.id));
  return transactions
    .filter(transaction =>
      transaction.id !== excludedTransactionId
      && transaction.source !== "plaid"
      && !transaction.import_hash
      && !transaction.transfer_group_id
      && transaction.amount < 0
      && (transaction.date.startsWith(monthPrefix) || (priorManual?.target_id === transaction.id
        && priorManual.occurrence_date === transaction.date && priorManual.planned_amount === -transaction.amount
        && (transaction.source == null || transaction.source === "manual")))
      && transaction.pending !== true
      && !transaction.removed_at
      && !transaction.deleted_at
      && (!transaction.linked_bill_id || ((transaction.source == null || transaction.source === "manual") && debtIds.has(transaction.linked_bill_id)))
      && ((!transaction.linked_plan_id && transaction.review_status !== "matched")
        || (includeBucketPurchases && isBucketLinkedManualPurchase(transaction)))
      && transaction.category !== "Transfer")
    .map(transaction => ({
      billId: transaction.id,
      name: transaction.note?.trim() || transaction.category || "Manual activity",
      category: transaction.category,
      plannedAmount: Math.abs(transaction.amount),
      occurrenceDates: [transaction.date],
    }));
}

export interface RankedBillMatch extends BillMatchCandidate {
  score: number;
  confidence: "strong" | "likely" | "possible";
  amountDifference: number;
  daysApart: number | null;
  nearestOccurrenceDate: string | null;
  reasons: string[];
}

export function compareRankedBillMatches(left: RankedBillMatch, right: RankedBillMatch): number {
  return right.score - left.score
    || left.amountDifference - right.amountDifference
    || (left.daysApart ?? Number.MAX_SAFE_INTEGER) - (right.daysApart ?? Number.MAX_SAFE_INTEGER)
    || left.name.localeCompare(right.name);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dateToUtcDay(value: string): number | null {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(token => token.length >= 3 && !["payment", "purchase", "debit", "online"].includes(token));
}

function nearestOccurrence(transactionDate: string, occurrenceDates: string[]): { date: string; distance: number } | null {
  const txDay = dateToUtcDay(transactionDate);
  if (txDay === null || occurrenceDates.length === 0) return null;
  return occurrenceDates.reduce<{ date: string; distance: number } | null>((nearest, date) => {
    const candidateDay = dateToUtcDay(date);
    if (candidateDay === null) return nearest;
    const distance = Math.abs(candidateDay - txDay);
    return nearest === null || distance < nearest.distance ? { date, distance } : nearest;
  }, null);
}

export function rankBillMatches(
  transaction: BillMatchTransaction,
  candidates: BillMatchCandidate[],
): RankedBillMatch[] {
  const actualAmount = Math.abs(Number(transaction.amount) || 0);
  const descriptionTokens = new Set(tokens(transaction.description));

  return candidates
    .filter(candidate => candidate.plannedAmount > 0 && candidate.occurrenceDates.length > 0)
    .map(candidate => {
      const plannedAmount = Math.abs(candidate.plannedAmount);
      const amountDifference = Math.abs(actualAmount - plannedAmount);
      const amountRatio = plannedAmount > 0 ? amountDifference / plannedAmount : 1;
      const nearest = nearestOccurrence(transaction.date, candidate.occurrenceDates);
      const daysApart = nearest?.distance ?? null;
      const nameTokens = tokens(candidate.name);
      const tokenMatches = nameTokens.filter(token => descriptionTokens.has(token)).length;
      const reasons: string[] = [];
      let score = 0;

      if (amountDifference <= 0.01) {
        score += 55;
        reasons.push("exact amount");
      } else if (amountRatio <= 0.03 || amountDifference <= 2) {
        score += 45;
        reasons.push("very close amount");
      } else if (amountRatio <= 0.1 || amountDifference <= 10) {
        score += 28;
        reasons.push("close amount");
      } else if (amountRatio <= 0.25) {
        score += 10;
      }

      if (daysApart !== null) {
        if (daysApart <= 2) {
          score += 25;
          reasons.push("near the due date");
        } else if (daysApart <= 7) {
          score += 18;
          reasons.push("within a week of the due date");
        } else if (daysApart <= 14) {
          score += 8;
        }
      }

      if (tokenMatches > 0) {
        score += Math.min(20, tokenMatches * 12);
        reasons.push("merchant name looks similar");
      }
      if (transaction.category && transaction.category === candidate.category) {
        score += 8;
        reasons.push("same category");
      }

      const boundedScore = Math.min(100, score);
      return {
        ...candidate,
        score: boundedScore,
        confidence: boundedScore >= 70 ? "strong" as const : boundedScore >= 48 ? "likely" as const : "possible" as const,
        amountDifference,
        daysApart,
        nearestOccurrenceDate: nearest?.date ?? null,
        reasons,
      };
    })
    .sort(compareRankedBillMatches);
}

interface ConfirmedBillMatchLike {
  linked_bill_id?: string | null;
  match_reason?: string | null;
  review_status?: string | null;
  review_resolution?: string | null;
  matched_occurrence_date?: string | null;
  review_allocations?: Array<{
    type?: string | null;
    targetId?: string | null;
    occurrenceDate?: string | null;
  }>;
}

export function confirmedBillMatchId(transaction: ConfirmedBillMatchLike): string | null {
  if (transaction.match_reason !== "confirmed_bill_match") return null;
  if (transaction.linked_bill_id) return transaction.linked_bill_id;
  if (transaction.review_status !== "matched" || transaction.review_resolution !== "bill") return null;
  return transaction.review_allocations?.find(allocation => allocation.type === "bill" && allocation.targetId)?.targetId ?? null;
}

export function confirmedBillMatchOccurrenceDate(transaction: ConfirmedBillMatchLike): string | null {
  if (!confirmedBillMatchId(transaction)) return null;
  return transaction.matched_occurrence_date
    ?? transaction.review_allocations?.find(allocation => allocation.type === "bill")?.occurrenceDate
    ?? null;
}

export function isConfirmedBillMatch(transaction: ConfirmedBillMatchLike): boolean {
  return confirmedBillMatchId(transaction) !== null;
}

export function canMatchExpenseToBill(transaction: {
  amount: number;
  source?: string | null;
  import_hash?: string | null;
  transfer_group_id?: string | null;
  linked_bill_id?: string | null;
  debt_applied_bill_id?: string | null;
  match_reason?: string | null;
}): boolean {
  if (!Number.isFinite(transaction.amount) || transaction.amount >= 0) return false;
  if (transaction.source === "plaid" || isConfirmedBillMatch(transaction)) return true;
  return !transaction.import_hash
    && !transaction.transfer_group_id
    && !transaction.linked_bill_id
    && !transaction.debt_applied_bill_id;
}

export function isMatchedPaymentLowerThanPlanned(transactionAmount: number, plannedAmount: number): boolean {
  if (!Number.isFinite(transactionAmount) || !Number.isFinite(plannedAmount) || plannedAmount <= 0) return false;
  return Math.abs(transactionAmount) + 0.005 < plannedAmount;
}

export function resolveMatchedBillBudget(plannedAmount: number, recurringBillAmount: number): number {
  const planned = Number.isFinite(plannedAmount) ? Math.max(0, plannedAmount) : 0;
  const recurring = Number.isFinite(recurringBillAmount) ? Math.max(0, recurringBillAmount) : 0;
  return Math.max(planned, recurring);
}

export function isActiveTransaction(transaction: {
  removed_at?: string | null;
  deleted_at?: string | null;
  pending?: boolean | null;
}): boolean {
  return !transaction.removed_at && !transaction.deleted_at && transaction.pending !== true;
}

export function isDeletedTransaction(transaction: {
  removed_at?: string | null;
  deleted_at?: string | null;
}): boolean {
  return Boolean(transaction.deleted_at) && !transaction.removed_at;
}

/**
 * Keep unresolved bank activity visible without letting it change money totals
 * before the matching plan item is known.
 */
export function isCashFlowTransaction(transaction: {
  removed_at?: string | null;
  deleted_at?: string | null;
  pending?: boolean | null;
  review_status?: string | null;
}): boolean {
  return isActiveTransaction(transaction)
    && transaction.review_status !== "needs_review"
    && transaction.review_status !== "transfer";
}

export interface ConnectedTransactionAccount {
  id?: string | null;
  plaid_account_id?: string | null;
  currency_code?: string | null;
  account_type?: string | null;
  account_subtype?: string | null;
  is_active?: boolean | null;
}

export interface CheckingLedgerTransaction {
  source?: string | null;
  import_hash?: string | null;
  plaid_account_id?: string | null;
  removed_at?: string | null;
  deleted_at?: string | null;
  pending?: boolean | null;
  review_status?: string | null;
}

function connectedTransactionAccount(
  transaction: CheckingLedgerTransaction,
  connectedAccounts: readonly ConnectedTransactionAccount[],
): ConnectedTransactionAccount | undefined {
  if (transaction.source !== "plaid" || !transaction.plaid_account_id) return undefined;
  return connectedAccounts.find(account =>
    account.plaid_account_id === transaction.plaid_account_id
    || account.id === transaction.plaid_account_id
  );
}

function isCheckingConnectedAccount(sourceAccount?: ConnectedTransactionAccount): boolean {
  if (!sourceAccount || (sourceAccount.currency_code != null && sourceAccount.currency_code.trim().toUpperCase() !== "USD")) return false;
  const type = String(sourceAccount.account_type || "").trim().toLowerCase();
  const subtype = String(sourceAccount.account_subtype || "").trim().toLowerCase();
  return type === "depository" && subtype === "checking";
}

export type PlaidTransactionAccountKind = "checking" | "non_cash" | "unknown" | "not_plaid";

export interface CheckingLedgerTransactionClassification {
  accountKind: PlaidTransactionAccountKind;
  active: boolean;
  checkingBalance: boolean;
  checkingForecast: boolean;
}

/**
 * Plaid rows are classified against every retained account identity, including
 * inactive/reconnected accounts. Unknown Plaid identities fail closed so card
 * or savings activity can never be assumed to be checking cash.
 */
export function plaidTransactionAccountKind(
  transaction: CheckingLedgerTransaction,
  connectedAccounts: readonly ConnectedTransactionAccount[],
): PlaidTransactionAccountKind {
  if (transaction.source !== "plaid") return "not_plaid";
  const sourceAccount = connectedTransactionAccount(transaction, connectedAccounts);
  if (!sourceAccount) return "unknown";
  return isCheckingConnectedAccount(sourceAccount) ? "checking" : "non_cash";
}

/** Build one immutable account-identity lookup for whole-ledger classification. */
export function createPlaidTransactionAccountKindClassifier(
  connectedAccounts: readonly ConnectedTransactionAccount[],
): (transaction: CheckingLedgerTransaction) => PlaidTransactionAccountKind {
  const kindByIdentity = new Map<string, PlaidTransactionAccountKind>();
  connectedAccounts.forEach(account => {
    const kind = isCheckingConnectedAccount(account) ? "checking" : "non_cash";
    [account.plaid_account_id, account.id].forEach(identity => {
      if (identity && !kindByIdentity.has(identity)) kindByIdentity.set(identity, kind);
    });
  });
  return transaction => {
    if (transaction.source !== "plaid") return "not_plaid";
    if (!transaction.plaid_account_id) return "unknown";
    return kindByIdentity.get(transaction.plaid_account_id) ?? "unknown";
  };
}

/** Compute the shared cash/visibility classification once for ledger builders. */
export function classifyCheckingLedgerTransaction(
  transaction: CheckingLedgerTransaction,
  connectedAccounts: readonly ConnectedTransactionAccount[],
  preparedAccountKind?: PlaidTransactionAccountKind,
): CheckingLedgerTransactionClassification {
  const accountKind = preparedAccountKind
    ?? plaidTransactionAccountKind(transaction, connectedAccounts);
  const active = isActiveTransaction(transaction);
  const checkingBalance = active && (
    transaction.source === "plaid"
      ? accountKind === "checking"
      : transaction.review_status !== "transfer"
  );
  const isPostedBankRow = (transaction.source === "plaid" || Boolean(transaction.import_hash))
    && !transaction.removed_at
    && transaction.pending !== true;
  const checkingForecast = checkingBalance || Boolean(
    transaction.deleted_at
    && isPostedBankRow
    && (
      transaction.source === "plaid"
        ? accountKind === "checking"
        : transaction.review_status !== "transfer"
    ),
  );
  return { accountKind, active, checkingBalance, checkingForecast };
}

/**
 * Posted bank activity changes the checking ledger before it is reviewed.
 * Review status controls categorization, never whether cash moved. Transfers
 * still count only on the checking side so account-to-account moves are not
 * doubled.
 */
export function isCheckingBalanceTransaction(
  transaction: CheckingLedgerTransaction,
  connectedAccounts: readonly ConnectedTransactionAccount[],
): boolean {
  return classifyCheckingLedgerTransaction(transaction, connectedAccounts)
    .checkingBalance;
}

/**
 * Hiding a posted bank row must not erase money that already moved.
 * Keep its cash impact in forecasts without restoring it to user-facing lists.
 */
export function isCheckingForecastLedgerTransaction(
  transaction: CheckingLedgerTransaction,
  connectedAccounts: readonly ConnectedTransactionAccount[],
): boolean {
  return classifyCheckingLedgerTransaction(transaction, connectedAccounts)
    .checkingForecast;
}
