import { createTransactionNameResolver } from "./transactionNames";
import assert from "node:assert/strict";
import test from "node:test";

import type { Goal, PendingBankTransaction, Transaction } from "./financialProjectionTypes";
import { prioritizePendingPlanTarget, type PendingPlanMatch } from "./pendingPlanMatches";
import { reviewBucketTargets } from "./reviewBucketTargets";

import { allocationLabel, allocationTotal, applyMatchMemory, buildForgottenBillDefaults, buildReviewQueue, countReviewQueue, earlyIncomeReplacements, forgottenBillSettlement, groupPlannedExpenseAllocations, groupReviewTargets, incomeReviewTargets, matchedIncomeOccurrenceAllocations, matchedOccurrenceAllocations, occurrenceKey, prioritizeReviewTransaction, prioritizeSavedBillTarget, rankReviewTargets, reviewAllocationsAreBalanced, reviewedBillMonthSettlement, reviewedBillOccurrenceSettlements, reviewQueueAfterSkips, reviewSettlementSummary, reviewTransactionRemaining, scheduledSnowballReviewTargets, transactionCategoryParts, transactionDisplayName } from "./reviewCenter";

test("reviewed occurrence totals retain cent rounding after matched-index reuse", () => {
  const shared = {
    date: "2026-08-04",
    note: "Bill",
    category: "Housing",
    review_status: "matched",
  };
  const settlements = reviewedBillOccurrenceSettlements([
    {
      ...shared,
      id: "fractional-one",
      amount: -1.001,
      review_allocations: [{
        type: "bill" as const,
        targetId: "bill-one",
        occurrenceDate: "2026-08-04",
        amount: 1.001,
        plannedAmount: 2,
        settlement: "partial" as const,
      }],
    },
    {
      ...shared,
      id: "fractional-two",
      amount: -1.004,
      review_allocations: [{
        type: "bill" as const,
        targetId: "bill-one",
        occurrenceDate: "2026-08-04",
        amount: 1.004,
        plannedAmount: 2,
        settlement: "exact" as const,
      }],
    },
  ]);
  assert.equal(settlements.get("bill-one:2026-08-04")?.actualAmount, 2);
});

test("queues active current-month and month-end rollover Plaid transactions oldest first", () => {
  const queue = buildReviewQueue([
    { id: "newer", date: "2026-07-12", amount: -20, category: "Other", note: "B", source: "plaid", review_status: "needs_review" },
    { id: "older", date: "2026-07-02", amount: -10, category: "Other", note: "A", source: "plaid", review_status: "needs_review" },
    { id: "pending", date: "2026-07-01", amount: -5, category: "Other", note: "P", source: "plaid", review_status: "needs_review", pending: true },
    { id: "past", date: "2026-06-30", amount: -8, category: "Other", note: "Past", source: "plaid", review_status: "needs_review" },
    { id: "done", date: "2026-07-03", amount: -9, category: "Other", note: "Done", source: "plaid", review_status: "categorized" },
    { id: "manual", date: "2026-07-04", amount: -7, category: "Other", note: "Manual", source: "manual", review_status: "needs_review" },
  ], "2026-07-14");
  assert.deepEqual(queue.map(transaction => transaction.id), ["past", "older", "newer"]);
});

test("carries an unmatched transaction from the previous month's last day into the new month", () => {
  const queue = buildReviewQueue([
    { id: "current", date: "2026-08-01", amount: -20, category: "Other", note: "Current", source: "plaid", review_status: "needs_review" },
    { id: "rollover", date: "2026-07-31", amount: -10, category: "Other", note: "Rollover", source: "plaid", review_status: "needs_review" },
    { id: "too-old", date: "2026-07-30", amount: -8, category: "Other", note: "Old", source: "plaid", review_status: "needs_review" },
    { id: "pending-rollover", date: "2026-07-31", amount: -5, category: "Other", note: "Pending", source: "plaid", review_status: "needs_review", pending: true },
    { id: "matched-rollover", date: "2026-07-31", amount: -7, category: "Other", note: "Matched", source: "plaid", review_status: "matched" },
  ], "2026-08-01");
  assert.deepEqual(queue.map(transaction => transaction.id), ["rollover", "current"]);
});

test("includes an explicitly opened older transaction without widening the normal review queue", () => {
  const transactions = [
    { id: "current", date: "2026-08-01", amount: 1200, category: "Income", note: "Paycheck", source: "plaid", review_status: "needs_review" },
    { id: "older-income", date: "2026-06-15", amount: 1200, category: "Income", note: "Older paycheck", source: "plaid", review_status: "needs_review" },
    { id: "older-expense", date: "2026-06-14", amount: -40, category: "Other", note: "Older charge", source: "plaid", review_status: "needs_review" },
  ];

  assert.deepEqual(buildReviewQueue(transactions, "2026-08-04").map(transaction => transaction.id), ["current"]);
  assert.deepEqual(
    buildReviewQueue(transactions, "2026-08-04", "older-income").map(transaction => transaction.id),
    ["older-income", "current"],
  );
});

test("carries December 31 into January without changing the transaction date", () => {
  const queue = buildReviewQueue([
    { id: "year-end", date: "2026-12-31", amount: -25, category: "Other", note: "Year end", source: "plaid", review_status: "needs_review" },
  ], "2027-01-02");
  assert.equal(queue[0]?.id, "year-end");
  assert.equal(queue[0]?.date, "2026-12-31");
});

test("skip moves an item aside without changing its review state", () => {
  const queue = [
    { id: "first", review_status: "needs_review" },
    { id: "second", review_status: "needs_review" },
  ];
  assert.deepEqual(reviewQueueAfterSkips(queue, ["first"]).map(transaction => transaction.id), ["second"]);
  assert.equal(queue[0]?.review_status, "needs_review");
  assert.deepEqual(reviewQueueAfterSkips(queue, ["first", "second"]), []);
});

test("opens a selected review transaction first without dropping the rest of the queue", () => {
  const queue = [{ id: "expense" }, { id: "income" }, { id: "other" }];
  assert.deepEqual(prioritizeReviewTransaction(queue, "income").map(transaction => transaction.id), ["income", "expense", "other"]);
  assert.deepEqual(prioritizeReviewTransaction(queue, "missing"), queue);
  assert.deepEqual(prioritizeReviewTransaction(queue), queue);
});

