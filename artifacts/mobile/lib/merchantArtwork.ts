/** Display only. These labels never participate in transaction matching or budgeting. */
export type BadgeKind = "bill" | "debt" | "expense" | "income" | "transfer" | "goal";

// Common words such as Farmers and Travelers need an exact name or an
// insurance qualifier. A farmers market should still get its grocery badge.
const insuranceName = (name: string) => new RegExp(
  "^(?:" + name + ")(?:$| (?:ins|insur|insurance|mutual|auto|automobile|car|home|homeowners?|renters?|life|health|dental|premium|policy|payment|pmt)\\b)",
);
const insurers = [
  ["aaa", insuranceName("aaa")],
  ["aetna", /^aetna\b/],
  ["aflac", /^aflac\b/],
  ["allstate", insuranceName("all ?state")],
  ["amfam", insuranceName("am ?fam|american family")],
  ["amica", /^amica\b/],
  ["autoowners", insuranceName("auto ?owners")],
  ["bcbs", /^(?:bcbs(?:al|il|tx|ma|nc|ga|mi|fl)?|blue ?cross (?:and )?blue ?shield)\b/],
  ["cigna", /^(?:my ?)?cigna\b/],
  ["deltadental", /^delta ?dental\b/],
  ["erie", /^erie (?:ins|insurance|indemnity)\b/],
  ["farmers", insuranceName("farmers")],
  ["geico", /^geico\b/],
  ["globe", /^globe ?life\b/],
  ["guardian", /^guardian (?:life|insurance|dental)\b/],
  ["humana", /^(?:my ?)?humana\b/],
  ["kaiser", /^kaiser ?permanente\b/],
  ["lemonade", /^lemonade (?:ins|insurance|renters?|home|pet)\b/],
  ["libertymutual", /^liberty ?mutual\b/],
  ["massmutual", /^(?:mass|massachusetts) ?mutual\b/],
  ["metlife", /^(?:met ?life|metropolitan life)\b/],
  ["mutualomaha", /^mutual of omaha\b/],
  ["nationalgeneral", /^(?:national general|nat ?gen)\b/],
  ["nationwide", insuranceName("nationwide")],
  ["newyorklife", /^(?:new york|ny) ?life\b/],
  ["northwestern", /^northwestern mutual\b/],
  ["progressive", insuranceName("progressive|prog")],
  ["statefarm", /^state ?farm\b/],
  ["general", /^the general (?:ins|insurance|auto)\b/],
  ["hartford", /^(?:the hartford\b|hartford (?:ins|insurance|life|fire)\b)/],
  ["travelers", insuranceName("(?:the )?travelers")],
  ["uhc", /^(?:united ?health ?care|uhc)\b/],
  ["usaa", /^usaa\b/],
] as const;
const insurerIds = new Set<string>(insurers.map(([id]) => id));

// Match whole words at the beginning of a merchant label. Narrower services
// take precedence, and ambiguous common words require a known qualifier.
const merchants = [
  ["netflix", /^netflix\b/],
  ["spotify", /^spotify\b/],
  ["ubereats", /^uber ?eats\b/],
  ["uber", /^uber(?:$| (?:trip|rides?|one|technologies|pending|com)\b)/],
  ["applemusic", /^apple music\b/],
  ["apple", /^(?:apple(?:$| (?:com|tv|store|pay|card|inc|one|icloud|subscriptions?)\b)|icloud\b)/],
  ["disneyplus", /^disney(?: ?plus\b|$)/],
  ["google", /^google(?:$| (?:com|one|play|storage|fi|workspace|cloud|fiber|services)\b)/],
  ["youtube", /^(?:google )?youtube\b/],
  ["primevideo", /^(?:amazon )?prime video\b/],
  ["amazon", /^(?:amazon(?:$| (?:com|prime|mktp|marketplace|music|digital|web services|kids|pay|video|store)\b)|amzn(?:\b|mktp\b)|amznprime\b)/],
  ["tesla", /^tesla\b/],
  ["ymca", /^(?:the )?ymca\b/],
  ["peacock", /^peacock(?:$| ?tv\b| (?:streaming|premium|subscription)\b)/],
  ["hulu", /^hulu\b/],
  ["walmart", /^(?:wal ?mart|wm supercenter)\b/],
  ["target", /^target(?:$| (?:com|store|debit|credit|redcard|circle|\d+)\b)/],
  ["wholefoods", /^(?:whole foods|wholefoods)\b/],
  ["starbucks", /^starbucks\b/],
  ["costco", /^costco\b/],
  ["tmobile", /^t ?mobile\b/],
  ["paypal", /^pay ?pal\b/],
  ["cashapp", /^cash ?app\b/],
  ["venmo", /^venmo\b/],
  ["chatgpt", /^(?:open ?ai|chat ?gpt)\b/],
  ["adobe", /^adobe(?:$| (?:inc|creative|photoshop|illustrator|acrobat|com|systems|cc)\b)/],
  ["chase", /^(?:jp ?morgan )?chase(?:$| (?:card|credit|bank|auto|mortgage|sapphire|freedom|payment|visa)\b)/],
  ["capitalone", /^(?:capital ?one|cap ?one)\b/],
  ["amex", /^(?:american express|amex)\b/],
  ["discover", /^discover(?:$| (?:card|credit|bank|it|epayment|payment|personal|student|financial)\b)/],
  ["bankofamerica", /^(?:bank of america|bofa|bkofamerica)\b/],
  ["wellsfargo", /^wells ?fargo\b/],
  ...insurers,
  ["shell", /^shell(?:$| (?:gas|oil|station|service|fuel|\d+)\b)/],
  ["adp", /^adp(?:$| (?:payroll|direct|pay)\b)/],
] as const;

