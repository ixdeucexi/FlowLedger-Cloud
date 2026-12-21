import { formatCalendarBalance } from "@/lib/forecastDisplay";
import { CalendarBucketMetrics } from "@/components/CalendarBucketMetrics";
import type { CalendarBucketAvailability } from "@/lib/calendarBucketAvailability";
import { CalendarAmountLabel } from "@/components/CalendarAmountLabel";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useCalendarAppearance } from "@/hooks/useCalendarAppearance";
import type { CalendarAppearance } from "@/lib/calendarAppearance";
import { calendarAccentVariables, calendarHighlightText } from "@/lib/calendarAppearance";
import { useColors } from "@/hooks/useColors";
import { useThemeMode } from "@/context/ThemeContext";
import Feather from "@expo/vector-icons/Feather";
import React, { useMemo } from "react";
import { Modal, ScrollView, StyleSheet, useWindowDimensions } from "react-native";

import {
  DesktopCard,
  DesktopPage,
  desktopThemeVariables,
  desktopPalette as palette,
} from "@/components/desktop/DesktopUI";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import type { DailyBalance } from "@/context/BudgetContext";
import {
  calendarEventKind,
  desktopCalendarCells,
  desktopCalendarWeekDates,
  summarizeCalendarEvents,
  summarizeCalendarMonth,
  uniqueCalendarEvents,
  type DesktopCalendarEventKind,
} from "@/lib/desktopCalendar";
import type { FinancialEvent } from "@/lib/forecast";
import { calendarVisibleForecastEvents, deriveCarriedForwardReserves, formatEventStatus, isFinalizedDebtPaymentCash } from "@/lib/forecastDisplay";
import { calendarBalanceIsVisible } from "@/lib/dailyCheckingClose";
import { openCalendarMonthCells } from "@/lib/openCalendarWeeks";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type DesktopCalendarPageProps = {
  calendarBuckets: ReadonlyMap<string, CalendarBucketAvailability>;
  headerAccessory?: React.ReactNode;
  month: number;
  year: number;
  selectedDate: string | null;
  dailyBalances: DailyBalance[];
  projectedDailyBalances: DailyBalance[];
  transferTransactionIds: ReadonlySet<string>;
  overdueBillOccurrenceKeys: ReadonlySet<string>;
  resolveEventLabel: (event: FinancialEvent) => string;
  safetyFloor: number;
  getCalendarDailyBalances: (month: number, year: number) => DailyBalance[];
  onToday: () => void;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onOpenMonthSelector: () => void;
  onOpenSafetyFloorDays: () => void;
  simulatorLocked: boolean;
  onOpenPlanSimulator: () => void;
  onAddTransaction: (date?: string | null) => void;
  onSelectDate: (date: string) => void;
  onCloseSelectedDay: () => void;
  onOpenEvent: (event: FinancialEvent) => void;
};

function money(value: number, signed = false) {
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  return `${sign}${Math.abs(value).toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function displayDate(value: string, includeWeekday = false) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString(undefined, {
    ...(includeWeekday ? { weekday: "long" as const } : {}),
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function shortDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function eventTone(kind: DesktopCalendarEventKind, tones: CalendarAppearance) {
  const tone = tones[kind];
  return { color: tone.text, background: tone.bg, dot: tone.color };
}

function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <Feather name={icon} size={17} color={palette.textSecondary} />
    </Pressable>
  );
}

function CalendarHeader({
  month,
  year,
  headerAccessory,
  onInspect,
  onToday,
  onPreviousMonth,
  onNextMonth,
  onOpenMonthSelector,
  onOpenSafetyFloorDays,
  simulatorLocked,
  onOpenPlanSimulator,
  onAdd,
}: Pick<
  DesktopCalendarPageProps,
  | "month"
  | "year"
  | "headerAccessory"
  | "onToday"
  | "onPreviousMonth"
  | "onNextMonth"
  | "onOpenMonthSelector"
  | "onOpenSafetyFloorDays"
  | "simulatorLocked"
  | "onOpenPlanSimulator"
> & { onAdd: () => void; onInspect?: () => void }) {
  const c = useColors();
  const actionText = calendarHighlightText(c.primary);
  return (
    <View style={styles.forecastHeader}>
      <View style={styles.pageHeader}>
        <View style={styles.pageHeaderCopy}>
          <Text accessibilityRole="header" style={styles.pageTitle}>Forecast</Text>
          <Text style={styles.pageSubtitle}>Select a day to see your balance and scheduled payments.</Text>
          <DataFreshnessLabel compact />
        </View>
        <View style={styles.headerActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Safety floor days for the year" onPress={onOpenSafetyFloorDays} style={styles.secondaryButton}>
            <Feather name="shield" size={15} color={palette.textSecondary} />
            <Text style={styles.secondaryButtonText}>Safety floor days</Text>
          </Pressable>
          <Pressable
            nativeID="guided-tour-monthly"
            accessibilityRole="button"
            accessibilityLabel={`${simulatorLocked ? "Locked Pro " : ""}Plan Simulator`}
            onPress={onOpenPlanSimulator}
            style={({ pressed }) => [styles.simulatorButton, pressed && styles.pressed]}
          >
            <Feather name={simulatorLocked ? "lock" : "sliders"} size={15} color={palette.purple} />
            <Text style={styles.simulatorButtonText}>Plan Simulator</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add transaction"
            onPress={onAdd}
            style={({ pressed }) => [styles.addButton, { backgroundColor: c.primary }, pressed && styles.pressed]}
          >
            <Feather name="plus" size={16} color={actionText} />
            <Text style={[styles.addButtonText, { color: actionText }]}>Add transaction</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.calendarToolbar}>
        <View style={styles.monthControls}>
          <View style={styles.arrowGroup}>
            <IconButton icon="chevron-left" label="Previous month" onPress={onPreviousMonth} />
            <IconButton icon="chevron-right" label="Next month" onPress={onNextMonth} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Choose month. Current month is ${MONTHS[month]} ${year}`}
            onPress={onOpenMonthSelector}
            style={({ pressed }) => [styles.monthSelector, pressed && styles.pressed]}
          >
            <Text style={styles.monthSelectorText}>{MONTHS[month]} {year}</Text>
            <Feather name="chevron-down" size={15} color={palette.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to today"
            onPress={onToday}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryButtonText}>Today</Text>
          </Pressable>
          {onInspect ? (
            <IconButton icon="sidebar" label="Open selected day details" onPress={onInspect} />
          ) : null}
        </View>
        {headerAccessory ? <View style={styles.accountPicker}>{headerAccessory}</View> : null}
      </View>
    </View>
  );
}

