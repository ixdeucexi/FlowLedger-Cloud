import type { Transaction } from "./financialProjectionTypes";
import { BUILT_IN_MERCHANT_NAMES } from "./merchantLogoKey";
import { transactionCategoryParts } from "./reviewCenter";

const knownNames = new Map(BUILT_IN_MERCHANT_NAMES.map(name => [name.toLowerCase(), name]));
const paymentPrefix = /^(?:point[ -]of[ -]sale(?: (?:withdrawal|purchase|debit))?|pos(?: (?:withdrawal|purchase|debit))?|(?:recurring )?(?:debit |credit )?card purchase|debit card|checkcard|ach (?:withdrawal|debit)|recurring payment|card payment|online payment|bill payment)[\s:*\-]+/i;

/** A local presentation label. Never write this back to a note or bank record. */
function stripBankPrefix(value?: string | null): string {
  const raw = value?.trim().replace(/\s+/g, " ") ?? "";
  return raw.replace(paymentPrefix, "").replace(/\*\s*\/\s*/g, " / ").trim() || raw;
}

export function cleanMerchantLabel(value?: string | null): string {
  const raw = stripBankPrefix(value);
  const label = raw.replace(/^(?:paypal|sq|tst|ppl)\s*\*+\s*(?=\p{L})/iu, "")
    .replace(/\s+#\d{3,8}$/, "").trim() || raw;
  return knownNames.get(label.toLowerCase()) ?? label;
}

// Activity honors an explicit rename before a bank-supplied merchant. The
// open editor also honors a new draft, including deliberately clearing it.
export function transactionMerchantName(
  tx: Partial<Pick<Transaction, "note" | "merchant_name" | "user_edited_at">>,
  draftNote = tx.note ?? "",
): string {
  const note = draftNote.trim();
  if (draftNote !== (tx.note ?? "") || (tx.user_edited_at && note)) return note;
  return tx.merchant_name?.trim() || note;
}

const genericLabels = new Set([
  "other", "unknown", "unknown merchant", "transaction", "expense", "debit", "payment", "purchase", "online",
  "online payment", "withdrawal", "deposit", "pending", "refund", "outflow", "transfer", "cash", "atm", "check",
  "paypal", "cash app", "venmo", "zelle", "point of sale", "point of sale withdrawal", "pos", "pos purchase",
  "pos debit", "pos withdrawal", "recurring payment", "card payment", "bill payment", "card purchase", "debit card", "ach debit",
]);

// Keep exact store identifiers and merchant-specific punctuation. Artwork may
// recognize a processor or brand, but sharing its icon is not category evidence.
function historyKey(value?: string | null) {
  const key = stripBankPrefix(value).toLowerCase();
  if (!/\p{L}{3}/u.test(key) || key.length > 120 || genericLabels.has(key)) return "";
  return key;
}

export function canSuggestExpense(tx: Transaction) {
  return tx.amount < 0 && !tx.deleted_at && !tx.removed_at && !tx.pending
    && !tx.transfer_group_id && !tx.linked_bill_id && !tx.linked_income_id && !tx.linked_plan_id
    && !tx.debt_applied_bill_id && !tx.debt_applied_amount
    && (!tx.review_resolution || tx.review_resolution === "category")
    && tx.review_status !== "transfer" && tx.review_status !== "matched"
    && (!tx.review_allocations?.length ||
      (tx.review_allocations.length === 1 && tx.review_allocations[0].type === "category" && tx.review_allocations[0].settlement !== "split"));
}

/** Built once per open form from useBudget's current household ledger. A
 * conflicting category suppresses the suggestion, regardless of row order. */
export function buildMerchantSuggestions(
  transactions: readonly Transaction[], categories: readonly string[], throughDate: string, excludeId?: string,
) {
  const history = new Map<string, string | null>();
  const active = new Set(categories);
  for (const tx of transactions) {
    if (tx.id === excludeId || !tx.date || tx.date > throughDate || !canSuggestExpense(tx) ||
      tx.review_status === "needs_review") continue;
    const category = transactionCategoryParts(tx)[0]?.category;
    if (!category || !active.has(category) || /^(?:other|debt|transfer|income|uncategorized|unassigned)$/i.test(category.trim())) continue;
    const key = historyKey(transactionMerchantName(tx));
    if (!key) continue;
    const previous = history.get(key);
    history.set(key, previous === undefined || previous === category ? category : null);
  }
  return (name: string) => history.get(historyKey(name)) ?? undefined;
}
