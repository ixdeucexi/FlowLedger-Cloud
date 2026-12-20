import { revealedPrivacyModule } from "./privacyTestHarness";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { transpileModule, ModuleKind, ScriptTarget, JsxEmit } from "typescript";
import * as model from "./bucketAppearance";
import { BucketAppearanceStore } from "./bucketAppearanceStore";
import { runSingleFlight } from "./financialMutationRecovery";

const scope = {
  userId: "user-one",
  householdId: "household-one",
  budgetId: "budget-one",
};
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const photoA = "photo-aaaa1111-bbbb2222.png",
  photoB = "photo-cccc3333-dddd4444.png";
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function tick() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}
function source(
  file: string,
  dependencies: Record<string, unknown>,
  globals: Record<string, unknown> = {},
): any {
  const js = transpileModule(
    readFileSync(path.join(__dirname, "..", file), "utf8"),
    {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2022,
        esModuleInterop: true,
        jsx: JsxEmit.React,
      },
    },
  ).outputText;
  const exports: Record<string, unknown> = {};
  new Function("exports", "require", ...Object.keys(globals), js)(
    exports,
    (name: string) => {
      if (name in dependencies) return dependencies[name];
      const privacyModule = revealedPrivacyModule(name);
      if (privacyModule) return privacyModule;
      throw Error("Unexpected dependency " + name);
    },
    ...Object.values(globals),
  );
  return exports;
}
test("personal bucket scopes are settled, user-isolated and never replace an incomplete household budget", () => {
  const input = {
    userId: "user-one",
    household: null,
    loading: false,
    loadError: null,
  };
  const personal = model.resolveBucketAppearanceScope(input);
  assert.deepEqual(personal, {
    scope: {
      userId: "user-one",
      householdId: "personal-user-one",
      budgetId: "personal",
    },
    unavailableReason: null,
  });
  const other = model.resolveBucketAppearanceScope({
    ...input,
    userId: "user-two",
  });
  assert.notEqual(
    model.bucketAppearanceKey(personal.scope!),
    model.bucketAppearanceKey(other.scope!),
  );
  for (const patch of [
    { loading: true },
    { loadError: "Failed" },
    { userId: null },
    { household: { householdId: "home", budgetId: null } },
    { household: { householdId: null, budgetId: "budget" } },
    { userId: "../invalid" },
  ]) {
    const result = model.resolveBucketAppearanceScope({ ...input, ...patch });
    assert.equal(result.scope, null);
    assert.ok(result.unavailableReason);
  }
  const household = { householdId: "home", budgetId: "budget" };
  assert.deepEqual(
    model.resolveBucketAppearanceScope({ ...input, household }).scope,
    {
      userId: "user-one",
      ...household,
    },
  );
  assert.equal(
    model.resolveBucketAppearanceScope({ ...input, household, loading: true })
      .scope,
    null,
  );
});

test("bucket appearance hook blocks loading scopes and stale picker callbacks even after a scope round trip", async () => {
  const refs: any[] = [];
  let cursor = 0,
    pickerCalls = 0,
    releases = 0;
  const auth = {
    user: { id: "user-one" } as { id: string } | null,
    demoMode: false,
  };
  const budget: any = { activeHousehold: null, loading: true, loadError: null };
  const pending = deferred<any>();
  const writes: any[] = [],
    loads: string[] = [];
  const stores = new Map();
  const api = source("hooks/useBucketAppearance.ts", {
    react: {
      useMemo: (fn: () => unknown) => fn(),
      useCallback: (fn: unknown) => fn,
      useRef: (initial: unknown) => (refs[cursor++] ??= { current: initial }),
      useEffect: (fn: () => void) => {
        fn();
      },
      useSyncExternalStore: (_sub: unknown, snapshot: () => unknown) =>
        snapshot(),
    },
    "@/context/AuthContext": { useAuth: () => auth },
    "@/context/BudgetContext": { useBudget: () => budget },
    "@/lib/bucketAppearance": model,
    "@/lib/bucketAppearanceRuntime": {
      getBucketAppearanceStore: (value: model.BucketAppearanceScope) => {
        const key = model.bucketAppearanceKey(value);
        if (!stores.has(key))
          stores.set(key, {
            subscribe() {},
            load() {
              loads.push(key);
              return Promise.resolve();
            },
            getSnapshot: () => ({
              ready: true,
              data: model.EMPTY_BUCKET_APPEARANCE,
              loadError: null,
            }),
          });
        return stores.get(key);
      },
      saveBucketLook: async (
        value: unknown,
        _goal: unknown,
        _patch: unknown,
        current: () => boolean,
      ) => {
        if (current()) writes.push(value);
      },
      saveBucketPhoto: async (
        value: unknown,
        _goal: unknown,
        _asset: unknown,
        current: () => boolean,
      ) => {
        if (current()) writes.push(value);
      },
    },
    "@/lib/bucketPhotoStorage": {
      chooseBucketPhoto: () => {
        pickerCalls++;
        return pending.promise;
      },
      releasePickedBucketPhoto: async () => {
        releases++;
      },
      loadBucketPhoto() {},
    },
  });
  const render = () => {
    cursor = 0;
    return api.useBucketAppearance("holiday");
  };
  let appearance = render();
  assert.equal(appearance.enabled, false);
  assert.equal(loads.length, 0);
  await appearance.pickPhoto();
  assert.equal(pickerCalls, 0);
  await assert.rejects(appearance.update({ icon: "gift" }), /loading/);
  budget.loading = false;
  appearance = render();
  assert.equal(appearance.enabled, true);
  assert.deepEqual(appearance.scope, {
    userId: "user-one",
    householdId: "personal-user-one",
    budgetId: "personal",
  });
  const oldUpdate = appearance.update;
  const picking = appearance.pickPhoto();
  budget.loading = true;
  render();
  budget.loading = false;
  appearance = render();
  await assert.rejects(oldUpdate({ icon: "sun" }), /account changed/);
  pending.resolve({ uri: "blob:old-photo" });
  await picking;
  assert.equal(releases, 1);
  assert.equal(writes.length, 0);
  await appearance.update({ icon: "sun" });
  auth.user = { id: "user-two" };
  appearance = render();
  await appearance.update({ icon: "gift" });
  assert.deepEqual(
    writes.map((value) => value.userId),
    ["user-one", "user-two"],
  );
  assert.notEqual(writes[0].householdId, writes[1].householdId);
  budget.activeHousehold = { householdId: "home", budgetId: null };
  appearance = render();
  assert.equal(appearance.enabled, false);
  assert.match(appearance.unavailableReason, /budget loads/);
});