function MonthSummary({ summary, safetyFloor }: {
  summary: ReturnType<typeof summarizeCalendarMonth>;
  safetyFloor: number;
}) {
  const atRisk = summary.lowestBalance < safetyFloor;
  const metrics = [
    { label: "Total income", value: money(summary.income), icon: "arrow-down-left", color: palette.green, detail: summary.incomeCount + (summary.incomeCount === 1 ? " income item" : " income items"), emphasize: false },
    { label: "Total expenses", value: money(summary.expenses), icon: "arrow-up-right", color: palette.amber, detail: summary.expenseCount + (summary.expenseCount === 1 ? " expense" : " expenses"), emphasize: false },
    { label: "Net flow", value: money(summary.net, true), icon: summary.net >= 0 ? "trending-up" : "trending-down", color: summary.net >= 0 ? palette.green : palette.red, detail: "Income less expenses", emphasize: true },
    { label: "Month low", value: money(summary.lowestBalance), icon: "shield", color: atRisk ? palette.red : palette.blue, detail: shortDate(summary.lowestBalanceDate), emphasize: atRisk },
  ] as const;
  return (
    <DesktopCard style={styles.metrics}>
      {metrics.map(({ label, value, icon, color, detail, emphasize }, index) => (
        <View key={label} style={[styles.metricItem, index > 0 && styles.metricDivider]}>
          <View style={styles.metricHeading}>
            <Feather name={icon} size={15} color={color} />
            <Text style={styles.metricLabel}>{label}</Text>
          </View>
          <Text sensitive style={[styles.metricValue, emphasize && { color }]}>{value}</Text>
          <Text style={styles.metricDetail}>{detail}</Text>
        </View>
      ))}
    </DesktopCard>
  );
}

function CalendarEventPill({
  compact,
  event,
  transferTransactionIds,
  overdueBillOccurrenceKeys,
  resolveEventLabel,
}: {
  compact: boolean;
  event: FinancialEvent;
  resolveEventLabel: (event: FinancialEvent) => string;
  transferTransactionIds: ReadonlySet<string>;
  overdueBillOccurrenceKeys: ReadonlySet<string>;
}) {
  const calendarColors = useCalendarAppearance();
  const kind = calendarEventKind(
    event,
    transferTransactionIds,
    overdueBillOccurrenceKeys,
  );
  const tone = eventTone(kind, calendarColors);
  return (
    <View
      accessibilityLabel={`${resolveEventLabel(event)}, ${kind}, ${money(event.amount, true)}`}
      style={[styles.eventPill, !compact && styles.eventPillWide, { backgroundColor: tone.background, borderLeftColor: tone.dot }]}
    >
      <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.eventName, !compact && styles.eventNameWide, { color: tone.color }]}>{resolveEventLabel(event)}</Text>
      <CalendarAmountLabel inline={!compact} label={money(event.amount, true)} textStyle={[styles.eventAmount, { color: tone.color }]} />
    </View>
  );
}

