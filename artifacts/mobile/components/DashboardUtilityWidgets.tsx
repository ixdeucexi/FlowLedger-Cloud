import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React, { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";

import { useColors } from "@/hooks/useColors";
import { visibleDashboardWidgets, type DashboardLayoutPreference } from "@/lib/dashboardCustomization";
import type { TodayDecision, TodayDecisionTone } from "@/lib/todaysDecisions";

type Props = {
  layout: DashboardLayoutPreference;
  decisions: TodayDecision[];
  reviewCount: number;
  compact?: boolean;
  widgetId?: "today_decisions" | "review_center" | "reports_insights";
  onNavigate: (route: string, params?: Record<string, string>) => void;
};

const TONE_ICON: Record<TodayDecisionTone, React.ComponentProps<typeof Feather>["name"]> = {
  safe: "check-circle",
  watch: "clock",
  risk: "alert-triangle",
  info: "compass",
};

export function DashboardUtilityWidgets({ layout, decisions, reviewCount, compact = false, widgetId, onNavigate }: Props) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const stack = compact || width < 1120;
  const [expanded, setExpanded] = useState(false);
  const visible = useMemo(() => visibleDashboardWidgets(layout).filter(id =>
    (id === "today_decisions" || id === "review_center" || id === "reports_insights") && (!widgetId || id === widgetId),
  ), [layout, widgetId]);
  // Only collapse optional suggestions, never a warning or an imminent bill.
  const compactDecisionLimit = decisions.reduce((limit, decision, index) =>
    decision.tone === "watch" || decision.tone === "risk" ? Math.max(limit, index + 1) : limit, 2);
  const reviewInNextUp = !layout.hidden.includes("today_decisions")
    && decisions.some(decision => decision.id === "review-center");
  const visibleDecisions = compact && !expanded ? decisions.slice(0, compactDecisionLimit) : decisions;

  const toneColor = (tone: TodayDecisionTone) => {
    if (tone === "safe") return c.success;
    if (tone === "watch") return c.warning;
    if (tone === "risk") return c.destructive;
    return c.accent;
  };

  return (
    <View style={[styles.grid, stack && styles.gridStacked]}>
      {visible.map(widgetId => {
        if (widgetId === "today_decisions") {
          return (
            <View
              key={widgetId}
              style={[
                styles.card,
                styles.decisionsCard,
                !stack && styles.decisionsCardWide,
                { backgroundColor: c.card, borderColor: c.border },
              ]}
            >
              <Text accessibilityRole="header" style={[styles.cardTitle, { color: c.foreground }]}>Next up</Text>
              <View style={[styles.decisionList, !stack && styles.decisionColumns]}>
                {visibleDecisions.map((decision, index) => {
                  const color = toneColor(decision.tone);
                  return (
                    <Pressable
                      key={decision.id}
                      accessibilityRole="link"
                      accessibilityLabel={`${decision.actionLabel}: ${decision.title}. ${decision.reason}`}
                      onPress={() => onNavigate(decision.route, decision.params)}
                      style={({ pressed }) => [
                        styles.decisionRow, !stack && styles.decisionColumn,
                        index > 0 && (stack
                          ? { borderTopColor: c.border, borderTopWidth: 1 }
                          : { borderLeftColor: c.border, borderLeftWidth: 1, paddingLeft: 16 }),
                        { opacity: pressed ? 0.65 : 1 },
                      ]}
                    >
                      <View style={[styles.decisionIcon, { backgroundColor: color + "17", borderColor: color + "30" }]}>
                        <Feather name={TONE_ICON[decision.tone]} size={16} color={color} />
                      </View>
                      <View style={styles.decisionCopy}>
                        <Text style={[styles.decisionTitle, { color: c.foreground }]}>{decision.title}</Text>
                        <Text style={[styles.decisionReason, { color: c.mutedForeground }]}>{decision.reason}</Text>
                      </View>
                      <Feather name="chevron-right" size={17} color={c.mutedForeground} />
                    </Pressable>
                  );
                })}
              </View>
              {compact && decisions.length > compactDecisionLimit ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  aria-expanded={expanded}
                  onPress={() => setExpanded(value => !value)}
                  style={[styles.expandButton, { borderTopColor: c.border }]}
                >
                  <Text style={[styles.expandText, { color: c.primary }]}>{expanded ? "Show less" : `View ${decisions.length - compactDecisionLimit} more`}</Text>
                  <Feather name={expanded ? "chevron-up" : "chevron-down"} size={15} color={c.primary} />
                </Pressable>
              ) : null}
            </View>
          );
        }

        const review = widgetId === "review_center";
        const title = review ? "Review Center" : "Reports & Insights";
        const subtitle = review
          ? reviewCount === 0
            ? "Your posted activity is reviewed"
            : reviewInNextUp
              ? "See posted activity and plan items"
              : `${reviewCount} ${reviewCount === 1 ? "item needs" : "items need"} your attention`
          : "Explore trends, categories, and next steps";
        const icon = review ? "check-square" : "bar-chart-2";
        const color = review ? c.primary : c.accent;
        const route = review ? "/(tabs)/review" : "/(tabs)/reports";

        return (
          <Pressable
            key={widgetId}
            accessibilityRole="link"
            accessibilityLabel={`Open ${title}`}
            onPress={() => onNavigate(route)}
            style={({ pressed }) => [
              styles.card,
              styles.shortcutCard,
              !stack && styles.shortcutCardWide,
              { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.76 : 1 },
            ]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: color + "18", borderColor: color + "32" }]}>
              <Feather name={icon} size={21} color={color} />
            </View>
            <View style={styles.shortcutCopy}>
              <Text style={[styles.shortcutTitle, { color: c.foreground }]}>{title}</Text>
              <Text style={[styles.shortcutSubtitle, { color: c.mutedForeground }]}>{subtitle}</Text>
            </View>
            <Feather name="arrow-up-right" size={18} color={color} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", alignItems: "stretch", gap: 14, width: "100%" },
  gridStacked: { flexDirection: "column" },
  card: { borderWidth: 1, borderRadius: 20, overflow: "hidden" },
  decisionsCard: { width: "100%", padding: 17 },
  decisionsCardWide: { flex: 2.1, minWidth: 0 },
  shortcutCard: { minHeight: 88, flexDirection: "row", alignItems: "center", gap: 13, padding: 16 },
  shortcutCardWide: { flex: 1, minWidth: 0 },
  cardTitle: { fontFamily: "Inter_800ExtraBold", fontSize: 17, letterSpacing: -0.2 },
  decisionList: { marginTop: 6 },
  decisionColumns: { flexDirection: "row", gap: 16 },
  decisionColumn: { flex: 1, minWidth: 0 },
  decisionRow: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 48, paddingVertical: 11 },
  decisionIcon: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  decisionCopy: { flex: 1, minWidth: 0 },
  decisionTitle: { fontFamily: "Inter_700Bold", fontSize: 14, lineHeight: 19 },
  decisionReason: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 18, marginTop: 2 },
  expandButton: { minHeight: 42, borderTopWidth: 1, marginHorizontal: -17, marginBottom: -17, paddingHorizontal: 17, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  expandText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  shortcutIcon: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  shortcutCopy: { flex: 1, minWidth: 0 },
  shortcutTitle: { fontFamily: "Inter_800ExtraBold", fontSize: 15 },
  shortcutSubtitle: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 17, marginTop: 4 },
});
