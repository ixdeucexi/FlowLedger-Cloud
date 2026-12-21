import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";

import { FlowBackdrop } from "@/components/FlowBackdrop";
import { PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useThemeMode } from "@/context/ThemeContext";

type IconName = React.ComponentProps<typeof Feather>["name"];
type SummaryProps = {
  title: string;
  amount: string;
  badge: string;
  badgeTone?: "positive" | "attention" | "neutral";
  badgeIcon?: IconName;
  subtitle?: string;
  metrics?: { label: string; value: string; icon?: IconName }[];
  progress?: { label: string; value: number };
  note?: string;
  footer?: React.ReactNode;
};

const tones = { positive: "#a6ffde", attention: "#ffe49f", neutral: "#fff" };

/** Shared mobile summary. Callers supply their own formatted, scoped amounts. */
export function DashboardSummaryCard({
  title, amount, badge, badgeTone = "neutral", badgeIcon, subtitle,
  metrics = [], progress, note, footer,
}: SummaryProps) {
  const { appearance } = useThemeMode();
  const { hidden } = useMoneyPrivacy();
  const { width, fontScale } = useWindowDimensions();
  // Account for both 16pt page gutters and the inset. Allow wrapping as a
  // fallback for large system text and numbers wider than the available space.
  const available = (width - 68) / fontScale;
  const amountSize = hidden ? 36 : Math.max(20, Math.min(36, Math.floor(available / (amount.length * 0.68))));
  const stack = available < 228 || (!hidden && metrics.some(m => m.value.length * 11 > available / 2 - 14));
  const tint = tones[badgeTone];

  return (
    <View style={styles.card}>
      <FlowBackdrop highContrast={appearance.contrast === "high"} />
      <View style={styles.body}>
        <View style={styles.heading}>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.badge}>
            {badgeIcon && <Feather name={badgeIcon} size={13} color={tint} />}
            <Text style={[styles.badgeText, { color: tint }]}>{badge}</Text>
          </View>
        </View>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        <Text sensitive style={[styles.amount, { fontSize: amountSize }]}>{amount}</Text>
        {progress && (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={progress.label}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(progress.value) }}
            style={styles.track}
          >
            <View style={[styles.fill, { width: `${progress.value}%` }]} />
          </View>
        )}
        {metrics.length > 0 && (
          <View style={[styles.metrics, stack && styles.stack]}>
            {metrics.map(({ value, label, icon }, index) => (
              <View
                key={label}
                style={[
                  stack ? styles.stackedMetric : styles.metric,
                  index > 0 && (stack ? styles.divideRows : styles.divideColumns),
                ]}
              >
                <View style={styles.label}>
                  {icon && <Feather name={icon} size={14} color="#bdfff0" />}
                  <Text style={styles.labelText}>{label}</Text>
                </View>
                <Text sensitive style={styles.value}>{value}</Text>
              </View>
            ))}
          </View>
        )}
        {note && <Text style={styles.note}>{note}</Text>}
      </View>
      {footer && <View style={styles.footer}>{footer}</View>}
    </View>
  );
}

const divider = "rgba(228,255,250,0.24)";
const styles = StyleSheet.create({
  card: { width: "100%", borderRadius: 22, overflow: "hidden", backgroundColor: "#043d45" },
  body: { padding: 18 },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 },
  title: { maxWidth: "100%", color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold", letterSpacing: -0.2 },
  badge: {
    maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 5,
    borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "rgba(0,22,36,0.45)",
  },
  badgeText: { flexShrink: 1, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  subtitle: { fontSize: 13, color: "#e1faf5", fontFamily: "Inter_500Medium", marginTop: 3 },
  amount: {
    marginTop: 5, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"],
    color: "#fff", letterSpacing: -1,
  },
  track: { height: 6, backgroundColor: "rgba(255,255,255,0.20)", borderRadius: 6, marginTop: 14 },
  fill: { height: "100%", backgroundColor: "#76f5ce", borderRadius: 6 },
  metrics: { flexDirection: "row", marginTop: 17 },
  stack: { flexDirection: "column", gap: 10 },
  metric: { flex: 1, minWidth: 0, gap: 5, paddingRight: 12 },
  stackedMetric: { gap: 4 },
  divideColumns: { borderLeftWidth: 1, borderLeftColor: divider, paddingLeft: 14, paddingRight: 0 },
  divideRows: { borderTopWidth: 1, borderTopColor: divider, paddingTop: 10 },
  label: { flexGrow: 1, flexDirection: "row", alignItems: "center", gap: 5 },
  labelText: { flexShrink: 1, fontSize: 13, color: "#e1faf5", fontFamily: "Inter_500Medium" },
  value: { color: "#fff", fontSize: 17, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  note: { marginTop: 12, fontSize: 13, color: "#e1faf5", fontFamily: "Inter_400Regular" },
  footer: {
    backgroundColor: "rgba(0,22,39,0.32)", borderTopWidth: 1, borderTopColor: divider,
    paddingHorizontal: 18, paddingVertical: 14,
  },
});