test("prefills a forgotten recurring bill from the posted bank charge", () => {
  assert.deepEqual(buildForgottenBillDefaults({
    amount: -21.8,
    date: "2026-07-08",
    note: "OPENAI CHATGPT SUBSCRIPTION",
    merchant_name: "ChatGPT",
    category: "Subscriptions",
  }), {
    name: "ChatGPT",
    amount: 21.8,
    category: "Subscriptions",
    dueDay: 8,
    nextPaymentDate: "2026-07-08",
    startDate: "2026-07-08",
    isRecurring: true,
    frequency: "monthly",
  });
  assert.equal(forgottenBillSettlement(-21.8, 21.8), "exact");
  assert.equal(forgottenBillSettlement(-21.8, 20), "full");
});

test("ranks exact same-day calendar matches first", () => {
  const targets = rankReviewTargets(
    { amount: -370, date: "2026-07-02", note: "Huntsv Utilities", merchant_name: "Huntsv Utilities", category: "Utilities" },
    [
      { type: "bill", id: "rent", name: "Rent", category: "Housing", plannedAmount: 1400, occurrenceDate: "2026-07-01" },
      { type: "bill", id: "utilities", name: "Utilities", category: "Utilities", plannedAmount: 370, occurrenceDate: "2026-07-02" },
    ],
  );
  assert.equal(targets[0]?.id, "utilities");
  assert.ok((targets[0]?.score ?? 0) > (targets[1]?.score ?? 0));
});

test("offers a next-month payday for an early month-end deposit", () => {
  const targets = incomeReviewTargets([{
    id: "paycheck",
    name: "Paycheck",
    amount: 2_000,
    frequency: "monthly",
    start_date: "2026-08-03",
    next_payment_date: "2026-08-03",
  }], "2026-07-31", new Map());

  assert.deepEqual(targets, [{
    type: "income",
    id: "paycheck",
    name: "Paycheck",
    category: "Income",
    plannedAmount: 2_000,
    occurrenceDate: "2026-08-03",
  }]);
});

test("uses the meaningful bank name to break equal amount and date ties", () => {
  const targets = rankReviewTargets(
    { amount: -14, date: "2026-07-08", note: "Electronic Withdrawal CAPITAL / ONE - ONLINE PMT", category: "Loan payments" },
    [
      { type: "bill", id: "other", name: "Kids Transfer", category: "Other", plannedAmount: 14, occurrenceDate: "2026-07-08" },
      { type: "bill", id: "capital-one", name: "John Capital One 1", category: "Debt", plannedAmount: 14, occurrenceDate: "2026-07-08" },
    ],
  );
  assert.equal(targets[0]?.id, "capital-one");
  assert.ok(targets[0]?.reasons.includes("Name strongly matches"));
});

test("learns a confirmed merchant match without changing anything automatically", () => {
  const current = { id: "new", amount: -30, date: "2026-07-30", note: "NETFLIX.COM", merchant_name: "Netflix", category: "Other" };
  const ranked = rankReviewTargets(current, [
    { type: "bill", id: "streaming", name: "TV", category: "Entertainment", plannedAmount: 30, occurrenceDate: "2026-07-30" },
    { type: "bill", id: "other", name: "Other bill", category: "Other", plannedAmount: 30, occurrenceDate: "2026-07-30" },
  ]);
  const learned = applyMatchMemory(current, ranked, [{
    id: "old",
    amount: -30,
    date: "2026-06-30",
    note: "NETFLIX.COM",
    merchant_name: "Netflix",
    category: "Entertainment",
    review_status: "matched",
    review_allocations: [{ type: "bill", targetId: "streaming", amount: 30 }],
  }]);

  assert.equal(learned[0]?.id, "streaming");
  assert.match(learned[0]?.reasons[0] ?? "", /Matched here before/);
});

test("split allocations must equal the single bank transaction", () => {
  const transaction = {
    amount: -390,
    review_allocations: [
      { type: "bill" as const, amount: 370 },
      { type: "category" as const, category: "Fees", amount: 20 },
    ],
  };
  assert.equal(allocationTotal(transaction.review_allocations), 390);
  assert.equal(reviewAllocationsAreBalanced(transaction), true);
  assert.equal(reviewAllocationsAreBalanced({ ...transaction, review_allocations: [{ type: "bill", amount: 370 }] }), false);
});

test("calendar settlement cards show planned, paid, and truly remaining money", () => {
  assert.deepEqual(reviewSettlementSummary({
    amount: -349,
    review_allocations: [{ type: "bill", amount: 349, plannedAmount: 370, settlement: "partial" }],
  }), { amount: 370, paid: 349, remaining: 21 });
  assert.deepEqual(reviewSettlementSummary({
    amount: -349,
    review_allocations: [{ type: "bill", amount: 349, plannedAmount: 370, settlement: "full" }],
  }), { amount: 370, paid: 349, remaining: 0 });
  assert.deepEqual(reviewSettlementSummary({
    amount: -63,
    review_allocations: [{ type: "category", amount: 63, category: "Emergency" }],
  }), { amount: 63, paid: 63, remaining: 0 });
});

test("partial payments accumulate on one occurrence without closing another", () => {
  const matches = matchedOccurrenceAllocations([
    { id: "part-1", date: "2026-07-02", amount: -120, category: "Utilities", note: "Part 1", review_status: "matched", review_allocations: [
      { type: "bill", targetId: "utilities", occurrenceDate: "2026-07-02", amount: 120, plannedAmount: 370, settlement: "partial" },
    ] },
    { id: "part-2", date: "2026-07-05", amount: -250, category: "Utilities", note: "Part 2", review_status: "matched", review_allocations: [
      { type: "bill", targetId: "utilities", occurrenceDate: "2026-07-02", amount: 250, plannedAmount: 250, settlement: "exact" },
    ] },
    { id: "next-week", date: "2026-07-09", amount: -10, category: "Utilities", note: "Next", review_status: "matched", review_allocations: [
      { type: "bill", targetId: "utilities", occurrenceDate: "2026-07-09", amount: 10, plannedAmount: 370, settlement: "partial" },
    ] },
  ], "bill");

  const completed = matches.get(occurrenceKey("utilities", "2026-07-02"));
  const unrelated = matches.get(occurrenceKey("utilities", "2026-07-09"));
  assert.equal(completed?.amount, 370);
  assert.equal(completed?.plannedAmount, 370);
  assert.equal(completed?.settlement, "exact");
  assert.equal(unrelated?.amount, 10);
  assert.equal(unrelated?.settlement, "partial");
});

