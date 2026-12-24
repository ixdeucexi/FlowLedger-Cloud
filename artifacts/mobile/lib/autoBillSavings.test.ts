import assert from "node:assert/strict";
import test from "node:test";
import { buildForecastAccountCatalog } from "./accountForecasts";
import { canReleaseBillSaving, paymentDifferenceOffer, planAutoBillSaving, type AutoBillSaving } from "./autoBillSavings";
import { billSavingsReserves, savedForLaterPayments } from "./billSavingsReserves";
import { previewCanonicalDebtSnowball } from "./debtSnowballPreview";
import { createFinancialProjection } from "./financialProjection";
import type { Bill, ExtraPayment, FinancialProjectionSnapshot, Transaction } from "./financialProjectionTypes";

const today = "2026-12-21";
const options = { now: new Date(today + "T12:00:00Z"), timeZone: "UTC" };
const account = "00000000-0000-4000-8000-000000000001";
const banks = [{
  id: account, plaid_account_id: "payer", name: "Checking", account_type: "depository", account_subtype: "checking",
  current_balance: 5000, available_balance: 5000, is_active: true, updated_at: options.now.toISOString(),
}];
const insurance: Bill = {
  id: "insurance", name: "Insurance", category: "Insurance", amount: 300, frequency: "monthly", is_recurring: true,
  due_day: 23, is_debt: false, balance: 0, priority: 1, interest_rate: 0, created_at: "2026-10-01", funding_account_ref: "bank:" + account,
};
const debt: Bill = { ...insurance, id: "debt", name: "Concert", is_debt: true, balance: 700, amount: 35.41, due_day: 29 };
const charge: Transaction = {
  id: "posted", source: "plaid", plaid_transaction_id: "final", plaid_account_id: "payer", date: today,
  category: "Insurance", note: "Insurance", amount: -275.56, auto_matched: true, review_status: "matched",
  review_resolution: "bill", linked_bill_id: insurance.id, matched_occurrence_date: "2026-12-23",
  review_allocations: [{ type: "bill", settlement: "full", amount: 275.56, plannedAmount: 300,
    targetId: insurance.id, occurrenceDate: "2026-12-23" }],
};
const saving: AutoBillSaving = {
  transaction_id: charge.id, household_id: "home", budget_id: "plan", bill_id: insurance.id, bill_name: insurance.name,
  amount: 24.44, status: "pending", payment_id: null, payment_date: null, debt_id: null, debt_name: null,
  routed_amount: 0, created_at: options.now.toISOString(), is_actor: true,
};
function fixture(changes: Partial<FinancialProjectionSnapshot> = {}) {
  const snapshot: FinancialProjectionSnapshot = {
    settings: { zeroBasedBudgetEnabled: false, debtPayoffEnabled: true, paymentMethod: "snowball",
      starting_balance: 5000, starting_balance_date: today, safety_floor: 200, forecast_horizon_months: 2,
      onboarding_completed: true },
    bills: [insurance, debt], transactions: [charge], connectedBankAccounts: banks, transactionAccountIdentities: banks,
    pendingBankTransactions: [], pendingPlanMatches: [], overrides: [], billDateMoves: [], deletedTransactions: [],
    incomes: [], goals: [], extraPayments: [], decisions: [], accounts: [], ...changes,
  };
  return {
    ...snapshot, today, saving, forecastAccounts: buildForecastAccountCatalog({ accounts: [], bankAccounts: banks }),
    getRemainingDebtPlanForMonth: createFinancialProjection(snapshot, options).getRemainingDebtPlanForMonth,
    previewDebtSnowball: previewCanonicalDebtSnowball.bind(null, snapshot, options),
  };
}

test("full payment below plan reserves only the released dollars on the upcoming scheduled day", () => {
  const input = fixture();
  const plan = planAutoBillSaving(input);
  assert.equal(plan.p_payment_date, "2026-12-29");
  assert.equal(plan.p_amount, 24.44);
  assert.equal(plan.p_debt_id, debt.id);
  assert.equal(plan.p_allocations[0].balanceAfter, 640.15);
  assert.equal(input.extraPayments.length, 0);
  assert.equal(input.bills[0].amount, 300);
});