function CalendarLegend() {
  const calendarColors = useCalendarAppearance();
  return (
    <View accessibilityLabel="Calendar legend" style={styles.legend}>
      {(["income", "bill", "debt", "plan", "spending", "risk"] as const).map((kind) => {
        const tone = eventTone(kind, calendarColors);
        return (
          <View key={kind} accessibilityLabel={`${kind === "bill" ? "Bills" : kind.charAt(0).toUpperCase() + kind.slice(1)} calendar color`} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: tone.dot }]} />
            <Text style={styles.legendText}>{kind === "bill" ? "Bills" : kind.charAt(0).toUpperCase() + kind.slice(1)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function DesktopMonthGrid({
  month,
  year,
  selectedDate,
  dailyBalances,
  transferTransactionIds,
  overdueBillOccurrenceKeys,
  resolveEventLabel,
  safetyFloor,
  lowestBalanceDate,
  lowestBalance,
  onSelectDate,
}: Pick<
  DesktopCalendarPageProps,
  "month" | "year" | "selectedDate" | "dailyBalances" | "transferTransactionIds" | "overdueBillOccurrenceKeys" | "resolveEventLabel" | "safetyFloor" | "onSelectDate"
> & {
  lowestBalanceDate: string;
  lowestBalance: number;
}) {
  const { height } = useWindowDimensions();
  const [gridWidth, setGridWidth] = React.useState(0);
  const compact = gridWidth < 1022;
  const narrow = gridWidth < 750;
  const cells = useMemo(() => openCalendarMonthCells(desktopCalendarCells(year, month)), [month, year]);
  // Let four-, five- and six-week months use the available screen. Busy days can still grow.
  const rowHeight = Math.max(62, Math.min(136, Math.floor((height - 456) / (cells.length / 7))));
  const c = useColors();
  const balancesByDay = useMemo(
    () => new Map(dailyBalances.map((day) => [day.day, day] as const)),
    [dailyBalances],
  );
  const today = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }, []);

  return (
    <View style={styles.calendarCard} onLayout={event => setGridWidth(event.nativeEvent.layout.width)}>
      <View style={styles.weekdayRow}>
        {WEEKDAYS.map((day) => <Text key={day} style={styles.weekday}>{day}</Text>)}
      </View>
      <View style={styles.calendarGrid}>
        {cells.map((cell, index) => {
          const balance = cell.inCurrentMonth ? balancesByDay.get(cell.day) : undefined;
          const visibleBalance = calendarBalanceIsVisible(balance) ? balance : undefined;
          const events = calendarVisibleForecastEvents(balance?.events);
          const visibleEvents = events.slice(0, compact ? 2 : 3);
          const hiddenCount = Math.max(0, events.length - visibleEvents.length);
          const selected = selectedDate === cell.date;
          const isToday = today === cell.date;
          const active = selected || (!selectedDate && isToday);
          const isLowest = Boolean(
            visibleBalance?.balanceSource === "projected"
            && cell.date === lowestBalanceDate
          );
          const tightestForecastIsRisk = lowestBalance < safetyFloor;
          return (
            <Pressable
              key={cell.date}
              accessibilityRole="button"
              accessibilityLabel={`${displayDate(cell.date, true)}. ${events.length} scheduled ${events.length === 1 ? "item" : "items"}${visibleBalance ? `. Balance ${money(visibleBalance.balance)}` : balance ? ". Closing balance unavailable" : ""}`}
              accessibilityState={{ selected }}
              disabled={!cell.inCurrentMonth}
              onPress={() => onSelectDate(cell.date)}
              style={({ pressed, ...state }) => [
                styles.dayCell,
                { minHeight: rowHeight },
                compact && styles.dayCellCompact,
                !cell.inCurrentMonth && styles.dayCellOutside,
                index % 7 !== 6 && styles.dayDivider,
                cell.inCurrentMonth && "hovered" in state && !!state.hovered && styles.dayCellHovered,
                active && styles.dayCellSelected,
                pressed && cell.inCurrentMonth && styles.dayCellPressed,
              ]}
            >
              <View style={[styles.dayTopRow, narrow && styles.dayTopStack]}>
                <View style={[styles.dayNumberWrap, (selected || isToday) && styles.dayNumberActive, (selected || isToday) && { backgroundColor: c.primary }]}>
                  <Text style={[styles.dayNumber, !cell.inCurrentMonth && styles.dayNumberMuted, (selected || isToday) && styles.dayNumberActiveText, (selected || isToday) && { color: calendarHighlightText(c.primary) }]}>{cell.day}</Text>
                </View>
                {visibleBalance ? (
                  <CalendarAmountLabel label={formatCalendarBalance(visibleBalance.balance)} accessibilityLabel={`Balance ${money(visibleBalance.balance)}`} textStyle={[styles.dayBalanceSource, { color: visibleBalance.balance >= safetyFloor ? c.success : visibleBalance.balance < 0 ? c.destructive : c.warning }]} style={!narrow && styles.dayBalanceInline} />
                ) : null}
              </View>
              {isToday ? <Text style={styles.todayLabel}>Today</Text> : null}
              {visibleEvents.map((event) => (
                <CalendarEventPill
                  key={event.id}
                  compact={gridWidth < 854 || (compact && money(event.amount, true).length > 8)}
                  event={event}
                  resolveEventLabel={resolveEventLabel}
                  transferTransactionIds={transferTransactionIds}
                  overdueBillOccurrenceKeys={overdueBillOccurrenceKeys}
                />
              ))}
              {hiddenCount > 0 ? (
                <Text style={styles.moreText}>+{hiddenCount} more</Text>
              ) : null}
              {isLowest ? (
                <View style={[styles.lowestCellBadge, tightestForecastIsRisk && styles.riskCellBadge]}>
                  <Text style={[styles.lowestCellLabel, tightestForecastIsRisk && styles.riskCellLabel]}>
                    {tightestForecastIsRisk ? "Below floor · Low" : "Month low"}
                  </Text>
                  <CalendarAmountLabel label={money(lowestBalance)} accessibilityLabel={`Tightest forecast ${money(lowestBalance)}`} textStyle={[styles.lowestCellValue, tightestForecastIsRisk && styles.riskCellValue]} />
                </View>
              ) : null}
              {active ? <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.dayCellOutline, { borderColor: c.primary }]} /> : null}
            </Pressable>
          );
        })}
      </View>
      <CalendarLegend />
    </View>
  );
}

