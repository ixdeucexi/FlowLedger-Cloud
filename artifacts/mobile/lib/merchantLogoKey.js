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
  "AAA Insurance", "Adobe", "ADP", "Aetna", "Aflac", "Allstate", "Amazon",
  "American Express", "American Family Insurance", "Amica", "Apple", "Apple Music",
  "Auto-Owners Insurance", "Bank of America", "Blue Cross Blue Shield", "Capital One",
  "Cash App", "Chase", "ChatGPT", "Cigna", "Costco", "Delta Dental", "Discover",
  "Disney+", "Erie Insurance", "Farmers Insurance", "GEICO", "Globe Life", "Google",
  "Guardian Life", "Hulu", "Humana", "Kaiser Permanente", "Lemonade Insurance",
  "Liberty Mutual", "MassMutual", "MetLife", "Mutual of Omaha", "National General",
  "Nationwide", "Netflix", "New York Life", "Northwestern Mutual", "PayPal", "Peacock",
  "Prime Video", "Progressive", "Shell", "Spotify", "Starbucks", "State Farm", "T-Mobile",
  "Target", "Tesla", "The General Insurance", "The Hartford", "Travelers", "Uber",
  "Uber Eats", "UnitedHealthcare", "USAA", "Venmo", "Walmart", "Wells Fargo",
  "Whole Foods", "YMCA", "YouTube",
]);

module.exports = { merchantLogoKey, BUILT_IN_MERCHANT_NAMES };