test("set-aside money stays separate from bills in Review Center", () => {
  const grouped = groupReviewTargets(rankReviewTargets(
    { amount: -200, date: "2026-07-18", note: "Weekend", category: "Entertainment" },
    [
      { type: "bill", id: "phone", name: "Phone", category: "Utilities", plannedAmount: 200, occurrenceDate: "2026-07-18" },
      { type: "goal", id: "weekend", name: "Weekend money", category: "Planned spending", plannedAmount: 200, occurrenceDate: "2026-07-18" },
      { type: "decision", id: "trip", name: "Day trip", category: "Calendar plan", plannedAmount: 75, occurrenceDate: "2026-07-19" },
    ],
  ));

  assert.deepEqual(grouped.setAside.map(target => target.id), ["weekend", "trip"]);
  assert.deepEqual(grouped.bills.map(target => target.id), ["phone"]);
  assert.deepEqual(grouped.income, []);
});

test("Snowball plans appear with bills and debt in Review Center", () => {
  const grouped = groupReviewTargets(rankReviewTargets(
    { amount: -12.48, date: "2026-07-23", note: "Affirm", category: "Debt" },
    [
      { type: "snowball", id: "camera", name: "Camera snowball", category: "Debt", plannedAmount: 12.48, occurrenceDate: "2026-07-22", isDebt: true },
      { type: "bill", id: "streaming", name: "Streaming", category: "Entertainment", plannedAmount: 12.48, occurrenceDate: "2026-07-25" },
    ],
  ));

  assert.deepEqual(grouped.bills.map(target => target.id), ["camera", "streaming"]);
  assert.equal(grouped.bills[0]?.type, "snowball");
});

test("income matches follow the current schedule without rewriting saved audit dates", () => {
  const incomes = [
    { id: "john", name: "John", amount: 100, frequency: "biweekly" as const, start_date: "2026-09-02", next_payment_date: "2026-09-02" },
    { id: "other", name: "Other", amount: 80, frequency: "biweekly" as const, start_date: "2026-09-04", next_payment_date: "2026-09-04" },
  ];
  const transactions = [
    { id: "first", date: "2026-09-02", amount: 60, note: "Pay", category: "Income", review_status: "matched", review_allocations: [{ type: "income" as const, targetId: "john", occurrenceDate: "2026-09-04", amount: 60, plannedAmount: 100, settlement: "partial" as const }] },
    { id: "second", date: "2026-09-02", amount: 40, note: "Pay", category: "Income", review_status: "matched", review_allocations: [{ type: "income" as const, targetId: "john", occurrenceDate: "2026-09-04", amount: 40, plannedAmount: 100, settlement: "exact" as const }] },
    { id: "other", date: "2026-09-04", amount: 80, note: "Other", category: "Income", review_status: "matched", review_allocations: [{ type: "income" as const, targetId: "other", occurrenceDate: "2026-09-04", amount: 80, settlement: "full" as const }] },
  ];
  const before = JSON.stringify(transactions);
  const matches = matchedIncomeOccurrenceAllocations(transactions, incomes);
  assert.equal(matches.get(occurrenceKey("john", "2026-09-02"))?.amount, 100);
  assert.equal(matches.get(occurrenceKey("john", "2026-09-02"))?.settlement, "exact");
  assert.equal(matches.get(occurrenceKey("other", "2026-09-04"))?.amount, 80);
  assert.equal(matches.has(occurrenceKey("john", "2026-09-04")), false);
  assert.equal(JSON.stringify(transactions), before);
  assert.deepEqual(incomeReviewTargets(incomes, "2026-09-02", matches).filter(target => target.id === "john" && target.occurrenceDate === "2026-09-02"), []);
  assert.equal(reviewTransactionRemaining(transactions[0], new Map(), matches, new Map(incomes.map(income => [income.id, income]))), 0);
});

test("a full nearby income variance leaves no scheduled remainder", () => {
  const incomes = [
    { id: "pay", name: "Paycheck", amount: 2425.35, frequency: "biweekly" as const, start_date: "2026-10-16", next_payment_date: "2026-10-16" },
  ];
  const transaction = {
    id: "deposit",
    date: "2026-10-15",
    amount: 2425.36,
    note: "Payroll",
    category: "Income",
    review_status: "matched",
    review_resolution: "income",
    review_allocations: [
      { type: "income" as const, targetId: "pay", occurrenceDate: "2026-10-16", amount: 2425.36, plannedAmount: 2425.35, settlement: "full" as const },
    ],
  };
  const matches = matchedIncomeOccurrenceAllocations([transaction], incomes);

  assert.equal(reviewTransactionRemaining(transaction, new Map(), matches, new Map(incomes.map(income => [income.id, income]))), 0);
  assert.equal(incomeReviewTargets(incomes, "2026-10-16", matches).some(target => target.id === "pay" && target.occurrenceDate === "2026-10-16"), false);
});

test("review card counts each remapped partial income occurrence only once", () => {
  const incomes = [{ id: "john", name: "John", amount: 100, frequency: "biweekly" as const, start_date: "2026-09-02", next_payment_date: "2026-09-02" }];
  const transaction = {
    id: "split", date: "2026-09-02", amount: 60, note: "Pay", category: "Income", review_status: "matched",
    review_allocations: [
      { type: "income" as const, targetId: "john", occurrenceDate: "2026-09-04", amount: 30, plannedAmount: 100, settlement: "partial" as const },
      { type: "income" as const, targetId: "john", occurrenceDate: "2026-09-04", amount: 30, plannedAmount: 100, settlement: "partial" as const },
    ],
  };
  const matches = matchedIncomeOccurrenceAllocations([transaction], incomes);
  assert.equal(reviewTransactionRemaining(transaction, new Map(), matches, new Map(incomes.map(income => [income.id, income]))), 40);
});