function personalizationHostFixture() {
  const values: any[] = [];
  const backHandlers: Array<{ active: boolean; dismiss: () => void }> = [];
  const effects: Array<() => void> = [];
  const state = { current: false };
  const timers = new Map<number, { at: number; run: () => void }>();
  let cursor = 0,
    dirty = false,
    now = 0,
    timerId = 0;
  const goals = [{ id: "holiday", name: "Holiday" }];
  const appearance: any = {
    key: "scope",
    enabled: false,
    unavailableReason: "Loading…",
    ready: false,
    data: model.EMPTY_BUCKET_APPEARANCE,
    current: () => state.current,
  };
  const react = {
    createElement: (type: unknown, props: any, ...children: any[]) => ({
      type,
      props: { ...props, children },
    }),
    createContext: () => ({ Provider: "Provider" }),
    useContext() {},
    useCallback: (fn: unknown, deps: unknown[]) => {
      const index = cursor++;
      const before = values[index];
      if (!before || deps.some((value, i) => !Object.is(value, before.deps[i])))
        values[index] = { fn, deps };
      return values[index].fn;
    },
    useEffect(run: () => void | (() => void), deps: unknown[]) {
      const index = cursor++;
      const before = values[index];
      if (
        !before ||
        deps.some((value, i) => !Object.is(value, before.deps[i]))
      ) {
        effects.push(() => {
          before?.cleanup?.();
          values[index] = { deps, cleanup: run() };
        });
      }
    },
    useRef: (initial: unknown) => (values[cursor++] ??= { current: initial }),
    useState: (initial: unknown) => {
      const index = cursor++;
      if (!(index in values)) values[index] = initial;
      return [
        values[index],
        (value: unknown) => {
          const next =
            typeof value === "function" ? value(values[index]) : value;
          if (!Object.is(next, values[index])) {
            values[index] = next;
            dirty = true;
          }
        },
      ];
    },
  };
  const api = source(
    "context/BucketPersonalizationContext.tsx",
    {
      react: { __esModule: true, default: react, ...react },
      "@expo/vector-icons/Feather": "Feather",
      "react-native": {
        Animated: {
          Value: class {
            setValue() {}
          },
          View: "AnimatedView",
        },
        Modal: "Modal",
        StyleSheet: { create: (value: unknown) => value },
        Pressable: "Pressable",
        Text: "Text",
        View: "View",
      },
      "@/components/BucketAppearanceModal": {
        BucketAppearanceModal: "BucketAppearanceModal",
      },
      "@/context/BudgetContext": {
        useBudget: () => ({
          goals,
          loading: false,
          startupCoreReady: true,
        }),
      },
      "@/hooks/useBucketAppearance": { useBucketAppearance: () => appearance },
      "@/hooks/useColors": { useColors: () => ({}) },
      "@/hooks/useReducedMotion": { useReducedMotion: () => true },
      "@/hooks/useBackDismiss": {
        useBackDismiss: (active: boolean, dismiss: () => void) =>
          backHandlers.push({ active, dismiss }),
      },
      "@/lib/bucketAppearance": model,
      "@/lib/bucketAppearanceRuntime": {},
    },
    {
      setTimeout: (run: () => void, delay: number) => {
        const id = ++timerId;
        timers.set(id, { at: now + delay, run });
        return id;
      },
      clearTimeout: (id: number) => {
        timers.delete(id);
      },
    },
  );
  const render = () => {
    let tree: any;
    for (let i = 0; i < 8; i++) {
      cursor = 0;
      dirty = false;
      tree = api.BucketPersonalizationProvider({ children: null });
      effects.splice(0).forEach((run) => run());
      if (!dirty) break;
    }
    return tree;
  };
  const advance = (elapsed: number) => {
    now += elapsed;
    for (const [id, timer] of timers)
      if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
    return render();
  };
  return { values, backHandlers, state, appearance, render, timers, advance };
}
test("personalization host rejects unavailable, unknown and stale entry callbacks", () => {
  const { values, backHandlers, state, appearance, render } =
    personalizationHostFixture();
  let value = render().props.value;
  assert.equal(value.available, false);
  assert.equal(value.unavailableReason, "Loading…");
  value.open("holiday");
  assert.equal(render().props.value.active, false);
  appearance.enabled = state.current = true;
  appearance.unavailableReason = null;
  value = render().props.value;
  value.open("missing");
  assert.equal(render().props.value.active, false);
  const staleOpen = value.open;
  state.current = false;
  staleOpen("holiday");
  assert.equal(render().props.value.active, false);
  state.current = true;
  render().props.value.open("holiday");
  assert.equal(render().props.value.active, true);
  // A real Modal owns the moment above financial portals; the context suspends
  // bucket details while it is visible, and Back dismisses only that moment.
  values[0] = null;
  values[1] = {
    key: "scope",
    values: [
      {
        key: "closed:holiday",
        goalId: "holiday",
        label: "Bucket complete",
        name: "Holiday",
      },
    ],
  };
  const tree = render();
  assert.equal(tree.props.value.active, true);
  const modal = tree.props.children
    .flat()
    .find((node: any) => node?.type === "Modal");
  assert.ok(modal);
  assert.equal(modal.props.visible, true);
  assert.equal(modal.props.transparent, true);
  assert.equal(modal.props.animationType, "none");
  assert.equal(backHandlers.at(-1)?.active, true);
  backHandlers.at(-1)!.dismiss();
  assert.equal(render().props.value.active, false);
});
test("milestones queue behind personalization without a second modal, Back handler or running timer", () => {
  const h = personalizationHostFixture();
  h.render();
  h.appearance.enabled = h.state.current = true;
  h.render().props.value.open("holiday");
  h.render();
  h.values[1] = {
    key: "scope",
    values: [
      {
        key: "closed:holiday",
        goalId: "holiday",
        label: "Bucket complete",
        name: "Holiday",
      },
    ],
  };
  const modals = (tree: any) =>
    tree.props.children
      .flat()
      .filter(
        (node: any) =>
          node?.type === "Modal" || node?.type === "BucketAppearanceModal",
      );
  const queued = h.render();
  assert.deepEqual(
    modals(queued).map((node: any) => node.type),
    ["BucketAppearanceModal"],
  );
  assert.equal(h.backHandlers.at(-1)?.active, false);
  assert.equal(h.timers.size, 0);
  h.advance(12000);
  assert.equal(h.values[1].values.length, 1, "the hidden moment never expires");
  modals(h.render())[0].props.onClose();
  const visible = h.render();
  assert.deepEqual(
    modals(visible).map((node: any) => node.type),
    ["Modal"],
  );
  assert.equal(h.backHandlers.at(-1)?.active, true);
  assert.equal(h.timers.size, 1);
  assert.equal(modals(h.advance(5999)).length, 1);
  assert.equal(modals(h.advance(1)).length, 0);
});
test("late milestone dismissal cannot consume the next queued moment or a new household's moment", () => {
  const h = personalizationHostFixture();
  h.render();
  h.appearance.enabled = h.state.current = true;
  const first = {
    key: "first",
    goalId: "holiday",
    label: "Bucket complete",
    name: "Holiday",
  };
  const second = { ...first, key: "second" };
  h.values[1] = { key: "scope", values: [first, second] };
  h.render();
  const oldDismiss = h.backHandlers.at(-1)!.dismiss;
  const oldTimer = [...h.timers.values()][0].run;
  h.render().props.value.open("holiday");
  h.render();
  oldTimer();
  h.render();
  assert.equal(
    h.values[1].values[0].key,
    "first",
    "a suspended moment cannot expire behind personalization",
  );
  h.values[0] = null;
  h.render();
  oldDismiss();
  h.render();
  assert.equal(h.values[1].values[0].key, "second");
  oldDismiss();
  oldTimer();
  h.render();
  assert.equal(h.values[1].values[0].key, "second");
  const priorHouseholdDismiss = h.backHandlers.at(-1)!.dismiss;
  h.appearance.key = "next-household";
  h.render();
  h.values[1] = { key: "next-household", values: [second] };
  h.render();
  priorHouseholdDismiss();
  h.render();
  assert.equal(h.values[1].values[0].key, "second");
});
test("bucket thumbnails and covers suppress personal photos in Privacy Mode", () => {
  let hidden = true;
  const suppressed: boolean[] = [];
  const createElement = (type: unknown, props: any, ...children: any[]) => ({
    type,
    props: { ...props, children },
  });
  const api = source("components/BucketVisual.tsx", {
    react: { __esModule: true, default: { createElement } },
    "@expo/vector-icons/Feather": "Feather",
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "react-native": {
      Image: "Image",
      StyleSheet: { create: (value: unknown) => value, absoluteFillObject: {} },
    },
    "@/context/MoneyPrivacyContext": { useMoneyPrivacy: () => ({ hidden }) },
    "@/hooks/useColors": {
      useColors: () => ({ primary: "#702fff", background: "#111111" }),
    },
    "@/hooks/useBucketAppearance": {
      useBucketAppearance: () => ({
        look: { ...model.DEFAULT_BUCKET_LOOK, photoId: photoA },
      }),
      useBucketPhoto: (_appearance: unknown, conceal: boolean) => {
        suppressed.push(conceal);
        return { uri: conceal ? null : "blob:personal-photo", error: null };
      },
    },
  });
  const images = (node: any): any[] =>
    Array.isArray(node)
      ? node.flatMap(images)
      : node && typeof node === "object"
        ? [
            ...(node.type === "Image" ? [node] : []),
            ...images(node.props?.children),
          ]
        : [];
  const props = { goalId: "holiday", name: "Holiday" };
  assert.equal(images(api.BucketThumbnail(props)).length, 0);
  assert.equal(images(api.BucketCover(props)).length, 0);
  assert.deepEqual(suppressed, [true, true]);
  hidden = false;
  assert.equal(images(api.BucketThumbnail(props)).length, 1);
  assert.equal(images(api.BucketCover(props)).length, 1);
  assert.equal(
    images(api.BucketThumbnail({ ...props, hidePhoto: true })).length,
    0,
  );
});
test("bucket appearance is closed, bounded, scoped and separate from financial fields", () => {
  const value = model.normalizeBucketAppearance({
    version: 1,
    looks: JSON.parse(
      '{"holiday":{"icon":"gift","cover":"ocean","photoId":"photo-aaaa1111-bbbb2222.png","celebrateCompletion":true,"target_amount":9},"__proto__":{"icon":"sun"}}',
    ),
    seen: ["a", "a", 5],
  });
  assert.deepEqual(value.looks.holiday, {
    icon: "gift",
    cover: "ocean",
    photoId: photoA,
    celebrateCompletion: true,
  });
  assert.equal(Object.hasOwn(value.looks, "__proto__"), false);
  assert.deepEqual(value.seen, ["a"]);
  assert.deepEqual(
    model.normalizeBucketLook({
      icon: "script",
      cover: "javascript:",
      photoId: "https://foreign/photo.jpg",
      celebrateCompletion: "yes",
    }),
    model.DEFAULT_BUCKET_LOOK,
  );
  const keys = [
    scope,
    { ...scope, userId: "user-two" },
    { ...scope, householdId: "household-two" },
    { ...scope, budgetId: "budget-two" },
  ].map(model.bucketAppearanceKey);
  assert.equal(new Set(keys).size, 4);
  assert.throws(() =>
    model.bucketAppearanceKey({ ...scope, budgetId: "../../other" }),
  );
  const original = Object.freeze({
    version: 1 as const,
    looks: Object.freeze({}),
    seen: [],
  });
  assert.equal(
    model.withBucketLook(original, "holiday", { icon: "sun" }).looks.holiday
      .icon,
    "sun",
  );
  assert.deepEqual(original.looks, {});
  assert.throws(() =>
    model.withBucketLook(original, "__proto__", { icon: "sun" }),
  );
  assert.throws(() => model.parseBucketAppearance("x".repeat(180001)));
});
test("photo validation accepts real image signatures and rejects SVG, empty, oversized and URI identifiers", () => {
  assert.equal(model.validateBucketPhoto(png, 120), "png");
  assert.equal(
    model.validateBucketPhoto(new Uint8Array([255, 216, 255, 1]), 120),
    "jpg",
  );
  assert.equal(
    model.validateBucketPhoto(
      new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]),
      120,
    ),
    "webp",
  );
  assert.throws(() =>
    model.validateBucketPhoto(new TextEncoder().encode("<svg>"), 100),
  );
  assert.throws(() => model.validateBucketPhoto(png, 0));
  assert.throws(() =>
    model.validateBucketPhoto(png, model.MAX_BUCKET_PHOTO_BYTES + 1),
  );
  assert.equal(model.validBucketPhotoId("../../photo.png"), false);
  assert.equal(model.validBucketPhotoId("blob:foreign"), false);
});
test("appearance storage preserves the previous look on failure and queues independent changes", async () => {
  let raw: string | null = null,
    fail = false;
  const gate = deferred<void>();
  let writes = 0;
  const store = new BucketAppearanceStore({
    read: async () => raw,
    write: async (next) => {
      writes++;
      if (writes === 1) await gate.promise;
      if (fail) throw Error("Storage full");
      raw = next;
    },
  });
  await store.load();
  const one = store.update("holiday", { icon: "gift" }),
    two = store.update("car", { cover: "ocean" });
  await tick();
  assert.deepEqual(store.getSnapshot().data.looks, {});
  gate.resolve();
  await Promise.all([one, two]);
  assert.equal(store.getSnapshot().data.looks.holiday.icon, "gift");
  assert.equal(store.getSnapshot().data.looks.car.cover, "ocean");
  const before = JSON.stringify(store.getSnapshot().data);
  fail = true;
  await assert.rejects(
    store.update("holiday", { icon: "sun" }),
    /Storage full/,
  );
  assert.equal(JSON.stringify(store.getSnapshot().data), before);
  assert.match(store.getSnapshot().saveError!, /Storage full/);
  fail = false;
  await store.update("holiday", { icon: "sun" });
  assert.equal(store.getSnapshot().saveError, null);
  const reloaded = new BucketAppearanceStore({
    read: async () => raw,
    write: async () => {},
  });
  await reloaded.load();
  assert.deepEqual(reloaded.getSnapshot().data, store.getSnapshot().data);
});
test("failed hydration does not overwrite saved metadata and retry restores it", async () => {
  let unavailable = true,
    writes = 0;
  const retryGate = deferred<void>();
  const store = new BucketAppearanceStore({
    read: () => {
      if (unavailable) throw Error("denied");
      return retryGate.promise.then(() =>
        JSON.stringify({
          version: 1,
          looks: { holiday: { icon: "gift", cover: "sunset" } },
          seen: [],
        }),
      );
    },
    write: async () => {
      writes++;
    },
  });
  await store.load();
  assert.ok(store.getSnapshot().loadError);
  await assert.rejects(store.update("holiday", { icon: "sun" }), /Load/);
  assert.equal(writes, 0);
  unavailable = false;
  const retry = store.load(true);
  await tick();
  assert.equal(store.getSnapshot().ready, false);
  await assert.rejects(store.update("holiday", { icon: "sun" }), /Load/);
  retryGate.resolve();
  await retry;
  assert.equal(store.getSnapshot().loadError, null);
  assert.equal(store.getSnapshot().data.looks.holiday.cover, "sunset");
  assert.equal(writes, 0);
});
test("stale asynchronous edits do not write and disposal waits for in-flight writes before purge", async () => {
  let writes = 0,
    current = true;
  const gate = deferred<void>();
  const store = new BucketAppearanceStore({
    read: async () => null,
    write: async () => {
      writes++;
    },
  });
  await store.load();
  const operation = store.change(
    async (data) => {
      await gate.promise;
      return {
        data: model.withBucketLook(data, "holiday", { icon: "gift" }),
        value: true,
      };
    },
    () => current,
  );
  await tick();
  current = false;
  gate.resolve();
  await assert.rejects(operation, /household changed/);
  assert.equal(writes, 0);
  const writeGate = deferred<void>();
  let finished = false;
  const delayed = new BucketAppearanceStore({
    read: async () => null,
    write: async () => {
      await writeGate.promise;
      finished = true;
    },
  });
  await delayed.load();
  const pending = delayed.update("holiday", { icon: "sun" });
  await tick();
  let disposed = false;
  const purge = delayed.dispose().then(() => {
    assert.equal(finished, true);
    disposed = true;
  });
  await tick();
  assert.equal(disposed, false);
  writeGate.resolve();
  await pending;
  await purge;
  assert.deepEqual(delayed.getSnapshot().data.looks, {});
});
test("milestones only celebrate real transitions, never spent budgets or initial hydration", () => {
  const bucket = {
    id: "trip",
    name: "Trip",
    goal_type: "planned_expense",
    target_amount: 500,
    current_amount: 500,
  };
  const savings = {
    ...bucket,
    id: "rainy",
    name: "Rainy day",
    goal_type: "savings",
    current_amount: 499,
  };
  const data = model.normalizeBucketAppearance({
    version: 1,
    looks: {
      trip: { celebrateCompletion: true },
      rainy: { celebrateCompletion: true },
    },
    seen: [],
  });
  assert.equal(model.eligibleBucketMilestone(bucket), null);
  assert.deepEqual(
    model.newBucketMilestones(
      null,
      [{ ...savings, current_amount: 500 }],
      data,
    ),
    [],
  );
  const goalEvent = model.newBucketMilestones(
    [savings],
    [{ ...savings, current_amount: 500 }],
    data,
  );
  assert.equal(goalEvent.length, 1);
  assert.equal(goalEvent[0].label, "Goal funded");
  const bucketEvent = model.newBucketMilestones(
    [bucket],
    [{ ...bucket, closed_at: "2026-10-30T12:00:00Z" }],
    data,
  );
  assert.equal(bucketEvent[0].label, "Bucket complete");
  assert.deepEqual(
    model.newBucketMilestones(
      [savings],
      [{ ...savings, current_amount: 500 }],
      { ...data, seen: [goalEvent[0].key] },
    ),
    [],
  );
  assert.deepEqual(
    model.newBucketMilestones(
      [savings],
      [{ ...savings, current_amount: 500 }],
      model.EMPTY_BUCKET_APPEARANCE,
    ),
    [],
  );
  assert.equal(
    model.eligibleBucketMilestone({ ...savings, current_amount: Infinity }),
    null,
  );
});
test("milestone observation waits for confirmed saves, suppresses hydration and retains only same-scope failed baselines", () => {
  const below = {
      id: "rainy",
      name: "Rainy",
      goal_type: "savings",
      target_amount: 100,
      current_amount: 50,
    },
    funded = { ...below, current_amount: 100 };
  const data = model.normalizeBucketAppearance({
    version: 1,
    looks: { rainy: { celebrateCompletion: true } },
    seen: [],
  });
  const idle = { ready: true, saving: false, failed: false, confirmed: false };
  const initial = model.observeBucketMilestones(
    null,
    "one",
    [below],
    data,
    idle,
  );
  assert.deepEqual(initial.events, []);
  const pending = model.observeBucketMilestones(
    initial.previous,
    "one",
    [funded],
    data,
    { ...idle, saving: true },
  );
  assert.deepEqual(pending.events, []);
  assert.equal(pending.previous, initial.previous);
  const saved = model.observeBucketMilestones(
    pending.previous,
    "one",
    [funded],
    data,
    { ...idle, confirmed: true },
  );
  assert.equal(saved.events[0].label, "Goal funded");
  const hydrated = model.observeBucketMilestones(
    initial.previous,
    "one",
    [funded],
    data,
    idle,
  );
  assert.deepEqual(hydrated.events, []);
  assert.equal(
    model.observeBucketMilestones(initial.previous, "one", [funded], data, {
      ...idle,
      failed: true,
    }).previous,
    initial.previous,
  );
  assert.equal(
    model.observeBucketMilestones(
      initial.previous,
      "other-scope",
      [funded],
      data,
      { ...idle, failed: true },
    ).previous,
    null,
  );
  assert.equal(
    model.observeBucketMilestones(initial.previous, "one", [funded], data, {
      ...idle,
      ready: false,
    }).previous,
    null,
  );
  assert.deepEqual(
    model.observeBucketMilestones(
      initial.previous,
      "other-scope",
      [funded],
      data,
      { ...idle, confirmed: true },
    ).events,
    [],
  );
});

