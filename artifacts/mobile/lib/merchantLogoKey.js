/** Shared by the server and app. This key is only for approved artwork. */
function merchantLogoKey(value) {
  if (typeof value !== "string" || value.length > 240) return "";
  const normalized = value.normalize("NFKC");
  // A business name is public after approval. Reject contact details, links,
  // long numbers and hidden characters rather than quietly sharing them.
  if (/[\p{Cc}\p{Cf}<>@]/u.test(normalized)
    || /(?:https?:|www\.|:\/\/|\.[a-z]{2,}(?:$|[\s/]))/i.test(normalized)
    || normalized.replace(/[^\p{N}]/gu, "").length >= 5) return "";
  const label = normalized.trim();
  if (label.length < 2 || label.length > 60 || !/\p{L}/u.test(label)) return "";
  const key = label.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return key.length >= 2 && key.length <= 60 ? key : "";
}

const BUILT_IN_MERCHANT_NAMES = Object.freeze([
  "Adobe", "ADP", "Amazon", "American Express", "Apple", "Apple Music",
  "Bank of America", "Capital One", "Cash App", "Chase", "ChatGPT", "Costco",
  "Discover", "Disney+", "Google", "Hulu", "Netflix", "PayPal", "Peacock",
  "Prime Video", "Shell", "Spotify", "Starbucks", "State Farm", "Target", "Tesla",
  "T-Mobile", "Uber", "Uber Eats", "Venmo", "Walmart", "Wells Fargo",
  "Whole Foods", "YMCA", "YouTube",
]);

module.exports = { merchantLogoKey, BUILT_IN_MERCHANT_NAMES };
