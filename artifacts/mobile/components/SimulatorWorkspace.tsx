import React, { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import Svg, { Line, Polyline } from "react-native-svg";
import { AppText } from "@/components/AppText";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import { DatePickerField } from "@/components/DatePickerField";
import { PrivacyPressable as Pressable, PrivacyView as View, PrivacyTextInput as TextInput } from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useThemeMode } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import {
  firstNegativeBalanceDay, PLAN_SIMULATION_HORIZONS, simulationPauseChoices,
  type PlanSimulationChange, type PlanSimulationReferences, type PlanSimulationResult, type PlanSimulationHorizon,
} from "@/lib/planSimulator";

const money = (amount: number) => amount.toLocaleString(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

type Projection = { current: PlanSimulationResult; result: PlanSimulationResult };

function BalanceLine({ current, result }: Projection) {
  // Both lines share one scale, one point per actual daily close. Never smooth over a shortfall.
  const balances = [...current.days, ...result.days].map(day => day.balance);
  const min = Math.min(...balances);
  const max = Math.max(...balances);
  if (result.days.length < 2 || !Number.isFinite(max - min) || max === min) return null;
  const y = (balance: number) => 53 - (balance - min) * 50 / (max - min);
  const line = (plan: PlanSimulationResult) => plan.days.map(({ balance }, i) => (i * 360 / (result.days.length - 1)).toFixed(2) + "," + y(balance).toFixed(2)).join(" ");
  const changed = result.days.some((day, i) => day.balance !== current.days[i]?.balance);
  return <>
    <Svg width="100%" height={46} viewBox="0 0 360 56" preserveAspectRatio="none" accessible={false}>
      {min < 0 && max > 0 ? <Line x1={0} x2={360} y1={y(0)} y2={y(0)} stroke="#ffce91" strokeDasharray="3 5" /> : null}
      {changed ? <Polyline points={line(current)} stroke="#c8e1e6" strokeWidth={1.4} strokeDasharray="4 4" fill="none" /> : null}
      <Polyline points={line(result)} stroke="#73ffda" strokeWidth={2.1} strokeLinejoin="round" fill="none" />
    </Svg>
    {changed ? <View style={[s.line, s.wrap, { justifyContent: "flex-start", gap: 12 }]}>
      <AppText style={[s.chartDate, { color: "#9dffe2" }]}>━━ Scenario</AppText>
      <AppText style={s.chartDate}>┄┄ Current plan</AppText>
      {min < 0 && max > 0 ? <AppText style={[s.chartDate, { color: "#ffe1b0" }]}>··· Zero</AppText> : null}
    </View> : null}
  </>;
}

export function ScenarioOutlook({ current, result, startDate, endDate, horizon, onHorizon, saving, onCompare }: Projection & {
  startDate: string; endDate: string; horizon: PlanSimulationHorizon; saving: boolean;
  onHorizon: (months: string) => void; onCompare: () => void;
}) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const { hidden, toggle } = useMoneyPrivacy();
  const { appearance } = useThemeMode();
  const low = firstNegativeBalanceDay(result.days);
  const difference = Math.round((result.endingBalance - current.endingBalance) * 100) / 100;
  const unavailable = !result.days.length;
  const partial = !result.complete || unavailable;
  const value = money(result.endingBalance);
  const accent = c.isDark ? "#5DE1C4" : "#007568";
  const compact = width / fontScale < 390;
  return (
    <View style={s.stack}>
      <View style={s.outlook}>
        <FlowBackdrop highContrast={appearance.contrast === "high"} />
        <View style={s.line}>
          <AppText style={[s.flex, s.white, s.medium]}>{partial ? "Partial estimate" : "Projected balance"} · {dateLabel(endDate)}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "Show balances" : "Hide balances"} onPress={toggle} style={s.eye}>
            <Feather name={hidden ? "eye-off" : "eye"} size={18} color="#fff" />
          </Pressable>
        </View>
        <View accessibilityLiveRegion="polite">
          <AppText tone="number" style={[s.white, s.bold, { fontSize: value.length > 13 ? 23 : compact ? 29 : 34 }]}>{unavailable ? "Unavailable" : value}</AppText>
          <AppText style={[s.medium, { color: partial || difference < 0 ? "#ffe1b0" : "#b4ffec", marginTop: 2 }]}>
            {partial ? "Check incomplete changes in Compare" : !current.complete ? "Current plan incomplete" : difference === 0 ? "Same as your current plan" : money(Math.abs(difference)) + (difference > 0 ? " more" : " less") + " than your current plan"}
          </AppText>
        </View>
        {!hidden && !partial && current.complete && result.days.length > 1 ? <View style={s.chart}>
          <BalanceLine current={current} result={result} />
          <View style={[s.line, s.wrap]}>
            <AppText style={s.chartDate}>{dateLabel(startDate)}</AppText>
            <AppText style={s.chartDate}>{dateLabel(endDate)}</AppText>
          </View>
        </View> : null}
        <View style={s.stats}>
          <View style={s.stat}>
            <AppText style={s.caption}>Smallest balance</AppText>
            <AppText style={[s.amount, s.bold, s.white]}>{unavailable ? "Unknown" : money(result.lowestBalance)}</AppText>
            {!unavailable && result.lowestBalanceDate ? <AppText style={s.caption}>{dateLabel(result.lowestBalanceDate)}</AppText> : null}
          </View>
          <View style={s.stat}>
            <AppText style={s.caption}>First below zero</AppText>
            <AppText style={[s.amount, s.bold, { color: low || partial ? "#ffe1b0" : "#fff" }]}>{low ? dateLabel(low.date) : partial ? "Unconfirmed" : "None in range"}</AppText>
            {low ? <AppText style={s.caption}>{money(low.balance)}</AppText> : result.lowestBalance === 0 && !partial ? <AppText style={s.caption}>Reaches $0</AppText> : null}
          </View>
        </View>
      </View>
      <View style={[s.segments, { backgroundColor: c.card, borderColor: c.border }]} accessibilityLabel="Forecast range">
        {PLAN_SIMULATION_HORIZONS.map(months => <Pressable key={months} accessibilityRole="button" accessibilityLabel={months + " months"}
          accessibilityState={{ selected: horizon === months, disabled: saving }} disabled={saving} onPress={() => onHorizon(String(months))}
          style={[s.segment, { backgroundColor: horizon === months ? accent + "20" : "transparent" }]}>
          <AppText style={[s.medium, { color: horizon === months ? accent : c.foreground }]}>{months}{compact ? " mo" : " months"}</AppText>
        </Pressable>)}
      </View>
      {partial || low ? <Pressable accessibilityRole="button" accessibilityLabel={partial ? "Review incomplete changes" : "See when money runs short"} onPress={onCompare} style={[s.warning, { borderColor: c.warning + "66", backgroundColor: c.warning + "10" }]}>
        <Feather name="alert-triangle" size={17} color={c.warning} />
        <AppText style={[s.flex, s.medium, { color: c.foreground }]}>{partial ? "Some changes need review" : "See when money runs short"}</AppText>
        <Feather name="arrow-right" size={16} color={c.foreground} />
      </Pressable> : null}
    </View>
  );
}

