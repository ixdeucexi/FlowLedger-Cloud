export const SPENDING_BUCKETS_ROUTE = { pathname: "/(tabs)/more", params: { section: "buckets" } } as const;

/** Empty is an explicit Back-to-Settings request, not a missing preference. */
export function requestedSettingsSection(
  routeSection: string | string[] | undefined,
  initialSection: string | undefined,
  browserSearch?: string,
): string | undefined {
  const routeValue = Array.isArray(routeSection) ? routeSection[0] : routeSection;
  const requested = routeValue ?? initialSection;
  if (requested !== undefined) return requested === "" ? "overview" : requested;
  if (browserSearch !== undefined) {
    const browserValue = new URLSearchParams(browserSearch).get("section");
    if (browserValue !== null) return browserValue === "" ? "overview" : browserValue;
  }
  return undefined;
}

// Several desktop links share MoreScreen. Its directory changes the section
// in place, so the current subsection takes priority over the original tab.
export function desktopSettingsDestination(pathname: string, routeSection?: string | string[]) {
  const route = pathname.replace(/^\/(?:\(tabs\)\/)?/, "").replace(/\/$/, "");
  if (route !== "more" && route !== "reports" && route !== "accounts" && route !== "review") return null;
  const section = requestedSettingsSection(routeSection, route);
  if (section === "reports" || section === "accounts" || section === "review" || section === "goals") return section;
  return "more";
}

export function createSettingsRestoreGuard() {
  let generation = 0;
  return {
    invalidate() { generation += 1; },
    begin() { generation += 1; return generation; },
    isCurrent(expected: number) { return generation === expected; },
  };
}

/** Never let a late preference read override newer navigation or identity. */
export async function restoreSavedSettingsSection<T extends string>({
  read,
  isCurrent,
  isSection,
  apply,
  overview,
}: {
  read: () => Promise<{ settingsSection?: string }>;
  isCurrent: () => boolean;
  isSection: (value: unknown) => value is T;
  apply: (section: T) => void;
  overview: T;
}) {
  let saved: unknown;
  try { saved = (await read()).settingsSection; } catch { saved = undefined; }
  if (isCurrent()) apply(isSection(saved) ? saved : overview);
}

/** More and its dedicated wrappers may stay mounted behind another tab.
 * Browser traversal must never let their old section listener edit that tab. */
export function settingsSectionOwnsPathname(pathname: string, initialSection?: string): boolean {
  const owner = initialSection === "accounts" || initialSection === "review" || initialSection === "reports"
    ? `/${initialSection}`
    : "/more";
  const normalized = pathname.replace(/^\/\(tabs\)(?=\/|$)/, "").replace(/\/+$/, "");
  return normalized === owner;
}
