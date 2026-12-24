import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { useColors } from "@/hooks/useColors";
import { useBackDismiss } from "@/hooks/useBackDismiss";

interface Props {
  visible: boolean;
  billName: string;
  itemType?: "bill" | "debt" | "bucket";
  budgeted: number;
  actual: number;
  offer: { targetDebt: string; paymentDate: string } | null;
  snowballEnabled: boolean;
  saving?: boolean;
  onKeep: () => void;
  onSnowball: () => void;
  onClose: () => void;
}

function shortDate(value: string) {
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function BillSurplusModal({
  visible, billName, itemType = "bill", budgeted, actual, offer, snowballEnabled,
  saving = false, onKeep, onSnowball, onClose,
}: Props) {
  const c = useColors();
  const requestClose = () => {
    if (!saving) onClose();
  };
  useBackDismiss(visible, requestClose);
  const difference = Math.max(0, budgeted - actual);
  const scheduled = snowballEnabled && offer?.targetDebt && offer.paymentDate ? offer : null;
  const keepLabel = itemType === "bucket" ? `Close bucket · keep $${difference.toFixed(2)} available` : `Keep $${difference.toFixed(2)} available`;
  const message = itemType === "bucket"
    ? `You have $${difference.toFixed(2)} left in ${billName}.`
    : `You paid $${difference.toFixed(2)} less than planned for ${billName}.`;
  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={requestClose}>
      <Pressable style={styles.overlay} onPress={requestClose}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Pressable style={[styles.card, floDialogStyles.card, { backgroundColor: c.card, borderColor: c.border }]} onPress={(event) => event.stopPropagation()}>
          <FloDialogHeader topic={itemType === "bucket" ? "Closing a bucket" : "Payment review"} />
          <Text style={[styles.message, { color: c.foreground }]}>
            {message}
          </Text>
          <Text style={[styles.sub, { color: c.mutedForeground }]}>
            {scheduled
              ? `I can add it to your ${shortDate(scheduled.paymentDate)} payment for ${scheduled.targetDebt} or leave it available.`
              : !snowballEnabled
                ? "Your debt payoff plan is off. I’ll leave this money available."
                : "I can't safely move this to Snowball right now. I’ll leave it available."}
          </Text>
          <View style={[styles.breakdown, { backgroundColor: c.background, borderColor: c.border }]}>
            <View style={styles.row}><Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Budgeted</Text><Text style={[styles.rowValue, { color: c.foreground }]}>${budgeted.toFixed(2)}</Text></View>
            <View style={styles.row}><Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Actual</Text><Text style={[styles.rowValue, { color: c.foreground }]}>${actual.toFixed(2)}</Text></View>
            <View style={styles.row}><Text style={[styles.rowLabel, { color: c.success }]}>Available</Text><Text style={[styles.rowValue, { color: c.success }]}>${difference.toFixed(2)}</Text></View>
          </View>
          <Pressable
            accessibilityRole="button" disabled={saving} onPress={onKeep}
            style={[styles.primary, { backgroundColor: c.primary, opacity: saving ? 0.55 : 1 }]}
          >
            <Feather name="check-circle" size={18} color={c.primaryForeground} />
            <Text style={[styles.primaryText, { color: c.primaryForeground }]}>{keepLabel}</Text>
          </Pressable>
          {scheduled ? (
            <Pressable
              accessibilityRole="button" disabled={saving} onPress={onSnowball}
              accessibilityLabel="Add available money to Snowball"
              accessibilityHint={`Add $${difference.toFixed(2)} to ${scheduled.targetDebt} on ${shortDate(scheduled.paymentDate)}`}
              style={[styles.secondary, { borderColor: c.primary + "52", backgroundColor: c.primary + "0f", opacity: saving ? 0.55 : 1 }]}
            >
              <Text style={[styles.secondaryText, { color: c.foreground }]}>
                {`Add $${difference.toFixed(2)} to ${scheduled.targetDebt}`}
              </Text>
            </Pressable>
          ) : null}
        </Pressable>
        </ScrollView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.68)" },
  scrollContent: { flexGrow: 1, justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 430, alignSelf: "center" },
  message: { ...floDialogStyles.title, marginTop: 16 },
  sub: { ...floDialogStyles.body, marginTop: 7 },
  breakdown: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 9, marginTop: 16 }, row: { flexWrap: "wrap", gap: 5, flexDirection: "row", justifyContent: "space-between" }, rowLabel: { fontSize: 13 }, rowValue: { fontSize: 13, fontFamily: "Inter_700Bold" },
  primary: { ...floDialogStyles.primary, padding: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 16 },
  primaryText: { textAlign: "center", flexShrink: 1, fontSize: 14, fontFamily: "Inter_700Bold" },
  secondary: { minHeight: 48, padding: 10, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 10 },
  secondaryText: { textAlign: "center", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});

