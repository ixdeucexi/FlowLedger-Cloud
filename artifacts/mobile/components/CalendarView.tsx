import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";

import type { DailyBalance, DecisionRecord, Goal, GoalExpense, Transaction } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { useThemeMode } from "@/context/ThemeContext";
import { useCalendarAppearance } from "@/hooks/useCalendarAppearance";
import { calendarCategory, calendarHighlightText, calendarLabelTones } from "@/lib/calendarAppearance";
import { CALENDAR_CATEGORIES } from "@/lib/calendarColors";
import { calendarBalanceIsVisible } from "@/lib/dailyCheckingClose";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { isConfirmedBillMatch } from "@/lib/billMatching";
import { isSnowballPaymentTransaction, snowballPaymentName } from "@/lib/debtPaymentPlan";
import { allocationLabel, groupPlannedExpenseAllocations, occurrenceKey } from "@/lib/reviewCenter";
import { scenarioDates } from "@/lib/decisions";
import { calendarVisibleForecastEvents, formatCalendarBalance } from "@/lib/forecastDisplay";
import { forecastMonthLayout } from "@/lib/forecastMonthLayout";
import { CalendarAmountLabel } from "@/components/CalendarAmountLabel";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EMPTY_OVERDUE_BILL_KEYS: ReadonlySet<string> = new Set();

type ChipKind = "income" | "bill" | "debt" | "expense" | "goal" | "plan" | "risk";
type CalendarGoalExpense = GoalExpense & { goal_type?: Goal["goal_type"] };

interface CalendarViewProps {
  month: number;
  year: number;
  transactions: Transaction[];
  selectedDate: string | null;
  onDayPress: (date: string) => void;
  dailyBalances?: DailyBalance[];
  goals?: Goal[];
  decisions?: DecisionRecord[];
  safetyFloor?: number;
  startDate?: string;
  overdueBillOccurrenceKeys?: ReadonlySet<string>;
  /** Account projections already supply the exact routed event collection. */
  eventsOnly?: boolean;
  availableHeight?: number;
  expanded?: boolean;
}