export function PauseControls({ references, changes, result, startDate, endDate, disabled, onPause, onResume, requestedDate, setRequestedDate }: {
  requestedDate: string; setRequestedDate: (value: string) => void;
  references: PlanSimulationReferences; changes: PlanSimulationChange[]; result: PlanSimulationResult;
  startDate: string; endDate: string; disabled: boolean;
  onPause: (kind: "income" | "bill", target: string, from: string) => void; onResume: (id: string) => void;
}) {
  const c = useColors();
  const accent = c.isDark ? "#5DE1C4" : "#007568";
  const [kind, setKind] = useState<"income" | "bill">(references.incomes.length ? "income" : "bill");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);
  const date = requestedDate < startDate ? startDate : requestedDate;
  const outOfRange = date > endDate;
  const choices = useMemo(() => simulationPauseChoices(references, changes, result.days, kind, date), [references, changes, result.days, kind, date]);
  const query = search.trim().toLocaleLowerCase();
  const matching = choices.filter(item => item.name.toLocaleLowerCase().includes(query));
  const visible = expanded || query ? matching : matching.slice(0, 4);
  return <View style={[s.panel, { backgroundColor: c.card, borderColor: c.border }]}>
    <AppText accessibilityRole="header" tone="title" style={[s.title, { color: c.foreground }]}>What if I pause…</AppText>
    <AppText style={[s.help, { color: c.mutedForeground }]}>Switch on to pause. Switch off to undo.</AppText>
    <View style={[s.segments, { backgroundColor: c.background, borderColor: c.border }]}>
      {(["income", "bill"] as const).map(key => {
        const count = changes.filter(item => item.type === key + "_pause").length;
        const selected = key === kind;
        return <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === "income" ? "Income" : "Bills"} accessibilityState={{ selected }} onPress={() => {setKind(key); setExpanded(false); setSearch("");}}
          style={[s.segment, { backgroundColor: selected ? accent + "20" : "transparent" }]}>
          <Feather name={key === "income" ? "arrow-down-left" : "file-text"} size={16} color={selected ? accent : c.mutedForeground} />
          <AppText style={[s.medium, { color: selected ? accent : c.foreground }]}>{key === "income" ? "Income" : "Bills"}{count ? " (" + count + ")" : ""}</AppText>
        </Pressable>;
      })}
    </View>
    <DatePickerField label="Start new pauses on" value={date} onChange={setRequestedDate} minDate={startDate} maxDate={endDate} disabled={disabled} />
    {outOfRange ? <AppText accessibilityRole="alert" style={[s.help, { color: c.warning }]}>Choose a date in this range or extend the forecast.</AppText> : null}
    {choices.length > 4 || search ? <TextInput accessibilityLabel="Search payments" placeholder={kind === "bill" ? "Search bills" : "Search income"} value={search} onChangeText={setSearch} placeholderTextColor={c.mutedForeground} style={[s.search, { color: c.foreground, borderColor: c.border, backgroundColor: c.background }]} /> : null}
    <View>
      {visible.map(item => {
        const existing = item.pauses[0];
        const checked = Boolean(existing);
        const locked = disabled || item.pauses.length > 1 || (!existing && outOfRange);
        const issue = existing && result.issues.some(issue => issue.changeId === existing.id);
        const detail = item.pauses.length > 1 ? "Multiple pauses · review Your changes"
          : issue ? "Needs review · see Your changes"
          : existing ? "Paused from " + dateLabel(existing.effectiveDate)
          : item.event ? "Next " + money(Math.abs(item.event.amount)) + " · " + dateLabel(item.event.date) : "";
        return <Pressable key={kind + item.id} accessibilityRole="switch" accessibilityState={{ checked, disabled: locked }} aria-checked={checked}
          accessibilityLabel={"Pause " + item.name} accessibilityHint={checked ? "Remove this pause" : "Pause from the selected date"} disabled={locked}
          onPress={() => {
            if (existing) {
              if (existing.effectiveDate >= startDate && existing.effectiveDate <= endDate) setRequestedDate(existing.effectiveDate);
              onResume(existing.id);
            } else onPause(kind, item.id, date);
          }}
          style={({ pressed }) => [s.row, { borderColor: c.border, opacity: pressed || locked ? 0.7 : 1 }]}>
          <View style={s.flex}>
            <AppText style={[s.name, { color: c.foreground }]}>{item.name}</AppText>
            <AppText style={[s.detail, { color: issue ? c.warning : checked ? accent : c.mutedForeground }]}>{detail}</AppText>
          </View>
          <View style={[s.rail, { backgroundColor: checked ? accent : c.isDark ? "#526077" : "#758296", alignItems: checked ? "flex-end" : "flex-start" }]}>
            <View style={[s.thumb, { backgroundColor: checked && c.isDark ? "#043a36" : "#fff" }]} />
          </View>
        </Pressable>;
      })}
      {!visible.length && !outOfRange ? <AppText style={[s.help, { color: c.mutedForeground }]}>{query ? "No matches. Try another name." : "No upcoming " + (kind === "income" ? "income" : "bills") + " in this range. Try another date or add a change below."}</AppText> : null}
      {!query && matching.length > 4 ? <Pressable accessibilityRole="button" onPress={() => setExpanded(value => !value)} style={s.segment}>
        <AppText style={[s.medium, { color: accent }]}>{expanded ? "Show fewer" : "Show all " + matching.length}</AppText>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} color={accent} size={17} />
      </Pressable> : null}
    </View>
  </View>;
}