export type MerchantId = (typeof merchants)[number][0];

function normalize(value?: string | null) {
  return (value ?? "").slice(0, 160).toLowerCase()
    .replace(/disney\+/g, "disney plus")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function merchantForLabel(label?: string | null): MerchantId | undefined {
  const value = normalize(label).replace(
    /^(?:(?:pos|purchase|card|debit|checkcard|recurring|payment|bill pay|bill payment|online|ach|pending|www) )+/, "",
  );
  if (!value) return undefined;
  // A processor may prefix the actual merchant, e.g. "PAYPAL *SPOTIFY".
  const vendor = value.replace(/^(?:paypal|sq|tst|ppl) /, "");
  const find = (text: string) => merchants.find(([, match]) => match.test(text))?.[0];
  return find(vendor) ?? (vendor !== value ? find(value) : undefined);
}

/** Catalog search is more permissive than matching a bill to an image. */
export function matchesMerchantSearch(name: string, query: string): boolean {
  const term = query.trim().toLowerCase();
  if (!term || name.toLowerCase().includes(term)) return true;
  const compact = term.replace(/[\s.-]+/g, "");
  if (!compact) return false;
  if (name.toLowerCase().replace(/[\s.-]+/g, "").includes(compact)) return true;
  const id = merchantForLabel(name);
  if (!id) return false;
  if (id === "chatgpt") return "openai".includes(compact) || merchantForLabel(term) === id;
  if (!insurerIds.has(id)) return false;
  return (compact.length >= 3 && "insurance".startsWith(compact)) || merchantForLabel(term) === id;
}

const categories = [
  [/\b(insurance|coverage)\b/, "shield", "violet"],
  [/\b(mortgage|rent|housing|hoa|home)\b/, "home", "blue"],
  [/\b(car|vehicle|auto|automotive|transportation|transport|parking)\b/, "truck", "blue"],
  [/\b(water|sewer)\b/, "droplet", "blue"],
  [/\b(internet|wifi|broadband|cable)\b/, "wifi", "violet"],
  [/\b(phone|mobile|cellular|wireless)\b/, "smartphone", "blue"],
  [/\b(electricity|electric|utilities|utility|power|energy)\b/, "zap", "gold"],
  [/\b(groceries|grocery|supermarket)\b/, "shopping-cart", "sage"],
  [/\b(restaurant|restaurants|food|coffee|dining|lunch|dinner)\b/, "coffee", "gold"],
  [/\b(health|healthcare|medical|pharmacy|dental|doctor|fitness|gym)\b/, "heart", "rose"],
  [/\b(childcare|daycare|kids|family|after school)\b/, "users", "green"],
  [/\b(education|school|student|tuition|college)\b/, "book-open", "blue"],
  [/\b(music|concert)\b/, "music", "violet"],
  [/\b(entertainment|streaming|movies|tv|subscriptions?)\b/, "film", "violet"],
  [/\b(gas|fuel|gasoline)\b/, "droplet", "gold"],
  [/\b(travel|vacation|flights?)\b/, "map-pin", "blue"],
  [/\b(savings?|goals?|emergency)\b/, "umbrella", "green"],
  [/\b(credit card|debt|loan)\b/, "credit-card", "blue"],
  [/\b(shopping|clothing|retail)\b/, "shopping-bag", "rose"],
] as const;

export function categoryArtwork(name: string | null | undefined, category: string | null | undefined, kind: BadgeKind) {
  if (kind === "transfer") return ["repeat", "green"] as const;
  if (kind === "income") return ["briefcase", "green"] as const;
  for (const value of [normalize(name), normalize(category)]) {
    const entry = categories.find(([match]) => match.test(value));
    if (entry) return [entry[1], entry[2]] as const;
  }
  if (kind === "debt") return ["credit-card", "blue"] as const;
  if (kind === "bill") return ["file-text", "gold"] as const;
  if (kind === "goal") return ["target", "green"] as const;
  return undefined;
}
