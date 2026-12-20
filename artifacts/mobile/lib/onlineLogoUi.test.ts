import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import ts from "typescript";
import { merchantLogoKey } from "./merchantLogoKey";

const compiled = ts.transpileModule(readFileSync("components/OnlineLogoSearch.tsx", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;
const logo = { name: "DoorDash", source: "Brand directory", image: "PNG data", id: "doordash" };
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function harness(kind: "bill" | "debt" | "library", query = "  DoorDash  ") {
  const stores: any[] = [];
  let cursor = 0;
  let dispose: () => void;
  const auth = { user: { id: "owner", is_anonymous: false }, demoMode: false };
  const calls: unknown[] = [];
  const api = {
    searchOnlineLogos: async (user: string, term: string, signal: AbortSignal) => {
      calls.push(["search", user, term, signal]);
      return [logo];
    },
    submitMerchantLogo: async (...args: unknown[]) => { calls.push(["share", ...args]); },
    saveOnlineLogo: async (...args: unknown[]) => { calls.push(["save", ...args]); return "online:doordash"; },
  };
  const mod: any = {};
  new Function("exports", "require", compiled)(mod, (name: string) => {
    if (name === "react") return {
      ...React,
      useRef(initial: unknown) { const i = cursor++; return stores[i] ??= { current: initial }; },
      useState(initial: unknown) {
        const i = cursor++;
        if (!(i in stores)) stores[i] = initial;
        return [stores[i], (next: any) => { stores[i] = typeof next === "function" ? next(stores[i]) : next; }];
      },
      useLayoutEffect(effect: () => () => void) { dispose ??= effect(); },
    };
    if (name === "react-native") return { Keyboard: { dismiss() {} }, StyleSheet: { create: (s: any) => s }, Image: "Image", ScrollView: "Scroll", ActivityIndicator: "Loading" };
    if (name.endsWith("Feather")) return "Icon";
    if (name.endsWith("PrivacyPrimitives")) return { PrivacyPressable: "Pressable", PrivacyView: "View" };
    if (name.endsWith("AppText")) return { AppText: "Text" };
    if (name.endsWith("useColors")) return { useColors: () => ({}) };
    if (name.endsWith("/lib/api")) return { apiUrl: (path: string) => path };
    if (name.endsWith("merchantLogoApi")) return api;
    if (name.endsWith("merchantLogoKey")) return { merchantLogoKey };
    if (name.endsWith("AuthContext")) return { useAuth: () => auth };
    throw new Error("Unexpected dependency " + name);
  });
  const outer = () => mod.OnlineLogoSearch({
    kind, query, children: "built-in results", disabled: false,
    ...(kind === "library" ? { onSent: () => calls.push("sent") } : { onChoose: (ref: string) => calls.push(ref) }),
  });
  function nodes(value: any): any[] {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value?.props) return [];
    if (typeof value.type === "function") return nodes(value.type(value.props));
    return [value, ...nodes(value.props.children)];
  }
  function button(name: string) {
    cursor = 0;
    return nodes(outer()).find(node => node.props.accessibilityLabel === name)?.props;
  }
  return { button, auth, calls, api, outer, dispose: () => dispose() };
}

test("logo search needs a tap, a business name and a signed-in account", async () => {
  for (const invalid of ["", "a@b.net", "Account 123456", "https://host.tld"]) {
    const { button, calls } = harness("bill", invalid);
    assert.equal(button("Search online").disabled, true);
    button("Search online").onPress();
    assert.deepEqual(calls, []);
  }
  for (const kind of ["bill", "debt"] as const) {
    const { auth, button, outer, calls } = harness(kind);
    auth.demoMode = true;
    assert.equal(button("Search online"), undefined);
    auth.demoMode = false;
    auth.user.is_anonymous = true;
    assert.equal(button("Search online"), undefined);
    auth.user.is_anonymous = false;
    const initial = outer().key;
    auth.user.id = "second";
    assert.notEqual(outer().key, initial);
    const search = button("Search online");
    assert.deepEqual(calls, []);
    search.onPress();
    search.onPress();
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(button("Logo sources and licenses").accessibilityRole, "link");
    assert.deepEqual((calls[0] as unknown[]).slice(0, 3), ["search", "second", "DoorDash"]);
    button("Preview DoorDash from Brand directory").onPress();
    assert.equal(calls.length, 1);
    const save = button("Use on this " + kind);
    save.onPress();
    save.onPress();
    await tick();
    assert.deepEqual(calls.slice(1), [["save", "second", logo], "online:doordash"]);
  }
});

test("only explicit submission sends a selected logo for moderation", async () => {
  const { button, calls } = harness("library");
  button("Search online").onPress();
  await tick();
  button("Preview DoorDash from Brand directory").onPress();
  assert.equal(button("Use on this bill"), undefined);
  assert.equal(calls.length, 1);
  const submit = button("Send for review");
  submit.onPress();
  submit.onPress();
  await tick();
  assert.deepEqual(calls.slice(1), [["share", "owner", logo.name, logo.image], "sent"]);
  assert.equal(button("Send for review"), undefined);
});

test("closing or replacing the search stops in-flight results and late selections", async () => {
  const old = harness("bill");
  old.button("Search online").onPress();
  old.dispose();
  await tick();
  assert.equal((old.calls[0] as AbortSignal[])[3].aborted, true);
  assert.equal(old.button("Preview DoorDash from Brand directory"), undefined);
  const current = harness("bill");
  current.button("Search online").onPress();
  await tick();
  current.button("Preview DoorDash from Brand directory").onPress();
  current.button("Use on this bill").onPress();
  current.dispose();
  await tick();
  assert.equal(current.calls.includes("online:doordash"), false);
});