function SummaryRows({ summary }: { summary: ReturnType<typeof summarizeCalendarEvents> }) {
  return (
    <View style={styles.summaryRows}>
      <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Income</Text><Text style={[styles.summaryValue, { color: palette.green }]}>{money(summary.income)}</Text></View>
      <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Expenses</Text><Text style={[styles.summaryValue, { color: palette.purple }]}>−{money(summary.expenses)}</Text></View>
      <View style={[styles.summaryRow, styles.summaryNet]}><Text style={styles.summaryNetLabel}>Net</Text><Text style={[styles.summaryNetValue, { color: summary.net >= 0 ? palette.green : palette.red }]}>{money(summary.net, true)}</Text></View>
    </View>
  );
}

function BalanceTrend({
  balances,
  label,
  tone = "plan",
}: {
  balances: number[];
  label: string;
  tone?: "plan" | "risk";
}) {
  const min = Math.min(...balances);
  const max = Math.max(...balances);
  const span = Math.max(1, max - min);
  return (
    <View accessibilityLabel={label} style={styles.trend}>
      {balances.map((balance, index) => (
        <View key={`${index}-${balance}`} style={styles.trendColumn}>
          <View style={[styles.trendBar, { backgroundColor: tone === "risk" ? palette.red : palette.blue, height: 8 + ((balance - min) / span) * 24 }]} />
        </View>
      ))}
    </View>
  );
}

