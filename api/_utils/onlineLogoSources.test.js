const assert = require("node:assert/strict");
const { test } = require("node:test");
const sharp = require("sharp");

const SIMPLE = "https://cdn.jsdelivr.net/npm/simple-icons@latest";
const DASHBOARD = "https://raw.githubusercontent.com/homarr-labs/dashboard-icons/main";
const si = SIMPLE + "/data/simple-icons.json";
const di = DASHBOARD + "/metadata.json";
const svg = '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>Example</title><path d="M2 2h20v20H2z"/></svg>';
const example = { title: "Example", slug: "example", hex: "EB2340", source: "https://unused.example.org/logo" };
const png = sharp({ create: { width: 10, height: 20, channels: 3, background: "#9caabc" } }).png().toBuffer();

function fixture(t, responses) {
  const calls = [];
  const cleaned = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({ url, options });
    if (!Object.hasOwn(responses, url)) throw new Error("Unexpected request");
    const body = await responses[url];
    if (body instanceof Response) return body;
    if (body instanceof Error) throw body;
    return new Response(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  async function cleanLogo(image) {
    cleaned.push(image);
    const input = Buffer.from(image.split(",")[1], "base64");
    const codec = sharp(input);
    assert.equal((await codec.metadata()).format, "png");
    return (await codec.resize(128, 128).png().toBuffer()).toString("base64");
  }
  const filename = require.resolve("./onlineLogoSources");
  delete require.cache[filename];
  const { searchOnlineLogos, resolveOnlineLogo } = require(filename);
  return {
    calls, cleaned,
    search: query => searchOnlineLogos(query, cleanLogo),
    resolve: id => resolveOnlineLogo(id, cleanLogo),
  };
}

test("public catalogs receive no search text and the same cleaned artwork survives selection", async t => {
  const f = fixture(t, {
    [si]: [{ ...example, aliases: { aka: ["Private Search"] } }],
    [di]: { example: { aliases: ["private search"] }, other: { aliases: ["private search notes"] } },
    [SIMPLE + "/icons/example.svg"]: svg,
    [DASHBOARD + "/png/example.png"]: png,
  });
  const [results, again] = await Promise.all([f.search("Private Search"), f.search("private-search")]);
  assert.deepEqual(again, results);
  assert.deepEqual(results.map(row => row.id), ["di-example", "si-example"]);
  assert.deepEqual(results.map(row => row.source), ["Dashboard Icons", "Simple Icons"]);
  for (const row of results) {
    assert.equal(row.name, "Example");
    assert.match(row.image, /^data:image\/png;base64,iVBORw0KGgo/);
    assert.deepEqual(await f.resolve(row.id), row);
  }
  assert.equal(f.cleaned.length, 2);
  assert.equal(f.calls.length, 4);
  assert.deepEqual(f.calls.map(call => call.url).sort(), [
    di, si, SIMPLE + "/icons/example.svg", DASHBOARD + "/png/example.png",
  ].sort());
  for (const { options } of f.calls) {
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test("invalid input never causes a provider call and resolution requires a catalog record", async t => {
  const f = fixture(t, { [si]: [example, { ...example, slug: "../other" }] });
  for (const query of ["", " ", "123456789", "person@example.org", "https://example.org", null]) {
    assert.deepEqual(await f.search(query), []);
  }
  for (const id of ["si-../other", "si-Foo", "di-abc.png", "https://example.org", "no-other", null]) {
    assert.equal(await f.resolve(id), null);
  }
  assert.equal(f.calls.length, 0);
  assert.equal(await f.resolve("si-other"), null);
  assert.deepEqual(f.calls.map(call => call.url), [si]);
});

test("one offline provider still allows local prefix matches with at most six downloads", async t => {
  const data = { [di]: {}, [si]: new Error("offline") };
  for (let n = 1; n <= 12; n++) {
    data[di]["store-" + n] = { aliases: [] };
    data[DASHBOARD + "/png/store-" + n + ".png"] = png;
  }
  const f = fixture(t, data);
  assert.equal((await f.search("store")).length, 6);
  assert.equal(f.calls.length, 8);
  assert.deepEqual(await f.search("another place"), []);
  assert.equal(f.calls.length, 8);
});

test("reject changes to icon format and never decode remote markup or alternate file types", async t => {
  const f = fixture(t, {
    [si]: [
      example, { ...example, slug: "wide" }, { ...example, slug: "extra" },
      { ...example, slug: "badcolor", hex: "nonhex" },
    ],
    [di]: { example: { aliases: [] } },
    [SIMPLE + "/icons/example.svg"]: svg.replace("h20", "other"),
    [SIMPLE + "/icons/wide.svg"]: svg.replace("0 0 24 24", "0 0 60 60"),
    [SIMPLE + "/icons/extra.svg"]: svg.replace("</svg>", "<g/></svg>"),
    [DASHBOARD + "/png/example.png"]: svg,
  });
  assert.equal(await f.resolve("si-badcolor"), null);
  await assert.rejects(f.search("example"), /unavailable/);
  assert.equal(f.calls.length, 6);
  assert.deepEqual(f.cleaned, []);
});

test("limit actual bytes and declared sizes, and surface an outage when neither source is usable", async t => {
  const f = fixture(t, {
    [si]: new Response(JSON.stringify([example]), { headers: { "Content-Length": String(4 * 1024 * 1024) } }),
    [di]: new Response(Buffer.alloc(3 * 1024 * 1024 + 1)),
  });
  await assert.rejects(f.search("example"), /unavailable/);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.cleaned, []);
});

test("refresh failure uses a recent catalog for a limited time and then fails closed", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const data = { [si]: [{ ...example, hex: "FFFFFF" }], [SIMPLE + "/icons/example.svg"]: svg };
  const f = fixture(t, data);
  const image = await f.resolve("si-example");
  const rgba = await sharp(Buffer.from(image.image.split(",")[1], "base64")).ensureAlpha().raw().toBuffer();
  assert.ok(rgba[128 * 64 * 4 + 4 * 4] < 60, "light brand has a contrasting background");
  assert.equal(rgba[(128 * 64 + 64) * 4], 255);
  now += 7 * 3600000;
  data[si] = new Error("offline");
  assert.deepEqual(await f.resolve("si-example"), image);
  now += 48 * 3600000;
  await assert.rejects(f.resolve("si-example"), /unavailable/);
});
