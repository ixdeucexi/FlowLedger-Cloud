import React, { useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text } from "@/components/privacy/PrivacyPrimitives";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";

/** Release only the extra contribution. The original bill stays matched. */
export function MakeBillSavingsAvailable({ transactionId, onPress }: {
  transactionId: string;
  onPress?: () => void;
}) {
  const { canEditHousehold, canMakeBillSavingsAvailable, makeBillSavingsAvailable } = useBudget();
  const { alert: privacyAlert } = usePrivacyAlerts();
  const c = useColors();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!canEditHousehold) return null;
  const disabled = busy || !canMakeBillSavingsAvailable(transactionId);
  const release = async () => {
    if (lock.current || disabled || !canMakeBillSavingsAvailable(transactionId)) return;
    lock.current = true;
    setBusy(true);
    try {
      onPress?.();
      await makeBillSavingsAvailable(transactionId);
    } catch (error) {
      privacyAlert("Couldn’t make savings available", error instanceof Error ? error.message : "Refresh your plan and try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Make available"
      accessibilityHint="Remove only the extra snowball amount and keep the bill paid."
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={() => void release()}
      style={({ pressed }) => [styles.button, {
        borderColor: c.primary + "66", backgroundColor: c.primary + "14",
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
      }]}
    >
      <Text style={[styles.label, { color: c.primary }]}>{busy ? "Updating…" : "Make available"}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 44, maxWidth: "100%", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  label: { fontFamily: "Inter_700Bold", fontSize: 13, textAlign: "center" },
});
