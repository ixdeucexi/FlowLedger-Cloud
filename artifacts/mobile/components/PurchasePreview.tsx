import Feather from "@expo/vector-icons/Feather";
import React, { useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line, Polyline } from "react-native-svg";
import { AppText } from "@/components/AppText";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import { PrivacyView as View, PrivacyPressable as Pressable, PrivacyTextInput as TextInput } from "@/components/privacy/PrivacyPrimitives";
import { useBudget } from "@/context/BudgetContext";
import { useMembership } from "@/context/MembershipContext";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useThemeMode } from "@/context/ThemeContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { parseMoneyInput } from "@/lib/moneyFormInput";
import { purchaseOutlook } from "@/lib/purchaseOutlook";

const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dateLabel = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
type Result = NonNullable<ReturnType<typeof purchaseOutlook>>;

function Lines({ result }: { result: Result }) {
  const values = result.projection.flatMap(day => [day.balance, day.before]);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const y = (value: number) => 59 - 56 * (value - min) / Math.max(0.01, max - min);
  const points = (key: "before" | "balance") => result.projection.map((day, i, days) =>
    (320 * i / Math.max(1, days.length - 1)).toFixed(1) + "," + y(day[key]).toFixed(1)).join(" ");
  return <View style={{ gap: 6, marginTop: 12 }}>
    <Svg width="100%" height={62} viewBox="0 0 320 62" preserveAspectRatio="none" accessible={false}>
      {max > 0 && min < 0 ? <Line x1="0" x2="320" y1={y(0)} y2={y(0)} stroke="#ffcf94" strokeDasharray="2 4" /> : null}
      <Polyline points={points("before")} stroke="#e2efef" strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
      <Polyline points={points("balance")} stroke="#74ffda" strokeWidth={2.3} strokeLinejoin="round" fill="none" />
    </Svg>
    <View style={[s.row, { flexWrap: "wrap", justifyContent: "space-between" }]}>
      <AppText style={s.chartLabel}>Today</AppText>
      <AppText style={s.chartLabel}>{dateLabel(result.end.date)}</AppText>
    </View>
    <View style={[s.row, { flexWrap: "wrap", gap: 12 }]}>
      <AppText style={[s.chartLabel, { color: "#9dffe2" }]}>━━ With purchase</AppText>
      <AppText style={s.chartLabel}>┄┄ Current plan</AppText>
      {max > 0 && min < 0 ? <AppText style={[s.chartLabel, { color: "#ffcf94" }]}>··· Zero</AppText> : null}
    </View>
  </View>;
}