test("income matching retains valid explicit occurrences and partial remainder across months", () => {
  const incomes = [{ id: "pay", name: "Pay", amount: 100, frequency: "biweekly" as const, start_date: "2026-09-02", next_payment_date: "2026-09-02" }];
  const transactions = [
    { id: "explicit", date: "2026-09-16", amount: 30, note: "Pay", category: "Income", review_status: "matched", review_allocations: [{ type: "income" as const, targetId: "pay", occurrenceDate: "2026-09-02", amount: 30, plannedAmount: 100, settlement: "partial" as const }] },
    { id: "cross-month", date: "2026-10-01", amount: 100, note: "Pay", category: "Income", review_status: "matched", review_allocations: [{ type: "income" as const, targetId: "pay", occurrenceDate: "2026-10-02", amount: 100, settlement: "full" as const }] },
  ];
  const matches = matchedIncomeOccurrenceAllocations(transactions, incomes);
  assert.equal(matches.get(occurrenceKey("pay", "2026-09-02"))?.settlement, "partial");
  assert.equal(incomeReviewTargets(incomes, "2026-09-02", matches).find(target => target.occurrenceDate === "2026-09-02")?.plannedAmount, 70);
  assert.equal(matches.get(occurrenceKey("pay", "2026-09-30"))?.settlement, "full");
  assert.equal(matches.has(occurrenceKey("pay", "2026-10-02")), false);
  assert.equal(incomeReviewTargets(incomes, "2026-10-01", matches).some(target => target.occurrenceDate === "2026-09-30"), false);
});

test("count-only review selector has exact queue membership without sorting", () => {
  const rows = [
    { id: "current", date: "2026-07-12", amount: -20, category: "Other", note: "A", source: "plaid", review_status: "needs_review" },
    { id: "rollover", date: "2026-06-30", amount: -10, category: "Other", note: "B", source: "plaid", review_status: "needs_review" },
    { id: "old", date: "2026-06-29", amount: -10, category: "Other", note: "C", source: "plaid", review_status: "needs_review" },
    { id: "pending", date: "2026-07-10", amount: -10, category: "Other", note: "D", source: "plaid", review_status: "needs_review", pending: true },
    { id: "removed", date: "2026-07-10", amount: -10, category: "Other", note: "E", source: "plaid", review_status: "needs_review", removed_at: "2026-07-11" },
    { id: "manual", date: "2026-07-10", amount: -10, category: "Other", note: "F", source: "manual", review_status: "needs_review" },
    { id: "done", date: "2026-07-10", amount: -10, category: "Other", note: "G", source: "plaid", review_status: "categorized" },
  ];
  assert.equal(
    countReviewQueue(rows, "2026-07-15"),
    buildReviewQueue(rows, "2026-07-15").length,
  );
  assert.equal(countReviewQueue(rows, "2026-07-15"), 2);
  assert.equal(countReviewQueue(rows, "2026-07-15", undefined, new Set(["current", "done"])), 1);
  assert.equal(
    countReviewQueue(rows, "2026-07-15", "old"),
    buildReviewQueue(rows, "2026-07-15", "old").length,
  );
});

test("count-only review selector handles 20k dense rows exactly", () => {
  const rows = Array.from({ length: 20_000 }, (_, index) => ({
    id: `review-${index}`,
    date: `2026-07-${String((index % 28) + 1).padStart(2, "0")}`,
    amount: -19.95,
    category: "Other",
    note: `Review ${index}`,
    source: "plaid",
    review_status: "needs_review",
  }));
  const count = countReviewQueue(rows, "2026-07-15");
  assert.equal(count, rows.length);
});

test("an explicit subscription bill link outranks inferred matches", () => {
  const ranked = rankReviewTargets(
    { amount: -102, date: "2026-08-12", note: "Electronic Withdrawal Google", category: "Other" },
    [
      { type: "bill", id: "closer", name: "Other bill", category: "Other", plannedAmount: 102, occurrenceDate: "2026-08-12" },
      { type: "bill", id: "google", name: "Google", category: "Subscriptions", plannedAmount: 100, occurrenceDate: "2026-08-13" },
    ],
  );
  const linked = prioritizeSavedBillTarget(ranked, "google");
  assert.equal(linked[0]?.id, "google");
  assert.equal(linked[0]?.reasons[0], "Linked from Subscriptions");
});

test("manual Activity matches have their own Review Center group", () => {
  const grouped = groupReviewTargets(rankReviewTargets(
    { amount: -57, date: "2026-08-13", note: "Discover payment", category: "Debt" },
    [
      { type: "manual", id: "manual-57", name: "James shoes", category: "Debt", plannedAmount: 57, occurrenceDate: "2026-08-13", isDebt: true },
      { type: "bill", id: "discover", name: "Discover", category: "Debt", plannedAmount: 113, occurrenceDate: "2026-08-22", isDebt: true },
    ],
  ));

  assert.deepEqual(grouped.manual.map(target => target.id), ["manual-57"]);
  assert.deepEqual(grouped.bills.map(target => target.id), ["discover"]);
});

test("scheduled Snowball calendar transactions are available to match", () => {
  const targets = scheduledSnowballReviewTargets([
    {
      id: "camera-plan",
      amount: -30,
      date: "2026-07-24",
      note: "Camera snowball",
      category: "Debt",
      source: "snowball_plan",
      debt_applied_bill_id: "camera",
    },
    {
      id: "ordinary",
      amount: -30,
      date: "2026-07-24",
      note: "Ordinary activity",
      category: "Debt",
      source: "manual",
      debt_applied_bill_id: "other",
    },
  ], "2026-07", new Map());

  assert.deepEqual(targets, [{
    type: "snowball",
    id: "camera",
    name: "Camera snowball",
    category: "Debt",
    plannedAmount: 30,
    occurrenceDate: "2026-07-24",
    isDebt: true,
  }]);
});

