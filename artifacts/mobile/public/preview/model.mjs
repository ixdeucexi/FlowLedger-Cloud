// A fictional, in-memory plan for the design preview. Dates are calendar days.
// Store dollar amounts for the UI, but do all additions and comparisons in cents.
export const today = "2026-06-15";
const cents = (amount) => Math.round(amount * 100);
const byDate = (a, b) => a.date.localeCompare(b.date);
const net = (rows) => rows.reduce((sum, row) => sum + cents(row.amount), 0);

function validDay(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = new Date(date);
  return (
    Number.isFinite(value.getTime()) &&
    value.toISOString().slice(0, 10) === date
  );
}

export function shift(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function createPlan() {
  const events = [];
  const activity = [];
  // Use the same recurring expenses for early June history and future dates.
  const monthly = [
    ["01", "Rent", "Housing", "rent", -1850],
    ["02", "Home internet", "Utilities", "internet", -74.99],
    ["05", "Mobile plan", "Utilities", "phone", -112],
    ["08", "Gym membership", "Health", "gym", -45],
    ["10", "Water bill", "Utilities", "water", -68.4],
    ["13", "Student loan", "Debt", "loan", -260, "debt"],
    ["16", "Electricity", "Utilities", "power", -142.6],
    ["17", "Netflix", "Subscriptions", "netflix", -17.99],
    ["18", "Car payment", "Debt", "car", -385, "debt"],
    ["21", "Spotify", "Subscriptions", "spotify", -12.99],
    ["22", "Auto insurance", "Insurance", "insurance", -168.5],
    ["24", "Credit card", "Debt", "card", -425, "debt"],
    ["26", "Childcare", "Family", "family", -540],
    ["29", "Health insurance", "Insurance", "health", -235],
  ];
  function schedule(date, name, category, icon, amount, kind = "bill") {
    const row = { id: icon + "-" + date, name, category, icon, date, amount };
    if (date < today) activity.push({ ...row, status: "posted" });
    else events.push({ ...row, series: icon, kind });
  }
  for (const month of ["06", "07", "08", "09"]) {
    for (const [day, ...item] of monthly)
      schedule("2026-" + month + "-" + day, ...item);
  }
  for (let day = "2026-06-05"; day < "2026-10-01"; day = shift(day, 14)) {
    schedule(day, "Paycheck", "Income", "paycheck", 2560, "income");
  }
  for (const [day, name, category, icon, amount, status = "posted"] of [
    ["15", "Whole Foods Market", "Groceries", "groceries", -86.42],
    ["15", "Uber", "Transport", "uber", -24.8, "pending"],
    ["14", "Starbucks", "Dining", "coffee", -6.75],
    ["13", "Shell", "Fuel", "gas", -48.36],
    ["11", "Fresh Market", "Groceries", "groceries", -105.37],
    ["09", "Corner Café", "Dining", "coffee", -12.95],
    ["06", "Uber", "Transport", "uber", -17.5],
    ["04", "Whole Foods Market", "Groceries", "groceries", -115.12],
  ]) {
    activity.push({
      id: icon + "-" + day,
      name,
      category,
      icon,
      date: "2026-06-" + day,
      amount,
      status,
    });
  }
  return {
    floor: 1000,
    checking: 4826.5,
    savings: 8650,
    events: events.sort(byDate),
    activity: activity.sort((a, b) => byDate(b, a)),
    buckets: [
      {
        id: "emergency",
        name: "Emergency fund",
        icon: "emergency",
        amount: 5000,
        goal: 7500,
      },
      {
        id: "vacation",
        name: "Vacation",
        icon: "vacation",
        amount: 2150,
        goal: 3000,
      },
      { id: "car", name: "New car", icon: "car", amount: 1500, goal: 5000 },
    ],
  };
}

export function upcoming(plan) {
  return plan.events.filter((row) => row.date >= today).sort(byDate);
}

// Spending room considers both kinds, but each list and total has one owner.
export function paymentTotals(rows) {
  return {
    billsLeft: -net(rows.filter((row) => row.kind === "bill")) / 100 || 0,
    debtDue: -net(rows.filter((row) => row.kind === "debt")) / 100 || 0,
  };
}

export function summary(plan) {
  const { checking, savings, floor } = plan;
  const rows = upcoming(plan);
  const pay = rows.find((row) => row.kind === "income");
  const outflows = rows.filter((row) => row.amount < 0);
  const beforePay = outflows.filter((row) => !pay || row.date < pay.date);
  const thisMonth = outflows.filter(
    (row) => row.date.slice(0, 7) === today.slice(0, 7),
  );
  return {
    checking,
    savings,
    safe: Math.max(0, cents(checking) - cents(floor) + net(beforePay)) / 100,
    ...paymentTotals(thisMonth),
    nextPayday: pay?.date ?? "",
    nextPay: pay?.amount ?? 0,
  };
}

export function planDays(
  plan,
  start,
  count,
  account = "checking",
  scenario = {},
) {
  if (!validDay(start) || !Number.isInteger(count) || count <= 0) return [];
  const end = shift(start, count - 1);
  const savings = account === "savings";
  const omitted = new Set(scenario.omit);
  let balance = cents(savings ? plan.savings : plan.checking);
  const calendar = new Map();
  function include(row) {
    if (row.date < start || row.date > end) return;
    if (!calendar.has(row.date)) calendar.set(row.date, []);
    calendar.get(row.date).push({ ...row });
  }
  if (!savings) {
    // The anchor already includes posted and pending activity through today.
    // Undo only the visible history, then replay it once in date order.
    for (const row of plan.activity) {
      if (row.date >= start) balance -= cents(row.amount);
      include(row);
    }
    const future = upcoming(plan).filter((row) => !omitted.has(row.series));
    const extra = cents(scenario.monthly);
    if (Number.isSafeInteger(extra) && extra !== 0) {
      const cursor = new Date(today);
      const until = new Date(end);
      while (cursor <= until) {
        const date = cursor.toISOString().slice(0, 10);
        future.push({
          id: "extra-" + date,
          series: "extra",
          date,
          name: "Monthly adjustment",
          icon: "paycheck",
          category: "Simulator",
          amount: extra / 100,
          kind: extra > 0 ? "income" : "bill",
        });
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
    }
    for (const row of future) {
      if (row.date < start) balance += cents(row.amount);
      else include(row);
    }
  }
  return Array.from({ length: count }, (_, offset) => {
    const date = shift(start, offset);
    const events = calendar.get(date) ?? [];
    balance += net(events);
    return { date, balance: balance / 100, events };
  });
}

// Move one payment without touching its series, history or other occurrences.
export function move(plan, id, date) {
  const row = plan.events.find((item) => item.id === id);
  if (!row || !validDay(date) || date < today) return false;
  row.date = date;
  plan.events.sort(byDate);
  return true;
}

export function post(plan, id) {
  const index = plan.events.findIndex((row) => row.id === id);
  if (index < 0) {
    const pending = plan.activity.find(
      (row) => row.id === id && row.status === "pending",
    );
    if (!pending) return false;
    pending.status = "posted";
    return true; // Pending activity was already included in checking.
  }
  const [{ kind, series, ...row }] = plan.events.splice(index, 1);
  plan.checking = (cents(plan.checking) + cents(row.amount)) / 100;
  plan.activity.unshift({ ...row, date: today, status: "posted" });
  return true;
}

export function add(plan, entry) {
  const { date = today, name, category, icon, amount, kind, status } = entry;
  const value = cents(amount);
  if (
    !validDay(date) ||
    !name?.trim() ||
    !Number.isFinite(amount) ||
    !Number.isSafeInteger(value) ||
    !value ||
    Math.abs(value - amount * 100) > 1e-6
  )
    return null;
  const id = "added-" + (plan.events.length + plan.activity.length);
  const row = {
    id,
    date,
    name: name.trim(),
    category,
    icon,
    amount: value / 100,
  };
  if (status) {
    if (!["posted", "pending"].includes(status) || date > today) return null;
    row.status = status;
    plan.checking = (cents(plan.checking) + value) / 100;
    plan.activity.unshift(row);
    plan.activity.sort((a, b) => byDate(b, a));
  } else {
    if (
      !["bill", "debt", "income"].includes(kind) ||
      date < today ||
      (kind === "income") !== value > 0
    )
      return null;
    row.kind = kind;
    row.series = entry.series || id;
    plan.events.push(row);
    plan.events.sort(byDate);
  }
  return row;
}
