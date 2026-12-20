const { merchantLogoKey } = require("../../artifacts/mobile/lib/merchantLogoKey");

const TABLE = "merchant_logo_submissions";
const PAGE_SIZE = 30;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const MAX_UPLOAD = 2 * 1024 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;
const PNG_HEADER = Buffer.from("89504e470d0a1a0a", "hex");

function invalid(res) {
  return res.status(400).json({ error: "LOGO_INVALID", message: "Check the logo request and try again." });
}

// Only send recognized raster formats to the decoder. Some PNG decoders
// silently return the first frame of an animation without reporting pages.
function staticImage(bytes, format) {
  if (format === "jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (format === "webp") {
    return bytes.toString("latin1", 0, 4) === "RIFF"
      && bytes.toString("latin1", 8, 12) === "WEBP"
      && !(bytes.toString("latin1", 12, 16) === "VP8X" && (bytes[20] & 2));
  }
  if (!bytes.subarray(0, 8).equals(PNG_HEADER)) return false;
  for (let pos = 8; pos + 12 <= bytes.length; pos += bytes.readUInt32BE(pos) + 12) {
    const chunk = bytes.toString("latin1", pos + 4, pos + 8);
    if (chunk === "acTL") return false;
    if (chunk === "IEND") return true;
  }
  return false;
}

async function cleanLogo(image) {
  if (typeof image !== "string" || image.length > Math.ceil(MAX_UPLOAD / 3) * 4 + 24) return null;
  const prefix = /^data:image\/(jpeg|png|webp);base64,/.exec(image);
  if (!prefix) return null;
  const encoded = image.slice(prefix[0].length);
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > MAX_UPLOAD || bytes.toString("base64") !== encoded
      || !staticImage(bytes, prefix[1])) return null;

  // Load the native codec only on submission. Re-encoding strips the original
  // metadata, including EXIF location, before the first database write.
  const sharp = require("sharp");
  try {
    const input = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "warning" });
    const { format, width, height, pages } = await input.metadata();
    if (format !== prefix[1] || !width || !height || width > 8192 || height > 8192 || pages > 1) return null;
    const png = await input.autoOrient()
      .resize(128, 128, { fit: "contain", background: "transparent" })
      .png({ palette: true, colours: 256, effort: 3 })
      .toBuffer();
    return png.length <= 48 * 1024 ? png.toString("base64") : null;
  } catch {
    return null;
  }
}

async function listLogos(db, userId, { action, after }, res) {
  if (after != null && (typeof after !== "string" || !UUID.test(after))) return invalid(res);
  let query = db.from(TABLE).select("id,merchant_name,image_base64,status,created_at");
  if (action === "logo_mine") query = query.eq("submitted_by", userId);
  else query = query.eq("status", action === "logo_queue" ? "pending" : "approved");
  if (after != null) query = query.gt("id", after);
  const { data, error } = await query.order("id", { ascending: true }).limit(PAGE_SIZE + 1);
  if (error) throw error;
  const logos = data.slice(0, PAGE_SIZE).map(row => ({
    id: row.id,
    name: row.merchant_name,
    image: row.image_base64 ? "data:image/png;base64," + row.image_base64 : null,
    status: row.status,
    createdAt: row.created_at,
  }));
  return res.status(200).json({ ok: true, logos, next: data.length > PAGE_SIZE ? logos.at(-1).id : null });
}

async function submitLogo(db, userId, { name, image }, res) {
  const key = typeof name === "string" && merchantLogoKey(name);
  if (!key) {
    return res.status(400).json({ error: "LOGO_NAME_INVALID", message: "Enter only the business name, 2 to 60 characters." });
  }
  const imageBase64 = await cleanLogo(image);
  if (!imageBase64) {
    return res.status(400).json({ error: "LOGO_IMAGE_INVALID", message: "Choose a still PNG, JPEG or WebP logo up to 2 MB and 16 megapixels." });
  }
  const { error } = await db.from(TABLE).insert({
    submitted_by: userId, merchant_name: name.normalize("NFKC").trim(), merchant_key: key, image_base64: imageBase64, status: "pending",
  });
  if (error?.code === "P0001" && error.message === "logo_submission_limit") {
    return res.status(429).json({ error: "LOGO_LIMIT", message: "You can have 5 pending logos and submit up to 10 per day. Try again later." });
  }
  if (error?.code === "23505") {
    return res.status(409).json({ error: "LOGO_DUPLICATE", message: "You already have a logo waiting for review for this business." });
  }
  if (error) throw error;
  return res.status(201).json({ ok: true });
}

const transitions = {
  logo_approve: "approved",
  logo_reject: "rejected",
  logo_remove: "removed",
  logo_withdraw: "withdrawn",
};

async function changeLogo(db, userId, { id, action }, res) {
  if (typeof id !== "string" || !UUID.test(id)) return invalid(res);
  const status = transitions[action];
  const changes = { status };
  if (status !== "approved") changes.image_base64 = null;
  if (status !== "withdrawn") {
    changes.reviewed_by = userId;
    changes.reviewed_at = new Date().toISOString();
  }

  // Check ownership and state in the write itself. A withdrawal and review
  // cannot both succeed, even if both requests saw a pending image.
  let query = db.from(TABLE).update(changes).eq("id", id)
    .eq("status", status === "removed" ? "approved" : "pending");
  if (status === "withdrawn") query = query.eq("submitted_by", userId);
  const { data, error } = await query.select("id").maybeSingle();
  if (error?.code === "23505") {
    return res.status(409).json({ error: "LOGO_DUPLICATE", message: "This business already has an approved logo. Remove it before approving a replacement." });
  }
  if (error) throw error;
  if (!data) return res.status(409).json({ error: "LOGO_CHANGED", message: "This logo is no longer available for that action. Refresh the library." });
  return res.status(200).json({ ok: true });
}

async function manageMerchantLogos(db, user, body, res) {
  if (!user?.id || user.is_anonymous) {
    return res.status(403).json({ error: "LOGO_ACCOUNT_REQUIRED", message: "Sign in to your FlowLedger account to access the logo library." });
  }
  const { action } = body;
  if (["logo_online_search", "logo_online_use", "logo_online_load"].includes(action)) {
    return require("./onlineLogoLibrary").onlineLogoRequest(db, user.id, body, res, cleanLogo);
  }
  const list = ["logo_catalog", "logo_mine", "logo_queue"].includes(action);
  if (!list && action !== "logo_submit" && !Object.hasOwn(transitions, action)) return invalid(res);
  const fields = list ? ["action", "after"] : action === "logo_submit" ? ["action", "name", "image"] : ["action", "id"];
  if (Object.keys(body).some(field => !fields.includes(field))) return invalid(res);

  if (["logo_queue", "logo_approve", "logo_reject", "logo_remove"].includes(action)) {
    const { data, error } = await db.from("feedback_admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (data?.user_id !== user.id) return res.status(403).json({ error: "LOGO_ADMIN_REQUIRED", message: "Only an admin can review shared logos." });
  }
  if (list) return listLogos(db, user.id, body, res);
  if (action === "logo_submit") return submitLogo(db, user.id, body, res);
  return changeLogo(db, user.id, body, res);
}

module.exports = { manageMerchantLogos };
