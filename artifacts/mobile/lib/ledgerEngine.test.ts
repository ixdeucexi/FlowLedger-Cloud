import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTransactionLedger,
  createDepositoryTransactionAccountClassifier,
  createDepositoryTransactionAccountKindClassifier,
  remainingPlannedAmount,
  selectDepositoryTransactions,
  selectFlowLedgerTransactions,
  type LedgerConnectedAccountLike,
} from "./ledgerEngine";

const checking = [{
  plaid_account_id: "checking-1",
  account_type: "depository",
  account_subtype: "checking",
  is_active: true,
}];

test("posted bank activity changes cash before review", () => {
  const transaction = {
    id: "posted",
    date: "2026-07-28",
    amount: -25,
    source: "plaid",
    plaid_transaction_id: "plaid-1",
    plaid_account_id: "checking-1",
    review_status: "needs_review",
  };
  const ledger = buildTransactionLedger([transaction], [transaction], checking);
  assert.equal(ledger.cashByDate.get("2026-07-28"), -25);
  assert.equal(ledger.visibleCheckingTransactions.length, 1);
});

test("pending and removed activity never changes cash", () => {
  const pending = { id: "pending", date: "2026-07-28", amount: -25, pending: true };
  const removed = { id: "removed", date: "2026-07-28", amount: -30, removed_at: "2026-07-28T10:00:00Z" };
  const ledger = buildTransactionLedger([pending, removed], [pending, removed], checking);
  assert.equal(ledger.cashTransactions.length, 0);
  assert.equal(ledger.visibleTransactions.length, 0);
});

test("a deleted posted bank row stays in cash history but not visible activity", () => {
  const hidden = {
    id: "hidden-posted",
    date: "2026-07-20",
    amount: -287.52,
    source: "plaid",
    plaid_transaction_id: "geico",
    plaid_account_id: "checking-1",
    deleted_at: "2026-07-21T00:00:00Z",
  };
  const ledger = buildTransactionLedger([hidden], [], checking);
  assert.equal(ledger.cashTransactions.length, 1);
  assert.equal(ledger.visibleTransactions.length, 0);
});

test("shared and copied visibility lists preserve eligibility, suppression and duplicate ordering", () => {
  const payment = { id: "payment", date: "2026-07-28", amount: -20, source: "plaid", plaid_account_id: "checking-1" };
  const rows = [
    payment,
    { ...payment, id: "unknown", plaid_account_id: "missing" },
    { ...payment, id: "deleted", deleted_at: "2026-07-29" },
    { ...payment, id: "suppressed" },
    { ...payment, amount: -50 },
  ];
  const options = { suppressedTransactionIds: new Set(["suppressed"]) };
  for (const visible of [rows, [...rows], rows.map(row => ({ ...row }))]) {
    const ledger = buildTransactionLedger(rows, visible, checking, options);
    assert.deepEqual(ledger.visibleTransactions, [payment]);
    assert.deepEqual(ledger.visibleCheckingTransactionsByDate.get(payment.date), [payment]);
    assert.equal(ledger.cashByDate.get(payment.date), -40);
    assert.deepEqual(ledger.issues.map(issue => issue.code), ["duplicate_transaction_id", "unknown_plaid_account"]);
  }
});

test("equal-length lists with a different final row still filter visibility by ID", () => {
  const first = { id: "first", date: "2026-07-28", amount: -20 };
  const second = { ...first, id: "second", amount: -30 };
  const rows = [first, second];
  const ledger = buildTransactionLedger(rows, [first, { ...first }], checking);
  assert.deepEqual(ledger.visibleTransactions, [first]);
  assert.deepEqual(ledger.visibleCheckingTransactions, [first]);
  assert.equal(ledger.cashByDate.get(first.date), -50);
  const reordered = buildTransactionLedger(rows, [second, first], checking);
  assert.deepEqual(reordered.visibleTransactions, rows);
});

