const { merchantLogoKey } = require("../../artifacts/mobile/lib/merchantLogoKey");

const SIMPLE = "https://cdn.jsdelivr.net/npm/simple-icons@latest";
const DASHBOARD = "https://raw.githubusercontent.com/homarr-labs/dashboard-icons/main";
const ID = /^(si|di)-[a-z0-9][a-z0-9_-]{0,79}$/;
const PNG = "data:image/png;base64,";
const HOUR = 3_600_000;
const catalogs = new Map();
const artwork = new Map();
const fetching = new Map();

function unavailable() {
  return new Error("Online logos are unavailable. Please try again.");
}

// Only the two public catalogs and the exact files they list go over the
// network. No user-entered text, merchant URLs, redirects or account details.
async function download(url, limit) {
  const response = await fetch(url, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(3500),
  });
  if (!response.ok || response.redirected || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw unavailable();
  }
  const chunks = [];
  let bytes = 0;
  // Count decompressed bytes too. Breaking out cancels the response stream.
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw unavailable();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

function entry(source, slug, name, aliases, hex) {
  const id = source + "-" + slug;
  if (!ID.test(id) || !merchantLogoKey(name)) return null;
  const keys = [...new Set([name, slug, ...aliases].map(merchantLogoKey).filter(Boolean))];
  return { id, name, slug, hex, keys, source: source === "si" ? "Simple Icons" : "Dashboard Icons" };
}

function simpleEntry(row) {
  if (typeof row?.slug !== "string" || typeof row.title !== "string" ||
      typeof row.hex !== "string" || !/^[a-f0-9]{6}$/i.test(row.hex)) return null;
  const { aka, old, loc, dup } = row.aliases ?? {};
  const list = values => Array.isArray(values) ? values.slice(0, 8) : [];
  return entry("si", row.slug, row.title, [
    ...list(aka), ...list(old), ...list(dup).map(item => item?.title),
    ...Object.values(loc && typeof loc === "object" ? loc : {}).slice(0, 8),
  ], row.hex);
}

function dashboardEntry([slug, row]) {
  if (!row || !Array.isArray(row.aliases)) return null;
  const aliases = row.aliases.slice(0, 10);
  // Preserve brand capitalization when available, e.g. OpenAI.
  const title = aliases.find(a => typeof a === "string" && a.toLowerCase() === slug && /[A-Z]/.test(a))
    ?? slug.replace(/[-_]/g, " ").replace(/\b[a-z]/g, ch => ch.toUpperCase());
  return entry("di", slug, title, aliases);
}

