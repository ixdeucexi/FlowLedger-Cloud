import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { BUILT_IN_MERCHANT_NAMES } from "./merchantLogoKey";
import { categoryArtwork, merchantForLabel, matchesMerchantSearch } from "./merchantArtwork";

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

test("insurance and subscription marks recognize issuer aliases and statement descriptors", () => {
  for (const [label, expected] of Object.entries({
    "ACH PROG INS PREM": "progressive", "GEICO Auto": "geico", "USAA Insurance": "usaa",
    "American Family Insurance": "amfam", "AmFam": "amfam", "NatGen": "nationalgeneral",
    "LibertyMutual": "libertymutual", "Travelers Home": "travelers", "Farmers Ins": "farmers",
    "Blue Cross and Blue Shield": "bcbs", "BCBS": "bcbs", "BCBSAL": "bcbs", "UHC": "uhc",
    "MyCigna": "cigna", "Auto-Owners Insurance": "autoowners", "NY Life": "newyorklife",
    "OpenAI": "chatgpt", "Chat GPT": "chatgpt", "ChatGPT Plus": "chatgpt",
  })) assert.equal(merchantForLabel(label), expected, label);
  for (const label of ["Farmers Market", "Travelers Rest", "Nationwide Storage", "Progressive Printing",
    "Lemonade stand", "Erie County", "The General Store", "AAA Plumbing", "All State School", "Guardian Pharmacy"]) {
    assert.equal(merchantForLabel(label), undefined, label);
  }
});

test("library and picker find insurance, common abbreviations, and OpenAI by name", () => {
  const search = (term: string) => BUILT_IN_MERCHANT_NAMES.filter(name => matchesMerchantSearch(name, term));
  for (const term of ["Chat GPT", "chatgpt", "Open AI", "OpenAI"]) assert.deepEqual(search(term), ["ChatGPT"]);
  assert.deepEqual(search("bcbs"), ["Blue Cross Blue Shield"]);
  assert.deepEqual(search("amfam"), ["American Family Insurance"]);
  assert.deepEqual(search("UHC"), ["UnitedHealthcare"]);
  const insurers = search("insurance");
  assert.ok(insurers.includes("State Farm") && insurers.includes("GEICO") && insurers.includes("MetLife"));
  assert.ok(!insurers.includes("American Express"));
  assert.ok(matchesMerchantSearch("東京電力", "東京"));
  assert.equal(matchesMerchantSearch("My independent store", "Insurance"), false);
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
  const ids = BUILT_IN_MERCHANT_NAMES.map(merchantForLabel);
  assert.doesNotMatch(component, /https?:|\bfetch\(|\buri:/);
  assert.equal(readdirSync(dir).filter(name => name.endsWith(".png")).length, Object.keys(sources).length);
  for (const [id, url] of Object.entries(sources)) {
    assert.ok(ids.some(merchant => merchant === id), "Missing library name for " + id);
    assert.equal(new URL(url).protocol, "https:");
    assert.ok(component.includes("assets/merchants/" + id + ".png"));
    const image = readFileSync(dir + "/" + id + ".png");
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(image.readUInt32BE(16), image.readUInt32BE(20));
  }
});