function SelectedDayPanel({
  calendarBuckets,
  selectedDate,
  selectedDay,
  displayEvents,
  weekDates,
  weekDays,
  transferTransactionIds,
  overdueBillOccurrenceKeys,
  resolveEventLabel,
  safetyFloor,
  onClose,
  onAddTransaction,
  onOpenEvent,
}: {
  selectedDate: string;
  calendarBuckets: DesktopCalendarPageProps["calendarBuckets"];
  selectedDay?: DailyBalance;
  displayEvents: FinancialEvent[];
  weekDates: string[];
  weekDays: DailyBalance[];
  transferTransactionIds: ReadonlySet<string>;
  overdueBillOccurrenceKeys: ReadonlySet<string>;
  resolveEventLabel: (event: FinancialEvent) => string;
  safetyFloor: number;
  onClose: () => void;
  onAddTransaction: () => void;
  onOpenEvent: (event: FinancialEvent) => void;
}) {
  const { height } = useWindowDimensions();
  const calendarColors = useCalendarAppearance();
  const events = calendarVisibleForecastEvents(selectedDay?.events);
  const c = useColors();
  const daySummary = summarizeCalendarEvents(events, transferTransactionIds);
  const weekSummary = summarizeCalendarEvents(
    uniqueCalendarEvents(weekDays),
    transferTransactionIds,
  );
  const weekLabel = `Week of ${shortDate(weekDates[0] ?? selectedDate)} – ${shortDate(weekDates[6] ?? selectedDate)}`;
  const visibleSelectedDay = calendarBalanceIsVisible(selectedDay) ? selectedDay : undefined;
  const carriedForwardReserves = deriveCarriedForwardReserves(selectedDay?.projectionEvents, displayEvents);
  const trendValues = weekDays.filter(calendarBalanceIsVisible).map((day) => day.balance);
  const isRiskDay = Boolean(visibleSelectedDay && visibleSelectedDay.balance < safetyFloor);
  return (
    <DesktopCard style={styles.detailPanel}>
      <View style={styles.detailHeader}>
        <Text style={styles.detailTitle}>{displayDate(selectedDate, true)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close selected day details" onPress={onClose} style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
          <Text style={styles.closeText}>Close</Text>
          <Feather name="x" size={17} color={palette.textSecondary} />
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: Math.max(210, height - 164) }} contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator>
        {visibleSelectedDay ? (
          <View style={[styles.balanceCard, isRiskDay && styles.riskBalanceCard]}>
            <View style={[styles.balanceIcon, isRiskDay && styles.riskBalanceIcon]}><Feather name="shield" size={18} color={isRiskDay ? palette.red : palette.blue} /></View>
            <View style={styles.balanceCopy}><Text style={styles.balanceDetail}>Projected close</Text><Text style={[styles.balanceValue, isRiskDay && styles.riskBalanceValue]}>{money(visibleSelectedDay.balance)}</Text>{isRiskDay ? <Text style={styles.balanceDetail}>Below {money(safetyFloor)} safety floor</Text> : null}</View>
            {trendValues.length ? <BalanceTrend balances={trendValues} label={`Balance trend for ${weekLabel}`} tone={isRiskDay ? "risk" : "plan"} /> : null}
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Daily summary</Text>
        <SummaryRows summary={daySummary} />

        <Text style={styles.sectionTitle}>Scheduled items ({events.length})</Text>
        <View style={styles.scheduledList}>
          {events.length ? events.map((event) => {
            const kind = calendarEventKind(
              event,
              transferTransactionIds,
              overdueBillOccurrenceKeys,
            );
            const tone = eventTone(kind, calendarColors);
            const bucket = event.sourceType === "goal" ? calendarBuckets.get(event.sourceId) : undefined;
            const canOpen = event.sourceType !== "reconciliation" && !isFinalizedDebtPaymentCash(event);
            return (
              <Pressable
                key={event.id}
                accessibilityRole={canOpen ? "button" : undefined}
                accessibilityLabel={bucket ? undefined : `${canOpen ? "Open" : "View"} ${resolveEventLabel(event)}`}
                disabled={!canOpen}
                onPress={() => onOpenEvent(event)}
                style={({ pressed }) => [styles.scheduledRow, pressed && styles.pressed]}
              >
                <View style={[styles.scheduledIcon, { backgroundColor: tone.background }]}><View style={[styles.scheduledDot, { backgroundColor: tone.dot }]} /></View>
                <View style={styles.scheduledCopy}>
                  <Text style={styles.scheduledName}>{resolveEventLabel(event)}</Text>
                  <Text style={styles.scheduledCategory}>
                    {bucket ? "Reserved in forecast" : event.status === "pending" ? formatEventStatus(event.status) : kind.charAt(0).toUpperCase() + kind.slice(1)}
                  </Text>
                </View>
                <Text sensitive style={[styles.scheduledAmount, { color: tone.color }]}>{money(event.amount, true)}</Text>
                {canOpen ? <Feather name="chevron-right" size={16} color={palette.muted} /> : null}
                {bucket && <CalendarBucketMetrics summary={bucket} />}
              </Pressable>
            );
          }) : (
            <View style={styles.emptyState}><Feather name="calendar" size={20} color={palette.purple} /><Text style={styles.emptyTitle}>Nothing scheduled</Text><Text style={styles.emptyText}>This date has no forecast events yet.</Text></View>
          )}
        </View>

        {carriedForwardReserves.items.length ? (
          <>
            <Text style={styles.sectionTitle}>Carried forward / reserved</Text>
            <View style={styles.scheduledList}>
              {carriedForwardReserves.items.map(item => (
                <View key={`reserve-${item.id}-${item.reservedDate}`} style={styles.scheduledRow}>
                  <View style={[styles.scheduledIcon, { backgroundColor: palette.amberSoft }]}><View style={[styles.scheduledDot, { backgroundColor: palette.amber }]} /></View>
                  <View style={styles.scheduledCopy}>
                    <Text style={styles.scheduledName}>{item.name}</Text>
                    <Text style={styles.scheduledCategory}>{item.sourceType === "bill" ? "Bill" : "Debt payment"} · originally due {displayDate(item.originalDate)}</Text>
                  </View>
                  <Text style={[styles.scheduledAmount, { color: palette.amber }]}>−{money(item.amount)}</Text>
                </View>
              ))}
              <View style={styles.scheduledRow}>
                <View style={styles.scheduledCopy}><Text style={styles.scheduledName}>Reserved total</Text></View>
                <Text style={[styles.scheduledAmount, { color: palette.amber }]}>{money(carriedForwardReserves.total)}</Text>
              </View>
            </View>
          </>
        ) : null}

        <Pressable accessibilityRole="button" accessibilityLabel={`Add transaction on ${displayDate(selectedDate)}`} onPress={onAddTransaction} style={({ pressed }) => [styles.primaryAction, { backgroundColor: c.primary }, pressed && styles.pressed]}>
          <Feather name="plus" size={15} color={calendarHighlightText(c.primary)} /><Text style={[styles.primaryActionText, { color: calendarHighlightText(c.primary) }]}>Add transaction</Text>
        </Pressable>

        <View style={styles.weekCard}>
          <Text style={styles.sectionTitle}>{weekLabel}</Text>
          <SummaryRows summary={weekSummary} />
        </View>
      </ScrollView>
    </DesktopCard>
  );
}

export function DesktopCalendarPage(props: DesktopCalendarPageProps) {
  const c = useColors();
  const { appearance } = useThemeMode();
  const [rowWidth, setRowWidth] = React.useState(0);
  const [inspectedDate, setInspectedDate] = React.useState<string | null>(null);
  const narrowLayout = rowWidth > 0 && rowWidth < 975;
  React.useEffect(() => {
    if (!narrowLayout || inspectedDate !== props.selectedDate) setInspectedDate(null);
  }, [narrowLayout, inspectedDate, props.selectedDate]);
  const summary = useMemo(
    () => summarizeCalendarMonth(props.projectedDailyBalances, props.year, props.month, props.transferTransactionIds),
    [props.month, props.projectedDailyBalances, props.transferTransactionIds, props.year],
  );
  const selectedDay = useMemo(() => {
    if (!props.selectedDate) return undefined;
    const day = Number(props.selectedDate.slice(8, 10));
    return props.dailyBalances.find((item) => item.day === day);
  }, [props.dailyBalances, props.selectedDate]);
  const displayEvents = useMemo(
    () => {
      const previousMonth = props.month === 0 ? 11 : props.month - 1;
      const previousYear = props.month === 0 ? props.year - 1 : props.year;
      return [
        ...props.getCalendarDailyBalances(previousMonth, previousYear).flatMap(day => day.events ?? []),
        ...props.dailyBalances.flatMap(day => day.events ?? []),
      ];
    },
    [props.dailyBalances, props.getCalendarDailyBalances, props.month, props.year],
  );
  const weekDates = useMemo(
    () => props.selectedDate ? desktopCalendarWeekDates(props.selectedDate) : [],
    [props.selectedDate],
  );
  const weekDays = useMemo(() => {
    const monthCache = new Map<string, DailyBalance[]>();
    return weekDates.flatMap((date) => {
      const [year, month, day] = date.split("-").map(Number);
      const key = `${year}-${month}`;
      let days = monthCache.get(key);
      if (!days) {
        days = props.getCalendarDailyBalances(month - 1, year);
        monthCache.set(key, days);
      }
      const match = days.find((item) => item.day === day);
      return match ? [match] : [];
    });
  }, [props.getCalendarDailyBalances, weekDates]);

  // Month navigation selects a default day. Open the narrow drawer only on explicit inspection.
  const closeInspector = () => {
    setInspectedDate(null);
    props.onCloseSelectedDay();
  };
  const inspector = props.selectedDate ? (
    <SelectedDayPanel
      key={props.selectedDate}
      selectedDate={props.selectedDate}
      selectedDay={selectedDay}
      calendarBuckets={props.calendarBuckets}
      displayEvents={displayEvents}
      weekDates={weekDates}
      weekDays={weekDays}
      transferTransactionIds={props.transferTransactionIds}
      overdueBillOccurrenceKeys={props.overdueBillOccurrenceKeys}
      resolveEventLabel={props.resolveEventLabel}
      safetyFloor={props.safetyFloor}
      onClose={closeInspector}
      onAddTransaction={() => { setInspectedDate(null); props.onAddTransaction(props.selectedDate); }}
      onOpenEvent={event => { setInspectedDate(null); props.onOpenEvent(event); }}
    />
  ) : null;

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.pageScroll} contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator>
        <DesktopPage style={{ ...styles.pageReset, ...calendarAccentVariables(c) } as never}>
          <CalendarHeader
            month={props.month}
            year={props.year}
            headerAccessory={props.headerAccessory}
            onInspect={narrowLayout && props.selectedDate ? () => setInspectedDate(props.selectedDate) : undefined}
            onToday={props.onToday}
            onPreviousMonth={props.onPreviousMonth}
            onNextMonth={props.onNextMonth}
            onOpenMonthSelector={props.onOpenMonthSelector}
            onOpenSafetyFloorDays={props.onOpenSafetyFloorDays}
            simulatorLocked={props.simulatorLocked}
            onOpenPlanSimulator={props.onOpenPlanSimulator}
            onAdd={() => props.onAddTransaction(props.selectedDate)}
          />
          <MonthSummary summary={summary} safetyFloor={props.safetyFloor} />
          <View style={styles.mainRow} onLayout={event => setRowWidth(event.nativeEvent.layout.width)}>
            <View style={styles.calendarColumn}>
              <DesktopMonthGrid
                month={props.month}
                year={props.year}
                selectedDate={props.selectedDate}
                dailyBalances={props.dailyBalances}
                transferTransactionIds={props.transferTransactionIds}
                overdueBillOccurrenceKeys={props.overdueBillOccurrenceKeys}
                resolveEventLabel={props.resolveEventLabel}
                safetyFloor={props.safetyFloor}
                lowestBalanceDate={summary.lowestBalanceDate}
                lowestBalance={summary.lowestBalance}
                onSelectDate={date => { setInspectedDate(narrowLayout ? date : null); props.onSelectDate(date); }}
              />
            </View>
            {!narrowLayout ? inspector : null}
            {narrowLayout && inspectedDate && inspectedDate === props.selectedDate ? (
              <Modal visible transparent animationType="fade" onRequestClose={closeInspector}>
                <View style={[styles.drawer, desktopThemeVariables(c.isDark, appearance), calendarAccentVariables(c) as never]}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Dismiss day details" onPress={closeInspector} style={StyleSheet.absoluteFillObject} />
                  {inspector}
                </View>
              </Modal>
            ) : null}
          </View>
        </DesktopPage>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  pageScroll: { flex: 1 },
  pageContent: { minHeight: "100%" as never },
  pageReset: { flexGrow: 1, flexShrink: 0, flexBasis: "auto", minHeight: "100%", gap: 14 },
  forecastHeader: { gap: 14 },
  pageHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" },
  pageHeaderCopy: { flex: 1, minWidth: 210 },
  pageTitle: { color: palette.text, fontSize: 27, lineHeight: 33, fontFamily: "Inter_800ExtraBold", letterSpacing: -0.7 },
  pageSubtitle: { color: palette.muted, fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular", marginTop: 2 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  calendarToolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 },
  monthControls: { flexDirection: "row", alignItems: "center", gap: 8 },
  // The shared account picker supplies a 14px bottom margin outside this toolbar.
  accountPicker: { flex: 1, minWidth: 320, maxWidth: 396, marginBottom: -14 },
  secondaryButton: { minHeight: 38, borderRadius: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 12, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center" },
  secondaryButtonText: { color: palette.textSecondary, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  arrowGroup: { flexDirection: "row", gap: 5 },
  iconButton: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  monthSelector: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6 },
  monthSelectorText: { color: palette.text, fontSize: 20, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  addButton: { minHeight: 38, borderRadius: 10, backgroundColor: palette.purple, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  addButtonText: { color: "#ffffff", fontSize: 13, fontFamily: "Inter_700Bold" },
  simulatorButton: { minHeight: 38, borderRadius: 10, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.purpleSoft, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  simulatorButtonText: { color: palette.text, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  pressed: { opacity: 0.72 },
  metrics: { flexDirection: "row", paddingVertical: 12 },
  metricItem: { flex: 1, minWidth: 0, paddingHorizontal: 16, gap: 2 },
  metricDivider: { borderLeftWidth: 1, borderLeftColor: palette.border },
  metricHeading: { flexDirection: "row", alignItems: "center", gap: 6 },
  metricLabel: { color: palette.textSecondary, fontFamily: "Inter_600SemiBold", fontSize: 12, flexShrink: 1 },
  metricValue: { color: palette.text, fontFamily: "Inter_700Bold", fontSize: 21, letterSpacing: -0.55, fontVariant: ["tabular-nums"] },
  metricDetail: { color: palette.muted, fontSize: 11 },
  drawer: { flex: 1, alignItems: "flex-end", padding: 18, backgroundColor: "rgba(2,6,23,0.52)" },
  mainRow: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  calendarColumn: { flex: 1, minWidth: 0 },
  calendarCard: { overflow: "hidden", backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 16 },
  weekdayRow: { minHeight: 35, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: palette.border, backgroundColor: palette.surfaceMuted },
  weekday: { width: "14.2857%", textAlign: "center", color: palette.textSecondary, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  dayCell: { width: "14.2857%", padding: 7, borderBottomWidth: 1, borderBottomColor: palette.border },
  dayDivider: { borderRightWidth: 1, borderRightColor: palette.border },
  dayCellCompact: { padding: 4 },
  dayCellOutside: { backgroundColor: palette.surfaceMuted },
  dayCellHovered: { backgroundColor: palette.surfaceMuted },
  dayCellSelected: { backgroundColor: palette.purpleSoft },
  dayCellOutline: { borderWidth: 2, borderRadius: 8 },
  dayCellPressed: { opacity: 0.72 },
  dayTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  dayTopStack: { flexDirection: "column", gap: 2 },
  dayNumberWrap: { minWidth: 25, height: 24, paddingHorizontal: 3, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  dayNumberActive: { backgroundColor: palette.purple },
  dayNumber: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  dayNumberMuted: { color: palette.faint },
  dayNumberActiveText: { color: "#ffffff" },
  todayLabel: { color: palette.textSecondary, fontSize: 10, fontFamily: "Inter_700Bold", textAlign: "center", marginBottom: 3 },
  eventPill: { borderLeftWidth: 3, borderRadius: 5, paddingHorizontal: 4, paddingVertical: 3, marginBottom: 3, gap: 2 },
  eventPillWide: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  eventName: { textAlign: "center", color: palette.text, fontSize: 11, fontFamily: "Inter_600SemiBold" },
  eventNameWide: { flex: 1, minWidth: 0, textAlign: "left" },
  eventAmount: { fontSize: 11, fontFamily: "Inter_700Bold" },
  moreText: { color: palette.textSecondary, fontSize: 11, fontFamily: "Inter_600SemiBold", marginTop: 1 },
  dayBalanceSource: { fontSize: 12, fontFamily: "Inter_700Bold", textAlign: "center" },
  dayBalanceInline: { width: "65%" },
  lowestCellBadge: { marginTop: "auto", paddingTop: 3 },
  lowestCellLabel: { textAlign: "center", color: palette.blue, fontSize: 10, fontFamily: "Inter_700Bold" },
  lowestCellValue: { color: palette.blue, fontSize: 11, fontFamily: "Inter_700Bold", marginTop: 2 },
  riskCellBadge: { borderRadius: 6, backgroundColor: palette.redSoft, paddingHorizontal: 3, paddingBottom: 3 },
  riskCellLabel: { color: palette.red },
  riskCellValue: { color: palette.red },
  legend: { minHeight: 42, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 14, paddingVertical: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: palette.muted, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  detailPanel: { position: "sticky" as never, top: 12, width: "30%", minWidth: 285, maxWidth: 394, overflow: "hidden" },
  detailHeader: { minHeight: 60, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderBottomColor: palette.borderSoft },
  detailTitle: { flex: 1, color: palette.text, fontSize: 14, lineHeight: 19, fontFamily: "Inter_800ExtraBold" },
  closeButton: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  closeText: { color: palette.textSecondary, fontSize: 11, fontFamily: "Inter_600SemiBold" },
  detailContent: { padding: 16, gap: 15 },
  sectionTitle: { color: palette.text, fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  summaryRows: { gap: 9 },
  summaryRow: { minHeight: 28, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  summaryLabel: { color: palette.textSecondary, fontSize: 12, fontFamily: "Inter_600SemiBold" },
  summaryValue: { fontSize: 12, fontFamily: "Inter_700Bold" },
  summaryNet: { borderTopWidth: 1, borderTopColor: palette.borderSoft, paddingTop: 9, marginTop: 2 },
  summaryNetLabel: { color: palette.text, fontSize: 12, fontFamily: "Inter_700Bold" },
  summaryNetValue: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  scheduledList: { borderTopWidth: 1, borderTopColor: palette.borderSoft },
  scheduledRow: { minHeight: 58, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: palette.borderSoft, paddingVertical: 10 },
  scheduledIcon: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  scheduledDot: { width: 7, height: 7, borderRadius: 4 },
  scheduledCopy: { flexGrow: 1, flexBasis: 92, minWidth: 0 },
  scheduledName: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  scheduledCategory: { color: palette.muted, fontSize: 11, marginTop: 3 },
  scheduledAmount: { maxWidth: "100%", fontSize: 12, fontFamily: "Inter_700Bold" },
  emptyState: { minHeight: 110, alignItems: "center", justifyContent: "center", padding: 12 },
  emptyTitle: { color: palette.text, fontSize: 12, fontFamily: "Inter_700Bold", marginTop: 7 },
  emptyText: { color: palette.muted, fontSize: 11, marginTop: 3, textAlign: "center" },
  primaryAction: { minHeight: 44, borderRadius: 8, backgroundColor: palette.purple, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  primaryActionText: { color: "#ffffff", fontSize: 13, fontFamily: "Inter_700Bold" },
  balanceCard: { minHeight: 92, borderRadius: 9, backgroundColor: palette.blueSoft, padding: 13, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  riskBalanceCard: { backgroundColor: palette.redSoft },
  balanceIcon: { width: 36, height: 36, borderRadius: 9, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  riskBalanceIcon: { borderWidth: 1, borderColor: palette.red },
  balanceCopy: { flex: 1, minWidth: 135, maxWidth: "100%" },
  balanceValue: { color: palette.text, fontSize: 18, fontFamily: "Inter_800ExtraBold", marginTop: 3 },
  riskBalanceValue: { color: palette.red },
  balanceDetail: { color: palette.muted, fontSize: 11, lineHeight: 15, marginTop: 2 },
  trend: { width: 92, height: 42, flexDirection: "row", alignItems: "flex-end", gap: 3 },
  trendColumn: { flex: 1, height: 38, justifyContent: "flex-end" },
  trendBar: { width: "100%", borderRadius: 3, backgroundColor: palette.blue },
  weekCard: { borderWidth: 1, borderColor: palette.borderSoft, borderRadius: 9, padding: 13, gap: 11 },
});
