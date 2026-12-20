import {
  createPlan,
  today,
  shift,
  planDays,
  summary,
  paymentTotals,
  upcoming,
  post,
  add,
  move,
} from "./model.mjs";

// All values belong to this tab's fictional household. Reloading restores the example.
let plan = createPlan();
const shell = document.querySelector("#shell");
const sheet = document.querySelector("#sheet");
let page = "dashboard",
  account = "checking",
  period = 30,
  month = 6;
let hidden = false,
  bucketsOpen = false,
  activityFilter = "all",
  paymentMonth = today.slice(0, 7);
let query = "",
  read = false,
  toastTimer;
let scenario = { omit: [], monthly: 0 };
const icon = (id, size = 20) =>
  `<svg width="${size}" height="${size}" class="icon" aria-hidden="true"><use href="/preview/icons.svg#${id}"/></svg>`;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const amount = (val, signed = false, whole = false) =>
  hidden
    ? "••••"
    : (val < 0 ? "−" : signed && val > 0 ? "+" : "") +
      "$" +
      Math.abs(val).toLocaleString("en-US", {
        minimumFractionDigits: whole ? 0 : 2,
        maximumFractionDigits: whole ? 0 : 2,
      });
const dateText = (iso, opts = { month: "short", day: "numeric" }) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    ...opts,
    timeZone: "UTC",
  });
const longDate = (iso) =>
  dateText(iso, { weekday: "long", month: "long", day: "numeric" });
const dateLabel = (iso) =>
  iso === today
    ? "Today"
    : iso === shift(today, 1)
      ? "Tomorrow"
      : iso === shift(today, -1)
        ? "Yesterday"
        : dateText(iso);
const money = (num) =>
  `<span class="money${num > 0 ? " positive" : ""}">${amount(num, true)}</span>`;
const mark =
  '<span class="brand"><img src="/startup-logo.png" width="36" height="36" alt="">FlowLedger</span>';
const flo = '<span class="flo" aria-hidden="true"></span>';
const button = (action, label, html, cls = "icon-button") =>
  `<button type="button" class="${cls}" data-do="${esc(action)}" aria-label="${esc(label)}" title="${esc(label)}">${html}</button>`;
const link = (action, text) =>
  button(action, text, text + icon("arrow-right", 15), "link");
const line = (label, value) =>
  `<div class="line"><span>${label}</span><b>${value}</b></div>`;
const primary = (action, label, ic = "") =>
  button(action, label, (ic ? icon(ic, 18) : "") + label, "btn primary");
