import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";
import { money } from "./presentation";

interface DraftProps {
  count: number;
  left: number;
  repeat: boolean;
  saving: boolean;
  canSave: boolean;
  bottom: number;
  wide: boolean;
  month: string;
  changeRepeat: (value: boolean) => void;
  save: () => void;
  discard: () => void;
  message: string;
}

export function DraftBar({
  count,
  left,
  repeat,
  saving,
  canSave,
  bottom,
  wide,
  month,
  changeRepeat,
  save,
  discard,
  message,
}: DraftProps) {
  const c = useColors();
  return (
    <View
      style={{
        marginBottom: bottom,
        backgroundColor: c.card,
        borderTopColor: c.border,
        borderTopWidth: 1,
        maxHeight: "45%",
      }}
    >
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
        <View style={[s.bar, wide && s.wide]}>
          <View style={wide ? { flex: 1, gap: 3 } : s.flexRow}>
            <Text style={[s.label, { color: c.foreground }]}>
              {count === 1 ? "1 edit" : count + " edits"} · {repeat ? "Repeats from " : ""}
              {month}
            </Text>
            <Text accessibilityLiveRegion="polite" style={[s.label, { color: left < 0 ? c.warning : c.success }]}>
              {money(Math.abs(left))}
              {left < 0 ? " over income" : " left to budget"}
            </Text>
          </View>
          {!!message && (
            <Text accessibilityLiveRegion="polite" style={[s.label, { color: c.foreground }]}>
              {message}
            </Text>
          )}
          <View style={[s.flexRow, { gap: 7 }]}>
            {[false, true].map((value) => {
              const label = value ? "Every month" : "This month only";
              const active = value === repeat;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: active }}
                  aria-checked={active}
                  disabled={!canSave}
                  onPress={() => changeRepeat(value)}
                  style={({ pressed }) => [
                    s.toggle,
                    {
                      backgroundColor: active ? c.primary + "15" : c.muted,
                      borderColor: active ? c.primary : c.border,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  {active && <Feather name="check" color={c.foreground} size={14} />}
                  <Text style={[s.label, { color: active ? c.foreground : c.mutedForeground }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={s.flexRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Discard budget changes"
              disabled={saving}
              onPress={discard}
              style={s.discard}
            >
              <Text style={[s.action, { color: c.mutedForeground }]}>Discard</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save budget changes"
              disabled={!canSave}
              onPress={save}
              style={({ pressed }) => [
                s.save,
                { backgroundColor: c.primary, opacity: !canSave ? 0.55 : pressed ? 0.75 : 1 },
              ]}
            >
              <Text style={[s.action, { color: c.primaryForeground }]}>{saving ? "Saving…" : "Save changes"}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { alignSelf: "center", width: "100%", maxWidth: 1160, gap: 8, paddingVertical: 11, paddingHorizontal: 14 },
  wide: { flexDirection: "row", flexWrap: "wrap", gap: 14, alignItems: "center" },
  flexRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  label: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  toggle: {
    minHeight: 42,
    flexDirection: "row",
    flexGrow: 1,
    paddingHorizontal: 9,
    gap: 5,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 12,
  },
  discard: { alignItems: "center", justifyContent: "center", paddingHorizontal: 8, minHeight: 46 },
  save: {
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
    borderRadius: 14,
    minHeight: 46,
    paddingHorizontal: 16,
  },
  action: { fontFamily: "Inter_700Bold", fontSize: 14 },
});
