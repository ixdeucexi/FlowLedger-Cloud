import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { Keyboard, ScrollView, StyleSheet } from "react-native";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyTextInput as TextInput,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useColors } from "@/hooks/useColors";
import type { CategoryBudgetMoveSource } from "@/lib/categoryBudgetRules";
import type { CategoryPlanRow } from "@/lib/categoryPlanning";
import { BudgetSheet } from "./BudgetSheet";
import { money } from "./presentation";

type Option = { source: CategoryBudgetMoveSource; label: string; available: number };

interface MoveProps {
  target: CategoryPlanRow;
  options: Option[];
  selected?: Option;
  value: string;
  error: string;
  valid: boolean;
  select: (source: CategoryBudgetMoveSource) => void;
  change: (amount: string) => void;
  onApply: () => void;
  onClose: () => void;
}

export function BudgetMove({
  target,
  options,
  selected,
  value,
  error,
  valid,
  select,
  change,
  onApply,
  onClose,
}: MoveProps) {
  const c = useColors();
  const { hidden } = useMoneyPrivacy();
  const accent = c.isDark ? "#62e4cf" : c.primary;
  return (
    <BudgetSheet
      title={`Move money to ${target.category}`}
      subtitle="Only your budget changes. Money stays in your bank account."
      onClose={onClose}
    >
      {!options.length ? (
        <Text accessibilityRole="alert" style={[s.note, { color: c.foreground }]}>
          There’s no unspent money to move. Check your income or lower another category’s budget first.
        </Text>
      ) : (
        <>
          <View style={{ gap: 9 }}>
            <Text style={[s.label, { color: c.foreground }]}>Move from</Text>
            <ScrollView
              nestedScrollEnabled
              style={{ maxHeight: 180 }}
              contentContainerStyle={{ gap: 6 }}
              keyboardShouldPersistTaps="handled"
            >
              {options.map((option) => {
                const active = option === selected;
                return (
                  <Pressable
                    key={option.source.kind + "/" + option.label}
                    accessibilityRole="radio"
                    accessibilityLabel={`Move from ${option.label}`}
                    accessibilityState={{ checked: active }}
                    aria-checked={active}
                    onPress={() => select(option.source)}
                    style={({ pressed }) => [
                      s.source,
                      {
                        backgroundColor: active ? accent + "14" : c.muted,
                        borderColor: active ? accent : c.border,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Feather
                      name={active ? "check-circle" : "circle"}
                      size={18}
                      color={active ? accent : c.mutedForeground}
                    />
                    <View style={s.description}>
                      <Text style={[s.label, { color: c.foreground }]}>{option.label}</Text>
                      <Text style={[s.note, { color: c.mutedForeground }]}>
                        {money(option.available)} available
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <View style={{ gap: 7 }}>
            <Text style={[s.label, { color: c.foreground }]}>Amount to move</Text>
            <View style={[s.amount, { backgroundColor: c.muted, borderColor: error ? c.destructive : c.border }]}>
              <Text style={[s.label, { color: c.mutedForeground }]}>$</Text>
              <TextInput
                sensitive
                keyboardType="decimal-pad"
                placeholder="0.00"
                accessibilityLabel="Amount to move"
                placeholderTextColor={c.mutedForeground}
                value={value}
                onChangeText={change}
                selectTextOnFocus
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
                style={{
                  minWidth: 0,
                  flex: 1,
                  minHeight: 54,
                  fontFamily: "Inter_700Bold",
                  fontSize: 20,
                  color: c.foreground,
                }}
              />
              {!hidden && selected && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Use all available money"
                  onPress={() => change(selected.available.toFixed(2))}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={[s.label, { color: accent }]}>Max</Text>
                </Pressable>
              )}
            </View>
            {error ? (
              <Text accessibilityRole="alert" style={[s.note, { color: c.destructive }]}>
                {error}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add budget move to draft"
            disabled={!valid || hidden}
            onPress={onApply}
            style={({ pressed }) => [
              s.button,
              { backgroundColor: valid && !hidden ? c.primary : c.muted, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={[s.label, { color: valid && !hidden ? c.primaryForeground : c.mutedForeground }]}>
              Add to draft
            </Text>
          </Pressable>
          <Text style={[s.note, { color: c.mutedForeground }]}>
            Review your changes before saving. Moving money sets this draft to this month only.
          </Text>
        </>
      )}
    </BudgetSheet>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: "Inter_700Bold", fontSize: 15, flexShrink: 1 },
  note: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19, flexShrink: 1 },
  source: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 9,
  },
  description: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    gap: 5,
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  amount: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  button: { minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: 15, padding: 12 },
});
