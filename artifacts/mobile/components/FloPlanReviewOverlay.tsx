import { PrivacyPressable as Pressable, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React, { useMemo } from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { AppText } from "@/components/AppText";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { buildPaydayReviewPlan, paydayReviewMessage } from "@/lib/paydayReview";
import type { StabilityProgress } from "@/lib/stability";

function money(value: number) { return value.toLocaleString("en-US", { style: "currency", currency: "USD" }); }
export function FloPlanReviewOverlay({ mode, progress, balanceAvailable, onClose }: { mode: "info" | "payday" | null; progress: StabilityProgress; balanceAvailable: boolean; onClose: () => void }) {
  const c = useColors();
  const budget = useBudget();
  // Do not build another forecast during Dashboard startup. Review is read-only and on demand.
  const review = useMemo(() => mode === "payday"
    ? buildPaydayReviewPlan(budget, new Date(), budget.settings.forecast_horizon_months, budget.settings.safety_floor)
    : null, [mode, budget]);
  const paragraphs = review ? paydayReviewMessage(review, budget.settings.safety_floor, budget.forecastConfidence.level, balanceAvailable) : [
    progress.reserveTarget > 0 ? `I count how many days of required bills your spare money could cover. I include expected paychecks, so backed-up days don’t tell you how long you could go without income.` : "Add your required bills first so I can calculate backed-up days.",
    `At the tightest point this month, I expect you’ll have ${money(progress.monthlyLowestBalance)}. After your ${money(progress.safetyFloor)} cushion, that leaves ${money(progress.protectedAmount)} to spare.`,
    progress.safeUntilPayday === true ? `Your bills and cushion look covered until ${progress.nextPaycheckLabel ?? "payday"}. You could still have zero backed-up days if money gets tight later this month.` : progress.safeUntilPayday === false ? `You'll need ${money(progress.paydayShortfall)} more to protect your cushion before ${progress.nextPaycheckLabel ?? "payday"}.` : "I need your next paycheck date to check whether your cushion stays covered until payday.",
  ];
  return <Modal visible={mode !== null} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
        <FloDialogHeader
          topic={mode === "payday" ? "Your payday review" : "Your stability path"}
          accessory={
            <Pressable accessibilityRole="button" accessibilityLabel="Close Flo review" onPress={onClose} style={floDialogStyles.close}>
              <Feather name="x" size={21} color="#fff" />
            </Pressable>
          }
        />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {paragraphs.map((paragraph, index) => <AppText key={index} style={[floDialogStyles.body, { color: c.foreground }]}>{paragraph}</AppText>)}
          {review && review.forecastComplete && review.nextPaycheck && review.billsDue.length > 0 && balanceAvailable && review.billsDue.every(bill => Number.isFinite(bill.amount)) ? <View style={[styles.bills, { backgroundColor: c.background, borderColor: c.border }]}>
            <AppText tone="title" style={{ color: c.foreground }}>Still planned before payday</AppText>
            {review.billsDue.map((bill, index) => (
              <View key={`${bill.id}-${bill.dueDate}-${index}`} style={styles.billRow}>
                <AppText style={[styles.bill, { color: c.mutedForeground }]}>
                  {bill.name} · {new Date(`${bill.dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </AppText>
                <AppText style={[styles.amount, { color: c.foreground }]}>{money(bill.amount)}</AppText>
              </View>
            ))}
          </View> : null}
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={onClose} style={[floDialogStyles.primary, styles.continue, { backgroundColor: c.primary }]}><AppText tone="button" style={[styles.buttonText, { color: c.primaryForeground }]}>Got it</AppText></Pressable>
      </View>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(2,6,23,0.72)", justifyContent: "center", alignItems: "center", padding: 18 },
  card: { width: "100%", maxWidth: 540, maxHeight: "94%" },
  scroll: { flexShrink: 1 },
  content: { paddingTop: 16, paddingBottom: 6, gap: 14 },
  bills: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  billRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 12, rowGap: 4 },
  bill: { flexBasis: 120, flexGrow: 1, fontSize: 13, lineHeight: 19 },
  amount: { fontFamily: "Inter_700Bold", fontSize: 14 },
  continue: { marginTop: 14, alignItems: "center", justifyContent: "center", padding: 12 },
  buttonText: { fontFamily: "Inter_700Bold", fontSize: 15 },
});
