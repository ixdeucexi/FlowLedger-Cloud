import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import React from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import type { DashboardForecastLow } from "@/lib/dashboardForecastLow";
import { dateOnlyToLocalDate } from "@/lib/dateLabels";

const money = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dateLabel = (date: string, full = false) => dateOnlyToLocalDate(date)?.toLocaleDateString("en-US", {
  month: full ? "long" : "short", day: "numeric", year: "numeric",
}) ?? date;

export function ForecastLowModal({ low, onClose }: { low: DashboardForecastLow; onClose: () => void }) {
  const c = useColors();
  const router = useRouter();
  const { hidden } = useMoneyPrivacy();
  useBackDismiss(true, onClose);

  const belowFloor = !hidden && low.status === "ready" && low.gap < 0;
  const viewDay = () => {
    onClose();
    if (low.status === "ready") {
      router.push({
        pathname: "/(tabs)/monthly",
        params: { openDate: low.lowDate, openDateAt: String(Date.now()) },
      });
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <ScrollView contentContainerStyle={styles.overlay}>
        <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <FloDialogHeader
            topic="Forecast low"
            accessory={
              <Pressable accessibilityRole="button" accessibilityLabel="Close forecast low" style={floDialogStyles.close} onPress={onClose}>
                <Feather name="x" color="#fff" size={20} />
              </Pressable>
            }
          />
          {low.status === "ready" ? (
            <>
              <Text style={[floDialogStyles.body, { color: c.foreground }]}>
                {`I checked your household’s projected end-of-day checking balances from ${dateLabel(low.startDate)} through ${dateLabel(low.endDate)}.`}
              </Text>
              <View style={[styles.summary, { backgroundColor: c.background, borderColor: c.border }]}>
                <Text style={[floDialogStyles.body, { color: c.mutedForeground }]}>Projected closing balance</Text>
                <Text sensitive style={[floDialogStyles.title, styles.amount, { color: belowFloor ? c.destructive : c.foreground }]}>
                  {money(low.balance)}
                </Text>
                <Text style={[floDialogStyles.body, { color: c.foreground }]}>{dateLabel(low.lowDate, true)}</Text>
                <View style={[styles.row, { borderTopColor: c.border }]}>
                  <Text style={[floDialogStyles.body, { color: c.mutedForeground }]}>Safety floor</Text>
                  <Text sensitive style={[styles.value, { color: c.foreground }]}>{money(low.floor)}</Text>
                </View>
                {!hidden && (
                  <Text style={[styles.value, { color: belowFloor ? c.destructive : low.gap === 0 ? c.warning : c.success }]}>
                    {low.gap === 0 ? "Right at your safety floor"
                      : `${money(Math.abs(low.gap))} ${belowFloor ? "below" : "above"} your safety floor`}
                  </Text>
                )}
              </View>
              <Text style={[floDialogStyles.body, { color: c.mutedForeground }]}>
                This is where checking could land with your current plan. Extra spending could push it lower.
              </Text>
            </>
          ) : (
            <Text accessibilityLiveRegion="polite" style={[floDialogStyles.body, { color: c.foreground }]}>
              {low.status === "loading"
                ? "I’m checking each day in your forecast…"
                : "I can’t see your full forecast right now, so I can’t show a reliable low."}
            </Text>
          )}
          <Pressable accessibilityRole="button" onPress={viewDay} style={[floDialogStyles.primary, styles.action, { backgroundColor: c.primary }]}>
            <Text style={[styles.value, { color: c.primaryForeground }]}>
              {low.status === "ready" ? "View this day in Forecast" : "Done"}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flexGrow: 1, justifyContent: "center", backgroundColor: "rgba(2,6,23,0.72)", padding: 18 },
  card: { width: "100%", maxWidth: 470, alignSelf: "center", gap: 14 },
  summary: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 5 },
  amount: { fontSize: 28, lineHeight: 35, fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 8, borderTopWidth: 1, marginTop: 6, paddingTop: 10 },
  value: { fontFamily: "Inter_700Bold", fontSize: 15, lineHeight: 22 },
  action: { padding: 12, justifyContent: "center", alignItems: "center" },
});
