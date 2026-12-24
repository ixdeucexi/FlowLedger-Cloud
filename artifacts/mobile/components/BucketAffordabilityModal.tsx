import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import type { GoalAffordability } from "@/context/BudgetContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { buildBucketAffordabilitySummary } from "@/lib/bucketAffordability";

type Props = {
  visible: boolean;
  bucketName: string;
  amount: number;
  targetDate: string;
  safetyFloor: number;
  result: GoalAffordability | null;
  onClose: () => void;
};

export function BucketAffordabilityModal({
  visible,
  bucketName,
  amount,
  targetDate,
  safetyFloor,
  result,
  onClose,
}: Props) {
  const c = useColors();
  useBackDismiss(visible, onClose);
  const summary = result
    ? buildBucketAffordabilitySummary(bucketName, amount, targetDate, safetyFloor, result)
    : null;

  if (!summary) return null;
  const statusColor = summary.safe ? c.success : c.warning;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      hardwareAccelerated
      onRequestClose={onClose}
    >
      <ScrollView contentContainerStyle={styles.overlay}>
        <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <FloDialogHeader
            topic="Bucket check"
            accessory={<Feather name={summary.safe ? "check-circle" : "alert-triangle"} size={24} color={summary.safe ? "#cbffea" : "#ffe09b"} />}
          />
          <Text accessibilityRole="header" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>{summary.title}</Text>
          <Text style={[floDialogStyles.body, styles.message, { color: c.mutedForeground }]}>{summary.message}</Text>
          <View style={[styles.result, { backgroundColor: c.background, borderColor: c.border }]}>
            <Text style={[styles.resultLabel, { color: c.mutedForeground }]}>{summary.statusLabel}</Text>
            <Text style={[styles.resultValue, { color: statusColor }]}>{summary.statusValue}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Flo affordability check"
            onPress={onClose}
            style={({ pressed }) => [
              floDialogStyles.primary,
              styles.button,
              { backgroundColor: c.primary, opacity: pressed ? 0.82 : 1 },
            ]}
          >
            <Text style={[styles.buttonText, { color: c.primaryForeground }]}>Got it</Text>
          </Pressable>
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
  result: { marginTop: 16, borderRadius: 16, borderWidth: 1, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: 12, rowGap: 6 },
  resultLabel: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  resultValue: { fontSize: 18, fontFamily: "Inter_800ExtraBold" },
  button: { alignItems: "center", justifyContent: "center", marginTop: 16, padding: 12 },
  buttonText: { fontSize: 15, fontFamily: "Inter_700Bold", textAlign: "center" },
});