function Trial({ start, close }: { start: string; close: () => void }) {
  const { getPlanSimulationBaseline, settings } = useBudget();
  const { appearance } = useThemeMode();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const wide = width >= 720;
  const teal = c.isDark ? "#5de1c4" : "#007568";
  const [raw, setRaw] = useState("100");
  const [later, setLater] = useState(false);
  // The heavier three-month baseline is requested only while this sheet is open.
  const plan = useMemo(() => getPlanSimulationBaseline(3, start), [getPlanSimulationBaseline, start]);
  const amount = parseMoneyInput(raw);
  const valid = amount != null && amount > 0 && amount <= 999999999.99;
  const result = useMemo(() => valid ? purchaseOutlook(plan, amount, settings.safety_floor, later) : null,
    [plan, amount, valid, settings.safety_floor, later]);
  const next = result?.incomeDate;
  const waiting = Boolean(later && next);
  const alert = result?.firstNegative ?? result?.firstShortfall;
  const caution = Boolean(alert) || result?.lowest.balance === result?.floor;
  const heading = result?.firstNegative ? "Below zero on " + dateLabel(result.firstNegative.date)
    : result?.firstShortfall ? "Below your cushion on " + dateLabel(result.firstShortfall.date)
    : result && result.lowest.balance === 0 ? "Reaches zero on " + dateLabel(result.lowest.date)
    : result && result.lowest.balance === result.floor ? "Right at your cushion"
    : result ? (result.floor > 0 ? "Above your cushion" : "Above zero") + " through " + dateLabel(result.end.date) : "";
  return <Modal visible transparent onRequestClose={close} animationType={wide ? "fade" : "slide"}>
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[s.overlay, wide && { justifyContent: "center" }]}>
      <Pressable accessibilityLabel="Dismiss purchase preview" style={StyleSheet.absoluteFillObject} onPress={close} />
      <View accessibilityViewIsModal style={[s.sheet, { backgroundColor: c.background, borderColor: c.border, paddingBottom: wide ? 0 : insets.bottom }, wide && { borderRadius: 24 }]}>
        <View style={[s.row, s.header, { borderColor: c.border }]}>
          <View style={s.flex}>
            <AppText accessibilityRole="header" tone="title" style={[s.title, { color: c.foreground }]}>Can I afford it?</AppText>
            <AppText style={[s.small, { color: c.mutedForeground }]}>Preview only. Your plan stays unchanged.</AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close purchase preview" onPress={close} style={[s.close, { backgroundColor: c.card, borderColor: c.border }]}>
            <Feather name="x" size={20} color={c.foreground} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          <View style={{ gap: 7 }}>
            <AppText style={[s.label, { color: c.foreground }]}>Purchase amount</AppText>
            <View style={[s.row, s.inputRow, { backgroundColor: c.card, borderColor: valid ? c.border : c.warning }]}>
              <AppText style={[s.title, { color: c.mutedForeground }]}>$</AppText>
              <TextInput sensitive keyboardType="decimal-pad" selectTextOnFocus value={raw} onChangeText={setRaw} placeholder="0.00"
                placeholderTextColor={c.mutedForeground} accessibilityLabel="Purchase amount in dollars" style={[s.flex, s.input, { color: c.foreground }]} />
            </View>
          </View>
          {!valid ? <AppText accessibilityRole="alert" style={[s.small, { color: c.foreground }]}>Enter $0.01 to $999,999,999.99 with up to two decimal places.</AppText>
            : !result ? <AppText accessibilityRole="alert" style={[s.small, { color: c.foreground }]}>Your forecast has missing days. Refresh your plan before checking this purchase.</AppText> :
          <>
            {next ? <View style={[s.row, s.tabs, { borderColor: c.border, backgroundColor: c.card }]}>
              {[false, true].map(after => <Pressable key={String(after)} accessibilityRole="button" accessibilityState={{ selected: waiting === after }}
                accessibilityLabel={after ? "After " + dateLabel(next) + " deposit" : "Buy today"} onPress={() => setLater(after)}
                style={[s.tab, { backgroundColor: waiting === after ? teal + "22" : "transparent" }]}>
                <AppText style={[s.label, { textAlign: "center", color: waiting === after ? teal : c.foreground }]}>{after ? "After " + dateLabel(next) + " deposit" : "Buy today"}</AppText>
              </Pressable>)}
            </View> : null}
            <View style={s.outlook}>
              <FlowBackdrop highContrast={appearance.contrast === "high"} />
              <AppText style={s.chartLabel}>Smallest daily balance · {dateLabel(result.lowest.date)}</AppText>
              <AppText tone="number" style={[s.big, { fontSize: money(result.lowest.balance).length > 12 ? 24 : 32 }]}>{money(result.lowest.balance)}</AppText>
              <AppText accessibilityLiveRegion="polite" style={[s.label, { color: caution ? "#ffe0ad" : "#b6ffed" }]}>{heading}</AppText>
              <Lines result={result} />
            </View>
            <View style={[s.breakdown, { borderColor: c.border, backgroundColor: c.card }]}>
              {[
                { title: "Your safety cushion", value: money(result.floor) },
                ...(result.beforeIncome ? [{ title: "Before " + dateLabel(next!) + " deposit", value: money(result.beforeIncome.balance) }] : []),
                { title: dateLabel(result.end.date) + " balance", value: money(result.end.balance) },
              ].map(item => <View key={item.title} style={[s.row, s.metric]}>
                <AppText style={[s.label, { color: c.mutedForeground }]}>{item.title}</AppText>
                <AppText style={[s.value, { color: c.foreground }]}>{item.value}</AppText>
              </View>)}
            </View>
            <View style={[s.row, s.note, { backgroundColor: (caution ? c.warning : teal) + "14" }]}>
              <Feather name={caution ? "alert-circle" : "check-circle"} size={18} color={caution ? c.warning : teal} />
              <AppText style={[s.flex, s.noteText, { color: c.foreground }]}>
                {result.alreadyUnder ? "Your current plan already dips below " + money(result.floor) + " in this period."
                  : alert && result.firstPossible ? "Waiting until " + dateLabel(result.firstPossible) + " keeps every projected daily balance at or above " + money(result.floor) + "."
                  : alert ? "There’s no day in this range when this purchase keeps your full cushion."
                  : result.lowest.balance === result.floor ? "You’d be right at your limit. A smaller purchase would give you more breathing room."
                  : "At the tightest point you’d have " + money(result.lowest.balance - result.floor) + " above your cushion."}
              </AppText>
            </View>
            <AppText style={[s.small, { color: c.mutedForeground }]}>Based on daily closing balances in your household plan. A deposit has to arrive before you spend it.</AppText>
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function PurchasePreview({ start }: { start: string }) {
  const c = useColors();
  const { hidden } = useMoneyPrivacy();
  const { isFeatureLocked, loading } = useMembership();
  const [open, setOpen] = useState(false);
  const visible = !hidden && !loading && !isFeatureLocked("plan_simulator");
  useBackDismiss(open && visible, () => setOpen(false));
  if (!visible) return null;
  const teal = c.isDark ? "#5de1c4" : "#007568";
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Can I afford it? Try a purchase" onPress={() => setOpen(true)}
      style={({pressed}) => [s.row, s.launch, { borderColor: teal + "42", backgroundColor: teal + (pressed ? "24" : "0f") }]}>
      <View style={[s.icon, { backgroundColor: teal + "1c" }]}><Feather name="shopping-bag" size={18} color={teal} /></View>
      <View style={s.flex}>
        <AppText style={[s.value, { color: c.foreground }]}>Can I afford it?</AppText>
        <AppText style={[s.small, { color: c.mutedForeground }]}>Try a purchase before you spend.</AppText>
      </View>
      <Feather name="chevron-right" size={18} color={teal} />
    </Pressable>
    {open ? <Trial start={start} close={() => setOpen(false)} /> : null}
  </>;
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 }, row: { flexDirection: "row", alignItems: "center", gap: 9 },
  title: { fontSize: 21, letterSpacing: -0.4, fontFamily: "Inter_700Bold" },
  small: { fontSize: 12, lineHeight: 17, marginTop: 2 }, label: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  value: { fontSize: 15, fontFamily: "Inter_700Bold", flexShrink: 1 },
  launch: { borderRadius: 16, borderWidth: 1, padding: 12, marginTop: 12, gap: 11 },
  icon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  overlay: { flex: 1, alignItems: "center", justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.7)" },
  sheet: { width: "100%", maxWidth: 510, maxHeight: "93%", borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, overflow: "hidden" },
  header: { paddingVertical: 13, paddingHorizontal: 17, borderBottomWidth: 1 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, borderWidth: 1 },
  content: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 20, gap: 13 },
  inputRow: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, gap: 6 },
  input: { fontSize: 23, fontFamily: "Inter_700Bold", minHeight: 52, paddingVertical: 9 },
  tabs: { borderWidth: 1, borderRadius: 14, gap: 3, padding: 3 },
  tab: { flex: 1, minHeight: 44, borderRadius: 11, justifyContent: "center", paddingHorizontal: 4, paddingVertical: 6 },
  outlook: { backgroundColor: "#044a4a", padding: 17, overflow: "hidden", borderRadius: 20 },
  chartLabel: { fontSize: 12, color: "#e4f6f3" }, big: { marginTop: 5, color: "#fff", fontFamily: "Inter_700Bold", marginBottom: 2 },
  breakdown: { borderWidth: 1, padding: 14, borderRadius: 16, gap: 12 },
  metric: { flexWrap: "wrap", justifyContent: "space-between" },
  note: { padding: 13, borderRadius: 14 }, noteText: { fontSize: 13, lineHeight: 19 },
});