async function loadCatalog(source) {
  const simple = source === "si";
  const bytes = await download(simple ? SIMPLE + "/data/simple-icons.json" : DASHBOARD + "/metadata.json", 3 * 1024 * 1024);
  const data = JSON.parse(bytes.toString("utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data) !== simple) throw unavailable();
  const rows = simple ? data : Object.entries(data);
  if (rows.length > 20000) throw unavailable();
  const result = new Map();
  for (const item of rows) {
    const logo = simple ? simpleEntry(item) : dashboardEntry(item);
    if (logo) result.set(logo.id, logo);
  }
  if (!result.size) throw unavailable();
  return result;
}

// Coalesce concurrent refreshes. A temporary outage can use a recent catalog,
// but never overwrite it with an empty or malformed response.
async function catalog(source) {
  const cache = catalogs.get(source) ?? {};
  if (cache.expires > Date.now()) return cache.rows;
  if (cache.pending) return cache.pending;
  if (cache.retry > Date.now()) throw unavailable();
  cache.pending = loadCatalog(source).then(rows => {
    cache.rows = rows;
    cache.loaded = Date.now();
    cache.expires = cache.loaded + 6 * HOUR;
    return rows;
  }).catch(() => {
    if (!cache.rows || Date.now() - cache.loaded >= 48 * HOUR) {
      cache.retry = Date.now() + 10_000;
      throw unavailable();
    }
    cache.expires = Date.now() + 60_000;
    return cache.rows;
  }).finally(() => { delete cache.pending; });
  catalogs.set(source, cache);
  return cache.pending;
}

async function simplePng({ slug, hex }) {
  const raw = (await download(SIMPLE + "/icons/" + slug + ".svg", 64 * 1024)).toString("utf8").trim();
  // Simple Icons publishes one monochrome path in a 24-unit view box. Only
  // that path's coordinates and commands can enter our own fixed template.
  // Never give a decoder remote SVG elements, titles, attributes or URLs.
  const shape = /^<svg\s+([^<>]{1,256})>\s*(?:<title>[^<>]{0,256}<\/title>\s*)?<path\s+d="([Mm][MmZzLlHhVvCcSsQqTtAa0-9.,+\s-]+)"\s*\/>\s*<\/svg>$/.exec(raw);
  if (!shape || !/(?:^|\s)viewBox="0 0 24 24"(?:\s|$)/.test(shape[1]) || /\d{10}/.test(shape[2])) throw unavailable();
  const [r, g, b] = hex.match(/../g).map(value => parseInt(value, 16));
  const background = r * 299 + g * 587 + b * 114 > 198000 ? "#101828" : "#ffffff";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="-3 -3 30 30">'
    + '<rect x="-3" y="-3" width="30" height="30" rx="6" fill="' + background + '"/>'
    + '<path fill="#' + hex + '" d="' + shape[2] + '"/></svg>';
  return require("sharp")(Buffer.from(svg), { limitInputPixels: 128 * 128 }).png().toBuffer();
}

async function render(logo, cleanLogo) {
  const { id, name, source, slug } = logo;
  const png = logo.hex ? await simplePng(logo) : await download(DASHBOARD + "/png/" + slug + ".png", 1024 * 1024);
  if (png.toString("hex", 0, 8) !== "89504e470d0a1a0a") throw unavailable();
  const encoded = await cleanLogo(PNG + png.toString("base64"));
  if (!encoded) throw unavailable();
  const result = { id, name, source, image: PNG + encoded };
  if (artwork.size >= 128) artwork.delete(artwork.keys().next().value);
  artwork.set(id, { result, expires: Date.now() + 6 * HOUR });
  return result;
}

function imageFor(logo, cleanLogo) {
  const cached = artwork.get(logo.id);
  if (cached?.expires > Date.now()) return cached.result;
  if (!fetching.has(logo.id)) {
    if (fetching.size >= 24) throw unavailable();
    fetching.set(logo.id, render(logo, cleanLogo).finally(() => fetching.delete(logo.id)));
  }
  return fetching.get(logo.id);
}

function relevance(keys, query, compact) {
  let best = 0;
  for (const key of keys) {
    const name = key.replaceAll(" ", "");
    if (name === compact) return 4;
    if (name.startsWith(compact)) best = Math.max(best, 3);
    else if (compact.length >= 3 && key.includes(" " + query)) best = Math.max(best, 2);
    else if (key.length >= 4 && query.startsWith(key + " ")) best = Math.max(best, 1);
  }
  return best;
}

async function searchOnlineLogos(query, cleanLogo) {
  const key = merchantLogoKey(query);
  if (!key) return [];
  const compact = key.replaceAll(" ", "");
  const responses = await Promise.allSettled([catalog("di"), catalog("si")]);
  if (responses.every(r => r.status === "rejected")) throw unavailable();
  const hits = [];
  for (const response of responses) {
    if (response.status !== "fulfilled") continue;
    for (const logo of response.value.values()) {
      const score = relevance(logo.keys, key, compact);
      if (score) hits.push({ logo, score });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.logo.name.length - b.logo.name.length || a.logo.id.localeCompare(b.logo.id));
  // An exact brand name or alias wins over unrelated products that merely
  // mention it, such as “Backstage by Spotify” when looking for Spotify.
  const best = hits[0]?.score;
  const choices = hits.filter(hit => hit.score === best).slice(0, 6);
  const images = await Promise.allSettled(choices.map(async ({ logo }) => imageFor(logo, cleanLogo)));
  const results = images.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
  if (hits.length && !results.length) throw unavailable();
  return results;
}

async function resolveOnlineLogo(id, cleanLogo) {
  if (typeof id !== "string" || !ID.test(id)) return null;
  const row = (await catalog(id.slice(0, 2))).get(id);
  return row ? imageFor(row, cleanLogo) : null;
}

module.exports = { searchOnlineLogos, resolveOnlineLogo };
