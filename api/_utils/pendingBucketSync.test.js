const test = require("node:test");
const assert = require("node:assert/strict");
const { syncTransactions } = require("./sync");

const scope = { user_id: "owner", household_id: "home" };
const hold = { ...scope, id: "ledger-hold", plaid_account_id: "bank-row",
  plaid_transaction_id: "hold", pending: true, amount: -30, removed_at: null };
const purchase = { transaction_id: "posted", pending_transaction_id: "hold",
  account_id: "bank-provider", pending: false, name: "Café", amount: 35.25, date: "2026-12-20" };
const removed = id => ({ removed: [{ transaction_id: id }] });

// Run the real paginated import. Mutate only the rows selected by its
// predicates, so an omitted account, state or household guard fails a test.
function fixture(linkPatch = {}) {
  let budgetReads = 0;
  const legacy = [];
  const link = { household_id: "home", budget_id: "shared", user_id: "editor", pending_account_id: "bank-row",
    pending_plaid_transaction_id: "hold", target_type: "bucket", target_id: "food", status: "active",
    pending_amount: 30, posted_amount: null, posted_transaction_id: null, posted_plaid_transaction_id: null, ...linkPatch };
  const rows = {
    budgets: [{ id: "personal", household_id: "owner-home", is_default: true },
      { id: "other", household_id: "home", is_default: false },
      { id: "shared", household_id: "home", is_default: true }],
    plaid_accounts: [{ ...scope, id: "bank-row", plaid_account_id: "bank-provider", is_active: true, type: "depository" }],
    plaid_transactions: [{ ...hold }],
    transactions: [],
    pending_plan_matches: [link],
  };
  const db = {
    from(table) {
      if (table === "budgets") budgetReads++;
      const source = rows[table];
      assert.ok(source, "Unexpected financial write or lookup: " + table);
      const filters = [];
      const matches = () => source.filter(row => filters.every(filter => filter(row)));
      let patch, columns;
      return {
        select(value) { columns = value; return this; },
        limit() { return this; },
        eq(key, value) { filters.push(row => row[key] === value); return this; },
        is(key, value) { return this.eq(key, value); },
        in(key, values) { filters.push(row => values.includes(row[key])); return this; },
        async maybeSingle() {
          const data = matches();
          assert.ok(data.length <= 1);
          const row = data[0] ? { ...data[0] } : null;
          if (row && columns?.includes("pending_source_id:raw->>pending_transaction_id")) {
            row.pending_source_id = row.raw?.pending_transaction_id ?? null;
          }
          return { data: row };
        },
        async single() {
          const data = matches();
          assert.equal(data.length, 1);
          if (patch) Object.assign(data[0], patch);
          return { data: { ...data[0] } };
        },
        update(data) { patch = data; return this; },
        async insert(data) { source.push({ ...data }); return {}; },
        async upsert(data) {
          const prev = source.find(row => row.user_id === data.user_id && row.plaid_transaction_id === data.plaid_transaction_id);
          if (prev) Object.assign(prev, data);
          else source.push({ ...data });
          return {};
        },
        then(resolve) {
          const data = matches();
          if (patch) data.forEach(row => Object.assign(row, patch));
          return Promise.resolve({ data }).then(resolve);
        },
      };
    },
    async rpc(name, args) {
      assert.equal(name, "transfer_pending_plaid_bill_match");
      legacy.push(args);
      return { data: false };
    },
  };
  const sync = (...pages) => syncTransactions({
    database: () => db, userId: "owner", item: { id: "item", household_id: "home" },
    client: { async transactionsSync() {
      return { data: { ...pages.shift(), next_cursor: "cursor", has_more: !!pages.length } };
    } },
    deliverPending: async () => {},
  });
  return { link, rows, sync, legacy, budgetReads: () => budgetReads };
}

test("new purchases use the shared budget once across pages, even when another editor assigned the hold", async () => {
  const { link, rows, sync, budgetReads } = fixture();
  await sync({ added: [purchase] }, { added: [{ ...purchase, transaction_id: "second", pending_transaction_id: null }] });
  assert.equal(budgetReads(), 1);
  assert.equal(link.status, "ready_review");
  assert.equal(rows.transactions.length, 2);
  for (const row of rows.transactions) {
    assert.notEqual(row.user_id, link.user_id);
    assert.equal(row.household_id, link.household_id);
    assert.equal(row.budget_id, link.budget_id);
  }
  rows.transactions[0].budget_id = "other";
  await sync({ modified: [{ ...purchase, amount: 44 }] });
  assert.equal(rows.transactions[0].budget_id, "other");
  assert.equal(budgetReads(), 1, "ordinary updates do not require a default budget");
});

test("missing shared budget stops the insert before any cross-household fallback or carry", async () => {
  const { link, rows, sync, budgetReads } = fixture();
  rows.budgets.pop();
  await assert.rejects(sync({ added: [purchase] }), /DEFAULT_BUDGET_NOT_FOUND/);
  assert.equal(budgetReads(), 1);
  assert.deepEqual(rows.transactions, []);
  assert.equal(link.status, "active");
  assert.equal(rows.plaid_transactions[0].removed_at, null);
});