/** Execute the app's actual lifecycle functions rather than mocking save status. */
function milestoneSaveLifecycle() {
  let status = "idle",
    error: string | null = null;
  const bindings = {
    useCallback: (fn: unknown) => fn,
    saveOperationSequenceRef: { current: 0 },
    activeSaveOperationsRef: { current: new Set<number>() },
    saveGenerationByOperationRef: { current: new Map<number, number>() },
    saveLifecycleGenerationRef: { current: 1 },
    retryingSaveFailureRef: { current: null },
    retryParentByOperationRef: { current: new Map<number, number>() },
    saveStatusTimerRef: { current: null },
    failedSaveOperationRef: { current: null },
    failedSaveOperationsRef: { current: new Map() },
    saveIntentByOperationRef: { current: new Map() },
    saveIntentTokensRef: { current: new Map() },
    retrySaveRef: { current: null },
    retrySavePromiseRef: { current: null },
    setSaveError: (value: string | null) => {
      error = value;
    },
    setSaveStatus: (value: string) => {
      status = value;
    },
    setDataUpdatedAt() {},
    clearScopedFinancialData() {
      throw Error("Unexpected scope reset");
    },
    recordDiagnostic: async () => {},
    user: { id: "user-one" },
    diagnosticPlatform: () => "web",
    diagnosticErrorCode: () => "test",
    clearTimeout() {},
    setTimeout: () => 1,
    runSingleFlight,
  };
  const context = readFileSync("context/BudgetContext.tsx", "utf8");
  const lifecycle = context.slice(
    context.indexOf("  const markSaveStarted ="),
    context.indexOf("  const runTrackedFinancialMutation ="),
  );
  const retry = context.slice(
    context.indexOf("  const retryLastSave ="),
    context.indexOf(
      "  useLayoutEffect(() => {",
      context.indexOf("  const clearSaveError ="),
    ),
  );
  const js = transpileModule(lifecycle + retry, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  const actions = new Function(
    ...Object.keys(bindings),
    `${js}; return { markSaveStarted, markSaveCompleted, markSaveFailed, retryLastSave, clearSaveError };`,
  )(...Object.values(bindings));
  return {
    ...actions,
    state: () => ({
      ready: true,
      saving: status === "saving",
      failed: status === "failed",
      confirmed: status === "saved",
    }),
    status: () => status,
    error: () => error,
  };
}
test("a failed bucket close stays silent and its confirmed Retry celebrates exactly once", async () => {
  const h = milestoneSaveLifecycle();
  const open = {
    id: "trip",
    name: "Trip",
    goal_type: "planned_expense",
    current_amount: 100,
    target_amount: 100,
  };
  let goals: model.MilestoneGoal[] = [open];
  const data = model.normalizeBucketAppearance({
    version: 1,
    looks: { trip: { celebrateCompletion: true } },
  });
  let observation = model.observeBucketMilestones(
    null,
    "one",
    goals,
    data,
    h.state(),
  );
  const baseline = observation.previous;
  const observe = () =>
    (observation = model.observeBucketMilestones(
      observation.previous,
      "one",
      goals,
      data,
      h.state(),
    ));
  const failed = h.markSaveStarted();
  observe();
  h.markSaveFailed(
    Error("Close failed"),
    async () => {
      const retry = h.markSaveStarted();
      assert.equal(h.status(), "failed");
      goals = [{ ...open, closed_at: "2026-10-30T10:00:00Z" }];
      assert.deepEqual(observe().events, []);
      assert.equal(observation.previous, baseline);
      h.markSaveCompleted(retry);
    },
    failed,
  );
  assert.deepEqual(observe().events, []);
  assert.equal(observation.previous, baseline);
  await h.retryLastSave();
  assert.equal(h.status(), "saved");
  assert.equal(observe().events[0]?.label, "Bucket complete");
  assert.deepEqual(observe().events, []);
});
test("unrelated save completion cannot hide a failure, and dismissing failure silently rebases milestones", () => {
  const h = milestoneSaveLifecycle();
  const open = {
    id: "trip",
    name: "Trip",
    goal_type: "planned_expense",
    current_amount: 100,
    target_amount: 100,
  };
  let goals: model.MilestoneGoal[] = [open];
  const data = model.normalizeBucketAppearance({
    version: 1,
    looks: { trip: { celebrateCompletion: true } },
  });
  let previous = model.observeBucketMilestones(
    null,
    "one",
    goals,
    data,
    h.state(),
  ).previous;
  const observe = () => {
    const result = model.observeBucketMilestones(
      previous,
      "one",
      goals,
      data,
      h.state(),
    );
    previous = result.previous;
    return result.events;
  };
  const failed = h.markSaveStarted();
  h.markSaveFailed(Error("Unrelated bill failed"), async () => {}, failed);
  const completion = h.markSaveStarted();
  goals = [{ ...open, closed_at: "2026-10-30T10:00:00Z" }];
  h.markSaveCompleted(completion);
  assert.equal(h.status(), "failed");
  assert.equal(h.error(), "Unrelated bill failed");
  assert.deepEqual(observe(), []);
  h.clearSaveError();
  assert.equal(h.status(), "idle");
  assert.deepEqual(observe(), []);
  const later = h.markSaveStarted();
  h.markSaveCompleted(later);
  assert.deepEqual(observe(), []);
});
test("failed optimistic savings edits roll back before a confirmed retry can celebrate funding", async () => {
  const h = milestoneSaveLifecycle();
  const below = {
    id: "rainy",
    name: "Rainy",
    goal_type: "savings",
    current_amount: 50,
    target_amount: 100,
  };
  const funded = { ...below, current_amount: 100 };
  let goals = [below],
    fail = true;
  const gate = deferred<void>();
  const bindings = {
    useCallback: (fn: unknown) => fn,
    user: { id: "user-one" },
    heldByBucket: new Map(),
    goals,
    demoMode: false,
    assertCanEditHousehold() {},
    setGoals: (update: (value: typeof goals) => typeof goals) => {
      goals = update(goals);
    },
    markSaveStarted: h.markSaveStarted,
    markSaveCompleted: h.markSaveCompleted,
    markSaveFailed: h.markSaveFailed,
    runTrackedFinancialMutation() {
      throw Error("Unexpected bucket path");
    },
    supabase: {
      from: () => ({
        update: () => ({
          eq: () => ({
            select: () => ({
              single: async () => {
                await gate.promise;
                return { error: fail ? { message: "Save failed" } : null };
              },
            }),
          }),
        }),
      }),
    },
    ensureSaved: async (
      query: Promise<{ error: { message: string } | null }>,
    ) => {
      const { error } = await query;
      if (error) throw Error(error.message);
    },
  };
  const context = readFileSync("context/BudgetContext.tsx", "utf8");
  const body = context.slice(
    context.indexOf("  const updateGoal ="),
    context.indexOf("  const refreshBucketRoutingData ="),
  );
  const js = transpileModule(body, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  const updateGoal = new Function(
    ...Object.keys(bindings),
    `${js}; return updateGoal;`,
  )(...Object.values(bindings));
  const data = model.normalizeBucketAppearance({
    version: 1,
    looks: { rainy: { celebrateCompletion: true } },
  });
  let previous = model.observeBucketMilestones(
    null,
    "one",
    goals,
    data,
    h.state(),
  ).previous;
  const observe = () => {
    const result = model.observeBucketMilestones(
      previous,
      "one",
      goals,
      data,
      h.state(),
    );
    previous = result.previous;
    return result.events;
  };
  const saving = updateGoal(funded);
  assert.equal(goals[0].current_amount, 100);
  assert.deepEqual(observe(), []);
  gate.resolve();
  await assert.rejects(saving, /Save failed/);
  assert.equal(goals[0].current_amount, 50);
  assert.deepEqual(observe(), []);
  fail = false;
  await h.retryLastSave();
  assert.equal(h.status(), "saved");
  assert.equal(goals[0].current_amount, 100);
  assert.equal(observe()[0]?.label, "Goal funded");
});

function runtimeFixture() {
  const data = new Map<string, string>(),
    deleted: string[] = [];
  let fail = false,
    created = photoB;
  const createGate = deferred<void>();
  let gated = false;
  const api = source("lib/bucketAppearanceRuntime.ts", {
    "@react-native-async-storage/async-storage": {
      getItem: async (k: string) => data.get(k) ?? null,
      setItem: async (k: string, v: string) => {
        if (fail) throw Error("quota");
        data.set(k, v);
      },
      getAllKeys: async () => [...data.keys()],
      multiRemove: async (keys: string[]) =>
        keys.forEach((k) => data.delete(k)),
    },
    "./bucketAppearance": model,
    "./bucketAppearanceStore": { BucketAppearanceStore },
    "./bucketPhotoStorage": {
      persistBucketPhoto: async () => {
        if (gated) await createGate.promise;
        return created;
      },
      deleteBucketPhoto: async (_s: unknown, id: string) => deleted.push(id),
      clearBucketPhotosForUser: async () => {},
    },
  });
  return {
    api,
    data,
    deleted,
    setFail: (v: boolean) => {
      fail = v;
    },
    gate: () => {
      gated = true;
    },
    createGate,
  };
}
test("photo replacement commits metadata before removing old asset; failure preserves old and removes orphan", async () => {
  const f = runtimeFixture(),
    key = model.bucketAppearanceKey(scope);
  f.data.set(
    key,
    JSON.stringify({
      version: 1,
      looks: { trip: { icon: "sun", cover: "none", photoId: photoA } },
      seen: [],
    }),
  );
  await f.api.getBucketAppearanceStore(scope).load();
  f.setFail(true);
  await assert.rejects(
    f.api.saveBucketPhoto(scope, "trip", {}, () => true),
    /quota/,
  );
  assert.equal(JSON.parse(f.data.get(key)!).looks.trip.photoId, photoA);
  assert.deepEqual(f.deleted, [photoB]);
  f.setFail(false);
  await f.api.saveBucketPhoto(scope, "trip", {}, () => true);
  assert.equal(JSON.parse(f.data.get(key)!).looks.trip.photoId, photoB);
  assert.deepEqual(f.deleted, [photoB, photoA]);
  await f.api.saveBucketLook(scope, "trip", { photoId: undefined }, () => true);
  assert.equal(JSON.parse(f.data.get(key)!).looks.trip.photoId, undefined);
  assert.equal(f.deleted.at(-1), photoB);
});
test("scope switches during photo creation remove the new orphan without changing metadata", async () => {
  const f = runtimeFixture(),
    key = model.bucketAppearanceKey(scope);
  await f.api.getBucketAppearanceStore(scope).load();
  let current = true;
  f.gate();
  const save = f.api.saveBucketPhoto(scope, "trip", {}, () => current);
  await tick();
  current = false;
  f.createGate.resolve();
  await assert.rejects(save, /household changed/);
  assert.equal(f.data.has(key), false);
  assert.deepEqual(f.deleted, [photoB]);
});
test("account deletion clears only the selected user's stores and photos", async () => {
  const f = runtimeFixture(),
    other = { ...scope, userId: "other-user" };
  await f.api.getBucketAppearanceStore(scope).load();
  await f.api.getBucketAppearanceStore(other).load();
  await f.api.saveBucketLook(scope, "trip", { icon: "sun" }, () => true);
  await f.api.saveBucketLook(other, "trip", { icon: "gift" }, () => true);
  await f.api.clearBucketAppearanceForUser(scope.userId);
  assert.equal(f.data.has(model.bucketAppearanceKey(scope)), false);
  assert.equal(f.data.has(model.bucketAppearanceKey(other)), true);
});

function photoStorageFixture(platform: "web" | "android") {
  const files = new Map<string, Uint8Array>([
      ["file:///cache/DocumentPicker/chosen.png", png],
    ]),
    directories = new Set<string>(),
    records = new Map<string, any>();
  const state = {
    failCopy: false,
    quota: false,
    badImage: false,
    picks: 0,
    canceled: false,
    closed: 0,
  };
  const uri = (parts: any[]) =>
    parts
      .map((part) => (typeof part === "string" ? part : part.uri))
      .map((part, i) =>
        i ? part.replace(/^\/+/, "") : part.replace(/\/+$/, ""),
      )
      .join("/");
  class File {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = uri(parts);
    }
    get size() {
      return files.get(this.uri)?.length ?? 0;
    }
    get exists() {
      return files.has(this.uri);
    }
    async bytes() {
      return files.get(this.uri)!;
    }
    copy(target: File) {
      files.set(target.uri, files.get(this.uri)!);
      if (state.failCopy) throw Error("disk full");
    }
    delete() {
      files.delete(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = uri(parts);
    }
    get exists() {
      return (
        directories.has(this.uri) ||
        [...files.keys()].some((key) => key.startsWith(this.uri + "/"))
      );
    }
    create() {
      directories.add(this.uri);
    }
    delete() {
      for (const key of files.keys())
        if (key.startsWith(this.uri + "/")) files.delete(key);
      directories.delete(this.uri);
    }
  }
  const db = {
    close: () => {
      state.closed++;
    },
    transaction: () => {
      const tx: any = { failed: false };
      setTimeout(() => {
        if (!tx.failed) tx.oncomplete?.();
      }, 0);
      const request = (value: any) => {
        const r: any = {};
        queueMicrotask(() => {
          r.result = value;
          r.onsuccess?.();
        });
        return r;
      };
      tx.objectStore = () => ({
        put: (value: any) => {
          if (state.quota) throw Error("quota");
          records.set(value.id, value);
        },
        get: (key: string) => request(records.get(key)),
        delete: (key: string) => records.delete(key),
        index: () => ({
          openCursor: (userId: string) => {
            const r: any = {},
              rows = [...records.values()].filter((x) => x.userId === userId);
            let i = 0;
            const next = () =>
              queueMicrotask(() => {
                const record = rows[i++];
                r.result = record
                  ? { delete: () => records.delete(record.id), continue: next }
                  : null;
                r.onsuccess?.();
              });
            next();
            return r;
          },
        }),
      });
      return tx;
    },
  };
  const indexedDBMock = {
    open: () => {
      const r: any = {};
      queueMicrotask(() => {
        r.result = db;
        r.onsuccess?.();
      });
      return r;
    },
  };
  const globals = {
    indexedDB: Object.getOwnPropertyDescriptor(globalThis, "indexedDB"),
    IDBKeyRange: Object.getOwnPropertyDescriptor(globalThis, "IDBKeyRange"),
  };
  Object.defineProperty(globalThis, "indexedDB", {
    value: indexedDBMock,
    configurable: true,
  });
  Object.defineProperty(globalThis, "IDBKeyRange", {
    value: { only: (value: string) => value },
    configurable: true,
  });
  const restore = () => {
    for (const [key, value] of Object.entries(globals)) {
      if (value) Object.defineProperty(globalThis, key, value);
      else delete (globalThis as any)[key];
    }
  };
  const api = source("lib/bucketPhotoStorage.ts", {
    "react-native": {
      Platform: { OS: platform },
      Image: {
        getSize: (
          _uri: string,
          success: (w: number, h: number) => void,
          failure: () => void,
        ) => (state.badImage ? failure() : success(100, 100)),
      },
    },
    "expo-document-picker": {
      getDocumentAsync: async () => {
        state.picks++;
        return state.canceled
          ? { canceled: true, assets: null }
          : {
              canceled: false,
              assets: [
                {
                  uri: "file:///cache/DocumentPicker/chosen.png",
                  name: "photo.png",
                },
              ],
            };
      },
    },
    "./bucketAppearance": model,
    "expo-file-system": {
      File,
      Directory,
      Paths: {
        document: { uri: "file:///documents/" },
        cache: { uri: "file:///cache/" },
      },
    },
  });
  return { api, state, files, records, restore };
}
test("native photos copy to persistent scoped documents, reload, cleanup failures and remove picker copies", async () => {
  const f = photoStorageFixture("android");
  try {
    const asset = {
      uri: "file:///cache/DocumentPicker/chosen.png",
      name: "chosen.png",
    };
    const id = await f.api.persistBucketPhoto(scope, asset);
    const loaded = await f.api.loadBucketPhoto(scope, id);
    assert.match(
      loaded.uri,
      /^file:\/\/\/documents\/bucket-photos\/user-one\/household-one\/budget-one\/photo-/,
    );
    assert.ok(f.files.has(loaded.uri));
    loaded.release();
    await assert.rejects(
      f.api.loadBucketPhoto({ ...scope, budgetId: "another" }, id),
      /no longer/,
    );
    f.state.failCopy = true;
    const before = f.files.size;
    await assert.rejects(f.api.persistBucketPhoto(scope, asset), /disk full/);
    assert.equal(f.files.size, before, "partial new copies are removed");
    f.state.failCopy = false;
    await f.api.releasePickedBucketPhoto(asset);
    assert.equal(f.files.has(asset.uri), false);
    assert.ok(f.files.has(loaded.uri));
    await f.api.clearBucketPhotosForUser(scope.userId);
    assert.equal(f.files.has(loaded.uri), false);
  } finally {
    f.restore();
  }
});
test("web photos persist blobs by exact scope, survive reload URLs and retain others on removal", async () => {
  const f = photoStorageFixture("web");
  const blob = new Blob([png], { type: "image/png" }),
    picked = URL.createObjectURL(blob);
  try {
    const asset = { uri: picked, name: "chosen.png", file: blob };
    const id = await f.api.persistBucketPhoto(scope, asset);
    const second = await f.api.persistBucketPhoto(
      { ...scope, userId: "other-user" },
      asset,
    );
    assert.equal(f.records.size, 2);
    const loaded = await f.api.loadBucketPhoto(scope, id);
    assert.match(loaded.uri, /^blob:/);
    loaded.release();
    const reloaded = await f.api.loadBucketPhoto(scope, id);
    assert.notEqual(loaded.uri, reloaded.uri);
    reloaded.release();
    await assert.rejects(
      f.api.loadBucketPhoto({ ...scope, householdId: "another" }, id),
      /no longer/,
    );
    f.state.quota = true;
    await assert.rejects(f.api.persistBucketPhoto(scope, asset), /quota/);
    assert.equal(f.records.size, 2);
    f.state.quota = false;
    await f.api.clearBucketPhotosForUser(scope.userId);
    assert.equal(f.records.size, 1);
    const other = await f.api.loadBucketPhoto(
      { ...scope, userId: "other-user" },
      second,
    );
    other.release();
    await f.api.releasePickedBucketPhoto(asset);
  } finally {
    URL.revokeObjectURL(picked);
    f.restore();
  }
});
test("picker cancellation and undecodable images leave photo storage untouched", async () => {
  const f = photoStorageFixture("android");
  try {
    f.state.canceled = true;
    assert.equal(await f.api.chooseBucketPhoto(), null);
    assert.equal(f.state.picks, 1);
    f.state.badImage = true;
    await assert.rejects(
      f.api.persistBucketPhoto(scope, {
        uri: "file:///cache/DocumentPicker/chosen.png",
      }),
      /couldn’t be opened/,
    );
    assert.equal(
      [...f.files.keys()].filter((x) => x.includes("documents")).length,
      0,
    );
  } finally {
    f.restore();
  }
});