export function ScenarioSummary({ result, endDate, onCompare }: { result: PlanSimulationResult; endDate: string; onCompare: () => void }) {
  const c = useColors();
  const first = firstNegativeBalanceDay(result.days);
  return <Pressable accessibilityRole="button" accessibilityLabel="View comparison" onPress={onCompare}
    style={[s.summary, { backgroundColor: c.card, borderColor: c.border }]}>
    <View style={s.flex} accessibilityLiveRegion="polite">
      <AppText style={[s.medium, { color: c.foreground }]}>{result.complete ? money(result.endingBalance) + " · " + dateLabel(endDate) : "Incomplete estimate"}</AppText>
      <AppText style={[s.detail, { color: first || !result.complete ? c.warning : c.mutedForeground }]}>
        {first ? "First below zero · " + dateLabel(first.date) : result.complete ? "No days below zero" : "Review your changes"}
      </AppText>
    </View>
    <AppText style={[s.medium, { color: c.primary }]}>Compare</AppText>
    <Feather name="arrow-right" color={c.primary} size={16} />
  </Pressable>;
}

const suggestions = [
  { kind: "income_add", name: "Add income", icon: "trending-up" },
  { kind: "spending_once", name: "Try a purchase", icon: "shopping-bag" },
  { kind: "savings_once", name: "Put money aside", icon: "archive" },
  { kind: "debt_extra", name: "Pay extra debt", icon: "credit-card" },
] as const;

