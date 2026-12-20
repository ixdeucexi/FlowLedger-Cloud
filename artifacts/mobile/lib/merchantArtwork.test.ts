import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { categoryArtwork, merchantForLabel } from "./merchantArtwork";

test("merchant artwork respects service names, common statement descriptions and punctuation", () => {
  for (const [label, expected] of Object.entries({
    " NETFLIX.COM ": "netflix", "POS DEBIT Spotify USA": "spotify", "PayPal *NETFLIX": "netflix",
    "UBER *TRIP": "uber", "Uber Eats": "ubereats", "APPLE.COM/BILL": "apple",
    "Apple Music": "applemusic", "Disney+": "disneyplus", "GOOGLE *YouTube TV": "youtube",
    "Amazon Prime Video": "primevideo", "AMZN Mktp US": "amazon", "Tesla": "tesla",
    "YMCA After School": "ymca", "T-Mobile": "tmobile", "State Farm": "statefarm",
  })) assert.equal(merchantForLabel(label), expected, label);
});

test("ordinary labels, partial names, and unknown merchants do not borrow another logo", () => {
  for (const label of [null, "", "Apple Orchard", "Netflixish", "Spotifyish", "Prime", "Target Savings",
    "Disney World", "Discover Books", "Chase Taylor", "Shell Beach", "My Netflix replacement", "https://example.com/spotify",
    "Peacock Plumbing", "Uberman", "Credit card", "Utilities", "Paycheck"]) {
    assert.equal(merchantForLabel(label), undefined, String(label));
  }
});

test("category artwork stays useful for unrecognized names and honors payment types", () => {
  assert.deepEqual(categoryArtwork("Local company", "Utilities", "bill"), ["zap", "gold"]);
  assert.deepEqual(categoryArtwork("Water bill", "Utilities", "bill"), ["droplet", "blue"]);
  assert.deepEqual(categoryArtwork("Car insurance", "Other", "bill"), ["shield", "violet"]);
  assert.deepEqual(categoryArtwork("Auto Loan", "Debt", "debt"), ["truck", "blue"]);
  assert.deepEqual(categoryArtwork("Rent", "Housing", "transfer"), ["repeat", "green"]);
  assert.deepEqual(categoryArtwork("City Market", "Groceries", "expense"), ["shopping-cart", "sage"]);
  assert.deepEqual(categoryArtwork("Paycheck", "Pay", "income"), ["briefcase", "green"]);
  assert.deepEqual(categoryArtwork(null, null, "debt"), ["credit-card", "blue"]);
  assert.equal(categoryArtwork(null, null, "expense"), undefined);
});

test("each logo is an app asset with a recorded HTTPS source and a working local name", () => {
  const dir = "assets/merchants";
  const sources = JSON.parse(readFileSync(dir + "/sources.json", "utf8")) as Record<string, string>;
  const component = readFileSync("components/MerchantBadge.tsx", "utf8");
  const labels: Record<string, string> = {
    applemusic: "Apple Music", bankofamerica: "Bank of America", disneyplus: "Disney Plus",
    primevideo: "Prime Video", ubereats: "Uber Eats",
  };
  assert.doesNotMatch(component, /https?:|\bfetch\(|\buri:/);
  assert.equal(readdirSync(dir).filter(name => name.endsWith(".png")).length, Object.keys(sources).length);
  for (const [id, url] of Object.entries(sources)) {
    assert.equal(merchantForLabel(labels[id] ?? id), id);
    assert.equal(new URL(url).protocol, "https:");
    assert.ok(component.includes("assets/merchants/" + id + ".png"));
    const image = readFileSync(dir + "/" + id + ".png");
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(image.readUInt32BE(16), image.readUInt32BE(20));
  }
});
