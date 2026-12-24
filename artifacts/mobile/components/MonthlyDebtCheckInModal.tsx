import Feather from "@expo/vector-icons/Feather";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { AppText } from "@/components/AppText";
import type { Bill } from "@/context/BudgetContext";
import { useAuth } from "@/context/AuthContext";
import { useBudget } from "@/context/BudgetContext";
import { useMembership } from "@/context/MembershipContext";
import { useColors } from "@/hooks/useColors";
import {
  calendarMonthKey,
  monthlyDebtCheckInStorageKey,
  needsMonthlyDebtCheckIn,
} from "@/lib/monthlyDebtCheckIn";

function money(value: number): string {
  return Math.max(0, Number(value) || 0).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function MonthlyDebtCheckInModal({ onReview }: { onReview: () => void }) {
  const c = useColors();
  const { user } = useAuth();
  const { bills, activeHousehold, demoMode } = useBudget();
  const { effectiveTier, loading } = useMembership();
  const [visible, setVisible] = useState(false);

  const activeDebts = useMemo(
    () => bills
      .filter((bill) => bill.is_debt && bill.balance > 0.009 && !bill.end_date)
      .sort((left, right) => left.balance - right.balance || left.name.localeCompare(right.name)),
    [bills],
  );
  const monthKey = calendarMonthKey();
  const householdId = activeHousehold?.householdId ?? activeHousehold?.budgetId ?? "personal";
  const storageKey = user?.id
    ? monthlyDebtCheckInStorageKey(user.id, householdId, monthKey)
    : null;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (
      loading
      || demoMode
      || effectiveTier !== "free"
      || !storageKey
      || !needsMonthlyDebtCheckIn(activeDebts)
    ) {
      setVisible(false);
      return () => { cancelled = true; };
    }

    void AsyncStorage.getItem(storageKey).then((seen) => {
      if (cancelled || seen) return;
      timer = setTimeout(() => {
        if (!cancelled) setVisible(true);
      }, 900);
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeDebts, demoMode, effectiveTier, loading, storageKey]);

  const closeForMonth = async () => {
    setVisible(false);
    if (storageKey) await AsyncStorage.setItem(storageKey, new Date().toISOString()).catch(() => undefined);
  };

  const review = async () => {
    await closeForMonth();
    onReview();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => void closeForMonth()}>
      <ScrollView contentContainerStyle={styles.backdrop}>
        <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <FloDialogHeader
            topic="Monthly debt check-in"
            accessory={
              <Pressable accessibilityRole="button" accessibilityLabel="Close monthly debt check-in" style={floDialogStyles.close} onPress={() => void closeForMonth()}>
                <Feather name="x" size={21} color="#fff" />
              </Pressable>
            }
          />
          <AppText accessibilityRole="header" tone="title" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>
            Have your balances or minimums changed?
          </AppText>
          <AppText style={[floDialogStyles.body, styles.message, { color: c.mutedForeground }]}>
            I use these amounts for your forecast and debt snowball. Let’s check them against your latest statements.
          </AppText>

          <View style={[styles.debtList, { backgroundColor: c.muted, borderColor: c.border }]}>
            {activeDebts.slice(0, 3).map((debt: Bill) => (
              <View key={debt.id} style={styles.debtRow}>
                <View style={styles.debtNameWrap}>
                  <AppText tone="title" style={[styles.debtName, { color: c.foreground }]}>{debt.name}</AppText>
                  <AppText style={[styles.debtMeta, { color: c.mutedForeground }]}>{money(debt.amount)} minimum</AppText>
                </View>
                <AppText tone="number" style={[styles.debtBalance, { color: c.foreground }]}>{money(debt.balance)}</AppText>
              </View>
            ))}
            {activeDebts.length > 3 ? (
              <AppText style={[styles.more, { color: c.mutedForeground }]}>+{activeDebts.length - 3} more active debt{activeDebts.length - 3 === 1 ? "" : "s"}</AppText>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Review debt balances and minimum payments"
            onPress={() => void review()}
            style={({ pressed }) => [floDialogStyles.primary, styles.primary, { backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 }]}
          >
            <Feather name="edit-3" size={17} color={c.primaryForeground} />
            <AppText tone="title" style={[styles.primaryText, { color: c.primaryForeground }]}>Review my debts</AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss debt check-in until next month"
            onPress={() => void closeForMonth()}
            style={({ pressed }) => [styles.secondary, { borderColor: c.border, opacity: pressed ? 0.72 : 1 }]}
          >
            <AppText tone="title" style={[styles.secondaryText, { color: c.foreground }]}>Everything is current</AppText>
          </Pressable>
          <AppText style={[styles.note, { color: c.mutedForeground }]}>I’ll check in again next month.</AppText>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flexGrow: 1, backgroundColor: "rgba(2,6,23,0.72)", alignItems: "center", justifyContent: "center", padding: 18 },
  card: { width: "100%", maxWidth: 520 },
  title: { marginTop: 16 },
  message: { marginTop: 8 },
  debtList: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 6, marginTop: 14 },
  debtRow: { minHeight: 50, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4, paddingVertical: 6 },
  debtNameWrap: { flexGrow: 1, flexBasis: 108, minWidth: 0 },
  debtName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  debtMeta: { fontSize: 12, marginTop: 2 },
  debtBalance: { fontSize: 15, fontFamily: "Inter_700Bold" },
  more: { fontSize: 12, fontFamily: "Inter_600SemiBold", paddingBottom: 7 },
  primary: { marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 12 },
  primaryText: { fontSize: 15, fontFamily: "Inter_700Bold", flexShrink: 1, textAlign: "center" },
  secondary: { minHeight: 46, borderRadius: 16, borderWidth: 1, marginTop: 8, alignItems: "center", justifyContent: "center", padding: 12 },
  secondaryText: { fontSize: 14, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  note: { fontSize: 12, lineHeight: 17, textAlign: "center", marginTop: 10 },
});
