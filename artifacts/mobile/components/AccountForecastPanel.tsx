import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import {
  AccountForecastPicker,
  accountForecastLabel,
} from "@/components/AccountForecastPicker";
import { AccountNameModal } from "@/components/AccountNameModal";
import { AccountForecastSettings } from "@/components/AccountForecastSettings";
import { CalendarAmountLabel } from "@/components/CalendarAmountLabel";
import { PlannedTransferModal } from "@/components/PlannedTransferModal";
import {
  PlannedTransferManagerModal,
} from "@/components/PlannedTransferManager";
import { PlannedTransferOccurrenceModal } from "@/components/PlannedTransferOccurrenceModal";
import type { PlannedAccountTransfer } from "@/lib/plannedAccountTransfers";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { ForecastMonthBar, ForecastSizeButton, useForecastFrame } from "@/components/ForecastMonthControls";
import { CalendarView } from "@/components/CalendarView";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useBudget } from "@/context/BudgetContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import type { ForecastAccountRef } from "@/lib/accountForecasts";
import type { FinancialEvent } from "@/lib/forecast";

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
const money = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : value.toLocaleString("en-US", { style: "currency", currency: "USD" });

function AccountAmount({
  label,
  value,
  color,
}: {
  label: string;
  value: number | null | undefined;
  color?: string;
}) {
  const c = useColors();
  return (
    <View style={styles.metric}>
      <Text style={[styles.metricLabel, { color: c.mutedForeground }]}>
        {label}
      </Text>
      <CalendarAmountLabel
        label={money(value)}
        accessibilityLabel={`${label} ${money(value)}`}
        textStyle={[styles.metricAmount, { color: color ?? c.foreground }]}
      />
    </View>
  );
}

