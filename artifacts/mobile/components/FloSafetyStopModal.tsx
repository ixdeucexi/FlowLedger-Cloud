import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import type { SafetyStopWarning } from "@/lib/safetyStop";

interface Props {
  visible: boolean;
  warning: SafetyStopWarning | null;
  manageBackHistory?: boolean;
  onKeepEditing: () => void;
  onScheduleAnyway?: () => void;
}

function formatMoney(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function FloSafetyStopModal({ visible, warning, onKeepEditing, onScheduleAnyway, manageBackHistory = true }: Props) {
  const c = useColors();
  useBackDismiss(visible && manageBackHistory, onKeepEditing);
  if (!warning) return null;
  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={onKeepEditing}>
      <ScrollView contentContainerStyle={styles.overlay} keyboardShouldPersistTaps="handled">
        <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <FloDialogHeader
            topic="Safety floor"
            accessory={<Feather name="alert-triangle" size={24} color="#ffe09b" />}
          />
          <Text accessibilityRole="header" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>
            Let’s protect your safety floor
          </Text>
          <Text style={[floDialogStyles.body, styles.message, { color: c.mutedForeground }]}>
            If you schedule {warning.itemName} for {formatDate(warning.scheduledDate)}, I expect your balance to fall below your safety floor on {formatDate(warning.lowestBalanceDate)}. Try a later date or free up {formatMoney(warning.shortfall)} first.
          </Text>
          <View style={[styles.breakdown, { backgroundColor: c.background, borderColor: c.border }]}>
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Safety floor</Text>
              <Text style={[styles.rowValue, { color: c.foreground }]}>{formatMoney(warning.safetyFloor)}</Text>
            </View>
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Forecast on {formatDate(warning.lowestBalanceDate)}</Text>
              <Text style={[styles.rowValue, { color: c.destructive }]}>{formatMoney(warning.lowestBalance)}</Text>
            </View>
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Shortfall</Text>
              <Text style={[styles.rowValue, { color: c.destructive }]}>{formatMoney(warning.shortfall)}</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={onKeepEditing} style={[floDialogStyles.primary, styles.primary, { backgroundColor: c.primary }]}>
            <Feather name="edit-3" size={16} color={c.primaryForeground} />
            <Text style={[styles.primaryText, { color: c.primaryForeground }]}>Keep editing</Text>
          </Pressable>
          {onScheduleAnyway ? (
            <Pressable accessibilityRole="button" onPress={onScheduleAnyway} style={[styles.secondary, { borderColor: c.border }]}>
              <Text style={[styles.secondaryText, { color: c.mutedForeground }]}>Schedule anyway</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 18, backgroundColor: "rgba(2,6,23,0.72)" },
  card: { width: "100%", maxWidth: 460 },
  title: { marginTop: 16 },
  message: { marginTop: 8 },
  breakdown: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10, marginTop: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 12, rowGap: 4 },
  rowLabel: { fontSize: 13, lineHeight: 18 },
  rowValue: { fontSize: 14, fontFamily: "Inter_700Bold" },
  primary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 16, padding: 12 },
  primaryText: { fontSize: 15, fontFamily: "Inter_700Bold", flexShrink: 1, textAlign: "center" },
  secondary: { minHeight: 46, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 10, padding: 12 },
  secondaryText: { fontSize: 14, fontFamily: "Inter_700Bold", textAlign: "center" },
});
