const { createHash } = require("node:crypto");
const { merchantLogoKey } = require("../../artifacts/mobile/lib/merchantLogoKey");

const table = "merchant_logo_artwork";
const columns = "id,provider_id,name,image_base64";
const providerId = /^(si|di)-[a-z0-9][a-z0-9_-]{0,79}$/;
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prefix = "data:image/png;base64,";
const windows = new Map();

// Bound calls to online catalogs per signed-in user and function instance.
// Displaying already selected artwork never contacts a provider.
function withinLimit(userId) {
  const now = Date.now();
  let window = windows.get(userId);
  if (!window || window.end <= now) {
    if (windows.size >= 5000) windows.delete(windows.keys().next().value);
    window = { count: 0, end: now + 60000 };
    windows.set(userId, window);
  }
  return ++window.count <= 24;
}

function artwork(row) {
  return { id: row.id, name: row.name, image: prefix + row.image_base64,
    source: row.provider_id.startsWith("si-") ? "Simple Icons" : "Dashboard Icons" };
}

async function onlineLogoRequest(db, userId, body, res, cleanLogo) {
  const bad = () => res.status(400).json({ error: "LOGO_INVALID", message: "Check the logo request and try again." });
  if (Object.keys(body).length !== 2) return bad();
  if (body.action === "logo_online_load") {
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 30 ||
        body.ids.some(id => typeof id !== "string" || !uuid.test(id))) return bad();
    const { data, error } = await db.from(table).select(columns).in("id", body.ids);
    if (error) throw error;
    return res.status(200).json({ ok: true, logos: data.map(artwork) });
  }
  const searching = body.action === "logo_online_search";
  if (searching ? !merchantLogoKey(body.query) : body.action !== "logo_online_use" ||
      typeof body.id !== "string" || !providerId.test(body.id)) return bad();
  if (!withinLimit(userId)) return res.status(429).json({ error: "LOGO_LIMIT", message: "Wait a minute before searching again." });
  const { searchOnlineLogos, resolveOnlineLogo } = require("./onlineLogoSources");
  if (searching) {
    const logos = await searchOnlineLogos(body.query, cleanLogo);
    return res.status(200).json({ ok: true, logos });
  }
  // Re-resolve by provider ID. Clients cannot supply an image, URL or label to
  // this cache, and this action never creates a submission or approves artwork.
  const logo = await resolveOnlineLogo(body.id, cleanLogo);
  if (!logo || logo.id !== body.id || !merchantLogoKey(logo.name) || !logo.image.startsWith(prefix)) {
    return res.status(409).json({ error: "LOGO_CHANGED", message: "This logo is unavailable. Search again or choose a different logo." });
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([body.id, logo.name, logo.image])).digest("hex");
  const find = () => db.from(table).select(columns).eq("fingerprint", fingerprint).maybeSingle();
  let result = await find();
  if (!result.error && !result.data) {
    result = await db.from(table).insert({
      fingerprint, provider_id: logo.id, name: logo.name, image_base64: logo.image.slice(prefix.length),
    }).select(columns).single();
    if (result.error?.code === "23505") result = await find();
  }
  if (result.error || !result.data) throw result.error || new Error("Missing artwork");
  return res.status(200).json({ ok: true, logo: artwork(result.data) });
}

module.exports = { onlineLogoRequest };