function fmt(n: number) {
  const abs = Math.abs(n);
  if (abs >= 1000) return abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return abs.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export function CalendarView({
  month,
  year,
  transactions,
  selectedDate,
  onDayPress,
  dailyBalances,
  goals = [],
  decisions = [],
  safetyFloor = 200,
  startDate,
  overdueBillOccurrenceKeys = EMPTY_OVERDUE_BILL_KEYS,
  eventsOnly = false,
  availableHeight = 0,
  expanded = false,
}: CalendarViewProps) {
  const c = useColors();
  const calendarColors = useCalendarAppearance();
  const isDesktop = useDesktopExperience();
  const { width, height: viewportHeight, fontScale } = useWindowDimensions();
  const { appearance } = useThemeMode();
  const highContrast = appearance.contrast === "high";
  const mobile = !isDesktop;
  const textWidth = width / fontScale;
  const labelTones = mobile ? calendarLabelTones(calendarColors, c.mode, highContrast) : calendarColors;
  const calendarTheme = {
    surface: c.card, cell: mobile ? "transparent" : c.background, selectedBorder: c.primary, line: c.border,
    text: c.foreground, muted: c.mutedForeground, faded: c.mutedForeground,
    today: c.primary, balance: mobile && c.isDark && !highContrast ? "#46d7be" : c.success,
  };
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const txByDay: Record<number, Transaction[]> = {};
  transactions.forEach(tx => {
    const [txYear, txMonth, txDay] = tx.date.split("-").map(Number);
    if (txMonth - 1 === month && txYear === year) {
      if (!txByDay[txDay]) txByDay[txDay] = [];
      txByDay[txDay].push(tx);
    }
  });
  const balanceByDay: Record<number, DailyBalance> = {};
  dailyBalances?.forEach(db => { balanceByDay[db.day] = db; });

  const goalTypeById = new Map(goals.map(goal => [goal.id, goal.goal_type] as const));
  const goalsByDay: Record<number, CalendarGoalExpense[]> = {};
  goals.forEach(goal => {
    if (!goal.target_date) return;
    const [targetYear, targetMonth, targetDay] = goal.target_date.split("T")[0].split("-").map(Number);
    if (targetYear !== year || targetMonth - 1 !== month || !Number.isFinite(targetDay)) return;
    const target = Number(goal.target_amount) || 0;
    const saved = Math.max(0, Number(goal.current_amount) || 0);
    const remaining = goal.calendar_marker_only ? target : Math.max(0, target - saved);
    if (remaining <= 0 && !goal.calendar_marker_only) return;
    if (!goalsByDay[targetDay]) goalsByDay[targetDay] = [];
    goalsByDay[targetDay].push({
      id: goal.id,
      name: goal.name,
      amount: remaining,
      goal_type: goal.goal_type,
    });
  });

  const decisionsByDay: Record<number, number> = {};
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthEnd = `${monthPrefix}-${String(daysInMonth).padStart(2, "0")}`;
  decisions
    .filter(decision => decision.status === "planned" || decision.status === "calendar")
    .forEach(decision => {
      scenarioDates(decision.scenario, monthEnd).filter(date => date.startsWith(monthPrefix)).forEach(date => {
        const day = Number(date.slice(8, 10));
        decisionsByDay[day] = (decisionsByDay[day] ?? 0) + Math.abs(decision.scenario.amount);
      });
    });

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const calendarRowCount = cells.length / 7;
  const fit = isDesktop ? null : forecastMonthLayout(availableHeight, calendarRowCount, fontScale, highContrast);
  const cellSize = fit ? { minHeight: fit.height, padding: 1 } : undefined;
  const cellContent = fit ? { ...styles.fitCell, paddingTop: fit.paddingTop } : undefined;
  const stackSpacing = fit ? { gap: fit.labelGap, marginTop: fit.stackGap } : undefined;
  const chipSize = fit ? { minHeight: fit.chipHeight, paddingVertical: 0 } : undefined;
  const circleSize = fit ? { minWidth: fit.dateHeight, height: fit.dateHeight, paddingHorizontal: 2, borderRadius: fit.dateHeight / 2 } : undefined;
  const desktopCellHeight = Math.max(120, Math.min(152, Math.floor((viewportHeight - 250) / calendarRowCount)));

  const dateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return (
    <View
      style={[
        styles.container,
        fit && styles.fitContainer,
        mobile && styles.mobileCard,
        mobile && !eventsOnly && styles.joinMonthBar,
        {
          backgroundColor: calendarTheme.surface,
          borderColor: calendarTheme.line,
        },
      ]}
    >
      <View style={[styles.dayNames, fit && styles.fitWeekdays, { borderBottomColor: calendarTheme.line }]}>
        {DAY_NAMES.map(day => (
          <Text key={day} style={[styles.dayName, fit && { lineHeight: 18 }, mobile && styles.mobileWeekday, { color: calendarTheme.muted }]}>
            {mobile && fontScale <= 1.3 ? day : day[0]}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
          {cells.map((day, i) => {
          const rowLine = mobile && i >= 7
            ? <View pointerEvents="none" style={[styles.rowLine, { backgroundColor: calendarTheme.line }]} />
            : null;
          if (!day) return (
            <View key={`empty-${i}`} style={[styles.cellOuter, cellSize]}>
              {rowLine}
              <View style={[styles.cellInner, styles.emptyCell, cellContent]}>
                <View style={[styles.todayCircle, circleSize]}>
                  <Text style={[styles.dayNum, fit && styles.fitNumber, { color: c.mutedForeground }]}>{new Date(year, month, i - firstDay + 1).getDate()}</Text>
                </View>
              </View>
            </View>
          );
          const ds = dateStr(day);
          const isBeforeStart = Boolean(startDate && ds < startDate);
          const isToday = ds === todayStr;
          const isSelected = ds === selectedDate;
          const isActive = isSelected || (!selectedDate && isToday);
          const db = isBeforeStart ? undefined : balanceByDay[day];
          const dayTxs = isBeforeStart ? [] : (txByDay[day] ?? []);
          const plannedExpenseGroups = groupPlannedExpenseAllocations(dayTxs);
          const groupedPlannedExpenseTransactionIds = new Set(plannedExpenseGroups.flatMap(group => group.transactionIds));
          const ungroupedDayTxs = dayTxs.filter(transaction => !groupedPlannedExpenseTransactionIds.has(transaction.id));
          const snowballTransactions = ungroupedDayTxs.filter(isSnowballPaymentTransaction);
          const ordinaryDayTxs = ungroupedDayTxs.filter(transaction => !isSnowballPaymentTransaction(transaction));
          const displayEvents = calendarVisibleForecastEvents(db?.events ?? []);
          const billEvents = displayEvents
            .filter(event => event.amount < 0 && !event.debtTargetBillId && (event.sourceType === "bill" || event.kind === "bill"));
          const debtEvents = displayEvents
            .filter(event => event.amount < 0 && (event.sourceType === "extra_payment" || event.kind === "debt_payment" || Boolean(event.debtTargetBillId)));
          const calendarGoals: CalendarGoalExpense[] = (db?.goalExpenses ?? []).map(goal => ({
            ...goal,
            goal_type: goalTypeById.get(goal.id),
          }));
          (isBeforeStart ? [] : (goalsByDay[day] ?? [])).forEach(goal => {
            if (!calendarGoals.some(existing => existing.id === goal.id)) calendarGoals.push(goal);
          });
          const groupedPlannedExpenseIds = new Set(plannedExpenseGroups.map(group => group.targetId));
          const ungroupedCalendarGoals = calendarGoals.filter(goal => !groupedPlannedExpenseIds.has(goal.id));

          const decisionAmount = isBeforeStart ? 0 : (decisionsByDay[day] ?? 0);
          const visibleBalance = calendarBalanceIsVisible(db) ? db : undefined;
          const isLowRiskDay = Boolean(visibleBalance && visibleBalance.balance < safetyFloor);
          const chips: { label: string; kind: ChipKind }[] = [];

          if (db && db.scheduledIncome > 0) chips.push({ label: "Payday", kind: "income" });
          ordinaryDayTxs.filter(tx => tx.amount > 0 && tx.review_status !== "transfer").forEach(tx => chips.push({ label: `${allocationLabel(tx) || tx.note || tx.category} +$${fmt(tx.amount)}`, kind: "income" }));
          if (billEvents.length > 0) billEvents.forEach(event => {
            const isOverdue = overdueBillOccurrenceKeys.has(occurrenceKey(event.sourceId, ds));
            const label = event.name || `Bill $${fmt(Math.abs(event.amount))}`;
            chips.push({
              label: isOverdue ? `Overdue · ${label}` : label,
              kind: isOverdue ? "risk" : "bill",
            });
          });
          else if (db && db.bills > 0) chips.push({ label: `Bills $${fmt(db.bills)}`, kind: "bill" });
          debtEvents.forEach(event => {
            const target = (event.name || "Snowball").replace(/ debt payment$/i, "");
            chips.push({ label: `${target} -$${fmt(event.amount)}`, kind: "debt" });
          });
          const debtEventSourceIds = new Set(debtEvents.map(event => event.sourceId));
          snowballTransactions
            .filter(transaction => !debtEventSourceIds.has(transaction.id))
            .forEach(transaction => chips.push({
              label: `${snowballPaymentName(transaction)} -$${fmt(transaction.amount)}`,
              kind: "debt",
            }));
          plannedExpenseGroups.forEach(group => chips.push({ label: group.name, kind: "plan" }));
          ordinaryDayTxs.filter(tx => tx.amount < 0 && tx.review_status !== "transfer").forEach(tx => chips.push({
            label: `${allocationLabel(tx) || tx.note || tx.category} -$${fmt(tx.amount)}`,
            kind: isConfirmedBillMatch(tx) ? "bill" : "expense",
          }));
          ungroupedCalendarGoals.forEach(goal => chips.push({
            label: goal.name,
            kind: goal.goal_type === "planned_expense" ? "plan" : "goal",
          }));
          if (decisionAmount > 0) chips.push({ label: `Plan $${fmt(decisionAmount)}`, kind: "plan" });

          if (eventsOnly) {
            chips.length = 0;
            displayEvents.forEach(event => {
              const kind = String(event.kind);
              if (kind === "bank_adjustment") return;
              const chipKind: ChipKind = kind === "estimated_interest" || kind === "scheduled_income" || kind === "transaction_income"
                ? "income" : event.transfer ? "plan" : kind === "bill" ? "bill" : kind === "debt_payment" ? "debt" : kind === "goal" || event.sourceType === "decision" ? "plan" : "expense";
              chips.push({ label: kind === "estimated_interest" ? "Interest (est.)" : event.name || (event.amount >= 0 ? "Money in" : "Money out"), kind: chipKind });
            });
          }
          // Never bury an overdue payment behind routine labels on a busy date.
          const ordered = chips.some(chip => chip.kind === "risk")
            ? [...chips.filter(chip => chip.kind === "risk"), ...chips.filter(chip => chip.kind !== "risk")]
            : chips;
          const visibleChips = ordered.slice(0, expanded ? 6 : (fit?.labels ?? 3));
          const hiddenCount = ordered.length - visibleChips.length;
          // Anchor small markers in the side margins so the date stays above
          // its balance. On narrow days keep them in flow to protect the digits.
          const pinMarkers = fit && textWidth >= 380 && hiddenCount < 10;
          const eventHint = visibleChips.map(chip => chip.label).join(", ") + (hiddenCount ? `, and ${hiddenCount} more` : "");

          return (
            <Pressable
              key={ds}
              disabled={isBeforeStart}
              onPress={() => onDayPress(ds)}
              accessibilityRole="button"
              accessibilityLabel={`${ds}. ${visibleBalance ? `Balance ${formatCalendarBalance(visibleBalance.balance)}.${isLowRiskDay ? " Below your safety floor." : ""}` : db ? "Closing balance unavailable." : "No forecast available."}`}
              accessibilityHint={eventHint || undefined}
              accessibilityState={{ disabled: isBeforeStart, selected: isSelected }}
              style={({ pressed }) => [
                styles.cellOuter,
                cellSize,
                isDesktop && { minHeight: desktopCellHeight },
                { opacity: isBeforeStart ? 0.58 : pressed ? 0.72 : 1 },
              ]}
            >
              {rowLine}
              <View
                style={[
                  styles.cellInner,
                  cellContent,
                  isDesktop && styles.desktopCellInner,
                  { backgroundColor: isActive ? c.secondary : calendarTheme.cell },
                ]}
              >
                <View style={[styles.dayTopRow, fit && { minHeight: 0, gap: fit.balanceGap }, isDesktop && styles.desktopDayTopRow]}>
                  <View style={[styles.dateLine, pinMarkers && styles.centeredDate]}>
                  {fit && isLowRiskDay ? <Feather name="shield-off" size={9} style={pinMarkers ? styles.riskMarker : undefined} color={calendarColors.risk.color} accessible={false} /> : null}
                  <View style={[styles.todayCircle, circleSize, (isSelected || isToday) && { backgroundColor: calendarTheme.today }]}>
                    <Text
                      style={[
                        styles.dayNum,
                        fit && styles.fitNumber,
                        {
                          color: isToday || isSelected ? calendarHighlightText(c.primary) : calendarTheme.text,
                          fontFamily: isToday || isSelected ? "Inter_700Bold" : mobile ? "Inter_600SemiBold" : "Inter_500Medium",
                        },
                      ]}
                    >
                      {day}
                    </Text>
                  </View>
                  {fit && hiddenCount > 0 ? (
                    <Text style={[styles.extraCount, pinMarkers && styles.countMarker, { color: calendarTheme.muted }]}>+{hiddenCount}</Text>
                  ) : null}
                  </View>
                  {visibleBalance ? (
                    <View style={[styles.balanceRow, isLowRiskDay && [styles.safetyBalance, { backgroundColor: calendarColors.risk.bg }], fit && styles.fitBalance]}>
                      {!fit && isLowRiskDay ? <Feather name="shield-off" size={8} color={calendarColors.risk.color} accessible={false} accessibilityElementsHidden importantForAccessibility="no" /> : null}
                      <CalendarAmountLabel
                        label={formatCalendarBalance(visibleBalance.balance)}
                        style={styles.balanceAmount}
                        singleRow={!!fit}
                        textStyle={[
                          styles.balanceText,
                          fit && { lineHeight: 13 },
                          isDesktop && styles.desktopBalanceText,
                          mobile && textWidth >= 350 && styles.mobileAmount,
                          { color: isLowRiskDay ? calendarColors.risk.text : calendarTheme.balance },
                        ]}
                        accessibilityLabel={`Balance ${formatCalendarBalance(visibleBalance.balance)}`}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={[styles.eventStack, stackSpacing, mobile && { paddingHorizontal: textWidth >= 410 ? 2 : 1 }]}>
                  {visibleChips.map((chip, index) => {
                    const palette = labelTones[calendarCategory(chip.kind)];
                    // Use the actual name. The day sheet keeps every name and amount.
                    const name = chip.label.replace(/ [+-]\$[\d,]+$/, "");
                    // A full "Overdue" prefix crowds the bill name out of a phone cell.
                    const title = mobile && chip.kind === "risk" ? name.replace(/^Overdue · /, "! ") : name;
                    return (
                      <View key={`${chip.label}-${index}`} accessibilityLabel={`${CALENDAR_CATEGORIES.find(category => category.id === calendarCategory(chip.kind))!.label}: ${chip.label}`} style={[
                        styles.eventChip, chipSize, mobile && styles.mobileChipInset, mobile && !highContrast && styles.mobileChip,
                        { backgroundColor: palette.bg, borderColor: palette.border },
                      ]}>
                        <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.eventName, mobile && textWidth >= 370 && styles.mobileName, { color: palette.text }]}>{title}</Text>
                      </View>
                    );
                  })}
                  {!fit && hiddenCount > 0 ? <Text style={[styles.moreText, { color: calendarTheme.faded }]}>+{hiddenCount} more</Text> : null}
                </View>
              </View>
              {isActive ? <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.activeOutline, { borderColor: calendarTheme.selectedBorder }]} /> : null}
            </Pressable>
          );
          })}
      </View>
      <View accessibilityLabel="Calendar legend" style={[styles.legendRow, fit && styles.fitLegend, mobile && { borderTopWidth: 1, borderTopColor: c.border }, fit && !fit.withLegend && { paddingTop: 16 }]}>
        {CALENDAR_CATEGORIES.map(({ id, label }) => (
          <View key={id} accessibilityLabel={`${label} calendar color`} style={[styles.legendItem, fit && styles.fitKey]}>
            <View style={[styles.legendDot, { backgroundColor: calendarColors[id].color }]} />
            <Text style={[styles.legendText, { color: calendarTheme.muted }]}>{label}</Text>
          </View>
        ))}
        <View style={[styles.legendItem, fit && styles.fitKey]}>
          <Feather name="shield-off" size={11} color={calendarColors.risk.color} accessible={false} />
          <Text style={[styles.legendText, { color: calendarTheme.muted }]}>Below safety floor</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 10,
    paddingHorizontal: 3,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 18,
  },
  mobileCard: { borderRadius: 21 },
  joinMonthBar: { borderTopLeftRadius: 0, borderTopRightRadius: 0, borderTopWidth: 0 },
  mobileWeekday: { fontFamily: "Inter_600SemiBold", letterSpacing: 0.2 },
  rowLine: { position: "absolute", top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  mobileAmount: { fontSize: 10.5, letterSpacing: -0.25, fontVariant: ["tabular-nums"] },
  mobileName: { fontSize: 9.5, letterSpacing: -0.15 },
  mobileChipInset: { paddingHorizontal: 1.5 },
  mobileChip: { borderWidth: 0, borderLeftWidth: 2, borderRadius: 4 },
  fitContainer: { paddingVertical: 4, paddingHorizontal: 1, marginBottom: 0 },
  fitWeekdays: { paddingTop: 0, paddingBottom: 3, marginBottom: 2 },
  fitCell: { paddingBottom: 1, paddingHorizontal: 0 },
  centeredDate: { alignSelf: "stretch" },
  riskMarker: { position: "absolute", left: 2 },
  countMarker: { position: "absolute", right: 2 },
  dateLine: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 1 },
  fitNumber: { fontSize: 14, lineHeight: 16 },
  extraCount: { fontSize: 9, lineHeight: 13, flexShrink: 1, fontFamily: "Inter_700Bold" },
  fitBalance: { minHeight: 13, paddingVertical: 0, paddingHorizontal: 0 },
  eventName: { textAlign: "center", fontSize: 9, lineHeight: 12, fontFamily: "Inter_600SemiBold" },
  fitLegend: { paddingTop: 5, paddingBottom: 2, rowGap: 2, columnGap: 9, justifyContent: "center" },
  fitKey: { minHeight: 16, gap: 3 },
  dayNames: {
    flexDirection: "row",
    paddingTop: 5,
    paddingBottom: 10,
    borderBottomWidth: 1,
    marginBottom: 4,
  },
  dayName: { flex: 1, textAlign: "center", fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 1.1 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cellOuter: {
    width: "14.285714%",
    minHeight: 76,
    padding: 1.5,
  },
  cellInner: {
    flex: 1,
    borderRadius: 8,
    paddingTop: 5,
    paddingHorizontal: 1,
    paddingBottom: 5,
  },
  desktopCellInner: { paddingTop: 10, paddingHorizontal: 8, paddingBottom: 10 },
  emptyCell: { opacity: 0.35 },
  dayTopRow: { alignItems: "center", gap: 3, minHeight: 45 },
  desktopDayTopRow: { alignItems: "center", gap: 4 },
  todayCircle: { minWidth: 26, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  dayNum: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  balanceRow: { width: "100%", minWidth: 0, minHeight: 17, flexDirection: "row", alignItems: "center", gap: 1 },
  safetyBalance: { borderRadius: 6, paddingHorizontal: 1, paddingVertical: 2 },
  balanceAmount: { flex: 1, width: "auto" },
  balanceText: { fontSize: 10, fontFamily: "Inter_600SemiBold", letterSpacing: -0.2 },
  desktopBalanceText: { fontSize: 10 },
  eventStack: { marginTop: 6, gap: 3 },
  eventChip: {
    minHeight: 16,
    justifyContent: "center",
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderLeftWidth: 2,
    overflow: "hidden",
  },
  moreText: { fontSize: 8, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 5,
    paddingTop: 14,
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 18 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 10, fontFamily: "Inter_700Bold" },
  activeOutline: { borderWidth: 2, borderRadius: 10 },
});
