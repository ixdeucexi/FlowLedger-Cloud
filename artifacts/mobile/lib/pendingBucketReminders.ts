import { isInferredPendingBankHold, type PendingPlaidActivityRow } from "./plaidActivity";

/** Device-only hints. Never a transaction, a pending match, or a source of balances. */
type Reminders = ReadonlyMap<string, string>;
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
const limit = 256;
function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 && value.trim() === value;
}

export function pendingBucketReminderKey(
  userId: string | undefined,
  household: { householdId: string; budgetId: string | null } | null,
  demo: boolean,
) {
  // Legacy households can have an explicit null default budget. Keep it distinct from any ID.
  if (!validId(userId) || !validId(household?.householdId)
    || (household.budgetId !== null && !validId(household.budgetId))) return null;
  return "flowledger:pending-buckets:v1:" + JSON.stringify([demo ? "demo" : "user", userId, household.householdId, household.budgetId]);
}

function decode(raw: string | null): Reminders {
  const pairs = new Map<string, string>();
  const parsed: unknown = raw && JSON.parse(raw);
  if (Array.isArray(parsed)) {
    for (const entry of parsed.slice(-limit)) {
      if (Array.isArray(entry) && entry.length === 2 && entry.every(validId)) pairs.set(entry[0], entry[1]);
    }
  }
  return pairs;
}

/** A stale local hint cannot hide Add bucket for a new charge or a closed/deleted bucket. */
export function activePendingBucketIds(
  reminders: Reminders | null,
  pending: readonly PendingPlaidActivityRow[],
  goals: readonly { id: string; goal_type?: string | null; closed_at?: string | null; archived_at?: string | null }[],
) {
  const ids = new Set<string>();
  if (!reminders?.size) return ids;
  const open = new Set(goals.filter(g => g.goal_type === "planned_expense" && !g.closed_at && !g.archived_at).map(g => g.id));
  for (const row of pending) {
    const goalId = reminders.get(row.plaid_transaction_id);
    if (goalId && open.has(goalId) && row.amount < -0.005 && Number.isFinite(row.amount) && !isInferredPendingBankHold(row)) {
      ids.add(row.plaid_transaction_id);
    }
  }
  return ids;
}

/** Share one snapshot and serialize writes for all mounted Activity and Zero Budget screens. */
export function createPendingBucketReminders(storage: Storage) {
  function storeFor(key: string | null) {
    let snapshot: Reminders | null = key ? null : new Map();
    const listeners = new Set<() => void>();
    let loading: Promise<void> | undefined;
    let writes = Promise.resolve();
    function publish(value: Reminders) {
      snapshot = value;
      listeners.forEach(listener => listener());
    }
    return {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      load() {
        if (!key) return Promise.resolve();
        return loading ??= Promise.resolve().then(() => storage.getItem(key)).then(decode).catch(() => new Map()).then(publish);
      },
      remember(pendingId: string, goalId: string, current: () => boolean) {
        if (!key || !snapshot || !current() || !validId(pendingId) || !validId(goalId)) return;
        // A storage failure must never turn a successful financial save into a retry.
        writes = writes.then(() => {
          if (!current()) return;
          const next = new Map(snapshot);
          next.delete(pendingId);
          next.set(pendingId, goalId);
          const pairs = Array.from(next).slice(-limit);
          publish(new Map(pairs));
          return storage.setItem(key, JSON.stringify(pairs));
        }).catch(() => undefined);
        return writes;
      },
    };
  }
  const stores = new Map<string | null, ReturnType<typeof storeFor>>();
  return (key: string | null) => {
    let store = stores.get(key);
    if (!store) {
      store = storeFor(key);
      stores.set(key, store);
    }
    return store;
  };
}