const choice = (key, options, sel, label) =>
  `<div class="select"><select aria-label="${label}" data-field="${key}">${options.map(([value, text]) => `<option value="${esc(value)}" ${String(value) === String(sel) ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>${icon("chevron-down", 16)}</div>`;
const segments = (key, items, current) =>
  `<div class="segments">${items.map(([v, name]) => `<button data-do="${key}:${v}" aria-pressed="${v === current}">${name}</button>`).join("")}</div>`;
const cardHead = (text, action = "") =>
  `<div class="head"><h2>${text}</h2>${action}</div>`;
const empty = (text) => `<p class="empty">${text}</p>`;
const mainPages = [
  ["dashboard", "layout-dashboard", "Dashboard"],
  ["bills", "receipt-text", "Bills"],
  ["debt", "credit-card", "Debt"],
  ["activity", "arrow-left-right", "Activity"],
  ["forecast", "calendar-days", "Forecast"],
];
const tools = [
  ["savings", "piggy-bank", "Savings"],
  ["simulator", "sliders-horizontal", "Simulator"],
  ["flo", "", "Ask Flo"],
];
const avatar = '<span class="avatar">AM</span>';
function navItem([id, ic, text]) {
  return `<button data-do="nav:${id}" aria-label="${text}" ${id === page ? 'aria-current="page"' : ""}>${ic ? icon(ic, 21) : flo}<span>${text}</span></button>`;
}
function sidebar() {
  return `<aside>
    ${button("nav:dashboard", "FlowLedger home", mark, "brand-link")}
    <nav aria-label="Main">${mainPages.map(navItem).join("")}</nav>
    <hr><p class="overline">Planning</p>
    <nav aria-label="Planning">${tools.map(navItem).join("")}</nav>
    <div class="push"></div>
    ${button("settings", "Settings", icon("settings") + "Settings", "side-option")}
    <hr>
    ${button("profile", "Sample household", avatar + "<span>Alex Morgan<small>Sample household</small></span>" + icon("chevron-down", 16), "profile")}
  </aside>`;
}
function topBar() {
  const bell = button(
    "alerts",
    "Notifications",
    icon("bell", 21) + (read ? "" : "<i></i>"),
    "bell icon-button",
  );
  const sample = button(
    "profile",
    "About this sample plan",
    "<span></span>Sample plan",
    "sample",
  );
  const title =
    page === "dashboard"
      ? "Good morning, Alex"
      : ([...mainPages, ...tools].find((x) => x[0] === page)?.[2] ??
        "Upcoming");
  const sub = {
    bills: "Your scheduled bills",
    debt: "Your scheduled debt payments",
    activity: "Money in and out of checking",
    savings: "Your goals and available savings",
    forecast: "Projected daily closing balances",
    simulator: "Try a change to your sample plan",
    upcoming: "Planned payments and deposits",
  };
  return `<div class="mobile-brand">${button("nav:dashboard", "FlowLedger home", mark, "brand-link")}<span class="push"></span><button class="debt-link" data-do="nav:debt" ${page === "debt" ? 'aria-current="page"' : ""}>Debt</button>${button("flo", "Ask Flo", flo, "mobile-flo")}${bell}${button("profile", "Open profile and tools", avatar, "avatar-link")}</div>
    <header><div><h1 tabindex="-1">${title}</h1><p>${sub[page] || longDate(today) + ", 2026"}</p></div>
      <div class="actions">${sample}<div class="desktop-actions">${bell}${primary("add", "Add new", "plus")}</div></div>
    </header>`;
}
function bottomBar() {
  return `<nav aria-label="Mobile" class="bottom">${mainPages.slice(0, 2).map(navItem).join("")}
    ${button("add", "Add new", icon("plus", 29), "add-button")}
    ${mainPages.slice(3).map(navItem).join("")}</nav>`;
}
function balanceCard() {
  const s = summary(plan),
    checking = account === "checking";
  const assigned = plan.buckets.reduce((total, b) => total + b.amount, 0);
  const stats = checking
    ? [
        ["Safe to spend", amount(s.safe), "safe"],
        ["Bills left", amount(s.billsLeft), "nav:bills"],
        ["Debt due", amount(s.debtDue), "nav:debt"],
        [
          "Next payday",
          s.nextPayday ? dateText(s.nextPayday) : "None",
          "payday",
        ],
      ]
    : [
        ["In buckets", amount(assigned), "buckets"],
        ["Unassigned", amount(s.savings - assigned), "buckets"],
        ["Goals", String(plan.buckets.length), "buckets"],
      ];
  const main = amount(checking ? s.checking : s.savings).split(".");
  return `<section class="balance">
    <svg class="balance-art" viewBox="0 0 500 240" preserveAspectRatio="none" aria-hidden="true" fill="#9af7d9">
      <path d="M200 240C373 214 350 53 500 24V0H481C335 40 367 182 200 240" fill-opacity="0.055"/>
      <path d="M300 240C395 213 390 85 500 58V109C415 119 414 223 300 240" fill-opacity="0.07"/>
      <path d="M380 240C457 224 445 157 500 145V194C460 199 471 229 380 240" fill-opacity="0.09"/>
    </svg>
    <div class="balance-top">
      ${button("accounts", "Switch between checking and savings", (checking ? "Checking" : "Savings") + " balance" + icon("chevron-down", 18), "acct-switch")}
      ${button("privacy", hidden ? "Show balances" : "Hide balances", icon(hidden ? "eye-off" : "eye", 20), "privacy")}
    </div>
    <div class="hero-amount">${main[0]}${main[1] ? `<span>.${main[1]}</span>` : ""}</div>
    <div class="stats${checking ? " checking-stats" : ""}">${stats.map(([name, val, action], i) => button(action, name + " " + val, `<span>${name}${i === 0 && checking ? icon("info", 14) : ""}</span><strong>${val}</strong>`, "stat")).join("")}</div>
  </section>`;
}
const rowIcons = {
  groceries: ["shopping-cart", "sage"],
  power: ["zap", "gold"],
  car: ["car-front", "blue"],
  paycheck: ["briefcase-business", "green"],
  rent: ["house", "blue"],
  internet: ["wifi", "violet"],
  loan: ["landmark", "blue"],
  family: ["heart-handshake", "green"],
  health: ["heart-pulse", "violet"],
  phone: ["smartphone", "blue"],
  insurance: ["shield", "violet"],
  water: ["droplet", "blue"],
  gym: ["dumbbell", "violet"],
  card: ["credit-card", "gold"],
  gas: ["fuel", "gold"],
  transfer: ["arrow-left-right", "green"],
  emergency: ["umbrella", "green"],
  vacation: ["plane", "blue"],
  coffee: ["coffee", "sage"],
  income: ["banknote", "green"],
  debt: ["credit-card", "blue"],
  bill: ["receipt-text", "gold"],
};
function badge(token) {
  if (token === "netflix")
    return '<span class="badge netflix"><svg viewBox="0 0 20 28" width="17" height="23" aria-hidden="true"><path d="M2 27V1h5v25ZM13 26V1h5v26Z" fill="#bc0016"/><path d="M2 1h5l11 26-5-1Z" fill="#f51c2a"/></svg></span>';
  if (token === "spotify")
    return '<span class="badge spotify"><svg viewBox="0 0 24 24" width="27" height="27" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1cd760"/><path d="M5 9Q12 6 19 10M6 12.5Q12 10 18 13.5M7 16Q12 14 17 16.7" stroke="#14262a" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg></span>';
  if (token === "uber") return '<span class="badge uber">Uber</span>';
  const [id, tint] = rowIcons[token] || ["shopping-bag", "blue"];
  return `<span class="badge ${tint}">${icon(id, 21)}</span>`;
}
function row(e, mode = "event") {
  const activity = mode === "activity";
  const detail = activity
    ? esc(e.category) + " · " + dateLabel(e.date)
    : e.date === shift(today, 1)
      ? "Tomorrow · " + dateText(e.date)
      : dateText(e.date, { weekday: "short", month: "short", day: "numeric" });
  return `<button class="entry" data-do="${activity ? "detail" : "event"}:${esc(e.id)}">${badge(e.icon)}
    <span class="desc"><strong>${esc(e.name)}</strong><small>${detail}</small></span>
    <span class="entry-end">${money(e.amount)}${e.status === "pending" ? '<small class="pending">Pending</small>' : ""}</span>
  </button>`;
}
function rows(data, mode) {
  return data.length
    ? data.map((item) => row(item, mode)).join("")
    : empty("No items to show.");
}
function goalRows() {
  return plan.buckets
    .map((b) =>
      button(
        "bucket:" + b.id,
        b.name,
        `${badge(b.icon)}<span class="goal-main"><strong>${esc(b.name)}</strong><small>${amount(b.amount, false, Number.isInteger(b.amount))} of ${amount(b.goal, false, Number.isInteger(b.goal))}</small>
    <span class="bar"><i style="width:${Math.min(100, (100 * b.amount) / b.goal)}%"></i></span></span>${icon("chevron-right", 17)}`,
        "goal",
      ),
    )
    .join("");
}
function bucketSection() {
  return `<section class="panel buckets"><button class="head" data-do="toggle" aria-expanded="${bucketsOpen}"><h2>Goals &amp; buckets (${plan.buckets.length})</h2>${icon(bucketsOpen ? "chevron-up" : "chevron-down")}</button>
    ${bucketsOpen ? goalRows() + link("newbucket", "Add a bucket") : ""}</section>`;
}

function dashboard() {
  if (account === "savings")
    return `${balanceCard()}${bucketSection()}<div class="panel">${cardHead("Savings account")}${line("Rainy day savings", amount(plan.savings))}${link("transfer", "Move money")}</div>${floCard()}`;
  return `${balanceCard()}
    <div class="grid">
      <section class="panel chart-panel">${chartPanel()}</section>
      <section class="panel upcoming">${cardHead("Upcoming", link("nav:upcoming", "View all"))}${rows(upcoming(plan).slice(0, 5))}</section>
      <section class="panel recent">${cardHead("Recent activity", link("nav:activity", "View all"))}${rows(plan.activity.slice(0, 4), "activity")}</section>
      <div class="goals"><section class="panel">${cardHead("Savings goals", link("nav:savings", "View all"))}${goalRows()}</section>${floCard()}</div>
    </div>`;
}
function floCard() {
  return button(
    "flo",
    "Ask Flo",
    flo +
      "<span><strong>Ask Flo</strong><small>Get help understanding your plan</small></span>" +
      icon("arrow-right", 18),
    "flo-card",
  );
}

const low = (days) => days.reduce((a, b) => (a.balance <= b.balance ? a : b));

function chartPanel() {
  const days = planDays(plan, today, period);
  const trough = low(days);
  return `${cardHead(
    "Balance forecast",
    choice(
      "period",
      [
        [7, "7 days"],
        [14, "14 days"],
        [30, "30 days"],
        [60, "60 days"],
      ],
      period,
      "Forecast range",
    ),
  )}
    <div class="plot" id="plot"></div>
    <div class="chart-footer">${button("day:" + trough.date, "View lowest projected day", icon("arrow-down", 15) + `<span>Low point <b>${amount(trough.balance)}</b> on ${dateText(trough.date)}</span>`, "low")}
    ${link("nav:forecast", "Forecast")}</div>`;
}
// Draw each point from the actual scheduled daily close. Cubic segments stay inside adjacent values.
function drawChart() {
  const plot = document.querySelector("#plot");
  if (!plot) return;
  const days = planDays(plan, today, period);
  const W = plot.clientWidth,
    H = plot.clientHeight,
    compact = W < 440;
  if (W <= 0) return;
  const vals = days.map((d) => d.balance);
  const min = Math.min(...vals),
    max = Math.max(...vals);
  const divisions = 4,
    step =
      [
        250, 500, 1000, 1500, 2000, 2500, 5000, 10000, 25000, 50000, 100000,
        500000, 1000000,
      ].find((s) => Math.ceil(max / s) - Math.floor(min / s) <= divisions) ||
      Math.ceil((max - min) / 3);
  const base = Math.floor(min / step) * step;
  const labelWidth = hidden
    ? 36
    : Math.max(
        35,
        (String(
          Math.floor(
            Math.max(Math.abs(base), Math.abs(base + step * 4)) / 1000,
          ),
        ).length +
          4) *
          7.8,
      );
  const left = labelWidth,
    right = W - 8,
    top = 24,
    bottom = H - 28;
  const x = (i) => left + ((right - left) * i) / (period - 1);
  const y = (v) => bottom - ((bottom - top) * (v - base)) / (divisions * step);
  const curve = vals.slice(1).reduce(
    (path, v, j) => {
      const mid = (x(j + 1) + x(j)) / 2;
      return (
        path + ` C${mid} ${y(vals[j])}, ${mid} ${y(v)}, ${x(j + 1)} ${y(v)}`
      );
    },
    `M${left} ${y(vals[0])}`,
  );
  const axis = (val) =>
    hidden ? "•••" : Math.abs(val) >= 1000 ? "$" + val / 1000 + "k" : "$" + val;
  const ticks = compact ? 3 : 5;
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" aria-hidden="true">
    <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#22b39a" stop-opacity=".24"/><stop offset="1" stop-color="#22b39a" stop-opacity=".015"/></linearGradient></defs>
    ${Array.from({ length: 5 }, (_, i) => {
      const val = base + i * step;
      return `<text x="0" y="${y(val) + 4}">${axis(val)}</text><path stroke="#dfe8e7" stroke-dasharray="4 4" d="M${left} ${y(val)} H${right}"/>`;
    }).join("")}
    <path fill="url(#fill)" d="${curve} V${bottom} H${left}Z"/>
    <path fill="none" stroke="#078776" stroke-width="2.8" stroke-linecap="round" d="${curve}"/>
    ${Array.from({ length: ticks + 1 }, (_, k) => {
      const i = Math.round((k * (period - 1)) / ticks);
      return `<text y="${H - 4}" text-anchor="${k === 0 ? "start" : k === ticks ? "end" : "middle"}" x="${x(i)}">${i === 0 ? "Today" : dateText(days[i].date)}</text>`;
    }).join("")}
    <g id="point"></g></svg>
    <button id="chart-tip" class="chart-tip"></button>
    <input id="cursor" type="range" min="0" max="${period - 1}" step="1" aria-label="Explore projected daily balances">`;
  const tip = plot.querySelector("#chart-tip"),
    cursor = plot.querySelector("#cursor");
  cursor.style.left = left - 8 + "px";
  cursor.style.width = right - left + 16 + "px";
  function update(i) {
    const { date, balance } = days[i],
      actual = x(i),
      by = y(balance);
    cursor.value = i;
    cursor.setAttribute(
      "aria-valuetext",
      dateText(date) + ", " + amount(balance),
    );
    tip.dataset.do = "day:" + date;
    tip.innerHTML = `<span>${dateText(date)}</span> ${amount(balance)}`;
    tip.style.left =
      Math.max(0, Math.min(W - tip.offsetWidth, actual - tip.offsetWidth / 2)) +
      "px";
    tip.style.top = by - 45 + "px";
    plot.querySelector("#point").innerHTML =
      `<path stroke="#168775" stroke-dasharray="4 4" d="M${actual} ${by} V${bottom}"/><circle cx="${actual}" cy="${by}" r="7.5" fill="#c6eee5"/><circle cx="${actual}" cy="${by}" r="5" fill="#078776" stroke="white" stroke-width="2"/>`;
  }
  cursor.oninput = () => update(Number(cursor.value));
  cursor.onpointermove = (e) => {
    if (e.pointerType === "mouse")
      update(
        Math.max(
          0,
          Math.min(
            period - 1,
            Math.round(
              ((e.clientX - plot.getBoundingClientRect().left - left) /
                (right - left)) *
                (period - 1),
            ),
          ),
        ),
      );
  };
  cursor.onkeydown = (e) => {
    if (e.key === "Enter") tip.click();
  };
  const paycheck = days.findIndex((d) =>
    d.events.some((e) => e.kind === "income"),
  );
  update(paycheck >= 0 ? paycheck : Math.floor((period - 1) * 0.52));
}
const observer = new ResizeObserver(() => drawChart());
const startOfMonth = () => `2026-${String(month).padStart(2, "0")}-01`;
function forecast() {
  const first = startOfMonth();
  const all = planDays(
    plan,
    first,
    new Date(Date.UTC(2026, month, 0)).getUTCDate(),
    account,
  );
  const selected = all.filter((day) => day.date >= today);
  const formatMini = (v) =>
    hidden
      ? "•••"
      : Math.abs(v) >= 10000
        ? (v < 0 ? "−" : "") + "$" + (Math.abs(v) / 1000).toFixed(1) + "k"
        : amount(v, false, true);
  return `<section class="panel calendar"><div class="head">
    <div class="month-nav"><button aria-label="Previous month" data-do="month:-1" ${month === 6 ? "disabled" : ""}>${icon("chevron-left")}</button>
    <h2>${dateText(first, { month: "long", year: "numeric" })}</h2>
    <button aria-label="Next month" data-do="month:1" ${month === 9 ? "disabled" : ""}>${icon("chevron-right")}</button></div>
    ${button("nav:simulator", "Simulator", icon("sliders-horizontal", 17) + "Simulator", "btn pale")}</div>
    <div class="cal-options">${choice(
      "account",
      [
        ["checking", "Checking"],
        ["savings", "Savings"],
      ],
      account,
      "Forecast account",
    )}
    ${account === "checking" ? button("floor", "Set safety floor", icon("shield-check", 16) + "Floor " + amount(plan.floor, false, true), "link") : ""}</div>
    <div class="cal">${"SMTWTFS"
      .split("")
      .map((x) => `<b>${x}</b>`)
      .join("")}
    ${"<span></span>".repeat(new Date(first).getUTCDay())}
    ${all
      .map((d) =>
        account === "savings" && d.date < today
          ? `<span class="day past"><strong>${Number(d.date.slice(-2))}</strong><span>—</span></span>`
          : `<button class="day ${d.date === today ? "today" : ""} ${d.date < today ? "past" : ""} ${d.balance < 0 ? "risk" : account === "checking" && d.balance < plan.floor ? "warn" : ""}"
        aria-label="${longDate(d.date)}, ${amount(d.balance)}" data-do="day:${d.date}">
        <strong>${Number(d.date.slice(-2))}</strong>
        <span>${formatMini(d.balance)}</span><div>${d.events
          .slice(0, 3)
          .map((e) => `<i class="${e.amount > 0 ? "in" : "out"}"></i>`)
          .join("")}</div>
      </button>`,
      )
      .join("")}</div>
    <div class="legend"><span><i class="in"></i> Money in</span><span><i class="out"></i> Money out</span><span>Tap a date for details</span></div>
  </section><section class="panel">${line("Lowest projected close · " + dateText(low(selected).date), amount(low(selected).balance))}
    ${line("Month-end balance", amount(all.at(-1).balance))}</section>`;
}
function simulator() {
  const choices = Array.from(
    new Map(upcoming(plan).map((e) => [e.series, e])).values(),
  ).sort((a, b) => b.amount - a.amount);
  return `<div class="split">
    <div class="panel"><h2>What if your plan changed?</h2><p>Try skipping a bill or losing an income source. Each switch applies to all remaining dates in the sample.</p>
    <label class="input-label">Extra monthly income <span>Starting June 15</span>
      <input type="number" min="0" max="100000" step="0.01" value="${scenario.monthly}" id="extra" inputmode="decimal"></label>
    <h3>Include in forecast</h3>
    ${choices.map((e) => `<label class="entry">${badge(e.icon)}<span class="desc"><strong>${esc(e.name)}</strong><small>${amount(e.amount, true)} per payment</small></span><input class="toggle" data-series="${e.series}" type="checkbox" ${scenario.omit.includes(e.series) ? "" : "checked"}></label>`).join("")}
    ${button("results", "View results", "View results" + icon("arrow-up", 16), "link results-link")}
    </div><div id="results" tabindex="-1" aria-live="polite" class="panel">${simulationResults()}</div></div>`;
}
function simulationResults() {
  const projection = planDays(plan, today, 90, "checking", scenario);
  const baseline = planDays(plan, today, 90);
  const bottom = low(projection),
    firstNegative = projection.find((d) => d.balance < 0);
  const through = projection.at(-1);
  return `<div class="overline">90-day outlook</div><h2 class="result ${bottom.balance < 0 ? "risk" : ""}">${firstNegative ? "Below zero on " + dateText(firstNegative.date) : bottom.balance === 0 ? "Reaches zero on " + dateText(bottom.date) : "Positive through " + dateText(through.date)}</h2>
    ${line("Lowest balance · " + dateText(bottom.date), amount(bottom.balance))}
    ${line("Current plan · " + dateText(through.date), amount(baseline.at(-1).balance))}
    ${line("Scenario · " + dateText(through.date), amount(through.balance))}
    ${line("Difference", money(through.balance - baseline.at(-1).balance))}
    <p>Uses your sample checking account. Extra income arrives on the 15th. Your main forecast stays the same.</p>
    ${link("reset-sim", "Reset scenario")}`;
}
function payments(kind) {
  const bills = kind === "bill";
  const data = upcoming(plan).filter(
    (e) => e.kind === kind && e.date.startsWith(paymentMonth),
  );
  const totals = paymentTotals(data);
  const months = [6, 7, 8, 9].map((n) => {
    const key = "2026-0" + n;
    return [key, dateText(key + "-01", { month: "long" })];
  });
  return `<section class="panel">
    ${cardHead(bills ? "Bills left" : "Debt due", choice("payment-month", months, paymentMonth, "Payment month"))}
    <div class="large">${amount(bills ? totals.billsLeft : totals.debtDue)}</div>
    ${link("create:" + kind, bills ? "Add bill" : "Add debt payment")}
    ${rows(data)}</section>${floCard()}`;
}
function activityRows() {
  return rows(
    plan.activity.filter(
      (e) =>
        (activityFilter === "all" || activityFilter === e.status) &&
        (e.name + " " + e.category)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    ),
    "activity",
  );
}
function activity() {
  return `<section class="panel"><div class="head with-wrap">
      ${segments(
        "activity-filter",
        [
          ["all", "All"],
          ["pending", "Pending"],
          ["posted", "Posted"],
        ],
        activityFilter,
      )}
      <label class="search">${icon("search", 18)}<input id="search" type="search" aria-label="Search activity" placeholder="Search activity" value="${esc(query)}"></label></div>
      <div id="entries">${activityRows()}</div></section>`;
}
function render(top = false) {
  observer.disconnect();
  const content = {
    dashboard,
    bills: () => payments("bill"),
    debt: () => payments("debt"),
    activity,
    forecast,
    simulator,
    savings: dashboard,
    upcoming: () => `<section class="panel">${rows(upcoming(plan))}</section>`,
  }[page]();
  shell.innerHTML = `${sidebar()}<main><div class="container">${topBar()}${content}
    <footer>${button("profile", "About this preview", "Design preview · Sample data", "foot-link")}${link("reset", "Reset sample")}</footer>
    </div></main>${bottomBar()}`;
  const plot = document.querySelector("#plot");
  if (plot) observer.observe(plot);
  if (top) {
    window.scrollTo(0, 0);
    document.querySelector("h1").focus({ preventScroll: true });
  }
}
function navigate(to, push = true) {
  if (to === "flo") {
    openPanel("flo");
    return;
  }
  sheet.close();
  if (push && page !== to)
    history.pushState(
      { to },
      "",
      to === "dashboard" ? location.pathname : "#" + to,
    );
  page = to === "simulator" && hidden ? "dashboard" : to;
  account = to === "savings" ? "savings" : "checking";
  bucketsOpen = false;
  if (to === "bills" || to === "debt") paymentMonth = today.slice(0, 7);
  if (to === "activity") {
    activityFilter = "all";
    query = "";
  }
  render(true);
}