test("exact posted replacement carries the bucket into review at the final amount, once", async () => {
  const { link, rows, sync } = fixture();
  await sync({ added: [purchase], ...removed("hold") });
  assert.equal(rows.transactions.length, 1);
  assert.equal(rows.transactions[0].review_status, "needs_review");
  assert.equal(rows.transactions[0].amount, -35.25);
  assert.equal(link.target_id, "food");
  assert.equal(link.status, "ready_review");
  assert.equal(link.posted_amount, 35.25);
  assert.equal(link.pending_amount, 30);
  assert.equal(link.posted_transaction_id, rows.transactions[0].id);
  assert.equal(link.posted_plaid_transaction_id, "posted");
  await sync({ added: [purchase] });
  assert.equal(rows.transactions.length, 1);
  assert.equal(link.status, "ready_review");
  await sync({ modified: [{ ...purchase, amount: 36.01, pending_transaction_id: null }] });
  assert.equal(link.posted_amount, 36.01);
  await sync(removed("posted"));
  assert.equal(link.status, "expired");
});

test("a withdrawn hold releases its bucket but an exact replacement on a later page can still reach review", async () => {
  const { link, sync } = fixture();
  await sync(removed("hold"));
  assert.equal(link.status, "expired");
  await sync(removed("hold"), { added: [purchase] });
  assert.equal(link.status, "ready_review");
  assert.equal(link.posted_amount, 35.25);
});

test("a provider that keeps its transaction ID can post in place without a second purchase", async () => {
  const { link, rows, sync } = fixture();
  await sync({ modified: [{ ...purchase, pending_transaction_id: null, transaction_id: "hold" }] });
  assert.equal(link.status, "ready_review");
  assert.equal(link.posted_transaction_id, rows.transactions[0].id);
  assert.equal(rows.plaid_transactions.length, 1);
  assert.equal(rows.transactions.length, 1);
});

test("never guess by merchant or amount, cross scope, or reopen cancelled and completed assignments", async () => {
  for (const patch of [
    { household_id: "other" }, { pending_account_id: "other" }, { status: "cancelled" },
    { status: "completed" }, { pending_plaid_transaction_id: "another" },
    { status: "expired", posted_transaction_id: "prior", posted_plaid_transaction_id: "prior" },
  ]) {
    const { link, sync } = fixture(patch);
    const original = { ...link };
    await sync({ added: [{ ...purchase, amount: 30 }], ...removed("hold") });
    assert.deepEqual(link, original);
  }
  const { link, sync } = fixture();
  await sync({ added: [{ ...purchase, amount: 30, pending_transaction_id: null }] });
  assert.equal(link.status, "active");
});

test("credits, zeroed charges and reversals release a bucket and never suggest a purchase", async () => {
  for (const amount of [-35, 0]) {
    const { link, sync } = fixture();
    await sync({ added: [{ ...purchase, amount }] });
    assert.equal(link.status, "expired");
    assert.equal(link.posted_transaction_id, null);
  }
  const { link, sync } = fixture();
  await sync({ added: [purchase] }, { modified: [{ ...purchase, pending_transaction_id: null, amount: -35.25 }] });
  assert.equal(link.status, "expired");
});

test("existing manual and bill links still follow the ordinary release and review paths", async () => {
  for (const target_type of ["manual", "bill"]) {
    const { link, sync } = fixture({ target_type });
    await sync({ added: [purchase] });
    assert.equal(link.status, "ready_review");
    assert.equal(link.posted_amount, 35.25);
    const unmatched = fixture({ target_type });
    await unmatched.sync(removed("hold"));
    assert.equal(unmatched.link.status, "expired");
  }
});

