const assert = require("node:assert/strict");
const { test } = require("node:test");
const sharp = require("sharp");

// Exercise the real /api/feedback dispatcher and codec with an isolated
// Supabase test double. The double intentionally returns extra row fields.
const helper = require.resolve("./supabase");
const original = require("./supabase");
const id = n => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const alice = { id: id(1), user_metadata: { isAdmin: true } };
const bob = { id: id(2) };
const owner = { id: id(3) };
let active;
require.cache[helper].exports = {
  ...original,
  authenticatedUser: async () => ({ user: active.user, error: active.user ? null : "AUTH_HEADER_MISSING" }),
  serviceSupabase: () => active.db,
};
const handler = require("../feedback");
require.cache[helper].exports = original;

function setup() {
  const state = { rows: [], writes: [], calls: [], adminError: null, error: null };
  const db = {
    from(table) {
      state.calls.push(table);
      const match = [];
      const matches = row => match.every(condition => condition(row));
      let update;
      return {
        select() { return this; },
        eq(key, value) { match.push(row => row[key] === value); return this; },
        gt(key, value) { match.push(row => row[key] > value); return this; },
        order(key, options) {
          assert.equal(key, "id");
          assert.equal(options.ascending, true);
          return this;
        },
        async limit(limit) {
          assert.equal(limit, 31);
          return { data: state.rows.filter(matches).sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit), error: state.error };
        },
        async insert(values) {
          state.writes.push(values);
          if (!state.error) state.rows.push({ ...values, id: id(10 + state.rows.length), created_at: new Date().toISOString() });
          return { error: state.error };
        },
        update(values) { update = values; return this; },
        async maybeSingle() {
          if (table === "feedback_admins") {
            const admin = { user_id: owner.id };
            return { data: matches(admin) ? admin : null, error: state.adminError };
          }
          if (state.error) return { error: state.error };
          const row = state.rows.find(matches);
          if (row && update) {
            state.writes.push(update);
            Object.assign(row, update);
          }
          return { data: row ?? null };
        },
      };
    },
  };
  async function request(user, action, fields = {}) {
    active = { user, db };
    const res = {
      setHeader(key, value) { this[key] = value; },
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; },
    };
    await handler({ method: "POST", body: { action: "logo_" + action, ...fields } }, res);
    assert.equal(res["Cache-Control"], "private, no-store");
    assert.ok(state.calls.every(table => ["merchant_logo_submissions", "feedback_admins"].includes(table)));
    return res;
  }
  return { state, request };
}

const dataUri = (format, bytes) => "data:image/" + format + ";base64," + bytes.toString("base64");
async function sample(format = "png", width = 120, height = 60) {
  const image = sharp({ create: { width, height, channels: 3, background: "#006e61" } });
  return dataUri(format, await image.withMetadata().toFormat(format).toBuffer());
}

test("signed-out and anonymous users never access catalog, uploads or moderation", async () => {
  const { request, state } = setup();
  for (const action of ["catalog", "mine", "queue", "submit", "approve", "reject", "withdraw", "remove", "online_search", "online_use", "online_load"]) {
    assert.equal((await request(null, action)).code, 401);
    assert.equal((await request({ ...owner, is_anonymous: true }, action)).code, 403);
  }
  assert.deepEqual(state.calls, []);
});

test("review and removal use server admin membership and fail closed on lookup failure", async () => {
  const { request, state } = setup();
  for (const action of ["queue", "approve", "reject", "remove"]) {
    const fields = action === "queue" ? {} : { id: id(10) };
    assert.equal((await request(alice, action, fields)).code, 403);
    state.adminError = new Error("sensitive internal information");
    const unavailable = await request(owner, action, fields);
    assert.equal(unavailable.code, 500);
    assert.doesNotMatch(JSON.stringify(unavailable.data), /sensitive internal/);
    state.adminError = null;
  }
  assert.ok(state.calls.every(table => table === "feedback_admins"));
});

test("no client-supplied identity, bill records, approval fields, links or malformed names are accepted", async () => {
  const { request, state } = setup();
  const valid = { name: "Store", image: await sample() };
  for (const fields of [
    { status: "approved" }, { submitted_by: owner.id }, { bill_id: id(15) }, { email: "alice@example.org" },
    ...[null, 123, "", "S", "Acme\nInc", "alice@example.com", "https://example.com", "Shop 123-456-7890", "x".repeat(61)].map(name => ({ name })),
  ]) {
    assert.equal((await request(alice, "submit", { ...valid, ...fields })).code, 400);
  }
  assert.equal((await request(owner, "promote", { id: id(10) })).code, 400);
  assert.equal((await request(owner, "approve", { id: "-----" })).code, 400);
  assert.equal((await request(owner, "withdraw", { id: 10 })).code, 400);
  assert.equal((await request(alice, "mine", { after: "invalid" })).code, 400);
  assert.deepEqual(state.writes, []);
});

test("new uploads are pending normalized PNG thumbnails with metadata stripped", async () => {
  const { request, state } = setup();
  for (const format of ["png", "jpeg", "webp"]) {
    const image = await sample(format);
    const name = "  River Cafe " + format + "  ";
    const result = await request(alice, "submit", { name, image });
    assert.equal(result.code, 201);
    assert.deepEqual(result.data, { ok: true });
    const saved = state.writes.at(-1);
    assert.equal(saved.status, "pending");
    assert.equal(saved.submitted_by, alice.id);
    assert.equal(saved.merchant_name, name.trim());
    assert.equal(saved.merchant_key, "river cafe " + format);
    const bytes = Buffer.from(saved.image_base64, "base64");
    assert.ok(bytes.length <= 48 * 1024);
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.width, 128);
    assert.equal(meta.height, 128);
    assert.equal(meta.format, "png");
    assert.equal(meta.hasAlpha, true);
    assert.equal(meta.exif, undefined);
    assert.equal(meta.icc, undefined);
  }
});