test("transfer counts only on the checking side", () => {
  const savings = {
    id: "savings-side",
    date: "2026-07-28",
    amount: 100,
    source: "plaid",
    plaid_account_id: "savings-1",
    review_status: "transfer",
  };
  const checkingSide = {
    id: "checking-side",
    date: "2026-07-28",
    amount: -100,
    source: "plaid",
    plaid_account_id: "checking-1",
    review_status: "transfer",
  };
  const ledger = buildTransactionLedger(
    [savings, checkingSide],
    [savings, checkingSide],
    [...checking, {
      plaid_account_id: "savings-1",
      account_type: "depository",
      account_subtype: "savings",
      is_active: true,
    }],
  );
  assert.equal(ledger.cashTransactions.length, 1);
  assert.equal(ledger.cashByDate.get("2026-07-28"), -100);
});

test("credit-card purchases stay out of Activity and checking cash before and after review", () => {
  const purchase = {
    id: "card-purchase",
    date: "2026-08-04",
    amount: -72.15,
    source: "plaid",
    plaid_account_id: "card-1",
    review_status: "categorized",
  };
  const ledger = buildTransactionLedger([purchase], [purchase], [...checking, {
    plaid_account_id: "card-1",
    account_type: "credit",
    account_subtype: "credit card",
    is_active: true,
  }]);
  assert.deepEqual(ledger.visibleTransactions.map(transaction => transaction.id), []);
  assert.equal(ledger.visibleCheckingTransactions.length, 0);
  assert.equal(ledger.cashTransactions.length, 0);
  assert.equal(ledger.cashByDate.size, 0);
});

test("inactive and reconnected card identities remain excluded by the shared selector", () => {
  const transactions = [
    { id: "old-card", date: "2026-07-01", amount: -10, source: "plaid", plaid_account_id: "card-external-old", review_status: "needs_review" },
    { id: "new-card", date: "2026-07-02", amount: -20, source: "plaid", plaid_account_id: "card-external-new", review_status: "categorized" },
  ];
  const selection = selectFlowLedgerTransactions(transactions, [
    { id: "card-row-old", plaid_account_id: "card-external-old", account_type: "credit", account_subtype: "credit card", is_active: false },
    { id: "card-row-new", plaid_account_id: "card-external-new", account_type: "credit", account_subtype: "credit card", is_active: true },
  ]);
  assert.equal(selection.included.length, 0);
  assert.deepEqual(selection.excludedNonCash.map(transaction => transaction.id), ["old-card", "new-card"]);
});

test("unknown Plaid accounts fail closed with a ledger diagnostic", () => {
  const unknown = { id: "unknown", date: "2026-07-03", amount: -40, source: "plaid", plaid_account_id: "not-loaded" };
  const ledger = buildTransactionLedger([unknown], [unknown], checking);
  assert.equal(ledger.cashTransactions.length, 0);
  assert.equal(ledger.visibleTransactions.length, 0);
  assert.deepEqual(ledger.issues.map(issue => issue.code), ["unknown_plaid_account"]);
});

test("thirteen card purchases add zero cash and Aug 10 closes at 2369.46", () => {
  const legitimateChecking = {
    id: "legitimate-net",
    date: "2026-08-10",
    amount: -638.30,
    source: "plaid",
    plaid_account_id: "checking-1",
  };
  const cardPurchases = Array.from({ length: 13 }, (_, index) => ({
    id: `card-${index}`,
    date: `2026-07-${String(index + 1).padStart(2, "0")}`,
    amount: index === 12 ? -113.38 : -60,
    source: "plaid",
    plaid_account_id: "card-1",
    review_status: index % 2 ? "categorized" : "needs_review",
  }));
  assert.equal(cardPurchases.reduce((sum, transaction) => sum + transaction.amount, 0), -833.38);
  const ledger = buildTransactionLedger(
    [legitimateChecking, ...cardPurchases],
    [legitimateChecking, ...cardPurchases],
    [...checking, { plaid_account_id: "card-1", account_type: "credit", account_subtype: "credit card", is_active: true }],
  );
  assert.equal(cardPurchases.reduce((sum, transaction) => sum + (ledger.cashTransactions.includes(transaction) ? transaction.amount : 0), 0), 0);
  assert.equal(Math.round((3007.76 + [...ledger.cashByDate.values()].reduce((sum, amount) => sum + amount, 0)) * 100) / 100, 2369.46);
});