function option(action, ic, title, sub = "") {
  return button(
    action,
    title,
    `<span class="badge green">${ic === "flo" ? flo : icon(ic)}</span><span class="desc"><strong>${title}</strong>${sub ? `<small>${sub}</small>` : ""}</span>${icon("chevron-right", 17)}`,
    "option",
  );
}
function modal(title, content) {
  sheet.innerHTML = `<div class="head"><h2 id="sheet-title">${esc(title)}</h2>${button("close", "Close", icon("x", 20))}</div>${content}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  sheet.querySelector('[data-do="close"]').focus({ preventScroll: true });
}
function popup(text) {
  clearTimeout(toastTimer);
  const target = document.querySelector("#toast");
  target.textContent = text;
  toastTimer = setTimeout(() => {
    target.textContent = "";
  }, 3000);
}
function done(text) {
  sheet.close();
  render();
  popup(text);
}
const numInput = (label, value = "", max = 99999, min = 0.01) =>
  `<label class="input-label">${label}<input required name="amount" inputmode="decimal" type="number" step="0.01" min="${min}" max="${max}" value="${value}" placeholder="0.00"></label>`;
const dateInput = (date, history = false) =>
  `<label class="input-label">Date<input required name="date" type="date" min="${history ? "2026-06-01" : today}" max="${history ? today : "2026-09-30"}" value="${date}"></label>`;
const form = (type, body, label) =>
  `<form data-form="${type}">${body}<p role="alert"></p><button class="btn primary" type="submit">${label}</button></form>`;
function openPanel(action, id) {
  if (
    hidden &&
    (action === "floor" || (action === "nav" && id === "simulator"))
  ) {
    return modal(
      "Show amounts?",
      "<p>For this view, you’ll need to show the amounts in your sample plan.</p>" +
        primary(
          action === "floor" ? "show-floor" : "show-sim",
          "Show amounts and continue",
        ),
    );
  }
  if (action === "show-floor" || action === "show-sim") {
    hidden = false;
    render();
    return action === "show-floor" ? openPanel("floor") : navigate("simulator");
  }
  const s = summary(plan);
  const e = plan.events.find((e) => e.id === id);
  const b = plan.buckets.find((b) => b.id === id);
  const free =
    Math.round(
      (s.savings - plan.buckets.reduce((n, b) => n + b.amount, 0)) * 100,
    ) / 100;
  switch (action) {
    case "profile":
      return modal(
        "Sample household",
        `<p>Explore a fictional plan for Alex Morgan, starting June 15, 2026. Changes last until you reload. Your real FlowLedger account is separate.</p>
      ${option("nav:savings", "piggy-bank", "Savings") + option("nav:simulator", "sliders-horizontal", "Simulator") + option("flo", "flo", "Ask Flo") + option("settings", "settings", "Settings") + option("reset", "rotate-ccw", "Reset sample")}
      <a class="btn primary" href="/">Open FlowLedger ${icon("arrow-up-right", 18)}</a>`,
      );
    case "settings":
      return modal(
        "Settings",
        option(
          "privacy",
          hidden ? "eye" : "eye-off",
          hidden ? "Show amounts" : "Hide amounts",
        ) +
          option(
            "floor",
            "shield-check",
            "Checking safety floor",
            amount(plan.floor),
          ) +
          option("profile", "house", "Sample household") +
          option("reset", "rotate-ccw", "Reset sample"),
      );
    case "privacy":
      hidden = !hidden;
      if (hidden && page === "simulator") navigate("dashboard");
      return done(hidden ? "Amounts hidden" : "Amounts visible");
    case "reset":
      return modal(
        "Reset sample?",
        `<p>Remove changes you made to this preview and return to the original example.</p>${primary("reset-now", "Reset sample")}`,
      );
    case "reset-now":
      plan = createPlan();
      read = false;
      period = 30;
      month = 6;
      scenario = { omit: [], monthly: 0 };
      navigate("dashboard");
      return popup("Sample restored");
    case "alerts":
      read = true;
      render();
      return modal(
        "Notifications",
        option(
          "tip",
          "sparkles",
          "Weekly tip",
          "Give your checking account a cushion",
        ) +
          (upcoming(plan)[0]
            ? option(
                "event:" + upcoming(plan)[0].id,
                "calendar-days",
                "Next on your calendar",
                esc(upcoming(plan)[0].name) +
                  " · " +
                  dateText(upcoming(plan)[0].date),
              )
            : "") +
          (plan.activity.some((e) => e.status === "pending")
            ? option(
                "pending",
                "clock-3",
                "Pending activity",
                "See what is still processing",
              )
            : ""),
      );
    case "pending":
      navigate("activity");
      activityFilter = "pending";
      return render();
    case "tip":
      return modal(
        "Leave a little breathing room",
        `<p>Your safety floor is the cash you want to keep untouched. FlowLedger subtracts it when calculating what’s safe to spend before payday.</p>${line("Current floor", amount(plan.floor))}${primary("floor", "Set my safety floor")}`,
      );
    case "floor":
      return modal(
        "Checking safety floor",
        form(
          "floor",
          numInput("Keep this much in checking", plan.floor, 99999, 0),
          "Save floor",
        ),
      );
    case "flo":
      return modal(
        "Ask Flo",
        `<p>Pick a question about this sample plan.</p>${option("safe", "wallet", "What can I spend before payday?") + option("lowest", "calendar-days", "When will checking be lowest?") + option("nav:simulator", "sliders-horizontal", "What if I lose a paycheck?")}`,
      );
    case "lowest": {
      const d = low(planDays(plan, today, 30));
      return modal(
        "Your lowest day",
        `<p>In the next 30 days, checking is projected to reach its lowest close of <b>${amount(d.balance)}</b> on ${longDate(d.date)}.</p>${primary("checking-day:" + d.date, "See this day")}`,
      );
    }
    case "safe": {
      const { billsLeft, debtDue } = paymentTotals(
        upcoming(plan).filter((r) => !s.nextPayday || r.date < s.nextPayday),
      );
      const due = billsLeft + debtDue;
      return modal(
        "Safe to spend",
        `<div class="large">${amount(s.safe)}</div><p>${s.nextPayday ? "Before your " + dateText(s.nextPayday) + " deposit." : "After your remaining scheduled payments."} Pending activity is already included in checking.</p>
        ${line("Checking balance", amount(s.checking))}${line("Scheduled bills", amount(-billsLeft))}${line("Debt payments", amount(-debtDue))}${line("Safety floor", amount(-plan.floor))}
        ${s.checking - due - plan.floor < -0.005 ? `<p class="risk">${amount(due + plan.floor - s.checking)} short of your floor.</p>` : ""}
        ${primary("nav:forecast", "See forecast")}`,
      );
    }
    case "payday": {
      const pay = upcoming(plan).find((e) => e.kind === "income");
      return pay ? openPanel("event", pay.id) : openPanel("create", "income");
    }
    case "accounts":
      return modal(
        "Your accounts",
        option(
          "switch:checking",
          "wallet",
          "Checking balance",
          amount(s.checking),
        ) +
          option(
            "switch:savings",
            "piggy-bank",
            "Savings balance",
            amount(s.savings),
          ) +
          option("transfer", "arrow-left-right", "Move money"),
      );
    case "switch":
      account = id;
      bucketsOpen = false;
      if (page === "savings" && id === "checking") return navigate("dashboard");
      sheet.close();
      return render();
    case "buckets":
      bucketsOpen = true;
      sheet.close();
      render();
      return document
        .querySelector(".buckets")
        ?.scrollIntoView({ block: "nearest" });
    case "toggle":
      bucketsOpen = !bucketsOpen;
      return render();
    case "bucket":
      if (b)
        return modal(
          b.name,
          `${line("In this bucket", amount(b.amount))}${line("Goal", amount(b.goal))}${line("Unassigned savings", amount(free))}
      ${free > 0 ? form("allocate:" + id, numInput("Assign from savings", "", free), "Assign money") : ""}${b.amount > 0 ? form("release:" + id, numInput("Make available in savings", "", b.amount), "Release money") : ""}
      ${option("transfer", "arrow-left-right", "Move money from checking")}`,
        );
      return;
    case "transfer":
      return modal(
        "Set aside money",
        `<p>Move sample money from checking into savings.</p>${line("Checking", amount(s.checking))}
      ${s.checking > 0 ? form("transfer", numInput("Amount", "", s.checking) + `<label class="input-label">Destination<select name="bucket"><option value="">Unassigned savings</option>${plan.buckets.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select></label>`, "Move to savings") : empty("No positive balance to transfer.")}`,
      );
    case "add":
      return modal(
        "Add to sample plan",
        option("create:bill", "receipt-text", "Bill", "Schedule a payment") +
          option("create:income", "banknote", "Income", "Plan a deposit") +
          option(
            "create:activity",
            "arrow-left-right",
            "Transaction",
            "Record spending",
          ) +
          option(
            "transfer",
            "piggy-bank",
            "Set aside",
            "Move money to savings",
          ) +
          option("newbucket", "target", "Savings bucket") +
          option("create:debt", "credit-card", "Debt payment"),
      );
    case "newbucket":
    case "create": {
      const key = action === "newbucket" ? "bucket" : id;
      const label = {
        bill: "bill",
        activity: "transaction",
        debt: "debt payment",
        income: "income",
        bucket: "savings bucket",
      }[key];
      return modal(
        "Add " + label,
        `<p>${key === "bucket" ? "Create a goal for your sample savings." : key === "activity" ? "Record a posted expense in checking." : "Add one payment to the sample calendar."}</p>` +
          form(
            "create:" + key,
            `<label class="input-label">Name<input name="name" type="text" required maxlength="44" autocomplete="off"></label>${numInput(key === "bucket" ? "Goal amount" : "Amount")}${key === "bucket" ? "" : dateInput(today, key === "activity")}`,
            "Add " + label,
          ),
      );
    }
    case "checking-day":
    case "day": {
      const accountToShow =
        action === "checking-day" || page !== "forecast" ? "checking" : account;
      const d = planDays(plan, id, 1, accountToShow)[0];
      return modal(
        longDate(id),
        `<p>${accountToShow === "savings" ? "Savings" : "Checking"} · ${id < today ? "Closing balance" : "Projected closing balance"}</p><div class="large">${amount(d.balance)}</div>
        ${d.events.map((e) => row(e, e.status ? "activity" : "event")).join("") || empty("No activity planned for this day.")}
        ${page !== "forecast" ? primary("view-month:" + id, "Open calendar") : ""}`,
      );
    }
    case "view-month":
      month = Number(id.slice(5, 7));
      return navigate("forecast");
    case "event":
      if (e)
        return modal(
          e.name,
          `<div class="large">${amount(e.amount, true)}</div>
      ${line("Scheduled", longDate(e.date))}${line("Category", esc(e.category))}${line("Account", "Checking")}
      ${option("move:" + e.id, "calendar-clock", "Change date", "This payment only")}
      <p>Recording this in the sample changes checking and removes the planned entry. No money is sent.</p>
      ${primary("post:" + e.id, e.amount > 0 ? "Mark received today" : "Mark paid today", "check")}`,
        );
      return;
    case "move":
      if (e)
        return modal(
          "Change date",
          `<p>Only this ${esc(e.name)} payment changes.</p>` +
            form("move:" + e.id, dateInput(e.date), "Save date"),
        );
      return;
    case "detail": {
      const item = plan.activity.find((e) => e.id === id);
      if (item)
        return modal(
          item.name,
          `<div class="large">${money(item.amount)}</div>${line("Date", longDate(item.date))}${line("Category", esc(item.category))}${line("Status", item.status === "posted" ? "Posted" : "Pending")}
      ${item.status === "pending" ? `<p>This amount already counts toward checking. Posting it won’t deduct it twice.</p>${primary("post:" + id, "Mark posted")}` : ""}`,
        );
      return;
    }
    case "post":
      if (post(plan, id)) done("Recorded in sample activity");
      return;
    case "month":
      month = Math.max(6, Math.min(9, month + Number(id)));
      return render();
    case "activity-filter":
      activityFilter = id;
      return render();
    case "results": {
      const results = document.querySelector("#results");
      results.focus({ preventScroll: true });
      return results.scrollIntoView({ block: "center" });
    }
    case "reset-sim":
      scenario = { omit: [], monthly: 0 };
      return render();
    case "nav":
      return navigate(id);
    case "close":
      return sheet.close();
  }
}

document.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-do]");
  if (btn) openPanel(...btn.dataset.do.split(":"));
  else if (event.target === sheet) {
    const r = sheet.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      sheet.close();
  }
});
function refreshSimulation() {
  const field = document.querySelector("#extra");
  const output = document.querySelector("#results");
  if (!field.validity.valid) {
    output.innerHTML = empty(
      "Enter a monthly amount between $0 and $100,000 with up to two decimals.",
    );
    return;
  }
  scenario.monthly = Number(field.value);
  output.innerHTML = simulationResults();
}
document.addEventListener("change", ({ target }) => {
  if (target.dataset.field === "period") {
    period = Number(target.value);
    render();
  }
  if (target.dataset.field === "payment-month") {
    paymentMonth = target.value;
    render();
  }
  if (target.dataset.field === "account") {
    account = target.value;
    render();
  }
  if (target.dataset.series) {
    scenario.omit = Array.from(
      document.querySelectorAll("[data-series]:not(:checked)"),
    ).map((i) => i.dataset.series);
    refreshSimulation();
  }
});
document.addEventListener("input", ({ target }) => {
  if (target.id === "search") {
    query = target.value;
    document.querySelector("#entries").innerHTML = activityRows();
  }
  if (target.id === "extra") refreshSimulation();
});
const round = (n) => Math.round(n * 100) / 100;
sheet.addEventListener("submit", (event) => {
  event.preventDefault();
  const f = event.target;
  const [action, id] = f.dataset.form.split(":");
  const values = Object.fromEntries(new FormData(f));
  const num = Number(values.amount);
  const fail = (msg) => {
    f.querySelector('[role="alert"]').textContent = msg;
  };
  if (action === "floor") plan.floor = num;
  if (action === "move" && !move(plan, id, values.date))
    return fail("Choose an available date.");
  if (action === "transfer") {
    const dest = plan.buckets.find((b) => b.id === values.bucket);
    if (
      !add(plan, {
        name: "Transfer to savings",
        amount: -num,
        date: today,
        status: "posted",
        category: "Transfer",
        icon: "transfer",
      })
    )
      return fail("Check the amount.");
    plan.savings = round(plan.savings + num);
    if (dest) dest.amount = round(dest.amount + num);
  }
  if (action === "release" || action === "allocate") {
    const bucket = plan.buckets.find((b) => b.id === id);
    bucket.amount = round(bucket.amount + (action === "allocate" ? num : -num));
  }
  if (action === "create") {
    const name = values.name.trim();
    if (!name) return fail("Enter a name.");
    if (id === "bucket") {
      plan.buckets.push({
        id: "bucket-" + plan.buckets.length,
        name,
        amount: 0,
        goal: num,
        icon: "emergency",
      });
      navigate("savings");
      bucketsOpen = true;
    } else {
      const item = add(plan, {
        name,
        amount: id === "income" ? num : -num,
        date: values.date,
        icon: id,
        category: {
          bill: "Bills",
          debt: "Debt",
          income: "Income",
          activity: "Spending",
        }[id],
        ...(id === "activity" ? { status: "posted" } : { kind: id }),
      });
      if (!item) return fail("Check your dates and amount.");
      navigate(
        {
          activity: "activity",
          bill: "bills",
          debt: "debt",
          income: "upcoming",
        }[id],
      );
      if (id === "bill" || id === "debt") paymentMonth = item.date.slice(0, 7);
    }
  }
  done("Sample plan updated");
});
function restore() {
  const target = location.hash.slice(1);
  navigate(
    [
      "dashboard",
      "bills",
      "debt",
      "activity",
      "forecast",
      "savings",
      "simulator",
      "upcoming",
    ].includes(target)
      ? target
      : "dashboard",
    false,
  );
}
window.addEventListener("popstate", restore);
restore();
