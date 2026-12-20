import assert from "node:assert/strict";
import test from "node:test";
import { merchantLogoKey, BUILT_IN_MERCHANT_NAMES } from "./merchantLogoKey";
import { merchantForLabel } from "./merchantArtwork";

test("community logos match a whole business name without fuzzy or substring matching", () => {
  assert.equal(merchantLogoKey("  O’Brien’s   Auto-Shop "), "obriens auto shop");
  assert.equal(merchantLogoKey("O'Brien's Auto Shop"), "obriens auto shop");
  assert.equal(merchantLogoKey("Café"), merchantLogoKey("Cafe\u0301"));
  assert.equal(merchantLogoKey("東京電力"), "東京電力");
  assert.notEqual(merchantLogoKey("Blue Sky"), merchantLogoKey("Blue Sky Insurance"));
  assert.notEqual(merchantLogoKey("City Water"), merchantLogoKey("City Water - saving"));
});

test("ignore likely contact info, identifiers, unsafe labels, and invalid names", () => {
  for (const name of [undefined, null, "", " ", "-", "S", "   # #", "1 2 3", "Blue\nShop", "Shop\u202e",
    "City Water 12345", "Blue (555) 123-4567", "me@example.net", "www.example.net",
    "https://example.net/main", "Store.xyz", "Shop <b>", "a".repeat(61)]) {
    assert.equal(merchantLogoKey(name), "", name ?? "blank");
  }
});

test("the built-in browser lists each locally supported merchant once", () => {
  const ids = BUILT_IN_MERCHANT_NAMES.map(merchantForLabel);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, BUILT_IN_MERCHANT_NAMES.length);
  assert.ok(BUILT_IN_MERCHANT_NAMES.every(merchantLogoKey));
});