test("a card payment counts only on its checking side", () => {
  const checkingSide = { id: "checking-payment", date: "2026-08-10", amount: -127, source: "plaid", plaid_account_id: "checking-1", review_status: "transfer" };
  const cardSide = { id: "card-payment", date: "2026-08-10", amount: 127, source: "plaid", plaid_account_id: "card-1", review_status: "transfer" };
  const ledger = buildTransactionLedger(
    [checkingSide, cardSide],
    [checkingSide, cardSide],
    [...checking, { plaid_account_id: "card-1", account_type: "credit", account_subtype: "credit card", is_active: true }],
  );
  assert.deepEqual(ledger.cashTransactions.map(transaction => transaction.id), ["checking-payment"]);
  assert.equal(ledger.cashByDate.get("2026-08-10"), -127);
});

test("matched plans are replaced and partial matches leave only the open amount", () => {
  assert.equal(remainingPlannedAmount(100), 100);
  assert.equal(remainingPlannedAmount(100, { amount: 100, settlement: "exact" }), 0);
  assert.equal(remainingPlannedAmount(100, { amount: 60, settlement: "partial" }), 40);
  assert.equal(remainingPlannedAmount(100, { amount: 60, plannedAmount: 120, settlement: "partial" }), 60);
});

test("duplicate bank IDs and unbalanced splits are reported without double-counting the same row ID", () => {
  const first = {
    id: "one",
    date: "2026-07-28",
    amount: -50,
    source: "plaid",
    plaid_transaction_id: "duplicate",
    plaid_account_id: "checking-1",
    review_status: "matched",
    review_allocations: [{ amount: 20 }, { amount: 20 }],
  };
  const second = { ...first, id: "two" };
  const ledger = buildTransactionLedger([first, first, second], [first, second], checking);
  assert.equal(ledger.cashTransactions.length, 2);
  assert.deepEqual(
    new Set(ledger.issues.map(issue => issue.code)),
    new Set(["duplicate_transaction_id", "duplicate_plaid_transaction_id", "allocation_mismatch"]),
  );
});

test("the fused ledger pass preserves mixed cash, visibility, and diagnostic ordering", () => {
  const accounts = [
    ...checking,
    { plaid_account_id: "card-1", account_type: "credit", account_subtype: "credit card", is_active: true },
  ];
  const rows = [
    { id: "active", date: "2026-08-01", amount: -10, source: "plaid", plaid_account_id: "checking-1", plaid_transaction_id: "p1" },
    { id: "deleted", date: "2026-08-02", amount: -20, source: "plaid", plaid_account_id: "checking-1", plaid_transaction_id: "p2", deleted_at: "2026-08-03" },
    { id: "card", date: "2026-08-03", amount: -30, source: "plaid", plaid_account_id: "card-1" },
    { id: "unknown", date: "2026-08-04", amount: -40, source: "plaid", plaid_account_id: "missing" },
    { id: "hidden-import", date: "2026-08-05", amount: -5, source: "statement", import_hash: "row-5", deleted_at: "2026-08-06" },
    { id: "transfer", date: "2026-08-06", amount: -6, review_status: "transfer" },
    { id: "pending", date: "2026-08-07", amount: -7, source: "plaid", plaid_account_id: "checking-1", pending: true },
    { id: "removed", date: "2026-08-08", amount: -8, source: "plaid", plaid_account_id: "checking-1", removed_at: "2026-08-09" },
    { id: "mismatch", date: "2026-08-09", amount: -8, source: "plaid", plaid_account_id: "checking-1", plaid_transaction_id: "duplicate-bank", review_status: "matched", review_allocations: [{ amount: 3 }] },
    { id: "duplicate-bank-row", date: "2026-08-10", amount: -4, source: "plaid", plaid_account_id: "checking-1", plaid_transaction_id: "duplicate-bank" },
  ];
  const allRows = [...rows, rows[0]];
  const ledger = buildTransactionLedger(allRows, rows, accounts);

  assert.deepEqual(
    ledger.cashTransactions.map(transaction => transaction.id),
    ["active", "deleted", "hidden-import", "mismatch", "duplicate-bank-row"],
  );
  assert.deepEqual(
    ledger.visibleTransactions.map(transaction => transaction.id),
    ["active", "transfer", "mismatch", "duplicate-bank-row"],
  );
  assert.deepEqual(
    ledger.visibleCheckingTransactions.map(transaction => transaction.id),
    ["active", "mismatch", "duplicate-bank-row"],
  );
  assert.deepEqual(
    ledger.issues.map(issue => issue.code),
    [
      "allocation_mismatch",
      "duplicate_plaid_transaction_id",
      "duplicate_transaction_id",
      "unknown_plaid_account",
    ],
  );
  assert.equal(
    [...ledger.cashByDate.values()].reduce((sum, amount) => sum + amount, 0),
    -47,
  );
});

