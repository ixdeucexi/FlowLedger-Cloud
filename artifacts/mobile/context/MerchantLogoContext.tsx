import { useQuery } from "@tanstack/react-query";
import React, { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import { AppState, Platform } from "react-native";

import { useAuth } from "@/context/AuthContext";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { DEV_DEMO_USER_ID } from "@/lib/demoMode";
import { loadApprovedLogos, type MerchantLogo } from "@/lib/merchantLogoApi";
import { merchantLogoKey } from "@/lib/merchantLogoKey";

type Library = {
  logos: MerchantLogo[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

const empty: MerchantLogo[] = [];
const LibraryContext = createContext<Library>({ logos: empty, loading: false, error: null, refresh: async () => {} });
type ApprovedArtwork = { id: string; source: { uri: string }; scale: number };
const ArtworkContext = createContext<ReadonlyMap<string, ApprovedArtwork>>(new Map());
const resumeInterval = 60_000;

export function MerchantLogoProvider({ children }: { children: React.ReactNode }) {
  const { user, demoMode, loading } = useAuth();
  const { online } = useNetworkStatus();
  const userId = !loading && !demoMode && !user?.is_anonymous && user?.id !== DEV_DEMO_USER_ID
    ? user?.id : undefined;
  const enabled = !!userId && online === true;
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
    if (enabled) await refetch();
  }, [enabled, refetch]);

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
        // Name keys never contain a colon. A saved selection can only resolve
        // to an image still present in the approved catalog.
        entries.set(`shared:${logo.id}`, art);
      }
    }
    return entries;
  }, [logos]);
  const library = useMemo<Library>(() => ({
    logos, loading: enabled && isFetching, refresh,
    error: userId && online === false ? "Reconnect to refresh the logo library."
      : isError ? "Could not load shared logos. Please try again." : null,
  }), [logos, enabled, isFetching, refresh, userId, online, isError]);

  return (
    <LibraryContext.Provider value={library}>
      <ArtworkContext.Provider value={artwork}>{children}</ArtworkContext.Provider>
    </LibraryContext.Provider>
  );
}

export function useMerchantLogos() {
  return useContext(LibraryContext);
}

export function useApprovedMerchantArtwork(label?: string | null, logoRef?: string | null) {
  const artwork = useContext(ArtworkContext);
  if (!artwork.size) return undefined;
  const selected = logoRef?.startsWith("shared:") ? artwork.get(logoRef) : undefined;
  return selected ?? (label ? artwork.get(merchantLogoKey(label)) : undefined);
}
