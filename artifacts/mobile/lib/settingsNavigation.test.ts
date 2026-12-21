import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { ModuleKind, transpileModule } from "typescript";
import { createSettingsRestoreGuard, desktopSettingsDestination, requestedSettingsSection, restoreSavedSettingsSection, settingsSectionOwnsPathname } from "./settingsNavigation";

type Section = "overview" | "household" | "money";

test("mobile and desktop security settings link to existing verified deletion screen", () => {
  const entry = readFileSync("components/AccountDeletionSetting.tsx", "utf8");
  assert.match(entry, /router.push\("\/delete-account" as never\)/);
  assert.match(entry, /accessibilityRole="button"/);
  assert.match(entry, /accessibilityLabel="Delete account"/);
  assert.match(entry, /minHeight: 64/);
  assert.doesNotMatch(entry, /deleteFlowLedgerAccount|supabase|signOut|fetch\(/);
  for (const path of ["app/(tabs)/more.tsx", "components/desktop/DesktopSettingsPage.tsx"]) {
    assert.match(readFileSync(path, "utf8"), /<BiometricLockSettings[^>]*\/>\s*<AccountDeletionSetting \/>/);
  }
  const deletion = readFileSync("app/delete-account.tsx", "utf8");
  assert.match(deletion, /confirmation.trim\(\) !== "DELETE"/);
  assert.match(deletion, /verify your identity/);
});
const isSection = (value: unknown): value is Section => ["overview", "household", "money"].includes(String(value));

test("explicit empty section means overview, while only absence allows saved restoration", () => {
  assert.equal(requestedSettingsSection("", undefined, "?section=household"), "overview");
  assert.equal(requestedSettingsSection([""], "money"), "overview");
  assert.equal(requestedSettingsSection("household", "money"), "household");
  assert.equal(requestedSettingsSection(undefined, "money", "?section=household"), "money");
  assert.equal(requestedSettingsSection(undefined, undefined, "?section="), "overview");
  assert.equal(requestedSettingsSection(undefined, undefined, "?section=household"), "household");
  assert.equal(requestedSettingsSection(undefined, undefined, "?other=value"), undefined);
  assert.equal(requestedSettingsSection(undefined, undefined), undefined);
});

test("absent-route preference restoration handles valid, invalid, and rejected reads", async () => {
  const applied: Section[] = [];
  const restore = (read: () => Promise<{ settingsSection?: string }>) => restoreSavedSettingsSection({
    read, isCurrent: () => true, isSection, apply: section => applied.push(section), overview: "overview",
  });
  await restore(async () => ({ settingsSection: "household" }));
  await restore(async () => ({ settingsSection: "unknown" }));
  await restore(async () => { throw new Error("storage unavailable"); });
  assert.deepEqual(applied, ["household", "overview", "overview"]);
});

for (const newerEvent of ["Back", "new section", "scope switch", "route change", "unmount"] as const) {
  test(`late saved household cannot override ${newerEvent}`, async () => {
    const guard = createSettingsRestoreGuard();
    const generation = guard.begin();
    let active = true;
    let currentRequest = "user-a:household-a:absent";
    const capturedRequest = currentRequest;
    let finish!: (value: { settingsSection?: string }) => void;
    const pending = new Promise<{ settingsSection?: string }>(resolve => { finish = resolve; });
    const applied: Section[] = [];
    const restoring = restoreSavedSettingsSection({
      read: () => pending,
      isCurrent: () => active && guard.isCurrent(generation) && currentRequest === capturedRequest,
      isSection, apply: section => applied.push(section), overview: "overview",
    });
    if (newerEvent === "Back" || newerEvent === "new section") guard.invalidate();
    if (newerEvent === "scope switch") currentRequest = "user-b:household-b:absent";
    if (newerEvent === "route change") currentRequest = "user-a:household-a:money";
    if (newerEvent === "unmount") active = false;
    finish({ settingsSection: "household" });
    await restoring;
    assert.deepEqual(applied, []);
  });
}

test("More screen wires explicit overview and invalidates restoration before router navigation", () => {
  const source = readFileSync("app/(tabs)/more.tsx", "utf8");
  const open = source.slice(source.indexOf("const openSettingsSection ="), source.indexOf("useBackDismiss(activeSettingsSection"));
  assert.ok(open.indexOf("settingsRestoreGuard.invalidate()") < open.indexOf("setActiveSettingsSection(sectionId)"));
  assert.match(open, /sectionId === "overview" \? "" : sectionId/);
  assert.match(source, /if \(requestedSection !== undefined\)[\s\S]*?setActiveSettingsSection\(isSettingsSectionId\(requestedSection\) \? requestedSection : "overview"\);\s*return;/);
  assert.match(source, /settingsRequestKeyRef.current === settingsRequestKey/);
  assert.match(source, /return \(\) => \{ active = false; \}/);
});


test("section Back listeners own only their More or dedicated wrapper route", () => {
  for (const initial of [undefined, "accounts", "review", "reports"]) {
    const owner = initial ? `/${initial}` : "/more";
    assert.equal(settingsSectionOwnsPathname(owner, initial), true);
    assert.equal(settingsSectionOwnsPathname(`${owner}/`, initial), true);
    assert.equal(settingsSectionOwnsPathname(`/(tabs)${owner}`, initial), true);
    for (const other of ["/flo", "/monthly", "/bills", ...["/more", "/accounts", "/review", "/reports"].filter(path => path !== owner)])
      assert.equal(settingsSectionOwnsPathname(other, initial), false);
  }
});


test("Back inside the logo library or custom color draft keeps Appearance open", () => {
  const source = readFileSync("app/(tabs)/more.tsx", "utf8");
  const start = source.indexOf("  const logoLibraryActiveRef =");
  const end = source.indexOf("  useEffect(() => {", start);
  assert.ok(start >= 0 && end > start, "The actual custom color and section Back callbacks are present");
  const script = transpileModule(source.slice(start, end), {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  let dismiss!: () => void;
  const opened: string[] = [];
  const browser = { location: { pathname: "/more" }, history: { state: null } };
  const bindings = {
    useRef: (initial: unknown) => ({ current: initial }),
    useCallback: (callback: unknown) => callback,
    useBackDismiss: (active: boolean, callback: () => void) => {
      assert.equal(active, true, "Appearance registers the section Back layer");
      dismiss = callback;
    },
    activeSettingsSection: "appearance",
    settingsRouteActive: true,
    Platform: { OS: "web" },
    window: browser,
    settingsSectionOwnsPathname,
    initialSection: undefined,
    bucketOverlayHistoryRef: { current: { active: false, layers: new Set<string>() } },
    openSettingsSection: (section: string) => opened.push(section),
  };
  const { onCustomColorOverlayChange, onLogoLibraryChange } = new Function(
    ...Object.keys(bindings), `${script}; return { onCustomColorOverlayChange, onLogoLibraryChange };`,
  )(...Object.values(bindings));
  for (let cycle = 0; cycle < 2; cycle++) {
    onLogoLibraryChange(true);
    dismiss();
    assert.equal(opened.length, cycle, "Logo library owns the Back action while open");
    onLogoLibraryChange(false);
    onCustomColorOverlayChange(true);
    dismiss();
    assert.equal(opened.length, cycle, "Back dismissing the draft does not also leave Appearance");
    onCustomColorOverlayChange(false);
    dismiss();
    assert.deepEqual(opened, Array(cycle + 1).fill("overview"), "After editor cleanup, the next Back returns to Settings");
  }
  browser.location.pathname = "/monthly";
  dismiss();
  assert.equal(opened.length, 2, "The old section callback never edits a different route");
});


test("desktop navigation follows the open section when a settings tab is reused", () => {
  assert.equal(desktopSettingsDestination("/accounts"), "accounts");
  assert.equal(desktopSettingsDestination("/review"), "review");
  assert.equal(desktopSettingsDestination("/reports", "goals"), "goals");
  assert.equal(desktopSettingsDestination("/(tabs)/more", ["reports"]), "reports");
  assert.equal(desktopSettingsDestination("/accounts", "household"), "more");
  assert.equal(desktopSettingsDestination("/review", ""), "more");
  assert.equal(desktopSettingsDestination("/transactions", "goals"), null);
});