test("current month first, next month across year boundary, never later or on a paused date", () => {
  for (const patch of [
    { start_date: "2027-01-01" }, { due_day: 15 },
    { debt_payment_pauses: [{ id: "hold", start_date: "2026-12-01", resume_date: "2027-01-01", redirect_payment: false }] },
  ]) {
    const plan = planAutoBillSaving(fixture({ bills: [insurance, { ...debt, ...patch }] }));
    assert.equal(plan.p_payment_date, patch.due_day ? "2027-01-15" : "2027-01-29");
    assert.equal(plan.p_amount, 24.44);
  }
  const late = fixture({ bills: [insurance, { ...debt, start_date: "2027-02-01" }] });
  assert.equal(planAutoBillSaving(late).p_amount, 0);
});

test("a final $10 of principal cannot send the other $14.44 to a second creditor", () => {
  const input = fixture({ bills: [insurance, { ...debt, balance: 45.41 }, { ...debt, id: "other", name: "Other" }] });
  const plan = planAutoBillSaving(input);
  assert.equal(plan.p_amount, 10);
  assert.equal(plan.p_allocations.length, 1);
  assert.equal(plan.p_allocations[0].paidOff, true);
  assert.equal(plan.p_debt_id, debt.id);
});

test("no routing with disabled snowball, wrong account, unsafe dates, stale or duplicate instructions", () => {
  const input = fixture();
  for (const candidate of [
    { ...input, settings: { ...input.settings, debtPayoffEnabled: false } },
    { ...input, settings: { ...input.settings, paymentMethod: "avalanche" as const } },
    { ...input, forecastAccounts: [] },
    { ...input, saving: { ...saving, is_actor: false } },
    { ...input, saving: { ...saving, status: "released" as const } },
    { ...input, transactions: [{ ...charge, auto_matched: false }] },
    fixture({ bills: [insurance, { ...debt, funding_account_ref: "bank:other" }] }),
    fixture({ bills: [insurance, { ...debt, include_in_snowball: false }] }),
    fixture({ settings: { ...input.settings, safety_floor: 5001 } }),
  ]) {
    const plan = planAutoBillSaving(candidate);
    assert.equal(plan.p_amount, 0);
    assert.equal(plan.p_payment_date, null);
  }
});

test("an existing planned amount and date are preserved and Make available requires the exact unposted contribution", () => {
  const preview = fixture().previewDebtSnowball(11, 2026, 5, 0, "2026-12-27");
  const prior: ExtraPayment = { id: "existing", year: 2026, month: 11, payment_date: preview.paymentDate,
    amount: preview.selectedExtra, allocations: preview.allocations, sources: [{ type: "manual", amount: 5, pendingBalanceApply: true }] };
  const plan = planAutoBillSaving(fixture({ extraPayments: [prior] }));
  assert.equal(plan.p_existing_id, prior.id);
  assert.equal(plan.p_payment_date, prior.payment_date);
  assert.equal(plan.p_existing_amount, 5);
  assert.equal(plan.p_allocations[0].payment, 29.44);
  assert.equal(prior.allocations[0].payment, 5);
  const routed: AutoBillSaving = { ...saving, status: "routed", payment_id: prior.id, payment_date: plan.p_payment_date,
    routed_amount: plan.p_amount, debt_id: debt.id, debt_name: debt.name };
  const payment: ExtraPayment = { ...prior, amount: 29.44, allocations: plan.p_allocations, sources: [...prior.sources!, {
    type: "bill_surplus", reviewTransactionId: charge.id, autoRollover: true, billId: insurance.id,
    amount: plan.p_amount, debtId: debt.id, pendingBalanceApply: true,
  }] };
  assert.equal(canReleaseBillSaving(routed, [payment], [charge]), true);
  assert.equal(canReleaseBillSaving({ ...routed, is_actor: false }, [payment], [charge]), false);
  assert.equal(canReleaseBillSaving({ ...routed, routed_amount: 2 }, [payment], [charge]), false);
  assert.equal(planAutoBillSaving(fixture({ extraPayments: [payment] })).p_amount, 0);
  const posted: Transaction = { id: "posted-payment", category: "Debt", note: "Extra", date: today, amount: -1,
    review_status: "matched", review_resolution: "snowball", review_allocations: [{
      type: "extra_principal", targetId: debt.id, amount: 1, settlement: "partial", occurrenceDate: prior.payment_date,
    }] };
  assert.equal(canReleaseBillSaving(routed, [payment], [charge, posted]), false);
  assert.equal(canReleaseBillSaving(routed, [{ ...payment, sources: payment.sources?.map(s => ({ ...s, pendingBalanceApply: false })) }], []), false);
});

