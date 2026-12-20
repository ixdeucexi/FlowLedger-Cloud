import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { StyleProp, StyleSheet, ViewStyle } from "react-native";

import { desktopPalette as palette } from "@/components/desktop/DesktopUI";
import type { DesktopAddAction } from "@/lib/desktopActions";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

const ACTIONS: ReadonlyArray<{
  key: DesktopAddAction;
  label: string;
  detail: string;
  icon: FeatherName;
  color: string;
  background: string;
}> = [
  { key: "income", label: "Add income", detail: "Create an income source", icon: "arrow-down-left", color: palette.green, background: palette.greenSoft },
  { key: "bill", label: "Add bill", detail: "Schedule a commitment", icon: "file-plus", color: palette.blue, background: palette.blueSoft },
  { key: "debt", label: "Add debt", detail: "Add it to your payoff plan", icon: "credit-card", color: palette.amber, background: palette.amberSoft },
  { key: "goal", label: "Add goal", detail: "Start a savings target", icon: "target", color: palette.purple, background: palette.purpleSoft },
];

export function DesktopAddMenu({
  onSelect,
  style,
}: {
  onSelect: (action: DesktopAddAction) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View accessibilityRole="menu" style={[styles.menu, style]}>
      <Text style={styles.eyebrow}>ADD TO YOUR PLAN</Text>
      {ACTIONS.map((action) => (
        <Pressable
          key={action.key}
          accessibilityRole="menuitem"
          accessibilityLabel={action.label}
          onPress={() => onSelect(action.key)}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={[styles.icon, { backgroundColor: action.background }]}>
            <Feather name={action.icon} size={15} color={action.color} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.label}>{action.label}</Text>
            <Text style={styles.detail}>{action.detail}</Text>
          </View>
          <Feather name="chevron-right" size={14} color={palette.muted} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    zIndex: 40,
    width: 260,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 16,
    backgroundColor: palette.surface,
    padding: 10,
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
  },
  eyebrow: { color: palette.muted, fontSize: 12, fontWeight: "600", letterSpacing: 1.1, paddingHorizontal: 8, paddingVertical: 7 },
  row: { minHeight: 55, borderRadius: 11, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0 },
  label: { color: palette.text, fontSize: 15, fontWeight: "600" },
  detail: { color: palette.muted, fontSize: 13, marginTop: 2 },
});
