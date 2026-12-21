import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { categoryArtwork, merchantForLabel } from "./merchantArtwork";
import { cleanMerchantLabel } from "./transactionMerchant";
import { merchantLogoKey } from "./merchantLogoKey";
import { JsxEmit, ModuleKind, ScriptTarget, transpileModule } from "typescript";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const row = {
  id: first, name: "Northside Water", status: "approved", createdAt: "2026-12-20T00:00:00Z",
  image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
};

function evaluate(path: string, imports: Record<string, unknown>) {
  const { outputText } = transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022, jsx: JsxEmit.React, esModuleInterop: true },
  });
  const exported: any = {};
  new Function("exports", "require", outputText)(exported, (name: string) => {
    if (name.endsWith(".png")) return name;
    assert.ok(Object.hasOwn(imports, name), "Unexpected dependency " + name);
    return imports[name];
  });
  return exported;
}

function harness() {
  const state = {
    userId: "owner", anonymous: false,
    reply: () => ({ ok: true } as Record<string, unknown>),
    requests: [] as unknown[],
  };
  const api = evaluate("lib/merchantLogoApi.ts", {
    "@/lib/demoMode": { DEV_DEMO_USER_ID: "demo" },
    "@/lib/supabase": { supabase: { auth: { getSession: async () => ({
      data: { session: { access_token: "test", user: { id: state.userId, is_anonymous: state.anonymous } } },
    }) } } },
    "@/lib/api": { apiFetch: async (path: string, init: RequestInit) => {
      assert.equal(path, "/api/feedback");
      assert.equal(init.method, "POST");
      assert.equal(init.cache, "no-store");
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer test");
      state.requests.push(JSON.parse(String(init.body)));
      return { ok: true, json: async () => state.reply() };
    } },
  });
  return { api, state };
}

test("catalog reads send no bill data, follow all cursors and drop private response fields", async () => {
  const { api, state } = harness();
  const last = { ...row, id: second, name: "Southside Water" };
  state.reply = () => state.requests.length === 1
    ? { ok: true, logos: [{ ...row, submitted_by: "private" }], next: first }
    : { ok: true, logos: [last], next: null };
  assert.deepEqual(await api.loadApprovedLogos("owner", new AbortController().signal), [row, last]);
  assert.deepEqual(state.requests, [{ action: "logo_catalog" }, { action: "logo_catalog", after: first }]);
});

test("catalog rejects unapproved artwork, unsafe images, oversized pages and cursor loops", async () => {
  const { api, state } = harness();
  for (const bad of [
    { ...row, status: "pending" }, { ...row, image: null }, { ...row, image: "https://example.invalid/icon.png" },
    { ...row, image: "data:image/svg+xml;base64,PHN2Zz4=" }, { ...row, image: row.image + "A".repeat(65536) },
  ]) {
    state.reply = () => ({ ok: true, logos: [bad], next: null });
    await assert.rejects(api.listMerchantLogos("owner", "catalog"), /unexpected response/);
  }
  state.reply = () => ({ ok: true, logos: Array(31).fill(row), next: null });
  await assert.rejects(api.listMerchantLogos("owner", "catalog"), /unexpected response/);
  state.reply = () => ({ ok: true, logos: [row], next: first });
  await assert.rejects(api.listMerchantLogos("owner", "catalog", first), /unexpected response/);
});

test("private queue and submission requests stay bound to the current signed-in user", async () => {
  const { api, state } = harness();
  await assert.rejects(api.listMerchantLogos("demo", "mine"), /Sign in/);
  await assert.rejects(api.changeMerchantLogo("previous", "approve", first), /account changed/);
  state.anonymous = true;
  await assert.rejects(api.submitMerchantLogo("owner", row.name, row.image), /account changed/);
  state.anonymous = false;
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(api.loadApprovedLogos("owner", controller.signal), /cancelled/);
  assert.deepEqual(state.requests, []);
  state.reply = () => {
    state.userId = "new-owner";
    return { ok: true, logos: [{ ...row, status: "pending" }], next: null };
  };
  await assert.rejects(api.listMerchantLogos("owner", "queue"), /account changed/);
});

test("submission and moderation send only their explicit fields", async () => {
  const { api, state } = harness();
  await api.submitMerchantLogo("owner", "  " + row.name + "  ", row.image);
  await api.changeMerchantLogo("owner", "approve", row.id);
  assert.deepEqual(state.requests, [
    { action: "logo_submit", name: row.name, image: row.image },
    { action: "logo_approve", id: row.id },
  ]);
  state.reply = () => ({ ok: false, message: "Logo already approved." });
  await assert.rejects(api.changeMerchantLogo("owner", "approve", row.id), /already approved/);
});

