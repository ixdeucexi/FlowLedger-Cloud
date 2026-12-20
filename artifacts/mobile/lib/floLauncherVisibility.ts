export type FloLauncherPreferenceState = {
  enabled: boolean;
  explicitlyEnabled: boolean;
  ready: boolean;
  saving: boolean;
  error: string | null;
};

/** Page visibility is temporary and never changes the saved shortcut setting. */
export function hideFloOnBudgetPage(pathname: string, zeroBudgetEnabled: boolean): boolean {
  const path = pathname.split(/[?#]/, 1)[0]!.split("/")
    .filter(segment => segment && !/^\([^/]+\)$/.test(segment)).join("/");
  return path === "category-budget" || zeroBudgetEnabled && path === "transactions";
}

export function createFloUndoPressGate() {
  let started = false;
  return {
    reset() {
      started = false;
    },
    begin() {
      started = true;
    },
    pressIn(platform: string, event: object) {
      // Browsers synthesize mousedown after a touch ends. Only a real
      // pointerdown (begin) or keyboard press can arm web Undo.
      if (
        platform !== "web" ||
        ("key" in event &&
          (event.key === "Enter" ||
            event.key === " " ||
            event.key === "Spacebar"))
      ) {
        started = true;
      }
    },
    consume() {
      const accepted = started;
      started = false;
      return accepted;
    },
  };
}

const stores = new Map<
  string,
  ReturnType<typeof createFloLauncherPreferenceStore>
>();
export function scopedFloLauncherPreferenceStore(
  userId: string,
  householdId: string,
  read: () => Promise<{ floLauncherEnabled?: unknown }>,
  write: (enabled: boolean) => Promise<void>,
) {
  const key = JSON.stringify([userId, householdId]);
  let store = stores.get(key);
  if (!store) {
    store = createFloLauncherPreferenceStore(read, write);
    stores.set(key, store);
  }
  return store;
}

export function clearFloLauncherPreferenceStoresForUser(userId: string) {
  for (const key of stores.keys()) {
    if (JSON.parse(key)[0] === userId) stores.delete(key);
  }
}

export function createFloLauncherPreferenceStore(
  read: () => Promise<{ floLauncherEnabled?: unknown }>,
  write: (enabled: boolean) => Promise<void>,
) {
  let state: FloLauncherPreferenceState = {
    enabled: true,
    explicitlyEnabled: false,
    ready: false,
    saving: false,
    error: null,
  };
  let hydration: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<FloLauncherPreferenceState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate() {
      if (state.ready) return Promise.resolve();
      if (hydration) return hydration;
      publish({ error: null });
      hydration = read()
        .then((preferences) => {
          publish({
            enabled: preferences.floLauncherEnabled !== false,
            explicitlyEnabled: preferences.floLauncherEnabled === true,
            ready: true,
          });
        })
        .catch(() => {
          publish({
            error: "Couldn't load the Flo shortcut setting. Try again.",
          });
        })
        .finally(() => {
          hydration = null;
        });
      return hydration;
    },
    async setEnabled(enabled: boolean) {
      if (!state.ready || state.saving) return false;
      publish({ saving: true, error: null });
      try {
        await write(enabled);
        publish({ enabled, explicitlyEnabled: enabled, saving: false });
        return true;
      } catch {
        publish({
          saving: false,
          error:
            "Couldn't save the Flo shortcut setting. Your previous setting is unchanged.",
        });
        return false;
      }
    },
  };
}