test("the depository selector retains checking and savings identities without changing the operating selector", () => {
  const accounts = [
    { id: "checking-row", plaid_account_id: "checking-provider", account_type: "depository", account_subtype: "checking", is_active: true },
    { id: "savings-row", plaid_account_id: "savings-provider", account_type: "depository", account_subtype: "savings", is_active: false },
    { id: "credit-row", plaid_account_id: "credit-provider", account_type: "credit", account_subtype: "credit card" },
    { id: "loan-row", plaid_account_id: "loan-provider", account_type: "loan", account_subtype: "checking" },
    { id: "untyped-row", plaid_account_id: "untyped-provider", account_subtype: "savings" },
  ];
  const rows = ["checking-provider", "savings-provider", "savings-row", "credit-provider", "loan-provider", "untyped-provider", "unknown"].map(id =>
    ({ id, date: "2026-11-01", amount: -10, source: "plaid", plaid_account_id: id }));
  rows.push({ id: "manual", date: "2026-11-01", amount: -10, source: "manual", plaid_account_id: "" });
  const selection = selectDepositoryTransactions(rows, accounts);
  assert.deepEqual(selection.included.map(row => row.id), ["checking-provider", "savings-provider", "savings-row", "manual"]);
  assert.deepEqual(selection.excludedNonCash.map(row => row.id), ["credit-provider", "loan-provider"]);
  assert.deepEqual(selection.unknownPlaid.map(row => row.id), ["untyped-provider", "unknown"]);
  assert.deepEqual(selectFlowLedgerTransactions(rows, accounts).included.map(row => row.id), ["checking-provider", "manual"]);
});

test("depository aliases fail closed for collisions, conflicting retained metadata and household mismatches", () => {
  const base: LedgerConnectedAccountLike = { id: "first-row", plaid_account_id: "provider", account_type: "depository", account_subtype: "savings", household_id: "one" };
  for (const other of [
    { ...base, id: "different-row" },
    { ...base, account_subtype: "checking" },
    { ...base, account_type: "credit", account_subtype: "credit card" },
    { ...base, id: "different-row", household_id: "two", persistent_account_id: "same-physical" },
  ]) {
    const accounts = [other, { ...base, ...(other.persistent_account_id ? { persistent_account_id: "same-physical" } : {}) }];
    for (const order of [accounts, [...accounts].reverse()]) {
      const classify = createDepositoryTransactionAccountKindClassifier(order);
      assert.equal(classify({ source: "plaid", plaid_account_id: "provider" }), "unknown");
    }
  }
  const crossNamespace = createDepositoryTransactionAccountKindClassifier([
    base, { ...base, id: "provider", plaid_account_id: "other-provider" },
  ]);
  assert.equal(crossNamespace({ source: "plaid", plaid_account_id: "provider" }), "unknown");
});

