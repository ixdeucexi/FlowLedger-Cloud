const assert = require("node:assert/strict");
const test = require("node:test");
const { manageMerchantLogos } = require("./merchantLogos");
const sources = require("./onlineLogoSources");

function setup(actor = "signed-in") {
  const rows = [];
  const id = "55555555-5555-4555-8555-555555555555";
  const db = { from(table) {
    assert.equal(table, "merchant_logo_artwork");
    let match;
    let newRow;
    return {
      select() { return this; },
      eq(key, value) { match = row => row[key] === value; return this; },
      in(key, ids) { return { data: rows.filter(row => ids.includes(row[key])) }; },
      maybeSingle() { return { data: rows.find(match) }; },
      insert(row) { newRow = { id, ...row }; return this; },
      single() { rows.push(newRow); return { data: newRow }; },
    };
  } };
  const request = async body => {
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
    return manageMerchantLogos(db, { id: actor }, body, res);
  };
  return { id, rows, request };
}

test("only verified catalog artwork is cached, and only an explicit reference can retrieve it", async t => {
  const { request, rows, id } = setup();
  const logo = { id: "si-verizon", name: "Verizon", source: "Simple Icons", image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" };
  t.mock.method(sources, "searchOnlineLogos", async query => { assert.equal(query, "Verizon"); return [logo]; });
  t.mock.method(sources, "resolveOnlineLogo", async key => key === logo.id ? logo : null);
  const result = await request({ action: "logo_online_search", query: "Verizon" });
  assert.deepEqual(result.data, { ok: true, logos: [logo] });
  assert.equal(rows.length, 0);
  const saved = await request({ action: "logo_online_use", id: logo.id });
  assert.deepEqual(saved.data, { ok: true, logo: { ...logo, id } });
  await request({ action: "logo_online_use", id: logo.id });
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["fingerprint", "id", "image_base64", "name", "provider_id"]);
  assert.deepEqual((await request({ action: "logo_online_load", ids: [id] })).data.logos, [{ ...logo, id }]);
  assert.equal((await request({ action: "logo_online_use", id: "si-unknown" })).code, 409);
});

test("the lookup API rejects contact info, URLs, images, unbounded reads, extra fields and abusive search rates", async t => {
  const { request, rows, id } = setup("other");
  for (const query of ["me@example.org", "https://example.org", "acct 12345", "", null]) {
    assert.equal((await request({ action: "logo_online_search", query })).code, 400);
  }
  for (const body of [
    { action: "logo_online_use", id: "../icon" }, { action: "logo_online_use", id: "di-foo", image: "user data" },
    { action: "logo_online_search", query: "Grocery", amount: 300 }, { action: "logo_online_load", ids: [] },
    { action: "logo_online_load", ids: Array(31).fill(id) }, { action: "logo_online_load", ids: ["invalid"] },
  ]) assert.equal((await request(body)).code, 400);
  t.mock.method(sources, "searchOnlineLogos", async () => []);
  for (let i = 0; i < 24; i++) assert.equal((await request({ action: "logo_online_search", query: "Grocery" })).code, 200);
  assert.equal((await request({ action: "logo_online_search", query: "Grocery" })).code, 429);
  assert.equal(rows.length, 0);
});