test("a moved bill releases only its savings, alongside an already planned 59-cent debt rollover", () => {
  const input = fixture({
    bills: [{ ...insurance, due_day: 19 }, { ...debt, snowball_minimum_boost: 0.59 }],
    billDateMoves: [{ id: "move", bill_id: insurance.id, from_date: "2026-12-19", to_date: "2026-12-23", created_at: today }],
  });
  const baseline = input.getRemainingDebtPlanForMonth(11, 2026)!;
  assert.equal(baseline.rolledPayment, 0.59);
  const plan = planAutoBillSaving(input);
  assert.equal(plan.p_amount, 24.44);
  assert.equal(plan.p_allocations[0].balanceAfter, 639.56);
  const after = fixture({ ...input, extraPayments: [{ id: "new", month: 11, year: 2026, amount: 24.44,
    payment_date: plan.p_payment_date!, allocations: plan.p_allocations,
    sources: [{ type: "bill_surplus", amount: 24.44, pendingBalanceApply: true }] }] });
  assert.equal(after.getRemainingDebtPlanForMonth(11, 2026)?.plannedPayment, 60.44);
});

test("manual plan metadata survives incremental funding and expired windows cannot route again", () => {
  const [target] = fixture().previewDebtSnowball(11, 2026, 5, 0, "2026-12-29").allocations;
  const prior: ExtraPayment = { id: "existing", year: 2026, month: 11, payment_date: target.paymentDate,
    amount: 5, allocations: [{ ...target, paymentDate: undefined, balanceBefore: 100, balanceAfter: 95 }],
    sources: [{ type: "manual", amount: 5, pendingBalanceApply: true }] };
  const input = fixture({ extraPayments: [prior] });
  const [updated] = planAutoBillSaving(input).p_allocations;
  assert.equal(updated.balanceBefore, 100);
  assert.equal(updated.balanceAfter, 70.56);
  assert.equal(updated.paymentDate, undefined);
  assert.equal(planAutoBillSaving({ ...input, saving: { ...saving, created_at: "2026-10-30T03:00:00Z" } }).p_amount, 0);
  assert.equal(planAutoBillSaving({ ...input, forecastAccounts: input.forecastAccounts.map(a => ({ ...a, type: "savings" })) }).p_amount, 0);
});

test("a pending or posted debt occurrence is never increased, even when it has an existing planned extra", () => {
  const date = "2026-12-29";
  const preview = fixture().previewDebtSnowball(11, 2026, 5, 0, date);
  const prior: ExtraPayment = {
    id: "existing", year: 2026, month: 11, payment_date: date, amount: 5, allocations: preview.allocations,
    sources: [{ type: "manual", amount: 5, pendingBalanceApply: true }],
  };
  for (const extraPayments of [[], [prior]]) {
    const pending = fixture({ extraPayments, pendingPlanMatches: [{
      id: "link", pending_plaid_transaction_id: "new-hold", target_type: "bill", target_id: debt.id,
      target_name: debt.name, occurrence_date: date, pending_transaction_date: today, status: "active",
      planned_amount: 35.41, pending_amount: 35.41, created_at: today, updated_at: today,
    }] });
    assert.equal(planAutoBillSaving(pending).p_payment_date, "2027-01-29");
    const posted = fixture({ extraPayments, transactions: [charge, {
      id: "paid", date: today, matched_occurrence_date: date, amount: -35.41,
      category: "Debt", note: "Concert", debt_applied_bill_id: debt.id,
    }] });
    assert.equal(planAutoBillSaving(posted).p_payment_date, "2027-01-29");
  }
});

test("the forecast safety calculation gets no duplicate credit and can limit the savings to cents", () => {
  const input = fixture();
  const result = planAutoBillSaving({
    ...input,
    previewDebtSnowball: (month, year, amount, credit, date) => {
      assert.equal(amount, 24.44);
      assert.equal(credit, 0);
      return input.previewDebtSnowball(month, year, 4.97, credit, date);
    },
  });
  assert.equal(result.p_amount, 4.97);
  assert.equal(result.p_allocations[0].payment, 4.97);
  assert.equal(result.p_payment_date, "2026-12-29");
});

