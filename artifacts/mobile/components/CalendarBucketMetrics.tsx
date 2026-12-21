import React from "react";
import { StyleSheet } from "react-native";
import { PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";
import type { CalendarBucketAvailability } from "@/lib/calendarBucketAvailability";

export function CalendarBucketMetrics({ summary }: { summary: CalendarBucketAvailability }) {
  const c = useColors();
  const rows = [
    { label: "Planned", value: summary.planned, color: c.foreground },
    { label: "Spent", value: summary.spent, color: c.foreground },
    ...(summary.held > 0 ? [{ label: summary.holdLabel, value: summary.held, color: c.warning }] : []),
    summary.closed
      ? { label: "Released", value: summary.released, color: c.mutedForeground }
      : { label: "Remaining", value: summary.available, color: c.success },
  ];
  return (
    <View style={[styles.metrics, { backgroundColor: c.background + "66" }]}>
      {rows.map(({ label, value, color }, index) => (
        <View key={label} style={[styles.row, index === rows.length - 1 && { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8 }]}>
          <Text style={[styles.label, { color: c.mutedForeground }]}>{label}</Text>
          <Text sensitive style={[styles.amount, { color }]}>{value.toLocaleString("en-US", { style: "currency", currency: "USD" })}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  metrics: { width: "100%", borderRadius: 12, gap: 8, padding: 10 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 4 },
  label: { maxWidth: "100%", fontFamily: "Inter_500Medium", fontSize: 12 },
  amount: { maxWidth: "100%", marginLeft: "auto", fontFamily: "Inter_800ExtraBold", fontSize: 14, fontVariant: ["tabular-nums"] },
});