test("only an explicit persistent identity joins reconnected depository account aliases", () => {
  const accounts = [
    { id: "old-row", plaid_account_id: "old-provider", persistent_account_id: "physical", household_id: "home", account_type: "depository", account_subtype: "savings", is_active: false },
    { id: "new-row", plaid_account_id: "new-provider", persistent_account_id: "physical", household_id: "home", account_type: "depository", account_subtype: "savings", is_active: true },
  ];
  const classify = createDepositoryTransactionAccountClassifier(accounts);
  const expected = classify({ source: "plaid", plaid_account_id: "old-row" });
  assert.equal(expected.accountKind, "savings");
  assert.ok(expected.accountIdentity);
  for (const alias of ["old-provider", "new-row", "new-provider"]) {
    assert.deepEqual(classify({ source: "plaid", plaid_account_id: alias }), expected);
  }
  const conflicting = createDepositoryTransactionAccountKindClassifier([accounts[0], { ...accounts[1], account_subtype: "checking" }]);
  assert.equal(conflicting({ source: "plaid", plaid_account_id: "old-provider" }), "unknown");
  assert.equal(conflicting({ source: "plaid", plaid_account_id: "new-row" }), "unknown");
});

test("the full cash ledger counts both sides of a checking-savings transfer exactly once and preserves posted history", () => {
  const accounts = [...checking, { id: "savings-row", plaid_account_id: "savings-provider", account_type: "depository", account_subtype: "savings", is_active: false }];
  const rows = [
    { id: "checking-out", date: "2026-11-01", amount: -200, source: "plaid", plaid_account_id: "checking-1", review_status: "transfer" },
    { id: "savings-in", date: "2026-11-01", amount: 200, source: "plaid", plaid_account_id: "savings-provider", review_status: "transfer" },
    { id: "savings-hidden", date: "2026-11-02", amount: -25, source: "plaid", plaid_account_id: "savings-provider", deleted_at: "2026-11-03" },
    { id: "savings-pending", date: "2026-11-02", amount: -30, source: "plaid", plaid_account_id: "savings-provider", pending: true },
    { id: "savings-removed", date: "2026-11-02", amount: -40, source: "plaid", plaid_account_id: "savings-provider", removed_at: "2026-11-03" },
    { id: "manual-transfer", date: "2026-11-02", amount: -50, review_status: "transfer" },
  ];
  const operating = buildTransactionLedger(rows, rows, accounts);
  const full = buildTransactionLedger(rows, rows, accounts, { includeSavings: true });
  assert.deepEqual(operating.cashTransactions.map(row => row.id), ["checking-out"]);
  assert.equal(operating.cashByDate.get("2026-11-01"), -200);
  assert.deepEqual(full.cashTransactions.map(row => row.id), ["checking-out", "savings-in", "savings-hidden"]);
  assert.equal(full.cashByDate.get("2026-11-01"), 0);
  assert.equal(full.cashByDate.get("2026-11-02"), -25);
  assert.deepEqual(full.visibleTransactions.map(row => row.id), ["checking-out", "savings-in", "manual-transfer"]);
  assert.deepEqual(full.visibleCheckingTransactions.map(row => row.id), ["checking-out", "savings-in"]);
  const suppressed = buildTransactionLedger(rows, rows, accounts, { includeSavings: true, suppressedTransactionIds: new Set(["savings-hidden"]) });
  assert.equal(suppressed.cashByDate.has("2026-11-02"), false);
});

test("the full cash ledger reports ambiguous account aliases instead of counting them as cash", () => {
  const rows = [{ id: "ambiguous", date: "2026-11-01", amount: -200, source: "plaid", plaid_account_id: "duplicated-provider" }];
  const accounts = ["one", "two"].map(id => ({ id, plaid_account_id: "duplicated-provider", account_type: "depository", account_subtype: "checking" }));
  const full = buildTransactionLedger(rows, rows, accounts, { includeSavings: true });
  assert.deepEqual(full.cashTransactions, []);
  assert.deepEqual(full.visibleTransactions, []);
  assert.deepEqual(full.issues.map(issue => issue.code), ["unknown_plaid_account"]);
});
