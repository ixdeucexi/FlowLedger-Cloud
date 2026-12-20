import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Feather from "@expo/vector-icons/Feather";

import type { DailyBalance, DecisionRecord, Goal, GoalExpense, Transaction } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { useCalendarAppearance } from "@/hooks/useCalendarAppearance";
import { calendarCategory, calendarHighlightText } from "@/lib/calendarAppearance";
import { CALENDAR_CATEGORIES } from "@/lib/calendarColors";
import { calendarBalanceIsVisible } from "@/lib/dailyCheckingClose";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { isConfirmedBillMatch } from "@/lib/billMatching";
import { isSnowballPaymentTransaction, snowballPaymentName } from "@/lib/debtPaymentPlan";
import { allocationLabel, groupPlannedExpenseAllocations, occurrenceKey } from "@/lib/reviewCenter";
import { scenarioDates } from "@/lib/decisions";
import { calendarVisibleForecastEvents, formatCalendarBalance } from "@/lib/forecastDisplay";
import { CalendarAmountLabel } from "@/components/CalendarAmountLabel";

const DAY_NAMES = ["S", "M", "T", "W", "T", "F", "S"];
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
}: CalendarViewProps) {
  const c = useColors();
  const calendarColors = useCalendarAppearance();
  const isDesktop = useDesktopExperience();
  const { height: viewportHeight } = useWindowDimensions();
  const calendarTheme = {
    surface: c.card, cell: c.background, selectedBorder: c.primary, line: c.border,
    text: c.foreground, muted: c.mutedForeground, faded: c.mutedForeground,
    today: c.primary, green: c.success,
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
  const desktopCellHeight = Math.max(120, Math.min(152, Math.floor((viewportHeight - 250) / calendarRowCount)));

  const dateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: calendarTheme.surface,
          borderColor: calendarTheme.line,
        },
      ]}
    >
      <View style={[styles.dayNames, { borderBottomColor: calendarTheme.line }]}>
        {DAY_NAMES.map((d, index) => (
          <Text key={`${d}-${index}`} style={[styles.dayName, { color: calendarTheme.muted }]}>{d}</Text>
        ))}
      </View>

      <>
        <View style={[styles.grid, { backgroundColor: calendarTheme.surface }]}>
          {cells.map((day, i) => {
          if (!day) return <View key={`empty-${i}`} style={[styles.cellOuter, styles.emptyCell]}><View style={styles.cellInner}><View style={styles.dayTopRow}><View style={styles.todayCircle}><Text style={[styles.dayNum, { color: c.mutedForeground }]}>{new Date(year, month, i - firstDay + 1).getDate()}</Text></View></View></View></View>;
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
            .filter(event => event.amount < 0 && !event.debtTargetBillId && (event.sourceType === "bill" || event.kind === "bill"))
            .slice(0, 3);
          const debtEvents = displayEvents
            .filter(event => event.amount < 0 && (event.sourceType === "extra_payment" || event.kind === "debt_payment" || Boolean(event.debtTargetBillId)))
            .slice(0, 2);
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
          ordinaryDayTxs.filter(tx => tx.amount > 0 && tx.review_status !== "transfer").slice(0, 1).forEach(tx => chips.push({ label: `${allocationLabel(tx) || tx.note || tx.category} +$${fmt(tx.amount)}`, kind: "income" }));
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
            .slice(0, 2)
            .forEach(transaction => chips.push({
              label: `${snowballPaymentName(transaction)} -$${fmt(transaction.amount)}`,
              kind: "debt",
            }));
          plannedExpenseGroups.slice(0, 2).forEach(group => chips.push({ label: group.name, kind: "plan" }));
          ordinaryDayTxs.filter(tx => tx.amount < 0 && tx.review_status !== "transfer").slice(0, 2).forEach(tx => chips.push({
            label: `${allocationLabel(tx) || tx.note || tx.category} -$${fmt(tx.amount)}`,
            kind: isConfirmedBillMatch(tx) ? "bill" : "expense",
          }));
          ungroupedCalendarGoals.slice(0, 2).forEach(goal => chips.push({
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
          const visibleChips = chips.slice(0, 3);
          const hiddenCount = chips.length - visibleChips.length;

          return (
            <Pressable
              key={ds}
              disabled={isBeforeStart}
              onPress={() => onDayPress(ds)}
              accessibilityRole="button"
              accessibilityLabel={`${ds}. ${visibleBalance ? `Balance ${formatCalendarBalance(visibleBalance.balance)}.${isLowRiskDay ? " Below your safety floor." : ""}` : db ? "Closing balance unavailable." : "No forecast available."}`}
              accessibilityState={{ disabled: isBeforeStart, selected: isSelected }}
              style={({ pressed }) => [
                styles.cellOuter,
                isDesktop && { minHeight: desktopCellHeight },
                { opacity: isBeforeStart ? 0.58 : pressed ? 0.72 : 1 },
              ]}
            >
              <View
                style={[
                  styles.cellInner,
                  isDesktop && styles.desktopCellInner,
                  { backgroundColor: isActive ? c.secondary : calendarTheme.cell },
                ]}
              >
                <View style={[styles.dayTopRow, isDesktop && styles.desktopDayTopRow]}>
                  <View style={[styles.todayCircle, (isSelected || isToday) && { backgroundColor: calendarTheme.today }]}>
                    <Text
                      style={[
                        styles.dayNum,
                        {
                          color: isToday || isSelected ? calendarHighlightText(c.primary) : calendarTheme.text,
                          fontFamily: isToday || isSelected ? "Inter_700Bold" : "Inter_500Medium",
                        },
                      ]}
                    >
                      {day}
                    </Text>
                  </View>
                  {visibleBalance ? (
                    <View style={[styles.balanceRow, isLowRiskDay && [styles.safetyBalance, { backgroundColor: calendarColors.risk.bg }]]}>
                      {isLowRiskDay ? <Feather name="shield-off" size={8} color={calendarColors.risk.color} accessible={false} accessibilityElementsHidden importantForAccessibility="no" /> : null}
                      <CalendarAmountLabel
                        label={formatCalendarBalance(visibleBalance.balance)}
                        style={styles.balanceAmount}
                        textStyle={[
                          styles.balanceText,
                          isDesktop && styles.desktopBalanceText,
                          { color: isLowRiskDay ? calendarColors.risk.text : calendarTheme.green },
                        ]}
                        accessibilityLabel={`Balance ${formatCalendarBalance(visibleBalance.balance)}`}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={styles.eventStack}>
                  {visibleChips.map((chip, index) => {
                    const palette = calendarColors[calendarCategory(chip.kind)];
                    return (
                      <View key={`${chip.label}-${index}`} accessibilityLabel={`${CALENDAR_CATEGORIES.find(category => category.id === calendarCategory(chip.kind))!.label}: ${chip.label}`} style={[styles.eventChip, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                        <Text style={[styles.eventChipText, isDesktop && styles.desktopEventChipText, { color: palette.text }]} numberOfLines={1}>{chip.label}</Text>
                      </View>
                    );
                  })}
                  {hiddenCount > 0 ? <Text style={[styles.moreText, { color: calendarTheme.faded }]}>+{hiddenCount} more</Text> : null}
                </View>
              </View>
              {isActive ? <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.activeOutline, { borderColor: calendarTheme.selectedBorder }]} /> : null}
            </Pressable>
          );
          })}
        </View>
      </>
      <View accessibilityLabel="Calendar legend" style={styles.legendRow}>
        {CALENDAR_CATEGORIES.map(({ id, label }) => (
          <View key={id} accessibilityLabel={`${label} calendar color`} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: calendarColors[id].color }]} />
            <Text style={[styles.legendText, { color: calendarTheme.muted }]}>{label}</Text>
          </View>
        ))}
        <View style={styles.legendItem}>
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
    paddingHorizontal: 2,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderLeftWidth: 3,
    overflow: "hidden",
  },
  eventChipText: { flex: 1, fontSize: 9, fontFamily: "Inter_600SemiBold", lineHeight: 12 },
  desktopEventChipText: { fontSize: 9, lineHeight: 12 },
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
