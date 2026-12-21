import { useQuery } from "@tanstack/react-query";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";

import { useBudget } from "@/context/BudgetContext";
import { useAuth } from "@/context/AuthContext";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { DEV_DEMO_USER_ID } from "@/lib/demoMode";
import { loadApprovedLogos, loadOnlineLogos, onOnlineLogoSaved, type OnlineLogo, type MerchantLogo } from "@/lib/merchantLogoApi";
import { merchantLogoKey } from "@/lib/merchantLogoKey";

type Library = {
  logos: MerchantLogo[];
  onlineLogos: OnlineLogo[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

const empty: MerchantLogo[] = [];
const LibraryContext = createContext<Library>({ logos: empty, onlineLogos: [], loading: false, error: null, refresh: async () => {} });
type ApprovedArtwork = { id: string; source: { uri: string }; scale: number };
const ArtworkContext = createContext<ReadonlyMap<string, ApprovedArtwork>>(new Map());
const TransactionReferences = createContext<ReadonlyMap<string, string | null>>(new Map());
const resumeInterval = 60_000;

export function MerchantLogoProvider({ children }: { children: React.ReactNode }) {
  const { user, demoMode, loading } = useAuth();
  const { online } = useNetworkStatus();
  const userId = !loading && !demoMode && !user?.is_anonymous && user?.id !== DEV_DEMO_USER_ID
    ? user?.id : undefined;
  const enabled = !!userId && online === true;
  const { bills, activeHousehold, startupCoreReady } = useBudget();
  const scope = JSON.stringify([userId, activeHousehold?.householdId, activeHousehold?.budgetId]);
  // A transaction can inherit a saved choice for an exact bill name in
  // this household. Never match the private online image collection by name.
  const transactionRefs = useMemo(() => {
    const refs = new Map<string, string | null>();
    if (!userId || !activeHousehold || !startupCoreReady) return refs;
    for (const bill of bills) {
      const ref = bill.merchant_logo_ref;
      if (!ref) continue;
      const key = merchantLogoKey(bill.name);
      if (!key) continue;
      const previous = refs.get(key);
      refs.set(key, previous === undefined || previous === ref ? ref : null);
    }
    return refs;
  }, [userId, activeHousehold, startupCoreReady, bills]);
  const ids = useMemo(() => [...new Set(bills.flatMap(bill => {
    const ref = bill.merchant_logo_ref;
    return ref && /^online:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(ref) ? [ref.slice(7)] : [];
  }))].sort(), [bills]);
  const { data: assets, isError: assetError, refetch: reloadAssets } = useQuery({
    queryKey: ["merchant-logo-artwork", scope, ids],
    queryFn: ({ signal }) => loadOnlineLogos(userId!, ids, signal),
    enabled: enabled && ids.length > 0,
    gcTime: 0, staleTime: Infinity, retry: 1,
  });
  // Preview the last selection before the bill is saved. A choice can only
  // render by its explicit reference, never by matching another bill name.
  const [preview, setPreview] = useState<{ scope: string; logo: OnlineLogo } | null>(null);
  useEffect(() => onOnlineLogoSaved((owner, logo) => {
    if (userId && owner === userId) setPreview({ scope, logo });
  }), [userId, scope]);
  const onlineLogos = useMemo(() => {
    if (!userId) return [];
    const rows = assets ?? [];
    return preview?.scope === scope && !rows.some(row => row.id === preview.logo.id)
      ? [...rows, preview.logo] : rows;
  }, [assets, userId, scope, preview]);

  // This query contains only approved artwork. Queue and personal submission
  // pages are fetched separately by the library, never shared with the app.
  const { data, dataUpdatedAt, errorUpdatedAt, isFetching, isError, refetch } = useQuery({
    queryKey: ["merchant-logo-catalog", userId],
    queryFn: ({ signal }) => loadApprovedLogos(userId!, signal),
    enabled,
    gcTime: 0,
    staleTime: resumeInterval,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const refresh = useCallback(async () => {
    if (!enabled) return;
    await Promise.all([refetch(), ids.length && assetError ? reloadAssets() : undefined]);
  }, [enabled, refetch, ids.length, assetError, reloadAssets]);

  useEffect(() => {
    if (!enabled || isFetching) return;
    function resume() {
      if (Date.now() - Math.max(dataUpdatedAt, errorUpdatedAt) >= resumeInterval) void refresh();
    }
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const visible = () => { if (document.visibilityState === "visible") resume(); };
      document.addEventListener("visibilitychange", visible);
      window.addEventListener("focus", visible);
      return () => {
        document.removeEventListener("visibilitychange", visible);
        window.removeEventListener("focus", visible);
      };
    }
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") resume();
    });
    return () => subscription.remove();
  }, [enabled, isFetching, dataUpdatedAt, errorUpdatedAt, refresh]);

  const logos = userId && data ? data : empty;
  const artwork = useMemo(() => {
    const entries = new Map<string, ApprovedArtwork>();
    for (const logo of logos) {
      const key = merchantLogoKey(logo.name);
      if (key && logo.status === "approved" && logo.image) {
        const art = { id: logo.id, source: { uri: logo.image }, scale: 0.82 };
        entries.set(key, art);
        // Name keys never contain a colon. A shared selection can only resolve
        // to an image still present in the approved catalog.
        entries.set(`shared:${logo.id}`, art);
      }
    }
    for (const logo of onlineLogos) {
      entries.set("online:" + logo.id, { id: logo.id, source: { uri: logo.image }, scale: 0.82 });
    }
    return entries;
  }, [logos, onlineLogos]);
  const library = useMemo<Library>(() => ({
    logos, onlineLogos, loading: enabled && isFetching, refresh,
    error: userId && online === false ? "Reconnect to refresh the logo library."
      : isError ? "Could not load shared logos. Please try again."
      : assetError ? "Could not load selected online logos. Please try again." : null,
  }), [logos, onlineLogos, enabled, isFetching, refresh, userId, online, isError, assetError]);

  return (
    <LibraryContext.Provider value={library}>
      <TransactionReferences.Provider value={transactionRefs}>
        <ArtworkContext.Provider value={artwork}>{children}</ArtworkContext.Provider>
      </TransactionReferences.Provider>
    </LibraryContext.Provider>
  );
}

export function useMerchantLogos() {
  return useContext(LibraryContext);
}

export function useTransactionLogoRef(label?: string | null) {
  const refs = useContext(TransactionReferences);
  return label && refs.size ? refs.get(merchantLogoKey(label)) : undefined;
}

export function useApprovedMerchantArtwork(label?: string | null, logoRef?: string | null, original?: string | null) {
  const artwork = useContext(ArtworkContext);
  if (!artwork.size) return undefined;
  const selected = logoRef && (logoRef.startsWith("shared:") || logoRef.startsWith("online:")) ? artwork.get(logoRef) : undefined;
  return selected ?? (original && original !== label ? artwork.get(merchantLogoKey(original)) : undefined)
    ?? (label ? artwork.get(merchantLogoKey(label)) : undefined);
}
