import Feather from "@expo/vector-icons/Feather";
import React, { useCallback, useRef, useState } from "react";
import { Platform, type ScrollView, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PrivacyPressable as Pressable, PrivacyText as Text } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";
import { nativeTabBarMetrics, webTabBarMetrics } from "@/lib/mobileLayout";

/** The tab bar overlays the scroll view. Use the same metrics as the tab layout. */
export function useForecastFrame(toolbarGap = 0) {
  const { bottom } = useSafeAreaInsets();
  const iosWeb = Platform.OS === "web" && typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const tabs = Platform.OS === "web" ? webTabBarMetrics(bottom, iosWeb) : nativeTabBarMetrics(bottom);
  const scroll = useRef<ScrollView>(null);
  const [viewport, setViewport] = useState(0);
  const [offset, setOffset] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const onViewport = useCallback((event: LayoutChangeEvent) => setViewport(event.nativeEvent.layout.height), []);
  // Web reports size changes, but may miss a calendar that only moved down.
  // Measure the controls themselves so opening Options always recalculates fit.
  const onToolbar = useCallback((event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setOffset(y + height);
  }, []);
  const height = expanded || offset === null ? 0 : Math.max(0, viewport - offset - toolbarGap - tabs.height - 8);
  function toggle() {
    scroll.current?.scrollTo({ y: 0, animated: false });
    setExpanded(value => !value);
  }
  return { onViewport, onToolbar, height, bottom: tabs.height + 4, expanded, toggle, scroll };
}

export function ForecastSizeButton({ expanded, toggle, showLabel }: { expanded: boolean; toggle: () => void; showLabel?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={expanded ? "Fit full month" : "Expand calendar labels"}
      accessibilityHint={expanded ? "Fit all weeks above the bottom tabs" : "Show a taller calendar with more payments per day"}
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      onPress={toggle}
      style={({ pressed }) => ({
        borderRadius: 13, ...(showLabel ? { flex: 1, minHeight: 60, padding: 5, gap: 5 } : { width: 44, height: 44 }), alignItems: "center", justifyContent: "center",
        borderWidth: 1, borderColor: expanded ? c.primary : c.border,
        backgroundColor: expanded ? c.primary : c.card, opacity: pressed ? 0.7 : 1,
      })}
    >
      <Feather name={expanded ? "minimize-2" : "maximize-2"} size={18} color={expanded ? c.primaryForeground : c.foreground} />
      {showLabel && <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 11, textAlign: "center", color: expanded ? c.primaryForeground : c.foreground }}>
        {expanded ? "Fit month" : "More labels"}
      </Text>}
    </Pressable>
  );
}