test("approved badges take priority and a failed shared image falls back to bundled art, then category", () => {
  const hooks: unknown[] = [];
  let cursor = 0;
  const React = {
    memo: (component: unknown) => component,
    useState() {
      const index = cursor++;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    },
    createElement: (type: string, props: unknown, child: unknown) => ({ type, props, child }),
  };
  const { MerchantBadge } = evaluate("components/MerchantBadge.tsx", {
    react: React,
    "react-native": { Image: "Image", View: "View", Text: "Text", StyleSheet: { create: (s: unknown) => s } },
    "@expo/vector-icons/Feather": "Feather",
    "@/lib/transactionMerchant": { cleanMerchantLabel },
    "@/context/MerchantLogoContext": {
      useTransactionLogoRef: () => undefined,
      useApprovedMerchantArtwork: (label: string) => label === "Netflix" ? { id: first, source: { uri: row.image }, scale: 0.82 } : undefined,
    },
    "@/lib/merchantArtwork": { merchantForLabel: (label: string) => label && "netflix", categoryArtwork: () => ["zap", "gold"] },
  });
  function render(kind: string, logoRef?: string) { cursor = 0; return MerchantBadge({ name: "Netflix", kind, logoRef }).child; }
  assert.equal(render("bill", "builtin:chatgpt").props.source, "../assets/merchants/chatgpt.png");
  assert.equal(render("bill", "builtin:unknown").props.source.uri, row.image);
  assert.equal(render("transfer", "builtin:chatgpt").type, "Feather");
  assert.equal(render("transfer").type, "Feather");
  assert.equal(render("goal").type, "Feather");
  const shared = render("bill");
  assert.equal(shared.props.source.uri, row.image);
  shared.props.onError();
  const bundled = render("bill");
  assert.equal(bundled.props.source, "../assets/merchants/netflix.png");
  bundled.props.onError();
  assert.equal(render("bill").props.name, "zap");
});

test("transaction artwork follows names and catalog refreshes without mutating the original description", () => {
  const props = { name: "Point Of Sale Withdrawal NETFLIX #1234", transaction: true, category: "Entertainment" };
  let catalog = false;
  let selected: string | undefined;
  const { MerchantBadge } = evaluate("components/MerchantBadge.tsx", {
    react: {
      memo: (component: unknown) => component,
      useState: () => [undefined, () => {}],
      createElement: (type: string, props: unknown, child: unknown) => ({ type, props, child }),
    },
    "react-native": { Image: "Image", View: "View", Text: "Text", StyleSheet: { create: (s: unknown) => s } },
    "@expo/vector-icons/Feather": "Feather",
    "@/context/MerchantLogoContext": {
      useTransactionLogoRef: (name?: string) => name === "Netflix" ? selected : undefined,
      useApprovedMerchantArtwork: (name?: string) => catalog && name === "Netflix" ? { id: first, source: { uri: row.image }, scale: 0.82 } : undefined,
    },
    "@/lib/transactionMerchant": { cleanMerchantLabel },
    "@/lib/merchantArtwork": { merchantForLabel, categoryArtwork },
  });
  const icon = (changes = {}) => MerchantBadge({ ...props, ...changes }).child.props;
  assert.equal(icon().source, "../assets/merchants/netflix.png");
  assert.equal(icon({ name: "POS SQ *Spotify" }).source, "../assets/merchants/spotify.png");
  assert.equal(icon({ name: "POS Netflixish" }).name, "film");
  catalog = true;
  assert.equal(icon().source.uri, row.image);
  selected = "builtin:chatgpt";
  assert.equal(icon().source, "../assets/merchants/chatgpt.png");
  assert.equal(icon({ logoRef: "builtin:costco" }).source, "../assets/merchants/costco.png");
  assert.equal(icon({ kind: "transfer" }).name, "repeat");
  assert.equal(icon({ kind: "goal", category: "Other" }).name, "target");
  assert.equal(icon({ name: "Netflix", transaction: false }).source.uri, row.image);
  assert.equal(props.name, "Point Of Sale Withdrawal NETFLIX #1234");
});