for (const target_type of ["bill", "manual", "bucket"]) {
  test(`${target_type}: an exact match that posts in place or after removal asks for approval at the posted amount`, async () => {
    for (const inPlace of [true, false]) {
      const { link, rows, sync } = fixture({ target_type, occurrence_date: "2026-12-19" });
      const posted = inPlace ? { ...purchase, transaction_id: "hold", pending_transaction_id: null } : purchase;
      if (inPlace) await sync({ modified: [posted] });
      else await sync(removed("hold"), { added: [posted] });
      assert.equal(link.status, "ready_review");
      assert.equal(link.occurrence_date, "2026-12-19");
      assert.equal(link.pending_amount, 30);
      assert.equal(link.posted_amount, 35.25);
      assert.equal(link.posted_plaid_transaction_id, posted.transaction_id);
      assert.equal(link.posted_transaction_id, rows.transactions[0].id);
      assert.equal(rows.transactions[0].review_status, "needs_review");
      await sync({ modified: [{ ...posted, pending_transaction_id: null, amount: 28.14 }] });
      assert.equal(link.posted_amount, 28.14);
      assert.equal(rows.transactions.length, 1);
      assert.equal(rows.transactions[0].review_status, "needs_review");
      await sync(removed(posted.transaction_id));
      assert.equal(link.status, "expired");
      await sync({ added: [posted] });
      assert.equal(link.status, "expired", "a previously posted and removed charge must not revive the old match");
    }
  });

  test(`${target_type}: corrections cannot attach a second choice or reopen an approval`, async () => {
    const { link, rows, sync, legacy } = fixture({ target_type });
    const second = { ...link, pending_plaid_transaction_id: "another", target_id: "second" };
    rows.pending_plan_matches.push(second);
    const otherHold = { ...hold, id: "another-hold", plaid_transaction_id: "another" };
    rows.plaid_transactions.push(otherHold);
    await sync({ added: [purchase] });
    await sync({ modified: [{ ...purchase, pending_transaction_id: "another", amount: 44.07 }] });
    assert.equal(second.status, "active");
    assert.equal(otherHold.removed_at, null);
    assert.deepEqual(legacy, []);
    assert.equal(link.posted_amount, 44.07);
    link.status = "completed";
    rows.transactions[0].review_status = "matched";
    await sync({ modified: [purchase] });
    assert.equal(rows.transactions[0].review_status, "matched");
    assert.equal(link.status, "completed");
    assert.equal(link.posted_amount, 44.07);
    assert.equal(rows.transactions.length, 1);
  });

  test(`${target_type}: ignore unconfirmed identities and treat reversals as released payments`, async () => {
    for (const patch of [
      { household_id: "other" }, { pending_account_id: "other" }, { pending_account_id: null },
      { status: "cancelled" }, { status: "completed" },
      { status: "expired", posted_transaction_id: "prior" }, { status: "expired", posted_amount: 33 },
    ]) {
      const { link, sync } = fixture({ target_type, ...patch });
      const original = { ...link };
      await sync({ added: [purchase], ...removed("hold") });
      assert.deepEqual(link, original);
    }
    const differentBudget = fixture({ target_type, budget_id: "other" });
    await differentBudget.sync({ added: [purchase] });
    assert.equal(differentBudget.link.posted_transaction_id, null);
    const unrelated = fixture({ target_type });
    await unrelated.sync({ added: [{ ...purchase, amount: 30, pending_transaction_id: null }] });
    assert.equal(unrelated.link.status, "active");
    const reversed = fixture({ target_type });
    await reversed.sync({ added: [purchase] }, { modified: [{ ...purchase, amount: -35.25, pending_transaction_id: null }] });
    assert.equal(reversed.link.status, "expired");
  });
}

test("keep the legacy confirmed-payment transfer path when there is no provisional match", async () => {
  const { rows, sync, legacy } = fixture();
  rows.pending_plan_matches.length = 0;
  await sync({ added: [purchase] });
  assert.deepEqual(legacy, [{
    p_user_id: "owner", p_pending_plaid_transaction_id: "hold", p_posted_transaction_id: rows.transactions[0].id,
  }]);
});

test("a later bank correction keeps the exact pending ID for cross-month approval without creating a new match", async () => {
  const { rows, link, sync } = fixture({ target_type: "manual", occurrence_date: "2026-12-31" });
  const replacement = { ...purchase, date: "2027-01-01" };
  await sync({ added: [replacement] });
  const bank = rows.plaid_transactions.find(row => row.plaid_transaction_id === "posted");
  const { pending_transaction_id, ...correction } = { ...replacement, amount: 37.56 };
  await sync({ modified: [correction] });
  assert.equal(link.status, "ready_review");
  assert.equal(link.posted_amount, 37.56);
  assert.deepEqual(bank.raw, { ...correction, pending_transaction_id });
  assert.equal(correction.pending_transaction_id, undefined);
  link.status = "active";
  link.posted_transaction_id = link.posted_plaid_transaction_id = link.posted_amount = null;
  await sync({ modified: [{ ...correction, pending_transaction_id: null }] });
  assert.equal(bank.raw.pending_transaction_id, "hold");
  assert.equal(link.status, "active", "remembered raw identity alone cannot promote a hold");
  await sync({ modified: [{ ...correction, pending_transaction_id: "different" }] });
  assert.equal(bank.raw.pending_transaction_id, "different", "do not overwrite an explicit new ID");
});

test("an unrelated, removed, or pending bank row cannot supply a missing pending ID", async () => {
  for (const change of [
    { plaid_account_id: "other" }, { flowledger_transaction_id: "other" },
    { pending: true }, { removed_at: "2026-12-28" },
  ]) {
    const { rows, sync } = fixture({ target_type: "manual" });
    await sync({ added: [purchase] });
    const bank = rows.plaid_transactions.find(row => row.plaid_transaction_id === "posted");
    Object.assign(bank, change);
    await sync({ modified: [{ ...purchase, pending_transaction_id: null }] });
    assert.equal(bank.raw.pending_transaction_id, null);
  }
});
