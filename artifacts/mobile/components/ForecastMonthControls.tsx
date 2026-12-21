import Feather from "@expo/vector-icons/Feather";
import React, { useCallback, useRef, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, type ScrollView, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import { useThemeMode } from "@/context/ThemeContext";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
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

type ForecastMonthBarProps = {
  title: string;
  onPrevious: () => void;
  onNext: () => void;
  onSearch?: () => void;
};

/** Household navigation joins the grid. Individual accounts show a separate summary below it. */
export function ForecastMonthBar({ title, onPrevious, onNext, onSearch }: ForecastMonthBarProps) {
  const { appearance } = useThemeMode();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 360;
  const month = <Text style={[styles.month, compact && styles.compactMonth]}>{title}</Text>;
  const arrow = (previous: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={previous
        ? onSearch ? "Previous forecast month" : "Previous account forecast month"
        : onSearch ? "Next forecast month" : "Next account forecast month"}
      onPress={previous ? onPrevious : onNext}
      style={styles.arrowTarget}
    >
      {({ pressed }) => (
        <View style={[styles.arrow, pressed && styles.arrowPressed]}>
          <Feather name={previous ? "chevron-left" : "chevron-right"} size={21} color="#fff" />
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={[styles.bar, onSearch && styles.joinedBar, height >= 740 && styles.roomyBar]}>
      <FlowBackdrop highContrast={appearance.contrast === "high"} />
      {arrow(true)}
      {onSearch ? (
        <Pressable
          onPress={onSearch}
          accessibilityRole="button"
          accessibilityLabel={`Search months. Current month is ${title}`}
          style={({ pressed }) => [styles.center, pressed && styles.centerPressed]}
        >
          {month}
          <Feather name="chevron-down" size={16} color="#d1f7ee" />
        </Pressable>
      ) : <View style={styles.center}>{month}</View>}
      {arrow(false)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 6,
    backgroundColor: "#043641", borderRadius: 21, overflow: "hidden",
  },
  joinedBar: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  roomyBar: { paddingVertical: 6 },
  arrowTarget: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  arrow: {
    width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17,
    backgroundColor: "rgba(0,22,33,0.28)", borderColor: "rgba(212,255,245,0.24)", borderWidth: 1,
  },
  arrowPressed: { backgroundColor: "rgba(0,22,33,0.55)" },
  center: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  centerPressed: { opacity: 0.75 },
  month: { flexShrink: 1, textAlign: "center", fontFamily: "Inter_700Bold", fontSize: 21, color: "#fff", letterSpacing: -0.5 },
  compactMonth: { fontSize: 18 },
});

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