test("only same-type static, decodable raster uploads under size and pixel caps pass", async () => {
  const { request, state } = setup();
  const png = await sample();
  const pngBytes = Buffer.from(png.split(",")[1], "base64");
  const framed = Buffer.concat([pngBytes.subarray(0, 8), Buffer.from("000000006163544c00000000", "hex"), pngBytes.subarray(8)]);
  for (const image of [
    null, {}, "https://example.org/logo.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PHN2Zz4=",
    png.replace("png", "jpeg"), png + " ", png.slice(0, -16), dataUri("png", framed),
    dataUri("webp", Buffer.from("RIFF----WEBPVP8X----\x02")), dataUri("jpeg", Buffer.from([255,216,255,0])),
    dataUri("png", Buffer.concat([pngBytes, Buffer.alloc(2 * 1024 * 1024)])), await sample("png", 8200, 8),
  ]) {
    const result = await request(alice, "submit", { name: "Shop", image });
    assert.equal(result.code, 400);
    assert.equal(result.data.error, "LOGO_IMAGE_INVALID");
  }
  assert.deepEqual(state.writes, []);
});

test("only approved artwork appears publicly and pending rows are private to their submitter and admin queue", async () => {
  const { request, state } = setup();
  const image = await sample();
  await request(alice, "submit", { name: "Acme", image });
  await request(bob, "submit", { name: "Other Place", image });
  const key = state.rows[0].id;
  assert.deepEqual((await request(alice, "catalog")).data.logos, []);
  assert.deepEqual((await request(alice, "mine")).data.logos.map(x => x.name), ["Acme"]);
  assert.deepEqual((await request(owner, "queue")).data.logos.map(x => x.name), ["Acme", "Other Place"]);
  assert.equal((await request(owner, "approve", { id: key })).code, 200);
  assert.equal(state.rows[0].reviewed_by, owner.id);
  assert.ok(state.rows[0].reviewed_at);
  const result = await request(bob, "catalog");
  assert.deepEqual(result.data.logos, [{
    id: key, name: "Acme", status: "approved", image: "data:image/png;base64," + state.rows[0].image_base64,
    createdAt: state.rows[0].created_at,
  }]);
  assert.deepEqual((await request(owner, "queue")).data.logos.map(x => x.name), ["Other Place"]);
  assert.equal((await request(owner, "remove", { id: key })).code, 200);
  assert.equal(state.rows[0].image_base64, null);
  assert.deepEqual((await request(bob, "catalog")).data.logos, []);
  assert.equal((await request(alice, "mine")).data.logos[0].status, "removed");
});

test("withdrawal is scoped to the contributor and stale decisions cannot win races", async () => {
  const { request, state } = setup();
  const image = await sample();
  for (const name of ["Acme", "Other Place", "Third Shop"]) await request(alice, "submit", { name, image });
  const [first, second, third] = state.rows;
  assert.equal((await request(bob, "withdraw", { id: first.id })).code, 409);
  assert.equal((await request(owner, "remove", { id: first.id })).code, 409);
  assert.equal((await request(alice, "withdraw", { id: first.id })).code, 200);
  assert.equal(first.status, "withdrawn");
  assert.equal(first.image_base64, null);
  assert.equal(first.reviewed_by, undefined);
  assert.equal((await request(owner, "approve", { id: first.id })).code, 409);
  assert.equal((await request(owner, "reject", { id: second.id })).code, 200);
  assert.equal(second.status, "rejected");
  assert.equal(second.image_base64, null);
  assert.equal((await request(owner, "approve", { id: second.id })).code, 409);
  assert.equal((await request(owner, "approve", { id: third.id })).code, 200);
  assert.equal((await request(owner, "reject", { id: third.id })).code, 409);
  assert.equal((await request(alice, "withdraw", { id: third.id })).code, 409);
  assert.deepEqual(state.rows.map(row => row.status), ["withdrawn", "rejected", "approved"]);
});

test("pagination is ordered, status-scoped and excludes the cursor row", async () => {
  const { request, state } = setup();
  state.rows = Array.from({ length: 34 }, (_, index) => ({
    id: id(40 - index), merchant_name: "Company", image_base64: "png", status: index === 0 ? "pending" : "approved",
  }));
  const first = (await request(alice, "catalog")).data;
  assert.equal(first.logos.length, 30);
  assert.equal(first.next, first.logos[29].id);
  const second = (await request(alice, "catalog", { after: first.next })).data;
  assert.equal(second.next, null);
  assert.deepEqual(second.logos.map(logo => logo.id), [id(37), id(38), id(39)]);
});

test("duplicate, quota, and database failures return safe messages without internal details", async () => {
  const { request, state } = setup();
  const fields = { name: "Shop", image: await sample() };
  state.error = { code: "23505", message: "Sensitive names" };
  assert.equal((await request(alice, "submit", fields)).code, 409);
  assert.equal((await request(owner, "approve", { id: id(10) })).code, 409);
  state.error = { code: "P0001", message: "logo_submission_limit" };
  assert.equal((await request(alice, "submit", fields)).code, 429);
  state.error = { code: "XX", message: "Sensitive database error" };
  for (const [action, args] of [["submit", fields], ["catalog", {}], ["approve", { id: id(10) }]]) {
    const result = await request(owner, action, args);
    assert.equal(result.code, 500);
    assert.doesNotMatch(JSON.stringify(result.data), /Sensitive|database error/);
  }
});