test("partial scheduled Snowball occurrences use the stored remainder exactly once", () => {
  const matches = new Map([
    [occurrenceKey("camera", "2026-07-24"), {
      type: "extra_principal" as const,
      targetId: "camera",
      occurrenceDate: "2026-07-24",
      amount: 30,
      plannedAmount: 100,
      settlement: "partial" as const,
    }],
  ]);
  const targets = scheduledSnowballReviewTargets([{
    id: "camera-plan",
    amount: -70,
    date: "2026-07-24",
    note: "Camera snowball",
    category: "Debt",
    source: "snowball_plan",
    linked_bill_id: "camera",
  }], "2026-07", matches);

  assert.equal(targets[0]?.plannedAmount, 70);
});

test("removed scheduled Snowball occurrences are not offered again", () => {
  const targets = scheduledSnowballReviewTargets([{
    id: "camera-plan",
    amount: -30,
    date: "2026-07-24",
    note: "Camera snowball",
    category: "Debt",
    source: "snowball_plan",
    linked_bill_id: "camera",
    removed_at: "2026-07-24T12:00:00Z",
  }], "2026-07", new Map());

  assert.deepEqual(targets, []);
});

test("Snowball matches settle only their exact planned debt occurrence", () => {
  const matches = matchedOccurrenceAllocations([
    { id: "snowball", date: "2026-07-23", amount: -12.48, category: "Debt", note: "Affirm", review_status: "matched", review_resolution: "snowball", review_allocations: [
      { type: "extra_principal", targetId: "camera", occurrenceDate: "2026-07-22", amount: 12.48, plannedAmount: 12.48, settlement: "exact" },
    ] },
    { id: "other-principal", date: "2026-07-23", amount: -12.48, category: "Debt", note: "Other", review_status: "matched", review_resolution: "bill", review_allocations: [
      { type: "extra_principal", targetId: "camera", occurrenceDate: "2026-07-22", amount: 12.48, plannedAmount: 12.48, settlement: "exact" },
    ] },
  ], "extra_principal", "snowball");

  assert.equal(matches.get(occurrenceKey("camera", "2026-07-22"))?.amount, 12.48);
});

test("multiple charges matched to one bucket become one calendar summary", () => {
  const transactions = [
    { id: "walmart-1", date: "2026-07-18", amount: -101.08, category: "Shopping", note: "Walmart", review_status: "matched", review_allocations: [
      { type: "planned_expense" as const, source: "goal" as const, targetId: "reunion", name: "Family Reunion", amount: 101.08, plannedAmount: 450, occurrenceDate: "2026-07-18", settlement: "partial" as const },
    ] },
    { id: "walmart-2", date: "2026-07-18", amount: -125.58, category: "Shopping", note: "Walmart", review_status: "matched", review_allocations: [
      { type: "planned_expense" as const, source: "goal" as const, targetId: "reunion", name: "Family Reunion", amount: 125.58, plannedAmount: 348.92, occurrenceDate: "2026-07-18", settlement: "partial" as const },
    ] },
    { id: "walmart-3", date: "2026-07-18", amount: -84.02, category: "Shopping", note: "Walmart", review_status: "matched", review_allocations: [
      { type: "planned_expense" as const, source: "goal" as const, targetId: "reunion", name: "Family Reunion", amount: 84.02, plannedAmount: 223.34, occurrenceDate: "2026-07-18", settlement: "partial" as const },
    ] },
    { id: "walmart-4", date: "2026-07-18", amount: -109.69, category: "Shopping", note: "Walmart", review_status: "matched", review_allocations: [
      { type: "planned_expense" as const, source: "goal" as const, targetId: "reunion", name: "Family Reunion", amount: 109.69, plannedAmount: 139.32, occurrenceDate: "2026-07-18", settlement: "partial" as const },
    ] },
  ];

  assert.deepEqual(groupPlannedExpenseAllocations(transactions), [{
    key: "goal:reunion:2026-07-18",
    targetId: "reunion",
    source: "goal",
    name: "Family Reunion",
    occurrenceDate: "2026-07-18",
    plannedAmount: 450,
    spentAmount: 420.37,
    settlement: "partial",
    transactionIds: ["walmart-1", "walmart-2", "walmart-3", "walmart-4"],
  }]);
});

test("settled bill months stay settled when a later debt rollover changes the recurring minimum", () => {
  const transactions = [
    { id: "camera", date: "2026-07-02", amount: -20, category: "Debt", note: "Camera", review_status: "matched", review_allocations: [
      { type: "bill" as const, targetId: "camera", occurrenceDate: "2026-07-15", amount: 20, plannedAmount: 38.27, settlement: "full" as const },
    ] },
  ];

  assert.deepEqual(reviewedBillMonthSettlement(transactions, "camera", "2026-07"), {
    status: "settled",
    actualAmount: 20,
    requiredAmount: 20,
    occurrenceCount: 1,
  });
  assert.deepEqual(reviewedBillMonthSettlement(transactions, "camera", "2026-08"), {
    status: "none",
    actualAmount: 0,
  });
});

test("partial bill months remain open for the rest of the planned payment", () => {
  const transactions = [
    { id: "partial", date: "2026-07-02", amount: -20, category: "Debt", note: "Partial", review_status: "matched", review_allocations: [
      { type: "bill" as const, targetId: "camera", occurrenceDate: "2026-07-15", amount: 20, plannedAmount: 38.27, settlement: "partial" as const },
    ] },
  ];

  assert.deepEqual(reviewedBillMonthSettlement(transactions, "camera", "2026-07"), {
    status: "partial",
    actualAmount: 20,
    requiredAmount: 38.27,
    occurrenceCount: 1,
  });
});

