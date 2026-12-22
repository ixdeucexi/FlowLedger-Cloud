import Feather from "@expo/vector-icons/Feather";
import React, { useState } from "react";
import { Keyboard, StyleSheet } from "react-native";

import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyTextInput as TextInput,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useColors } from "@/hooks/useColors";
import { parseCategoryBudgetChanges } from "@/lib/categoryBudgetRules";
import type { CategoryPlanRow } from "@/lib/categoryPlanning";
import { BudgetSheet } from "./BudgetSheet";
import { money } from "./presentation";

interface BudgetEditorProps {
  row: CategoryPlanRow;
  initialValue: string;
  billTotal: number;
  unassigned: number;
  monthLabel: string;
  onApply: (value: string) => void;
  onMove: () => void;
  onClose: () => void;
}

function parseAmount(category: string, raw: string) {
  try {
    return { amount: parseCategoryBudgetChanges({ [category]: raw }, [category])[category], error: "" };
  } catch (error) {
    return { amount: undefined, error: error instanceof Error ? error.message : "Check your amount." };
  }
}

const cents = (value: number) => Math.round(value * 100);

export function BudgetEditor({
  row,
  initialValue,
  billTotal,
  unassigned,
  monthLabel,
  onApply,
  onMove,
  onClose,
}: BudgetEditorProps) {
  const c = useColors();
  const { hidden } = useMoneyPrivacy();
  const [raw, setRaw] = useState(initialValue);
  const [focused, setFocused] = useState(false);
  const { category, budgeted, spent } = row;
  const { amount, error } = parseAmount(category, raw);
  // A blank tracks planned bills. An explicit zero overrides them.
  const changed = amount !== parseAmount(category, initialValue).amount;
  const canApply = !hidden && changed && !error;
  const canMove = !hidden && !changed && !error;
  const pool = cents(unassigned) + cents(budgeted);
  const left = (pool - cents(amount ?? billTotal)) / 100;
  const short = (cents(spent) - cents(amount ?? billTotal)) / 100;
  const fieldLength = (raw || billTotal.toFixed(2)).length;
  const teal = c.isDark ? "#6ee7ce" : c.primary;

  const quickAmount = (label: string, accessibilityLabel: string, value: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        Keyboard.dismiss();
        setRaw(value);
      }}
      style={({ pressed }) => [s.chip, { backgroundColor: teal + "15", opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[s.quickLabel, { color: teal }]}>{label}</Text>
    </Pressable>
  );

  return (
    <BudgetSheet title={category} subtitle={`${monthLabel} · ${money(spent)} spent`} onClose={onClose}>
      <View style={s.group}>
        <Text style={[s.label, { color: c.foreground }]}>Monthly budget</Text>
        <View
          style={[
            s.entry,
            { backgroundColor: c.muted, borderColor: error ? c.destructive : focused ? c.primary : c.border },
          ]}
        >
          <Text style={[s.currency, { color: c.mutedForeground }]}>$</Text>
          <TextInput
            sensitive
            accessibilityLabel={`Budget for ${category}`}
            keyboardType="decimal-pad"
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={Keyboard.dismiss}
            value={raw}
            onChangeText={setRaw}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={billTotal.toFixed(2)}
            placeholderTextColor={c.mutedForeground}
            style={[
              s.amount,
              { color: c.foreground, fontSize: fieldLength > 15 ? 16 : fieldLength > 12 ? 18 : 25 },
            ]}
          />
        </View>
        {error ? (
          <Text accessibilityRole="alert" style={[s.hint, { color: c.destructive }]}>
            {error}
          </Text>
        ) : (
          <Text style={[s.hint, { color: c.mutedForeground }]}>
            {row.snowballReserve
              ? `Leave blank to use ${money(billTotal)}. Your snowball payment stays scheduled if you change this budget.`
              : billTotal > 0
              ? `Leave blank to use ${money(billTotal)} in planned bills. Enter 0 to budget nothing.`
              : "Leave blank to follow planned bills. Enter 0 for no budget."}
          </Text>
        )}
      </View>

      {!hidden && (
        <View style={s.quickRow}>
          {unassigned > 0 && quickAmount("Use remaining", `Add remaining to ${category}`, (pool / 100).toFixed(2))}
          {quickAmount("Use bill amounts", `Use planned bills for ${category}`, "")}
          {spent > budgeted &&
            cents(spent) !== pool &&
            quickAmount("Cover spending", `Cover spending in ${category}`, spent.toFixed(2))}
        </View>
      )}

      {!error && (
        <View style={[s.preview, { backgroundColor: (left < 0 ? c.warning : teal) + "10" }]}>
          <View style={s.previewLine} accessibilityLiveRegion="polite">
            <Text style={[s.label, { color: c.foreground }]}>
              {left < 0 ? "Over income by" : "Left to budget"}
            </Text>
            <Text style={[s.total, { color: left < 0 ? c.warning : teal }]}>{money(Math.abs(left))}</Text>
          </View>
          {short > 0 && (
            <Text style={[s.hint, { color: c.warning }]}>Spending exceeds this amount by {money(short)}.</Text>
          )}
        </View>
      )}

      <View style={s.group}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apply amount"
          disabled={!canApply}
          accessibilityHint="Adds this change to your draft. Save changes to keep it."
          onPress={() => {
            if (!canApply) return;
            Keyboard.dismiss();
            onApply(amount == null ? "" : amount.toFixed(2));
          }}
          style={({ pressed }) => [
            s.primary,
            { backgroundColor: canApply ? c.primary : c.muted, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={[s.actionText, { color: canApply ? c.primaryForeground : c.mutedForeground }]}>
            Apply amount
          </Text>
        </Pressable>
        {canMove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Move budget to ${category}`}
            onPress={() => {
              Keyboard.dismiss();
              onMove();
            }}
            style={({ pressed }) => [s.move, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Feather name="repeat" size={16} color={teal} />
            <Text style={[s.actionText, { color: teal }]}>Move money here</Text>
          </Pressable>
        ) : canApply ? (
          <Text style={[s.hint, { textAlign: "center", color: c.mutedForeground }]}>
            Apply to your draft, then save the changes.
          </Text>
        ) : null}
      </View>
    </BudgetSheet>
  );
}

const s = StyleSheet.create({
  group: { gap: 8 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  entry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 15,
  },
  currency: { fontSize: 22, fontFamily: "Inter_600SemiBold" },
  amount: {
    minWidth: 0,
    flex: 1,
    minHeight: 60,
    paddingVertical: 8,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  hint: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_500Medium" },
  quickRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    minHeight: 44,
    maxWidth: "100%",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    justifyContent: "center",
  },
  quickLabel: { textAlign: "center", fontFamily: "Inter_600SemiBold", fontSize: 13 },
  preview: { borderRadius: 15, padding: 14, gap: 5 },
  previewLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  total: { flexShrink: 1, fontSize: 17, fontFamily: "Inter_800ExtraBold", fontVariant: ["tabular-nums"] },
  primary: { borderRadius: 15, minHeight: 50, alignItems: "center", justifyContent: "center", padding: 12 },
  move: { flexDirection: "row", gap: 8, minHeight: 44, alignItems: "center", justifyContent: "center" },
  actionText: { fontSize: 15, fontFamily: "Inter_700Bold", textAlign: "center", flexShrink: 1 },
});
