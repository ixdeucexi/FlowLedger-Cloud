import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useReducedMotion } from "@/hooks/useReducedMotion";

export type DebtPaymentAppliedDetail = {
  debtName: string;
  amount: number;
  paymentDate: string;
  scheduled?: boolean;
  balanceBefore?: number;
  balanceAfter?: number;
  rolledToDebtName?: string;
  extraMessage?: string;
};

interface Props {
  visible: boolean;
  detail: DebtPaymentAppliedDetail | null;
  onClose: () => void;
}

const CELEBRATION_PARTICLES = [
  { color: "#a855f7", x: -124, y: -44 }, { color: "#22d3ee", x: -96, y: -98 },
  { color: "#facc15", x: -46, y: -126 }, { color: "#fb7185", x: 12, y: -132 },
  { color: "#34d399", x: 68, y: -112 }, { color: "#60a5fa", x: 108, y: -68 },
  { color: "#f97316", x: 128, y: -8 }, { color: "#e879f9", x: 110, y: 52 },
  { color: "#2dd4bf", x: 68, y: 94 }, { color: "#fde047", x: 12, y: 110 },
  { color: "#818cf8", x: -50, y: 98 }, { color: "#fb7185", x: -108, y: 48 },
] as const;

function money(amount?: number) {
  if (amount === undefined || !Number.isFinite(amount)) return "—";
  return `$${Math.max(0, amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export function DebtPaymentAppliedModal({ visible, detail, onClose }: Props) {
  const c = useColors();
  const reduceMotion = useReducedMotion();
  const celebration = useRef(new Animated.Value(0)).current;
  useBackDismiss(visible, onClose);
  const paidOff = detail?.balanceAfter !== undefined && detail.balanceAfter <= 0.005;

  useEffect(() => {
    if (!visible || !paidOff || reduceMotion) {
      celebration.stopAnimation();
      celebration.setValue(0);
      return;
    }

    celebration.setValue(0);
    Animated.sequence([
      Animated.delay(120),
      Animated.timing(celebration, {
        toValue: 1,
        duration: 1_650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [celebration, paidOff, reduceMotion, visible]);

  if (!detail) return null;

  const title = paidOff
    ? `You paid off ${detail.debtName}!`
    : detail.scheduled
      ? "I scheduled your debt payment"
      : "I updated your debt balance";
  const message = paidOff
    ? `${detail.debtName} is at $0.00. That’s worth celebrating.`
    : detail.scheduled
    ? `I’ll subtract ${money(detail.amount)} from ${detail.debtName} on ${formatDate(detail.paymentDate)}.`
    : `I subtracted ${money(detail.amount)} from ${detail.debtName} on the Debt page.`;
  const rollover = paidOff
    ? detail.rolledToDebtName
      ? "You can check your next payment in the debt payoff planner."
      : `If that was your last active debt, your snowball is complete.`
    : undefined;

  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={onClose}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable style={styles.overlay} onPress={onClose}>
          <Pressable accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]} onPress={() => {}}>
            {paidOff && (
              <View pointerEvents="none" style={styles.fireworks}>
                {CELEBRATION_PARTICLES.map((particle, index) => (
                  <Animated.View
                    key={`${particle.x}:${particle.y}`}
                    style={[
                      styles.particle,
                      {
                        backgroundColor: particle.color,
                        opacity: celebration.interpolate({ inputRange: [0, 0.08, 0.72, 1], outputRange: [0, 1, 0.92, 0] }),
                        transform: [
                          { translateX: celebration.interpolate({ inputRange: [0, 1], outputRange: [0, particle.x] }) },
                          { translateY: celebration.interpolate({ inputRange: [0, 1], outputRange: [0, particle.y] }) },
                          { rotate: celebration.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${180 + index * 37}deg`] }) },
                          { scale: celebration.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.3, 1.15, 0.7] }) },
                        ],
                      },
                    ]}
                  />
                ))}
              </View>
            )}
            <FloDialogHeader
              topic={paidOff ? "Debt paid off" : "Debt payment"}
              accessory={<Feather name={paidOff ? "star" : detail.scheduled ? "calendar" : "check-circle"} size={23} color={paidOff ? "#ffe09b" : "#cbffea"} />}
            />
            <Text accessibilityRole="header" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>{title}</Text>
            <Text style={[floDialogStyles.body, styles.message, { color: c.mutedForeground }]}>{message}</Text>

            <View style={[styles.breakdown, { backgroundColor: c.background, borderColor: c.border }]}>
              <View style={styles.row}>
                <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Payment</Text>
                <Text style={[styles.rowValue, { color: c.success }]}>{money(detail.amount)}</Text>
              </View>
              {detail.balanceBefore !== undefined && (
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Before</Text>
                  <Text style={[styles.rowValue, { color: c.foreground }]}>{money(detail.balanceBefore)}</Text>
                </View>
              )}
              {detail.balanceAfter !== undefined && (
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>After</Text>
                  <Text style={[styles.rowValue, { color: paidOff ? c.success : c.foreground }]}>{money(detail.balanceAfter)}</Text>
                </View>
              )}
            </View>

            {rollover && (
              <View style={[styles.rollover, { backgroundColor: c.secondary, borderColor: c.border }]}>
                <Feather name="repeat" size={17} color={c.secondaryForeground} />
                <Text style={[styles.rolloverText, { color: c.foreground }]}>{rollover}</Text>
              </View>
            )}
            {detail.extraMessage && !rollover && (
              <View style={[styles.rollover, { backgroundColor: c.secondary, borderColor: c.border }]}>
                <Feather name="zap" size={17} color={c.secondaryForeground} />
                <Text style={[styles.rolloverText, { color: c.foreground }]}>{detail.extraMessage}</Text>
              </View>
            )}

            <Pressable accessibilityRole="button" accessibilityLabel={paidOff ? "Close debt payoff celebration" : "Close debt payment update"} onPress={onClose} style={[floDialogStyles.primary, styles.primary, { backgroundColor: c.primary }]}>
              <Text style={[styles.primaryText, { color: c.primaryForeground }]}>{paidOff ? "Keep going" : "Got it"}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, backgroundColor: "rgba(2,6,23,0.72)" },
  overlay: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 18 },
  card: { width: "100%", maxWidth: 480, overflow: "hidden" },
  fireworks: { position: "absolute", left: "50%", top: 50, zIndex: 1 },
  particle: { position: "absolute", width: 8, height: 14, borderRadius: 3 },
  title: { marginTop: 16 },
  message: { marginTop: 8 },
  breakdown: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10, marginTop: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12, rowGap: 4 },
  rowLabel: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  rowValue: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  rollover: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: 16, borderWidth: 1, padding: 12, marginTop: 14 },
  rolloverText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: "Inter_600SemiBold" },
  primary: { alignItems: "center", justifyContent: "center", marginTop: 16, padding: 12 },
  primaryText: { fontSize: 15, fontFamily: "Inter_700Bold", textAlign: "center" },
});