test("an explicit full payment offers only the actual difference, from the refreshed forecast", () => {
  const card = { ...insurance, name: "Discover", is_debt: true, balance: 914, amount: 90 };
  const payment = { transactionId: charge.id, paidDate: today, billId: card.id, actual: 86, budgeted: 90 };
  const allocation = { ...charge.review_allocations![0], amount: 86, plannedAmount: 90 };
  const posted = { ...charge, amount: -86, debt_applied_bill_id: card.id, debt_applied_amount: 86, review_allocations: [allocation] };
  const input = fixture({ bills: [card, debt], transactions: [posted] });
  const preview = input.previewDebtSnowball;
  input.previewDebtSnowball = (...args) => {
    assert.equal(args[3], 0, "no second credit for the closed installment");
    return preview(...args);
  };
  const offer = paymentDifferenceOffer(input, payment);
  assert.equal(offer?.preview.selectedExtra, 4);
  assert.equal(offer?.target, debt.name);
  assert.equal(offer?.preview.paymentDate, "2026-12-29");
  assert.equal(offer?.sources[0].reviewTransactionId, charge.id);
  assert.equal(offer?.sources[0].amount, 4);
  assert.equal(input.extraPayments.length, 0);
  assert.equal(card.balance, 914);
  for (const patch of [
    { pending: true }, { removed_at: today }, { amount: -87 },
    { review_allocations: [{ ...allocation, settlement: "partial" as const }] },
    { review_allocations: [allocation, allocation] },
  ]) assert.equal(paymentDifferenceOffer({ ...input, transactions: [{ ...posted, ...patch }] }, payment), undefined);
  assert.equal(paymentDifferenceOffer(input, { ...payment, budgeted: 95 }), undefined);
  assert.equal(paymentDifferenceOffer(input, { ...payment, actual: 90 }), undefined);
  assert.equal(paymentDifferenceOffer({ ...input, forecastAccounts: [] }, payment), undefined);
  const existing: ExtraPayment = { id: "saved", month: 11, year: 2026, amount: 4,
    payment_date: offer!.preview.paymentDate, sources: offer!.sources, allocations: offer!.preview.allocations };
  assert.equal(paymentDifferenceOffer({ ...input, extraPayments: [existing] }, payment), undefined);
  existing.sources = existing.sources!.map(s => ({ ...s, pendingBalanceApply: true }));
  const reserves = billSavingsReserves([existing, existing]);
  assert.equal(savedForLaterPayments(reserves, "2026-12-28"), 4);
  assert.equal(savedForLaterPayments(reserves, "2026-12-29"), 0);
});

test("an optional extra requires a safe account and may use next month's scheduled payment", () => {
  const payment = { transactionId: charge.id, paidDate: today, billId: insurance.id, actual: 275.56, budgeted: 300 };
  const input = fixture({ bills: [insurance, { ...debt, start_date: "2027-01-01" }] });
  assert.equal(paymentDifferenceOffer(input, payment)?.preview.paymentDate, "2027-01-29");
  for (const candidate of [
    fixture({ settings: { ...input.settings, safety_floor: 5001 } }),
    fixture({ settings: { ...input.settings, debtPayoffEnabled: false } }),
    fixture({ bills: [insurance, { ...debt, funding_account_ref: "bank:other" }] }),
    fixture({ bills: [insurance, { ...debt, start_date: "2027-02-01" }] }),
  ]) assert.equal(paymentDifferenceOffer(candidate, payment), undefined);
});

test("leftover cash stays available without a scheduled payment that can take the whole difference", () => {
  const payment = { transactionId: charge.id, paidDate: today, billId: insurance.id, actual: 275.56, budgeted: 300 };
  const input = fixture();
  const getPlan = input.getRemainingDebtPlanForMonth;
  const noScheduledPayment = {
    ...input,
    getRemainingDebtPlanForMonth: (month: number, year: number) => {
      const plan = getPlan(month, year);
      return plan ? { ...plan, allocations: [] } : null;
    },
    previewDebtSnowball: () => assert.fail("Do not preview a made-up payment date"),
  };
  assert.equal(paymentDifferenceOffer(noScheduledPayment, payment), undefined);
  // The posted payment is already reflected in checking. Only $12.44
  // of headroom remains for a $24.44 difference, so no route is offered.
  const nearFloor = fixture({ settings: { ...input.settings, safety_floor: 4616.74 } });
  assert.equal(nearFloor.previewDebtSnowball(11, 2026, 24.44, 0, "2026-12-29").selectedExtra, 12.44);
  assert.equal(paymentDifferenceOffer(nearFloor, payment), undefined);
  const partialCapacity = fixture({ bills: [insurance, { ...debt, balance: 45.41 }] });
  assert.equal(paymentDifferenceOffer(partialCapacity, payment), undefined);
  assert.deepEqual(input.extraPayments, []);
});
