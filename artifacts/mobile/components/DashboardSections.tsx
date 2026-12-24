import Feather from "@expo/vector-icons/Feather";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { PrivacyPressable as Pressable } from "@/components/privacy/PrivacyPrimitives";
import { AppText } from "@/components/AppText";
import { useColors } from "@/hooks/useColors";
import {
  DASHBOARD_WIDGETS,
  DASHBOARD_WIDGET_IDS,
  visibleDashboardWidgets,
  type DashboardLayoutPreference,
  type DashboardWidgetId,
} from "@/lib/dashboardCustomization";

const DESKTOP_HALF_WIDTH = new Set<DashboardWidgetId>([
  "review_center", "reports_insights", "recent_activity", "upcoming_payments", "category_budget", "savings_goals",
]);

export const MOBILE_DASHBOARD_WIDGET_IDS: readonly DashboardWidgetId[] = [
  "setup", "zero_based_budget", "overview", "accounts", "snapshot", "today_decisions", "review_center", "reports_insights",
  "monthly_plan", "buckets", "stability_path", "debt_planner", "quick_actions", "breathing_room",
];

export const DESKTOP_DASHBOARD_WIDGET_IDS: readonly DashboardWidgetId[] = [
  "setup", "overview", "accounts", "snapshot", "today_decisions", "review_center", "reports_insights",
  "monthly_plan", "buckets", "stability_path", "debt_planner", "quick_actions",
  "recent_activity", "upcoming_payments", "category_budget", "savings_goals",
];

const SECONDARY = new Set<DashboardWidgetId>([
  "snapshot", "review_center", "reports_insights", "monthly_plan", "buckets",
  "stability_path", "debt_planner", "category_budget", "breathing_room",
]);

function DashboardDetails({ children, desktop, summary }: {
  children: React.ReactNode;
  desktop: boolean;
  summary: string;
}) {
  const c = useColors();
  const [expanded, setExpanded] = useState(false);
  const title = expanded ? "Fewer details" : "More details";
  return (
    <View style={styles.sections}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={summary}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        onPress={() => setExpanded(value => !value)}
        style={({ pressed }) => [styles.toggle, {
          backgroundColor: c.card, borderColor: expanded ? c.primary : c.border, opacity: pressed ? 0.8 : 1,
        }]}
      >
        <View style={[styles.detailsIcon, { backgroundColor: c.primary + "17" }]}>
          <Feather name="layers" size={19} color={c.primary} />
        </View>
        <View style={styles.detailsCopy}>
          <AppText style={[styles.detailsTitle, { color: c.foreground }]}>{title}</AppText>
          <AppText style={[styles.detailsHint, { color: c.mutedForeground }]}>{summary}</AppText>
        </View>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={19} color={c.primary} />
      </Pressable>
      {expanded ? <View style={[styles.sections, desktop && styles.desktop]}>{children}</View> : null}
    </View>
  );
}

/** Presentation order only. Every section receives the existing financial values. */
export function DashboardSections({ layout, sections, desktop = false, ready = true, loading = false, showMonthlyPlan = false, showBreathingRoom = false, onCustomize, onReset }: {
  layout: DashboardLayoutPreference;
  sections: Partial<Record<DashboardWidgetId, React.ReactNode>>;
  desktop?: boolean;
  ready?: boolean;
  loading?: boolean;
  showMonthlyPlan?: boolean;
  showBreathingRoom?: boolean;
  onCustomize?: () => void;
  onReset?: () => void;
}) {
  const c = useColors();
  if (!ready) return null;
  const visible = visibleDashboardWidgets(layout).filter(id => sections[id] != null && sections[id] !== false);
  if (!visible.length) return (
    <View style={[styles.empty, { backgroundColor: c.card, borderColor: c.border }]}>
      <AppText accessibilityRole="header" style={[styles.emptyTitle, { color: c.foreground }]}>Your Dashboard is empty</AppText>
      <AppText style={[styles.emptyCopy, { color: c.mutedForeground }]}>Choose the cards you want to see. Your accounts and plan are saved.</AppText>
      <View style={styles.emptyActions}>
        {onCustomize ? <Pressable accessibilityRole="button" onPress={onCustomize} style={[styles.button, { backgroundColor: c.primary }]}>
          <AppText style={[styles.buttonText, { color: c.primaryForeground }]}>Choose cards</AppText>
        </Pressable> : null}
        {onReset ? <Pressable accessibilityRole="button" disabled={loading} onPress={onReset} style={[styles.button, { borderWidth: 1, borderColor: c.border, opacity: loading ? 0.5 : 1 }]}>
          <AppText style={[styles.buttonText, { color: c.foreground }]}>Restore default layout</AppText>
        </Pressable> : null}
      </View>
    </View>
  );
  // Leave explicitly arranged or hidden cards in their chosen positions.
  // On the standard dashboard the snapshot is already in the balance card,
  // and Next up carries any open review. Keep shortfalls visible as well.
  const standard = !layout.hidden.length && visible.includes("overview")
    && layout.order.every((id, index) => DASHBOARD_WIDGET_IDS[index] === id);
  const details = standard ? visible.filter(id => SECONDARY.has(id)
    && !(id === "monthly_plan" && showMonthlyPlan)
    && !(id === "breathing_room" && showBreathingRoom)
    && !(id === "review_center" && !visible.includes("today_decisions"))) : [];
  const section = (id: DashboardWidgetId) => (
    <View key={id} accessibilityLabel={`Dashboard section: ${DASHBOARD_WIDGETS[id].label}`}
      style={[styles.section, desktop && DESKTOP_HALF_WIDTH.has(id) && styles.halfSection]}>
      {sections[id]}
    </View>
  );
  return (
    <View style={[styles.sections, desktop && styles.desktop]}>
      {visible.filter(id => !details.includes(id)).map(section)}
      {details.length > 0 ? (
        <DashboardDetails desktop={desktop}
          summary={details.includes("monthly_plan")
            ? "Monthly plan, buckets, debt payoff and reports"
            : "Buckets, debt payoff, stability and reports"}>
          {details.map(section)}
        </DashboardDetails>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { width: "100%", flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 16, minHeight: 64 },
  detailsIcon: { height: 38, width: 38, borderRadius: 13, justifyContent: "center", alignItems: "center" },
  detailsCopy: { flex: 1, minWidth: 0, gap: 3 },
  detailsTitle: { fontFamily: "Inter_700Bold", fontSize: 16 },
  detailsHint: { fontSize: 13, lineHeight: 18 },
  empty: { width: "100%", minWidth: 0, padding: 24, borderRadius: 22, borderWidth: 1, gap: 12 },
  emptyTitle: { fontSize: 20, fontWeight: "700" },
  emptyCopy: { fontSize: 14, lineHeight: 21 },
  emptyActions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  button: { minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  buttonText: { fontSize: 14, fontWeight: "600" },
  sections: { width: "100%", gap: 16 },
  desktop: { gap: 18, flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start" },
  section: { width: "100%", minWidth: 0 },
  halfSection: { width: "48%", flexGrow: 1, minWidth: 0 },
});
