import Feather from "@expo/vector-icons/Feather";
import React, { useState } from "react";
import { StyleSheet } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useThemeMode } from "@/context/ThemeContext";
import type { ZeroBudgetSummary } from "@/lib/categoryPlanning";
import { allocationProgress, money } from "./presentation";

interface OverviewProps {
  summary: ZeroBudgetSummary;
  month: number;
  year: number;
  monthLabel: string;
  saving: boolean;
  canEdit: boolean;
  changeMonth: (delta: number) => void;
  onIncome: () => void;
}

function AllocationRing({ summary, size }: { summary: ZeroBudgetSummary; size: number }) {
  const { fraction, percent } = allocationProgress(summary);
  const over = summary.leftToAssign < 0;
  const balanced = summary.plannedIncome > 0 && summary.leftToAssign === 0;
  const length = Math.PI * 90;
  const ink = over ? "#ffdd9c" : "#71f5d3";
  return (
    <View
      accessible
      accessibilityLabel={
        percent == null ? "Add income to begin" : over ? "Budget exceeds income" : `${percent}% of income budgeted`
      }
      style={{ height: size, width: size, alignItems: "center", justifyContent: "center" }}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} viewBox="0 0 100 100" accessible={false}>
        <Circle cx={50} cy={50} r={45} fill="none" stroke="#edfffa" strokeOpacity={0.18} strokeWidth={8} />
        {fraction > 0 ? (
          <Circle
            cx={50}
            cy={50}
            r={45}
            fill="none"
            stroke={ink}
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={[length, length]}
            strokeDashoffset={length * (1 - fraction)}
            transform="rotate(-90 50 50)"
          />
        ) : null}
      </Svg>
      {over || balanced || percent == null ? (
        <Feather
          name={over ? "alert-triangle" : balanced ? "check" : "pie-chart"}
          size={size * 0.36}
          color={ink}
        />
      ) : (
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: "#fff", fontFamily: "Inter_800ExtraBold", fontSize: size * 0.22 }}
        >
          {percent}%
        </Text>
      )}
      {percent != null && !over && !balanced && size >= 82 ? (
        <Text
          maxFontSizeMultiplier={1.1}
          style={{ color: "#d3f7ee", fontFamily: "Inter_600SemiBold", fontSize: 10 }}
        >
          planned
        </Text>
      ) : null}
    </View>
  );
}

export function MonthlyOverview({
  summary,
  month,
  year,
  monthLabel,
  saving,
  canEdit,
  changeMonth,
  onIncome,
}: OverviewProps) {
  const { hidden, toggle } = useMoneyPrivacy();
  const { appearance } = useThemeMode();
  const [width, setWidth] = useState(340);
  const { plannedIncome, assigned, leftToAssign } = summary;
  const over = leftToAssign < 0;
  const balanced = leftToAssign === 0 && plannedIncome > 0;
  const amount = money(Math.abs(leftToAssign));
  const inset = width >= 410 ? 23 : width < 310 ? 14 : 18;
  const ringSize = width < 315 ? 66 : width < 388 ? 84 : 94;
  const ring = !hidden && width >= 270 && width - inset * 2 - ringSize - 12 > Math.max(144, amount.length * 14);
  const amountWidth = width - inset * 2 - (ring ? ringSize + 12 : 0);
  const amountSize = Math.max(
    18,
    Math.min(width >= 400 ? 43 : 37, Math.floor(amountWidth / (Math.max(4, hidden ? 4 : amount.length) * 0.66))),
  );
  const jump = (delta: number, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={delta > 0 ? "Next month" : "Previous month"}
      disabled={disabled || saving}
      onPress={() => changeMonth(delta)}
      style={({ pressed }) => [s.arrow, { opacity: disabled || saving ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Feather name={delta > 0 ? "chevron-right" : "chevron-left"} size={21} color="white" />
    </Pressable>
  );
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[s.hero, { paddingHorizontal: inset }]}>
      <FlowBackdrop highContrast={appearance.contrast === "high"} />
      <View style={s.month}>
        {jump(-1, month === 0 && year === 2000)}
        <Text accessibilityRole="header" style={s.monthTitle}>
          {monthLabel}
        </Text>
        {jump(1, month === 11 && year === 2200)}
      </View>
      <View style={s.middle}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Pressable
            accessibilityRole="button"
            onPress={toggle}
            accessibilityLabel={hidden ? "Show amounts" : "Hide amounts"}
            style={s.labelLine}
          >
            <Text style={[s.label, { flexShrink: 1, color: over ? "#ffdd9c" : "#d2f6ee" }]}>
              {over ? "Over income by" : balanced ? "Fully budgeted" : "Left to budget"}
            </Text>
            <Feather name={hidden ? "eye-off" : "eye"} size={17} color="#d2f6ee" />
          </Pressable>
          <Text sensitive style={[s.amount, { fontSize: amountSize }]}>
            {amount}
          </Text>
        </View>
        {ring ? <AllocationRing size={ringSize} summary={summary} /> : null}
      </View>
      <View style={s.stats}>
        <Pressable
          accessibilityRole={canEdit ? "button" : undefined}
          disabled={!canEdit}
          accessibilityLabel={
            canEdit ? (plannedIncome ? "Review planned income" : "Add planned income") : undefined
          }
          onPress={onIncome}
          style={({ pressed }) => [s.stat, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={s.statLabel}>
            <Text style={s.statName}>Income</Text>
            {canEdit && <Feather name="arrow-up-right" color="#d2f6ee" size={15} />}
          </View>
          <Text style={s.statValue}>{money(plannedIncome)}</Text>
        </Pressable>
        <View style={s.stat}>
          <Text style={s.statName}>Budgeted</Text>
          <Text style={s.statValue}>{money(assigned)}</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { backgroundColor: "#05484a", borderRadius: 25, paddingTop: 10, paddingBottom: 17, overflow: "hidden" },
  month: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: -6,
  },
  arrow: {
    height: 44,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.09)",
  },
  monthTitle: {
    fontSize: 16,
    flexShrink: 1,
    textAlign: "center",
    letterSpacing: -0.3,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  middle: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 9, paddingBottom: 16 },
  labelLine: { flexDirection: "row", alignItems: "center", gap: 9, alignSelf: "flex-start", minHeight: 42 },
  label: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  amount: { color: "#fff", letterSpacing: -1.25, fontFamily: "Inter_800ExtraBold", fontVariant: ["tabular-nums"] },
  stats: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 18,
    rowGap: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(197,255,241,0.25)",
    paddingTop: 13,
  },
  stat: { flexBasis: "auto", flexGrow: 1, flexShrink: 1, maxWidth: "100%", minWidth: "43%", gap: 3 },
  statLabel: { flexDirection: "row", gap: 3, alignItems: "center" },
  statName: { color: "#c9ece7", fontFamily: "Inter_500Medium", fontSize: 13 },
  statValue: { color: "#fff", fontFamily: "Inter_700Bold", fontSize: 18, letterSpacing: -0.35 },
});
