import test from "node:test";
import assert from "node:assert/strict";
import {
  createPlan,
  today,
  shift,
  planDays,
  summary,
  upcoming,
  move,
  post,
  add,
} from "../artifacts/mobile/public/preview/model.mjs";

test("the sample session starts over with the same checking, spendable amount and savings", () => {
  const plan = createPlan();
  assert.deepEqual(summary(plan), {
    checking: 4826.5,
    savings: 8650,
    safe: 3280.91,
    billsLeft: 1117.08,
    debtDue: 810,
    nextPayday: "2026-06-19",
    nextPay: 2560,
  });
  assert.equal(
    plan.buckets.reduce((sum, item) => sum + item.amount, 0),
    plan.savings,
  );
  plan.buckets[0].amount = 0;
  plan.events[0].amount = -1;
  assert.equal(createPlan().buckets[0].amount, 5000);
  assert.equal(upcoming(createPlan())[0].amount, -142.6);
});

test("calendar dates are independent of daylight saving time and month boundaries", () => {
  assert.equal(shift("2026-03-08", 1), "2026-03-09");
  assert.equal(shift("2026-11-02", -1), "2026-11-01");
  assert.equal(shift("2028-03-01", -1), "2028-02-29");
  assert.equal(shift("2026-12-31", 1), "2027-01-01");
});

test("history and any future subrange agree with the full forecast to the cent", () => {
  const plan = createPlan();
  const days = planDays(plan, "2026-06-01", 122);
  assert.equal(days[0].balance, 3244.16);
  assert.equal(days[13].balance, 4937.72);
  assert.equal(days[14].balance, plan.checking);
  assert.equal(days[18].balance, 6840.91);
  assert.equal(days[31].balance, 3534.43);
  assert.equal(days[32].balance, 6094.43);
  assert.equal(days.at(-1).date, "2026-09-30");
  assert.deepEqual(planDays(plan, "2026-07-01", 31), days.slice(30, 61));
  assert.deepEqual(planDays(plan, "2026-06-09", 3), days.slice(8, 11));
  assert.deepEqual(
    planDays(plan, today, 1)[0].events.map((e) => e.status),
    ["posted", "pending"],
  );
  for (const day of planDays(plan, today, 50, "savings", { monthly: 225 })) {
    assert.equal(day.balance, 8650);
    assert.deepEqual(day.events, []);
  }
});

test("one moved bill changes dates and totals, leaving its later months intact", () => {
  const plan = createPlan();
  const [first] = upcoming(plan);
  assert.equal(move(plan, first.id, "2026-06-31"), false);
  assert.equal(move(plan, first.id, "2026-06-14"), false);
  assert.equal(move(plan, first.id, "2026-07-04"), true);
  assert.deepEqual(
    upcoming(plan)
      .filter((e) => e.series === "power")
      .map((e) => e.date),
    ["2026-07-04", "2026-07-16", "2026-08-16", "2026-09-16"],
  );
  assert.equal(summary(plan).safe, 3423.51);
  assert.equal(summary(plan).billsLeft, 974.48);
  assert.equal(summary(plan).debtDue, 810);
  assert.equal(planDays(plan, "2026-06-16", 1)[0].balance, plan.checking);
  assert.equal(planDays(plan, "2026-07-04", 1)[0].balance, 6094.43);
});

test("paying early updates checking once and leaves the later closing balance unchanged", () => {
  const plan = createPlan();
  const id = upcoming(plan)[0].id;
  assert.equal(post(plan, id), true);
  assert.equal(post(plan, id), false);
  assert.equal(move(plan, id, today), false);
  assert.equal(plan.activity[0].date, today);
  assert.equal(plan.activity[0].status, "posted");
  assert.equal(plan.checking, 4683.9);
  assert.equal(summary(plan).safe, 3280.91);
  assert.equal(planDays(plan, "2026-06-19", 1)[0].balance, 6840.91);
  const pending = plan.activity.find((item) => item.status === "pending");
  assert.equal(post(plan, pending.id), true);
  assert.equal(post(plan, pending.id), false);
  assert.equal(plan.checking, 4683.9);
});

test("a scenario replays only future series and starts monthly adjustments on the 15th", () => {
  const plan = createPlan();
  const original = structuredClone(plan);
  const scenario = { omit: ["paycheck", "netflix"], monthly: 800 };
  const days = planDays(plan, "2026-06-01", 61, "checking", scenario);
  assert.equal(days[13].balance, 4937.72);
  assert.equal(days[14].balance, 5626.5);
  assert.equal(days[18].balance, 5098.9);
  assert.equal(days[18].events.length, 0);
  assert.equal(days[44].balance, days[43].balance + 800);
  assert.deepEqual(
    planDays(plan, "2026-07-01", 31, "checking", scenario),
    days.slice(30),
  );
  assert.equal(
    days[4].events.find((row) => row.icon === "paycheck").amount,
    2560,
  );
  days[4].events[0].name = "Edited copy";
  assert.deepEqual(plan, original);
});

test("new deposits, pending activity and scheduled expenses count once, even on the same day", () => {
  const plan = createPlan();
  const payment = add(plan, {
    name: "Sample",
    date: today,
    amount: -0.01,
    kind: "bill",
  });
  const pending = add(plan, {
    name: "Purchase",
    date: today,
    amount: -0.02,
    status: "pending",
  });
  const pay = add(plan, {
    name: "Bonus",
    date: "2026-06-17",
    amount: 0.03,
    kind: "income",
  });
  assert.equal(new Set([payment.id, pending.id, pay.id]).size, 3);
  assert.equal(summary(plan).nextPayday, "2026-06-17");
  assert.equal(plan.checking, 4826.48);
  assert.equal(planDays(plan, today, 1)[0].balance, 4826.47);
  assert.equal(planDays(plan, "2026-06-17", 1)[0].balance, 4665.91);
  assert.equal(post(plan, payment.id), true);
  assert.equal(post(plan, pending.id), true);
  assert.equal(plan.checking, 4826.47);
  assert.equal(planDays(plan, today, 1)[0].balance, 4826.47);
});

test("invalid entries cannot damage a plan", () => {
  const plan = createPlan();
  for (const entry of [
    { date: "2026-02-30" },
    { date: "2026-06-01" },
    { amount: NaN },
    { amount: 0 },
    { amount: -52.001 },
    { amount: 52 },
    { kind: "income" },
    { kind: "unknown" },
    { status: "pending", date: "2026-06-16" },
  ]) {
    assert.equal(
      add(plan, {
        name: "Sample",
        date: today,
        amount: -2,
        kind: "bill",
        ...entry,
      }),
      null,
    );
  }
  assert.deepEqual(plan, createPlan());
});

test("debt and bill totals are independent while both affect checking and spendable money", () => {
  const plan = createPlan();
  const car = "car-2026-06-18";
  assert.equal(move(plan, car, "2026-07-02"), true);
  assert.equal(summary(plan).billsLeft, 1117.08);
  assert.equal(summary(plan).debtDue, 425);
  assert.equal(summary(plan).safe, 3665.91);
  const change = add(plan, {
    name: "Electricity",
    amount: -23.45,
    date: today,
    kind: "debt",
  });
  assert.equal(summary(plan).debtDue, 448.45);
  assert.equal(summary(plan).billsLeft, 1117.08);
  assert.equal(summary(plan).safe, 3642.46);
  const close = planDays(plan, today, 1)[0].balance;
  assert.equal(post(plan, change.id), true);
  assert.equal(summary(plan).debtDue, 425);
  assert.equal(summary(plan).safe, 3642.46);
  assert.equal(planDays(plan, today, 1)[0].balance, close);
});