test("a later exact payment closes one occurrence after an earlier partial", () => {
  const transactions = [
    { id: "discover-partial", date: "2026-08-13", amount: -57, category: "Debt", note: "Discover", review_status: "matched", review_allocations: [
      { type: "bill" as const, targetId: "discover", occurrenceDate: "2026-08-22", amount: 57, plannedAmount: 113, settlement: "partial" as const },
    ] },
    { id: "discover-final", date: "2026-08-24", amount: -28, category: "Debt", note: "Discover", review_status: "matched", review_allocations: [
      { type: "bill" as const, targetId: "discover", occurrenceDate: "2026-08-22", amount: 28, plannedAmount: 28, settlement: "exact" as const },
    ] },
  ];

  assert.deepEqual(reviewedBillMonthSettlement(transactions, "discover", "2026-08"), {
    status: "settled",
    actualAmount: 85,
    requiredAmount: 85,
    occurrenceCount: 1,
  });
  assert.deepEqual(matchedOccurrenceAllocations(transactions, "bill").get(
    occurrenceKey("discover", "2026-08-22"),
  ), {
    type: "bill",
    targetId: "discover",
    occurrenceDate: "2026-08-22",
    amount: 85,
    plannedAmount: 85,
    settlement: "exact",
  });
});

test("review history preserves the original required amount after a later minimum edit", () => {
  const transactions = [
    { id: "capital-one", date: "2026-08-10", amount: -127, category: "Debt", note: "Capital One", review_status: "matched", review_allocations: [
      { type: "bill" as const, targetId: "capital-one", occurrenceDate: "2026-08-18", amount: 127, plannedAmount: 127, settlement: "exact" as const },
    ] },
  ];

  assert.deepEqual(reviewedBillMonthSettlement(transactions, "capital-one", "2026-08"), {
    status: "settled",
    actualAmount: 127,
    requiredAmount: 127,
    occurrenceCount: 1,
  });
});

test("split reporting keeps one cash event but assigns both categories", () => {
  const parts = transactionCategoryParts({
    id: "split", date: "2026-07-02", amount: -390, category: "Utilities", note: "Utility plus fee", review_status: "matched",
    review_allocations: [
      { type: "bill", name: "Utilities", category: "Utilities", amount: 370 },
      { type: "category", category: "Fees", amount: 20 },
    ],
  });
  assert.deepEqual(parts.map(part => [part.category, part.amount]), [["Utilities", -370], ["Fees", -20]]);
  assert.equal(parts.reduce((sum, part) => sum + part.amount, 0), -390);
});

test("reviewed transfers do not affect spending categories", () => {
  assert.deepEqual(transactionCategoryParts({
    id: "transfer", date: "2026-07-03", amount: -500, category: "Transfer", note: "Move money", review_status: "transfer",
    review_allocations: [{ type: "transfer", amount: 500 }],
  }), []);
});

test("unreviewed bank activity does not affect spending categories", () => {
  assert.deepEqual(transactionCategoryParts({
    id: "unreviewed", date: "2026-07-03", amount: -125, category: "Other", note: "Bank charge", review_status: "needs_review",
  }), []);
});

test("manual edits replace stale reviewed labels and categories", () => {
  const edited = {
    id: "edited-bank-charge",
    date: "2026-07-01",
    amount: -4.34,
    category: "Debt",
    note: "Tia Game",
    review_status: "categorized",
    review_resolution: "category",
    user_edited_at: "2026-07-15T15:00:00.000Z",
    review_allocations: [{ type: "category" as const, category: "Utilities", amount: 4.34 }],
  };
  assert.equal(allocationLabel(edited), "Tia Game");
  assert.equal(transactionDisplayName({ ...edited, merchant_name: "Apple" }), "Tia Game");
  assert.deepEqual(transactionCategoryParts(edited), [{ category: "Debt", amount: -4.34, label: "Tia Game" }]);
});


test("transaction names preserve explicit saved names, current plan labels and bank fallbacks", () => {
  const bank = { id: "charge", date: "2026-10-26", amount: -50, note: "BANK FULL DESCRIPTION", merchant_name: "Bank merchant", category: "Shopping" };
  const manualAllocation = { type: "planned_expense" as const, source: "transaction" as const, amount: 50, name: "  Saved family purchase  " };
  for (const reason of ["confirmed_manual_match", "confirmed_manual_transaction_match"]) {
    const matched = { ...bank, match_reason: reason, review_allocations: [manualAllocation] };
    assert.equal(transactionDisplayName(matched), "Saved family purchase");
    assert.equal(transactionDisplayName(matched, "Current debt name"), "Current debt name");
    assert.equal(transactionDisplayName({ ...matched, note: "My later edit", user_edited_at: "2026-10-26" }, "Current debt name"), "My later edit");
  }
  assert.equal(transactionDisplayName({ ...bank, review_resolution: "manual", review_allocations: [manualAllocation] }), "Saved family purchase");
  assert.equal(transactionDisplayName({ ...bank, match_reason: "confirmed_bucket_replacement", note: "Saved bucket purchase" }), "Saved bucket purchase");
  assert.equal(transactionDisplayName({ ...bank, match_reason: "confirmed_bucket_replacement", note: "  " }), "Bank merchant");
  assert.equal(transactionDisplayName({ ...bank, review_resolution: "goal", review_allocations: [{ ...manualAllocation, source: "goal", name: "Whole bucket" }] }), "Bank merchant");
  assert.equal(transactionDisplayName({ ...bank, review_resolution: "manual", review_allocations: [{ ...manualAllocation, source: "goal", name: "Whole bucket" }] }), "Bank merchant");
  assert.equal(transactionDisplayName({ ...bank, review_allocations: [manualAllocation] }), "Bank merchant", "unconfirmed allocations do not rename a purchase");
  assert.equal(transactionDisplayName({ ...bank, note: " ", merchant_name: " ", category: "" }), "Transaction");
  assert.equal(transactionDisplayName({ ...bank, note: " ", merchant_name: " ", user_edited_at: "2026-10-26" }, "Current income name"), "Current income name");
  assert.equal(transactionDisplayName({ ...bank, match_reason: "confirmed_manual_match", review_allocations: [{ ...manualAllocation, name: " " }] }), "Bank merchant");
});