export function AccountForecastPanel({
  accountRef,
  month,
  year,
  onPreviousMonth,
  onNextMonth,
  onToday,
  onOpenEvent,
}: {
  accountRef: ForecastAccountRef;
  month: number;
  year: number;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
  onOpenEvent?: (event: FinancialEvent) => void;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const isDesktop = useDesktopExperience();
  const { hidden } = useMoneyPrivacy();
  const { height } = useWindowDimensions();
  const compact = !isDesktop && height < 730;
  const toolbarGap = isDesktop ? 12 : compact ? 4 : 8;
  const frame = useForecastFrame(toolbarGap);
  const {
    getAccountForecast,
    selectedForecastAccountRef,
    setSelectedForecastAccountRef,
    activeHousehold,
    accountForecastReady,
    accountForecastError,
    canEditHousehold,
    plannedTransfersReady,
    plannedTransfersError,
    getPlannedTransferIssues,
  } = useBudget();
  const forecast = useMemo(
    () => getAccountForecast(accountRef, month, year),
    [getAccountForecast, accountRef, month, year],
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [managing, setManaging] = useState<"accounts" | "assignments" | null>(
    null,
  );
  const [renaming, setRenaming] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [transferEditor, setTransferEditor] = useState<PlannedAccountTransfer | null>(null);
  const [transferManager, setTransferManager] = useState(false);
  const [transferDate, setTransferDate] = useState<{
    id: string;
    date: string;
  } | null>(null);
  const transferIssues = getPlannedTransferIssues(month, year, accountRef);
  const account = forecast.account;
  const day = selectedDate
    ? forecast.days.find(
        (item) =>
          item.balanceDate === selectedDate ||
          `${year}-${String(month + 1).padStart(2, "0")}-${String(item.day).padStart(2, "0")}` ===
            selectedDate,
      )
    : undefined;
  useEffect(() => {
    frame.scroll.current?.scrollTo({ y: 0, animated: false });
    setSelectedDate(null);
    setManaging(null);
    setRenaming(false);
    setDetailsOpen(false);
    setTransferEditor(null);
    setTransferManager(false);
    setTransferDate(null);
  }, [
    accountRef,
    month,
    year,
    activeHousehold?.householdId,
    activeHousehold?.budgetId,
  ]);
  useBackDismiss(Boolean(selectedDate), () => setSelectedDate(null));
  useBackDismiss(Boolean(managing), () => setManaging(null));
  const unavailable = accountForecastError || forecast.unavailableReason;
  const selectedEvents =
    day?.events?.filter((event) => event.kind !== "bank_adjustment") ?? [];
  const periodEvents = forecast.days
    .flatMap((item) => item.projectionEvents ?? item.events ?? [])
    .filter((event) => event.kind !== "bank_adjustment");
  const scheduledEvents = periodEvents.filter(
    (event) =>
      event.kind !== "estimated_interest" && Math.abs(event.amount) > 0.005,
  );
  const upcoming = [...scheduledEvents]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .slice(0, 3);
  const projectedIn = periodEvents.reduce(
    (sum, event) => sum + Math.max(0, event.amount),
    0,
  );
  const projectedOut = periodEvents.reduce(
    (sum, event) => sum + Math.max(0, -event.amount),
    0,
  );
  const monthEnd = `${MONTHS[month]} ${new Date(Date.UTC(year, month + 1, 0)).getUTCDate()}, ${year}`;
  const canShowProjection =
    accountForecastReady && !unavailable && forecast.endingBalance !== null;

  return (
    <>
      <ScrollView
        style={styles.screen}
        ref={frame.scroll}
        onLayout={frame.onViewport}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + (isDesktop ? 18 : 8), paddingBottom: insets.bottom + 116 },
          !isDesktop && { gap: toolbarGap, paddingHorizontal: 10 },
        ]}
      >
        <View onLayout={frame.onToolbar} style={{ gap: toolbarGap }}>
          <View style={styles.header}>
            {!compact && <View style={styles.headerCopy}>
              {isDesktop && <Text style={[styles.brand, { color: c.primary }]}>FLOWLEDGER ALGO</Text>}
              <Text style={[styles.title, !isDesktop && { fontSize: 24, marginTop: 0 }, { color: c.foreground }]}>
                Forecast
              </Text>
            </View>}
            {compact && <View style={{ flex: 1 }}><AccountForecastPicker label="Forecast account" compact inline includeHousehold visibleOnly allowUnassigned={false} value={selectedForecastAccountRef} onChange={setSelectedForecastAccountRef} /></View>}
            {!isDesktop && <ForecastSizeButton expanded={frame.expanded} toggle={frame.toggle} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Today’s account forecast"
              onPress={onToday}
              style={[
                styles.today,
                {
                  backgroundColor: c.primary + "16",
                  borderColor: c.primary + "40",
                },
              ]}
            >
              <Feather name="calendar" size={18} color={c.primary} />
              <Text style={[styles.todayText, { color: c.primary }]}>Today</Text>
            </Pressable>
          </View>
          {!compact && <AccountForecastPicker
            label="Forecast account"
            compact
            includeHousehold
            visibleOnly
            allowUnassigned={false}
            value={selectedForecastAccountRef}
            onChange={setSelectedForecastAccountRef}
          />}
          {isDesktop ? (
            <View style={styles.monthNavigation}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous account forecast month"
                onPress={onPreviousMonth}
                style={[styles.monthArrow, { borderColor: c.border }]}
              >
                <Feather name="chevron-left" size={24} color={c.mutedForeground} />
              </Pressable>
              <Text style={[styles.monthTitle, { color: c.foreground }]}>
                {MONTHS[month]} {year}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next account forecast month"
                onPress={onNextMonth}
                style={[styles.monthArrow, { borderColor: c.border }]}
              >
                <Feather name="chevron-right" size={24} color={c.mutedForeground} />
              </Pressable>
            </View>
          ) : (
            <ForecastMonthBar
              title={`${MONTHS[month]} ${year}`}
              onPrevious={onPreviousMonth}
              onNext={onNextMonth}
            />
          )}

          {!(compact && hidden) && <View style={styles.compactSummary}>
            <View style={[styles.balanceCopy, compact && { flexDirection: "row", alignItems: "center" }]}>
              <Text style={[styles.projectedLabel, { color: c.mutedForeground }]}>
                Projected month end
              </Text>
              <CalendarAmountLabel
                style={compact ? { flex: 1 } : undefined}
                label={money(canShowProjection ? forecast.endingBalance : null)}
                accessibilityLabel={`Projected balance on ${monthEnd}: ${money(canShowProjection ? forecast.endingBalance : null)}`}
                textStyle={[
                  styles.compactAmount,
                  compact && { fontSize: 17 },
                  {
                    color:
                      forecast.endingBalance !== null &&
                      forecast.endingBalance < 0
                        ? c.destructive
                        : c.foreground,
                  },
                ]}
              />
            </View>
          </View>}
          {!accountForecastReady || !plannedTransfersReady ? (
            <Text style={[styles.note, { color: c.mutedForeground }]}>
              Loading account forecast…
            </Text>
          ) : null}
          {unavailable || plannedTransfersError ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.compactNotice,
                {
                  borderColor: c.warning + "55",
                  backgroundColor: c.warning + "0d",
                },
              ]}
            >
              <Feather name="info" size={17} color={c.warning} />
              <Text style={[styles.noticeText, { color: c.foreground }]}>
                {unavailable || plannedTransfersError}
              </Text>
            </View>
          ) : null}
          {forecast.unassigned.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${forecast.unassigned.length} plans need an account. Assign accounts`}
              onPress={() => setManaging("assignments")}
              style={[
                styles.compactNotice,
                {
                  borderColor: c.warning + "35",
                  backgroundColor: c.warning + "0d",
                },
              ]}
            >
              <Feather name="help-circle" size={17} color={c.warning} />
              <Text style={[styles.noticeText, { color: c.foreground }]}>
                {forecast.unassigned.length}{" "}
                {forecast.unassigned.length === 1 ? "plan needs" : "plans need"}{" "}
                an account
              </Text>
              <Text style={[styles.textButtonText, { color: c.primary }]}>
                Assign
              </Text>
              <Feather name="chevron-right" size={16} color={c.primary} />
            </Pressable>
          ) : null}
        </View>
        <View>
          <CalendarView
            eventsOnly
            availableHeight={frame.height}
            expanded={frame.expanded}
            month={month}
            year={year}
            transactions={[]}
            dailyBalances={forecast.days}
            selectedDate={selectedDate}
            onDayPress={setSelectedDate}
            safetyFloor={account?.safetyFloor ?? 0}
          />
        </View>
        {transferIssues.length ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Review transfer plans needing attention"
            onPress={() => setTransferManager(true)}
            style={[
              styles.compactNotice,
              {
                borderColor: c.warning + "55",
                backgroundColor: c.warning + "0d",
              },
            ]}
          >
            <Feather name="alert-circle" size={17} color={c.warning} />
            <Text style={[styles.noticeText, { color: c.foreground }]}>
              {transferIssues[0].message}
            </Text>
            <Feather name="chevron-right" size={16} color={c.primary} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account forecast details"
          accessibilityState={{ expanded: detailsOpen }}
          aria-expanded={detailsOpen}
          onPress={() => setDetailsOpen((value) => !value)}
          style={[styles.detailsToggle, { borderColor: c.border }]}
        >
          <View style={styles.headerCopy}>
            <Text style={[styles.noticeTitle, { color: c.foreground }]}>
              Account details & plans
            </Text>
            <Text style={[styles.note, { color: c.mutedForeground }]}>
              Recorded balance and upcoming activity
            </Text>
          </View>
          <Feather
            name={detailsOpen ? "chevron-up" : "chevron-down"}
            size={20}
            color={c.primary}
          />
        </Pressable>
        {detailsOpen ? (
          <View style={styles.details}>
            {account ? (
              <View
                style={[
                  styles.summary,
                  { backgroundColor: c.card, borderColor: c.border },
                ]}
              >
                <View style={styles.accountHeading}>
                  <View style={styles.accountHeaderCopy}>
                    <Text
                      numberOfLines={2}
                      accessibilityLabel={accountForecastLabel(account)}
                      style={[styles.accountName, { color: c.foreground }]}
                    >
                      {accountForecastLabel(account)}
                    </Text>
                    <Text style={[styles.note, { color: c.mutedForeground }]}>
                      {account.source === "bank" ? "Connected" : "Manual"} ·{" "}
                      {account.type === "savings"
                        ? "Savings"
                        : account.type === "cash"
                          ? "Cash"
                          : "Checking"}
                    </Text>
                  </View>
                  <View style={styles.accountActions}>
                    {canEditHousehold ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Rename ${account.name}`}
                        disabled={
                          !accountForecastReady ||
                          !account.active ||
                          Boolean(account.unavailableReason)
                        }
                        onPress={() => setRenaming(true)}
                        style={styles.rename}
                      >
                        <Feather name="edit-2" size={14} color={c.primary} />
                        <Text
                          style={[styles.textButtonText, { color: c.primary }]}
                        >
                          Rename
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Planning settings for ${account.name}`}
                      onPress={() => setManaging("accounts")}
                      style={styles.iconButton}
                    >
                      <Feather name="sliders" size={20} color={c.primary} />
                    </Pressable>
                  </View>
                </View>
                <Text style={[styles.small, { color: c.mutedForeground }]}>
                  {account.source === "bank"
                    ? "Bank balance"
                    : "Recorded balance"}
                  {account.asOfDate
                    ? ` as of ${account.asOfDate}`
                    : " · date unavailable"}
                </Text>
                <AccountAmount
                  label="Current balance"
                  value={account.currentBalance}
                />
                <AccountAmount
                  label="Available balance"
                  value={account.availableBalance}
                />
                {canShowProjection ? (
                  <>
                    <View style={styles.periodMovement}>
                      <Text
                        sensitive
                        style={[styles.note, { color: c.success }]}
                      >
                        +{money(projectedIn)} projected in
                      </Text>
                      <Text
                        sensitive
                        style={[styles.note, { color: c.mutedForeground }]}
                      >
                        −{money(projectedOut)} projected out
                      </Text>
                    </View>
                    <Text
                      sensitive
                      style={[
                        styles.note,
                        {
                          color:
                            forecast.lowestBalance !== null &&
                            forecast.lowestBalance < 0
                              ? c.warning
                              : c.mutedForeground,
                        },
                      ]}
                    >
                      Least breathing room in {MONTHS[month]}:{" "}
                      {money(forecast.lowestBalance)}
                    </Text>
                  </>
                ) : null}
                {account.type === "savings" ? (
                  <View
                    style={[
                      styles.interest,
                      { backgroundColor: c.success + "0d" },
                    ]}
                  >
                    <Feather name="trending-up" size={17} color={c.success} />
                    <View style={styles.interestCopy}>
                      <Text
                        style={[styles.interestTitle, { color: c.foreground }]}
                      >
                        {account.savingsApy === null
                          ? "Add an APY to estimate interest"
                          : `${account.savingsApy}% APY · ${money(forecast.estimatedInterest)} estimated interest in ${MONTHS[month]}`}
                      </Text>
                      <Text
                        style={[styles.small, { color: c.mutedForeground }]}
                      >
                        Estimated interest; your bank’s credits may differ.
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
            {canShowProjection && !scheduledEvents.length ? (
              <Text style={[styles.note, { color: c.mutedForeground }]}>
                {forecast.estimatedInterest > 0
                  ? "Estimated interest is this month’s only projected change."
                  : "No payments or deposits are assigned to this account this month."}
                {forecast.unassigned.length
                  ? " Use Assign above to include upcoming plans."
                  : ""}
              </Text>
            ) : null}
            {canShowProjection && upcoming.length ? (
              <View style={styles.upcoming}>
                <Text style={[styles.noticeTitle, { color: c.foreground }]}>
                  Coming up in {MONTHS[month]}
                </Text>
                {upcoming.map((event) => (
                  <Pressable
                    key={event.id}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${event.name || "activity"} on ${event.date}`}
                    onPress={() => setSelectedDate(event.date)}
                    style={[
                      styles.upcomingRow,
                      { borderColor: c.border, backgroundColor: c.card },
                    ]}
                  >
                    <View style={styles.accountCopy}>
                      <Text
                        numberOfLines={2}
                        accessibilityLabel={event.name || "Planned activity"}
                        style={[styles.eventName, { color: c.foreground }]}
                      >
                        {event.name || "Planned activity"}
                      </Text>
                      <Text
                        style={[styles.small, { color: c.mutedForeground }]}
                      >
                        {event.date}
                        {event.transfer ? " · Transfer" : ""}
                      </Text>
                    </View>
                    <Text
                      sensitive
                      style={[
                        styles.eventAmount,
                        { color: event.amount >= 0 ? c.success : c.foreground },
                      ]}
                    >
                      {money(event.amount)}
                    </Text>
                    <Feather
                      name="chevron-right"
                      size={16}
                      color={c.mutedForeground}
                    />
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Text style={[styles.footnote, { color: c.mutedForeground }]}>
              Projected from this account’s recorded balance. Interest and
              transfer plans are forecasts, not posted transactions.
            </Text>
          </View>
        ) : null}
      </ScrollView>
      <PlannedTransferModal
        visible={Boolean(transferEditor)}
        transfer={transferEditor}
        initialToAccountRef={accountRef}
        onClose={() => setTransferEditor(null)}
      />
      <PlannedTransferManagerModal
        visible={transferManager}
        onClose={() => setTransferManager(false)}
        accountRef={accountRef}
        month={month}
        year={year}
      />
      <PlannedTransferOccurrenceModal
        transferId={transferDate?.id ?? null}
        date={transferDate?.date ?? null}
        onClose={() => setTransferDate(null)}
        onEditSeries={(plan) => setTransferEditor(plan)}
      />
      <AccountNameModal
        account={renaming ? account : null}
        onClose={() => setRenaming(false)}
      />
      <Modal
        visible={Boolean(selectedDate)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedDate(null)}
      >
        <View style={styles.overlay}>
          <Pressable
            accessibilityLabel="Close account day"
            style={StyleSheet.absoluteFillObject}
            onPress={() => setSelectedDate(null)}
          />
          <View
            style={[
              styles.daySheet,
              { backgroundColor: c.background, borderColor: c.border },
            ]}
          >
            <View style={styles.sheetHeading}>
              <View style={styles.headerCopy}>
                <Text style={[styles.sheetEyebrow, { color: c.primary }]}>
                  {account?.name ?? "Account"}
                </Text>
                <Text style={[styles.dayTitle, { color: c.foreground }]}>
                  {selectedDate}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close account day"
                onPress={() => setSelectedDate(null)}
                style={styles.iconButton}
              >
                <Feather name="x" size={23} color={c.mutedForeground} />
              </Pressable>
            </View>
            <AccountAmount
              label="Projected closing balance"
              value={day?.balanceSource === "unavailable" ? null : day?.balance}
            />
            <ScrollView
              style={styles.dayEvents}
              contentContainerStyle={styles.dayEventsContent}
            >
              {selectedEvents.map((event) => {
                const estimated =
                  String(event.kind) === "estimated_interest" ||
                  event.estimated;
                const canOpen = Boolean(
                  (onOpenEvent || event.sourceType === "planned_transfer") &&
                  !estimated &&
                  [
                    "bill",
                    "income",
                    "transaction",
                    "goal",
                    "decision",
                    "extra_payment",
                    "planned_transfer",
                  ].includes(event.sourceType),
                );
                return (
                  <View
                    key={event.id}
                    style={[
                      styles.event,
                      { backgroundColor: c.card, borderColor: c.border },
                    ]}
                  >
                    <View style={styles.eventCopy}>
                      <Text style={[styles.eventName, { color: c.foreground }]}>
                        {event.name || "Planned activity"}
                      </Text>
                      <Text style={[styles.note, { color: c.mutedForeground }]}>
                        {estimated
                          ? "Estimated interest"
                          : event.status === "actual" ||
                              event.status === "applied" ||
                              event.status === "finalized"
                            ? "Recorded activity"
                            : "Planned activity"}
                      </Text>
                    </View>
                    <View style={styles.eventRight}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                      >
                        <Text
                          sensitive
                          style={[
                            styles.eventAmount,
                            {
                              color:
                                event.amount >= 0 ? c.success : c.foreground,
                            },
                          ]}
                        >
                          {money(event.amount)}
                        </Text>
                      </ScrollView>
                      {canOpen ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${event.name || "activity"}`}
                          onPress={() => {
                            setSelectedDate(null);
                            if (event.sourceType === "planned_transfer")
                              setTransferDate({
                                id: event.plannedTransferId ?? event.sourceId,
                                date:
                                  event.transferOccurrenceDate ?? event.date,
                              });
                            else onOpenEvent?.(event);
                          }}
                          style={styles.eventOpen}
                        >
                          <Text
                            style={[
                              styles.textButtonText,
                              { color: c.primary },
                            ]}
                          >
                            Open
                          </Text>
                          <Feather
                            name="chevron-right"
                            size={14}
                            color={c.primary}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
              {!selectedEvents.length ? (
                <Text style={[styles.emptyDay, { color: c.mutedForeground }]}>
                  {day?.balanceSource === "unavailable"
                    ? "A recorded starting balance is needed for this date."
                    : "No planned activity for this account on this day."}
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal
        visible={Boolean(managing)}
        transparent
        animationType="fade"
        onRequestClose={() => setManaging(null)}
      >
        <View style={styles.overlay}>
          <Pressable
            accessibilityLabel="Close account planning"
            style={StyleSheet.absoluteFillObject}
            onPress={() => setManaging(null)}
          />
          <View
            style={[
              styles.manageSheet,
              { backgroundColor: c.background, borderColor: c.border },
            ]}
          >
            <View style={styles.sheetHeading}>
              <Text style={[styles.dayTitle, { color: c.foreground }]}>
                {managing === "assignments"
                  ? "Assign plan accounts"
                  : "Account settings"}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close account planning"
                onPress={() => setManaging(null)}
                style={styles.iconButton}
              >
                <Feather name="x" size={23} color={c.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={styles.manageContent}
              keyboardShouldPersistTaps="handled"
            >
              <AccountForecastSettings
                initialAccountRef={accountRef}
                initialSection={managing ?? "accounts"}
                month={month}
                year={year}
                onNavigate={() => setManaging(null)}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  compactSummary: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  balanceCopy: { flexGrow: 1, minWidth: 0, gap: 4, alignItems: "flex-start" },
  compactAmount: { fontSize: 24, fontFamily: "Inter_800ExtraBold" },
  compactNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  detailsToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderTopWidth: 1,
    paddingVertical: 14,
  },
  details: { gap: 16 },
  screen: { flex: 1 },
  content: {
    width: "100%",
    maxWidth: 1140,
    alignSelf: "center",
    paddingHorizontal: 16,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  headerCopy: { flex: 1, minWidth: 0 },
  brand: { fontFamily: "Inter_800ExtraBold", fontSize: 10, letterSpacing: 2 },
  title: {
    fontSize: 32,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -1,
    marginTop: 4,
  },
  today: {
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  todayText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  projectedHero: { gap: 8, alignItems: "flex-start" },
  projectedLabel: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_700Bold" },
  projectedAmount: {
    fontSize: 38,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -1,
  },
  periodMovement: { flexDirection: "row", flexWrap: "wrap", gap: 18 },
  currentSnapshot: { borderTopWidth: 1, paddingTop: 12, gap: 6 },
  currentAmounts: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  snapshotAmount: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  rename: {
    minHeight: 44,
    paddingHorizontal: 5,
    flexDirection: "row",
    gap: 5,
    alignItems: "center",
  },
  flatNotice: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    gap: 10,
  },
  upcoming: { gap: 9 },
  upcomingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  summary: { borderWidth: 1, borderRadius: 24, padding: 16, gap: 16 },
  accountHeading: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  accountHeaderCopy: { width: "100%", minWidth: 0 },
  accountCopy: { flex: 1, minWidth: 0 },
  accountActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 8,
  },
  accountName: { fontSize: 18, fontFamily: "Inter_700Bold", lineHeight: 25 },
  note: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular" },
  metrics: { flexDirection: "row", gap: 16 },
  metric: { flex: 1, minWidth: 0, gap: 6, alignItems: "flex-start" },
  metricLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  metricAmount: { fontSize: 21, fontFamily: "Inter_800ExtraBold" },
  summaryDivider: { borderTopWidth: 1, paddingTop: 16 },
  interest: { flexDirection: "row", gap: 9, borderRadius: 12, padding: 11 },
  interestCopy: { flex: 1, minWidth: 0, gap: 3 },
  interestTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    lineHeight: 18,
  },
  small: { fontSize: 11, lineHeight: 16 },
  notice: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },
  noticeCopy: { flex: 1, minWidth: 0, gap: 5 },
  noticeTitle: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_700Bold" },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 20 },
  textButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 6,
    paddingBottom: 3,
  },
  textButtonText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  monthNavigation: { flexDirection: "row", alignItems: "center", gap: 10 },
  monthArrow: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: {
    flex: 1,
    minWidth: 0,
    textAlign: "center",
    fontSize: 18,
    textTransform: "uppercase",
    fontFamily: "Inter_800ExtraBold",
  },
  footnote: { fontSize: 11, lineHeight: 17 },
  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,.65)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  daySheet: {
    width: "100%",
    maxWidth: 560,
    maxHeight: "85%",
    padding: 18,
    borderRadius: 24,
    borderWidth: 1,
    gap: 18,
  },
  sheetHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  sheetEyebrow: { fontSize: 11, fontFamily: "Inter_700Bold" },
  dayTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  dayEvents: { flexGrow: 0 },
  dayEventsContent: { gap: 10 },
  event: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 13,
    borderWidth: 1,
    borderRadius: 14,
  },
  eventCopy: { flex: 1, minWidth: 0, gap: 5 },
  eventName: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_600SemiBold" },
  eventRight: { minWidth: 0, maxWidth: "45%", gap: 8, alignItems: "flex-end" },
  eventAmount: { fontSize: 15, fontFamily: "Inter_700Bold", flexShrink: 0 },
  eventOpen: { flexDirection: "row", alignItems: "center", paddingVertical: 3 },
  emptyDay: { fontSize: 13, lineHeight: 20, paddingVertical: 16 },
  manageSheet: {
    width: "100%",
    maxWidth: 760,
    maxHeight: "90%",
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    gap: 12,
  },
  manageContent: { paddingBottom: 20 },
});
