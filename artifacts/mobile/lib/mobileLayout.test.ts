import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { nativeTabBarMetrics, webTabBarMetrics, tabBarDisplayLabel, tabBarLabelSize } from "./mobileLayout";

test("tab labels shrink under enlarged-text viewport pressure", () => {
  assert.equal(tabBarLabelSize(240), 8);
  assert.equal(tabBarLabelSize(260), 8);
  assert.equal(tabBarLabelSize(275), 8);
  assert.equal(tabBarLabelSize(300), 8);
  assert.equal(tabBarLabelSize(312), 8);
  assert.equal(tabBarLabelSize(330), 8);
  assert.equal(tabBarLabelSize(340), 10);
  assert.equal(tabBarLabelSize(360), 10);
});

test("long tab labels use readable compact names under zoom pressure", () => {
  assert.equal(tabBarDisplayLabel("Dashboard", 260), "Home");
  assert.equal(tabBarDisplayLabel("Forecast", 260), "Forecast");
  assert.equal(tabBarDisplayLabel("Activity", 260), "Activity");
  assert.equal(tabBarDisplayLabel("Dashboard", 312), "Home");
  assert.equal(tabBarDisplayLabel("Forecast", 330), "Forecast");
  assert.equal(tabBarDisplayLabel("Dashboard", 340), "Dashboard");
  assert.equal(tabBarDisplayLabel("Dashboard", 360), "Dashboard");
});

test("primary tabs mount on first use, retain state, and detach when hidden", () => {
  const tabLayout = readFileSync("app/(tabs)/_layout.tsx", "utf8");

  assert.match(tabLayout, /<Tabs[\s\S]*?detachInactiveScreens\s/);
  assert.match(tabLayout, /freezeOnBlur: !isWeb/);
  assert.match(tabLayout, /lazy: true/);
  assert.doesNotMatch(tabLayout, /lazy: isAdd/);
});

test("the protected workspace cannot publish empty startup badge counts", () => {
  const tabLayout = readFileSync("app/(tabs)/_layout.tsx", "utf8");
  assert.match(
    tabLayout,
    /React\.useEffect\(\(\) => \{\s*if \(!dataUpdatedAt\) return;\s*void syncAppBadge\(notificationCount\)/,
  );
});

test("native tab bar reserves the real Android navigation inset", () => {
  assert.deepEqual(nativeTabBarMetrics(0), { height: 86, paddingBottom: 14 });
  assert.deepEqual(nativeTabBarMetrics(24), { height: 96, paddingBottom: 24 });
  assert.deepEqual(nativeTabBarMetrics(Number.NaN), { height: 86, paddingBottom: 14 });
});

test("native tab layout uses safe-area metrics instead of a fixed height", () => {
  const tabLayout = readFileSync("app/(tabs)/_layout.tsx", "utf8");

  assert.match(tabLayout, /nativeTabBarMetrics\(insets\.bottom\)/);
  assert.match(tabLayout, /height: nativeTabMetrics\.height/);
  assert.match(tabLayout, /paddingBottom: nativeTabMetrics\.paddingBottom/);
  assert.doesNotMatch(tabLayout, /height: 86,\s*paddingTop: 6,\s*paddingBottom: 14/);
});

test("native Activity and Flo overlays reserve Android system insets", () => {
  const activity = readFileSync("components/ActivityScreen.tsx", "utf8");
  const flo = readFileSync("app/(tabs)/flo.tsx", "utf8");

  assert.match(activity, /Math\.max\(insets\.top, 28\)/);
  assert.match(activity, /paddingTop: activityTopInset \+ 12 \+ webTopPad/);
  assert.match(flo, /paddingBottom: Math\.max\(insets\.bottom, 16\)/);
  assert.match(flo, /maxHeight: "100%"/);
  assert.match(flo, /contentContainerStyle=\{styles\.aiConsentContent\}/);
});

test("dashboard flip faces expose the web backdrop and stay opaque during native rotation", () => {
  const dashboard = readFileSync("app/(tabs)/index.tsx", "utf8");

  assert.match(dashboard, /const heroSurface = Platform\.OS === "web"\s*\? "transparent"/);
  assert.match(dashboard, /c\.isDark\s*\? "#050816"/);
  assert.equal((dashboard.match(/backgroundColor: heroSurface/g) ?? []).length, 2);
});

test("web navigation keeps a full label row above reported iPhone home-indicator space", () => {
  assert.deepEqual(webTabBarMetrics(0, true), { height: 84, paddingTop: 8, paddingBottom: 12 });
  assert.deepEqual(webTabBarMetrics(34, true), { height: 106, paddingTop: 8, paddingBottom: 34 });
  assert.deepEqual(webTabBarMetrics(Number.NaN, true), webTabBarMetrics(0, true));
  assert.deepEqual(webTabBarMetrics(-4, true), webTabBarMetrics(0, true));
  assert.deepEqual(webTabBarMetrics(0, false), { height: 82, paddingTop: 8, paddingBottom: 10 });
  const layout = readFileSync("app/(tabs)/_layout.tsx", "utf8");
  assert.match(layout, /tabBarShowLabel: true/);
  assert.match(layout, /tabBarLabelPosition: isWeb \? "below-icon" : undefined/);
  assert.match(layout, /isWeb \? \{ lineHeight: 12, minHeight: 12, flexShrink: 0 \}/);
});