test("verified saved bill, debt and income names resolve current plans and narrowly scoped historical fallbacks", () => {
  const transaction = { id: "posted", date: "2026-10-26", amount: -50, note: "BANK UTILITY ACH", merchant_name: "Bank merchant", category: "Other", review_status: "matched", review_resolution: "bill", match_reason: "confirmed_bill_match", linked_bill_id: "utility", review_allocations: [{ type: "bill" as const, targetId: "utility", amount: 50, name: "Home electricity" }] };
  const resolve = createTransactionNameResolver([{ id: "utility", name: "Renamed electricity" }, { id: "debt", name: "Renamed card" }], [{ id: "income", name: "Renamed payroll" }]);
  assert.equal(resolve(transaction), "Renamed electricity");
  assert.equal(resolve({ ...transaction, linked_bill_id: "debt" }), "Renamed card");
  assert.equal(resolve({ ...transaction, linked_bill_id: undefined }), "Renamed electricity", "confirmed bill allocation target identifies live plan");
  assert.equal(createTransactionNameResolver([])(transaction), "Home electricity");
  assert.equal(resolve({ ...transaction, note: "My edited charge", user_edited_at: "2026-10-26" }), "My edited charge");
  assert.equal(resolve({ ...transaction, match_reason: undefined }), "Bank merchant", "unconfirmed linked metadata cannot rename a charge");
  assert.equal(resolve({ ...transaction, linked_bill_id: undefined, review_status: "needs_review" }), "Bank merchant");
  assert.equal(createTransactionNameResolver([])({ ...transaction, linked_bill_id: "different" }), "Bank merchant", "historical allocation must match the verified identity");
  assert.equal(resolve({ ...transaction, linked_bill_id: undefined, review_resolution: "goal", match_reason: "confirmed_plan_match", review_allocations: [{ type: "planned_expense", source: "goal", targetId: "utility", name: "Whole bucket", amount: 50 }] }), "Bank merchant");
  const payroll = { ...transaction, amount: 50, linked_bill_id: undefined, linked_income_id: "income", match_reason: "confirmed_income_match", review_resolution: "income", review_allocations: [{ type: "income" as const, targetId: "income", name: "Saved payroll", amount: 50 }] };
  assert.equal(resolve(payroll), "Renamed payroll");
  assert.equal(createTransactionNameResolver([])(payroll), "Saved payroll");
  assert.equal(resolve({ ...payroll, note: "My edited payday", user_edited_at: "2026-10-26" }), "My edited payday");
  for (const missingGuard of [{ match_reason: undefined }, { review_status: "needs_review" }, { review_resolution: "category" }]) assert.equal(resolve({ ...payroll, ...missingGuard }), "Bank merchant");
});

function pendingBucketSample() {
  const goal: Goal = {
    id: "groceries", name: "Groceries", goal_type: "planned_expense", target_amount: 200,
    current_amount: 25, target_date: "2027-04-30", created_at: "2027-01-01",
  };
  const transaction: Transaction = {
    id: "bank-entry", plaid_transaction_id: "posted", plaid_account_id: "checking", date: "2027-01-02",
    amount: -85.35, category: "Food", note: "Grocery store", review_status: "needs_review",
  };
  const linked: PendingPlanMatch = {
    id: "match", pending_plaid_transaction_id: "hold", pending_account_id: "checking",
    target_type: "bucket", target_id: goal.id, target_name: "Previous name", occurrence_date: "2026-12-31",
    planned_amount: 175, pending_amount: 80, pending_transaction_date: "2026-12-31",
    status: "ready_review", posted_transaction_id: transaction.id, posted_plaid_transaction_id: "posted",
    created_at: "2026-12-31", updated_at: "2027-01-02",
  };
  const other: PendingBankTransaction = {
    plaid_transaction_id: "another", plaid_account_id: "checking", transaction_date: "2027-01-01",
    amount: -89.65, name: "Other purchase", category: "Food",
  };
  const active: PendingPlanMatch = {
    ...linked, id: "other-assignment", pending_plaid_transaction_id: other.plaid_transaction_id,
    pending_amount: 89.65, status: "active", posted_transaction_id: undefined, posted_plaid_transaction_id: undefined,
  };
  return { goal, transaction, linked, other, active };
}

test("posted bucket review keeps the exact assignment first, excludes only its own hold and uses the final debit", () => {
  const { goal, transaction, linked, other, active } = pendingBucketSample();
  const review = reviewBucketTargets(transaction, [goal], [linked, active], [other], [transaction]);
  assert.equal(review.allHolds.get(goal.id), 175);
  assert.equal(review.otherHolds.get(goal.id), 89.65);
  assert.equal(review.amounts.get(goal.id)?.available, 85.35);
  assert.equal(review.assignment?.id, linked.id);
  assert.equal(review.options[0].plannedAmount, 175, "gross total preserves partial settlement when other holds still need funds");
  assert.equal(review.options[0].name, goal.name);
  const fallback = { ...review.options[0], type: "bill" as const, name: "Grocery store", plannedAmount: 85.35, occurrenceDate: transaction.date, id: "bill" };
  const ranked = prioritizeSavedBillTarget(rankReviewTargets(transaction, [...review.options, fallback]), "bill");
  const choice = prioritizePendingPlanTarget(ranked, transaction.id, review.rankingMatches);
  assert.equal(choice[0].id, goal.id);
  assert.equal(choice[0].occurrenceDate, goal.target_date, "target date may be months after both the hold and its replacement");
  assert.equal(choice[1].id, "bill", "an alternate match remains available");
  assert.equal(goal.current_amount, 25, "the review step does not post anything");
});

test("a conflicting reservation blocks a posted overage while a single purchase can still split the excess", () => {
  const { goal, transaction, linked, other, active } = pendingBucketSample();
  transaction.amount = -85.36;
  const conflict = reviewBucketTargets(transaction, [goal], [linked, active], [other], [transaction]);
  assert.equal(conflict.options.length, 0);
  assert.equal(conflict.assignment?.target_id, goal.id);
  assert.equal(conflict.amounts.get(goal.id)?.available, 85.35);
  transaction.amount = -200;
  const split = reviewBucketTargets(transaction, [goal], [linked], [], [transaction]);
  assert.equal(split.options[0].plannedAmount, 175);
  assert.equal(split.amounts.get(goal.id)?.held, 0);
  assert.equal(split.allHolds.get(goal.id), 200);
});