export function ScenarioShortcuts({ disabled, onChoose }: { disabled: boolean; onChoose: (type: PlanSimulationChange["type"]) => void }) {
  const c = useColors();
  return <View style={s.grid}>
    {suggestions.map(item => <Pressable key={item.kind} disabled={disabled} accessibilityRole="button" accessibilityLabel={item.name} onPress={() => onChoose(item.kind)}
      style={({pressed}) => [s.tile, { borderColor: c.border, backgroundColor: c.card, opacity: pressed || disabled ? 0.6 : 1 }]}>
      <Feather name={item.icon} color={c.primary} size={17} />
      <AppText style={[s.flex, s.medium, { color: c.foreground }]}>{item.name}</AppText>
    </Pressable>)}
  </View>;
}

const s = StyleSheet.create({
  summary: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1 },
  stack: { gap: 8 }, flex: { flex: 1, minWidth: 0 }, wrap: { flexWrap: "wrap" },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  bold: { fontFamily: "Inter_700Bold" }, white: { color: "#fff" },
  medium: { fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 18, flexShrink: 1 },
  title: { fontFamily: "Inter_700Bold", fontSize: 19 }, help: { fontSize: 13, lineHeight: 19 },
  outlook: { backgroundColor: "#05464a", borderRadius: 22, paddingHorizontal: 18, paddingTop: 9, paddingBottom: 15, overflow: "hidden" },
  eye: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 },
  chart: { marginTop: 10, gap: 4 }, chartDate: { fontSize: 11, color: "#d3f2ed" },
  stats: { borderTopWidth: 1, borderColor: "#ffffff44", paddingTop: 10, marginTop: 9, gap: 10, flexDirection: "row", flexWrap: "wrap" },
  stat: { flexGrow: 1, flexBasis: 120, minWidth: 0, gap: 3 }, caption: { fontSize: 12, color: "#def6f1" }, amount: { fontSize: 15 },
  segments: { borderWidth: 1, borderRadius: 15, padding: 3, gap: 2, flexDirection: "row" },
  segment: { flexGrow: 1, flexBasis: 0, minWidth: 0, minHeight: 44, paddingHorizontal: 3, paddingVertical: 6, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 11 },
  panel: { borderRadius: 20, borderWidth: 1, padding: 15, gap: 8 },
  search: { fontSize: 14, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, minHeight: 44 },
  warning: { borderWidth: 1, borderRadius: 14, flexDirection: "row", alignItems: "center", padding: 13, gap: 9 },
  row: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 12, minHeight: 56, flexDirection: "row", gap: 10, alignItems: "center" },
  name: { fontFamily: "Inter_700Bold", fontSize: 15 }, detail: { marginTop: 3, fontSize: 12, lineHeight: 17 },
  rail: { width: 46, padding: 3, borderRadius: 14 }, thumb: { width: 21, height: 21, borderRadius: 11 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { flexBasis: "46%", flexGrow: 1, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderRadius: 14, padding: 12 },
});