test("provider scopes its in-memory catalog by user, skips demo mode and throttles app resume", async () => {
  let auth = { user: { id: "owner" }, demoMode: false };
  const bills = [{ name: "City Power", merchant_logo_ref: "online:" + second }];
  let startupCoreReady = true;
  let online = true, refetches = 0, updatedAt = Date.now(), artError = false, artFetches = 0;
  let resume: ((state: string) => void) | undefined;
  let query: { enabled: boolean; queryKey: unknown[]; gcTime: number };
  const React = {
    createContext(value: unknown) { return { Provider: { value } }; },
    useState: (initial: unknown) => [initial, () => {}],
    useContext: (ctx: { Provider: { value: unknown } }) => ctx.Provider.value,
    createElement(provider: { value: unknown }, props: { value: unknown }) { provider.value = props.value; },
    useMemo: (get: () => unknown) => get(),
    useCallback: (fn: unknown) => fn,
    useEffect: (fn: () => void) => fn(),
  };
  const provider = evaluate("context/MerchantLogoContext.tsx", {
    react: React,
    "react-native": { Platform: { OS: "ios" }, AppState: { addEventListener: (_event: string, handler: typeof resume) => { resume = handler; } } },
    "@/hooks/useNetworkStatus": { useNetworkStatus: () => ({ online }) },
    "@/context/AuthContext": { useAuth: () => auth },
    "@/lib/demoMode": { DEV_DEMO_USER_ID: "demo" },
    "@/context/BudgetContext": { useBudget: () => ({ bills, startupCoreReady, activeHousehold: { householdId: "household", budgetId: "budget" } }) },
    "@/lib/merchantLogoApi": { onOnlineLogoSaved: () => () => {} },
    "@/lib/merchantLogoKey": { merchantLogoKey },
    "@tanstack/react-query": { useQuery: (options: typeof query) => {
      query = options;
      return {
        data: options.queryKey[0] === "merchant-logo-artwork"
          ? options.enabled && auth.user.id === "owner" ? [{ id: second, name: "Private choice", image: row.image, source: "Simple Icons" }] : undefined
          : options.queryKey.includes("owner") ? [row] : undefined,
        isError: options.queryKey[0] === "merchant-logo-artwork" && artError,
        dataUpdatedAt: updatedAt, errorUpdatedAt: 0, refetch: async () => {
          if (options.queryKey[0] === "merchant-logo-artwork") artFetches++;
          else refetches++;
        },
      };
    } },
  });
  const render = () => provider.MerchantLogoProvider({ children: null });
  render();
  assert.equal(query!.enabled, true);
  assert.equal(query!.gcTime, 0);
  assert.equal(provider.useApprovedMerchantArtwork("northside water").source.uri, row.image);
  assert.equal(provider.useApprovedMerchantArtwork("Northside Water Co"), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("Different bill", `shared:${row.id}`).source.uri, row.image);
  assert.equal(provider.useApprovedMerchantArtwork("Different bill", "shared:missing"), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("Private choice"), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("Northside Water", "online:" + second).id, second);
  assert.equal(provider.useTransactionLogoRef("city-power"), "online:" + second);
  assert.equal(provider.useTransactionLogoRef("City Power Cooperative"), undefined);
  assert.equal(provider.useTransactionLogoRef("Private choice"), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("City Power"), undefined);
  bills.push({ name: "City Power", merchant_logo_ref: "builtin:spotify" });
  render();
  assert.equal(provider.useTransactionLogoRef("City Power"), null);
  bills.pop();
  startupCoreReady = false;
  render();
  assert.equal(provider.useTransactionLogoRef("City Power"), undefined);
  startupCoreReady = true;
  render();
  resume!("active");
  assert.equal(refetches, 0);
  await provider.useMerchantLogos().refresh();
  assert.equal(refetches, 1);
  updatedAt -= 65_000;
  render();
  resume!("active");
  assert.equal(refetches, 2);
  auth = { user: { id: "other-owner" }, demoMode: false };
  render();
  assert.equal(provider.useApprovedMerchantArtwork(row.name), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("Private choice", "online:" + second), undefined);
  assert.equal(provider.useApprovedMerchantArtwork("Different bill", `shared:${row.id}`), undefined);
  for (const [userId, demoMode, connected] of [["owner", false, false], ["demo", false, true], ["owner", true, true]] as const) {
    auth = { user: { id: userId }, demoMode };
    online = connected;
    render();
    assert.equal(query!.enabled, false);
    await provider.useMerchantLogos().refresh();
  }
  assert.equal(refetches, 2);
  assert.equal(artFetches, 0);
  auth = { user: { id: "owner" }, demoMode: false };
  online = true;
  artError = true;
  render();
  await provider.useMerchantLogos().refresh();
  assert.equal(artFetches, 1);
});

test("online search, choosing artwork and sharing it are separate actions with minimal payloads", async () => {
  const { api, state } = harness();
  const preview = { id: "si-verizon", name: "Verizon", image: row.image, source: "Simple Icons" };
  const saved = { ...preview, id: second };
  state.reply = () => ({ ok: true, logos: [{ ...preview, extra: "ignore" }] });
  assert.deepEqual(await api.searchOnlineLogos("owner", " Verizon "), [preview]);
  const seen: unknown[] = [];
  const unsubscribe = api.onOnlineLogoSaved((id: string, logo: unknown) => seen.push([id, logo]));
  state.reply = () => ({ ok: true, logo: saved });
  assert.equal(await api.saveOnlineLogo("owner", preview), "online:" + second);
  assert.deepEqual(seen, [["owner", saved]]);
  unsubscribe();
  state.reply = () => ({ ok: true, logos: [saved] });
  assert.deepEqual(await api.loadOnlineLogos("owner", [second]), [saved]);
  assert.deepEqual(state.requests, [
    { action: "logo_online_search", query: "Verizon" },
    { action: "logo_online_use", id: "si-verizon" },
    { action: "logo_online_load", ids: [second] },
  ]);
  await assert.rejects(api.loadOnlineLogos("owner", [first]), /unexpected response/);
  for (const patch of [{ image: "https://example.org/image.png" }, { name: "" }, { source: "outside" }, { id: "si-../" }]) {
    state.reply = () => ({ ok: true, logos: [{ ...preview, ...patch }] });
    await assert.rejects(api.searchOnlineLogos("owner", "Verizon"), /unexpected response/);
  }
  state.reply = () => ({ ok: true, logo: { ...saved, name: "other" } });
  await assert.rejects(api.saveOnlineLogo("owner", preview), /logo changed/);
  assert.equal(seen.length, 1);
});