test("review never promotes a mismatched provider transaction, stale link, resolved debit, or missing bucket", () => {
  const { goal, transaction, linked } = pendingBucketSample();
  for (const row of [
    { ...transaction, id: "other" },
    { ...transaction, plaid_transaction_id: "other" },
    { ...transaction, amount: 10 },
    { ...transaction, review_status: "categorized" as const },
    { ...transaction, removed_at: transaction.date },
  ]) {
    const review = reviewBucketTargets(row, [goal], [linked], [], [row]);
    assert.equal(review.assignment, undefined);
    assert.deepEqual(review.rankingMatches, []);
  }
  const legacy = reviewBucketTargets(transaction, [goal], [{ ...linked, posted_transaction_id: undefined }], [], [transaction]);
  assert.equal(legacy.rankingMatches[0].posted_transaction_id, transaction.id);
  for (const unavailable of [{ ...goal, archived_at: transaction.date }, { ...goal, closed_at: transaction.date }, { ...goal, goal_type: "savings" as const }]) {
    const review = reviewBucketTargets(transaction, [unavailable], [linked], [], [transaction]);
    assert.equal(review.options.length, 0);
    assert.equal(review.assignment?.id, linked.id);
  }
});

test("next month lists real paydays past the nearby window with their new-year amounts", () => {
  const incomes = [{
    id: "pay", name: "Paycheck", amount: 1200, frequency: "monthly" as const,
    start_date: "2026-07-22", next_payment_date: "2027-01-22",
    amount_history: [{ effective_from: "2027-01", amount: 1500 }],
  }];
  const nearby = incomeReviewTargets(incomes, "2026-12-22", new Map());
  assert.deepEqual(nearby.map(t => [t.occurrenceDate, t.plannedAmount]), [["2026-12-22", 1200]]);
  const next = incomeReviewTargets(incomes, "2026-12-22", new Map(), "next", 1500);
  assert.deepEqual(next.map(t => [t.occurrenceDate, t.plannedAmount]), [["2027-01-22", 1500]]);
  assert.equal(incomeReviewTargets(incomes, "2026-11-31", new Map(), "next").length, 0);
  assert.equal(incomeReviewTargets([{ ...incomes[0], start_date: "2027-01-23" }], "2026-12-22", new Map(), "next").length, 0);
});

test("only explicit exact early review can select a skipped payday and the saved date stays pinned", () => {
  const incomes = [{
    id: "pay", name: "Paycheck", amount: 1500, frequency: "weekly" as const,
    start_date: "2026-07-03", next_payment_date: "2027-01-04", excluded_dates: ["2027-01-04", "2027-01-05"],
  }];
  const offered = (amount: number) => incomeReviewTargets(incomes, "2026-12-22", new Map(), "next", amount);
  assert.deepEqual(offered(1500).map(t => t.occurrenceDate), ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  assert.equal(offered(1500)[0].skippedPayday, true);
  assert.equal(offered(1499.99).some(t => t.skippedPayday), false);
  assert.equal(incomeReviewTargets(incomes, "2026-12-22", new Map(), "nearby", 1500).some(t => t.skippedPayday), false);
  const matches = matchedIncomeOccurrenceAllocations([{
    id: "deposit", amount: 1500, note: "Deposit", date: "2026-12-22", category: "Income", review_status: "matched",
    review_allocations: [{ type: "income", amount: 1500, plannedAmount: 1500, settlement: "exact",
      targetId: "pay", occurrenceDate: "2027-01-04", earlyIncome: true }],
  }], incomes);
  assert.equal(matches.get("pay:2027-01-04")?.amount, 1500);
  assert.equal(matches.has("pay:2026-12-21"), false);
  assert.equal(incomeReviewTargets(incomes, "2026-12-22", matches, "next", 1500).length, 3);
});

test("fully settled short deposits stay closed, partial receipts offer just the open portion", () => {
  const incomes = [{ id: "pay", name: "Pay", amount: 1500, frequency: "biweekly" as const, next_payment_date: "2027-01-08" }];
  const matches = matchedIncomeOccurrenceAllocations([{
    id: "receipt", amount: 1100, note: "Deposit", date: "2026-12-22", category: "Income", review_status: "matched",
    review_allocations: [
      { type: "income", targetId: "pay", occurrenceDate: "2027-01-08", amount: 600, plannedAmount: 1500, settlement: "full" },
      { type: "income", targetId: "pay", occurrenceDate: "2027-01-22", amount: 500, plannedAmount: 1500, settlement: "partial" },
    ],
  }], incomes);
  const open = incomeReviewTargets(incomes, "2026-12-22", matches, "next", 1000);
  assert.deepEqual(open.map(t => [t.occurrenceDate, t.plannedAmount, t.partiallyReceived]), [["2027-01-22", 1000, true]]);
});

test("early replacement requires a matching untouched manual inflow in the posting month", () => {
  const entry: Transaction = {
    id: "entry", date: "2026-12-28", note: "Pay", category: "Income", review_status: "legacy_reviewed",
    amount: 1500, household_id: "a", budget_id: "b", forecast_account_ref: "bank:one",
  };
  const bank: Transaction = { ...entry, id: "bank", date: "2026-12-22", source: "plaid", review_status: "needs_review" };
  const target = { id: "pay", name: "Pay", category: "Income", plannedAmount: 1500, type: "income" as const, occurrenceDate: "2027-01-04" };
  const changes: Partial<Transaction>[] = [
    { source: "plaid" }, { date: "2026-12-21" }, { date: "2027-01-01" }, { transfer_group_id: "x" },
    { budget_id: "c" }, { household_id: "other" }, { amount: 1499 }, { note: "Other" }, { import_hash: "abc" },
    { review_status: "matched" }, { category: "Transfer" }, { reviewed_at: "yesterday" }, { pending: true },
    { removed_at: "bad" }, { deleted_at: "bad" }, { forecast_account_ref: null }, { linked_income_id: "pay" },
  ];
  const rows = [bank, entry, ...changes.map((change, index) => ({ ...entry, id: String(index), ...change }))];
  assert.deepEqual(earlyIncomeReplacements(rows, bank, target), [entry]);
  assert.deepEqual(earlyIncomeReplacements(rows, bank, { ...target, partiallyReceived: true }), []);
  assert.deepEqual(earlyIncomeReplacements(rows, bank, { ...target, occurrenceDate: "2026-12-28" }), []);
});
