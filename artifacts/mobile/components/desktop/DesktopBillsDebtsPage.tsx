import { formatCalendarBalance, formatCompactCalendarAmount } from "@/lib/forecastDisplay";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";

import { TransferPlansShortcut } from "@/components/TransferPlansShortcut";
import { LogoLibraryButton } from "@/components/LogoLibraryButton";
import { MerchantBadge } from "@/components/MerchantBadge";
import { DataFreshnessLabel } from "@/components/DataFreshnessLabel";
import {
  CardHeader,
  DesktopCard,
  DesktopPage,
  DesktopSearch,
  EmptyState,
  FilterButton,
  PageHeader,
  PrimaryButton,
  StatusBadge,
  Toggle,
  desktopPalette as palette,
  desktopTableStyles as table,
} from "@/components/desktop/DesktopUI";
import type { Bill } from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { orderActiveDebtsForStrategy } from "@/lib/debtOrder";
import { requiredDebtPlanTotal } from "@/lib/debtPaymentPlan";
import { debtOccurrenceProgress } from "@/lib/debtPlanDomain";
import { activeDebtPaymentPause } from "@/lib/debtPaymentPause";
import { localDateInTimeZone } from "@/lib/dailyCheckingClose";
import { dateOnlyToLocalDate, localDateString } from "@/lib/dateLabels";
import { billCalendarEntries, buildDesktopBillSchedule, isoDate, type DesktopBillRow as BillRow } from "@/lib/desktopBillSchedule";
import { formatCountStatus } from "@/lib/settingsHub";
import { useLocalDay } from "@/hooks/useLocalDay";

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
const CATEGORY_COLORS = [
  "#9e76ef",
  "#0bb69e",
  "#538aff",
  "#dc6803",
  "#d92d20",
  "#7f56d9",
  "#0e9384",
];

function money(value: number) {
  return value.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function displayDate(year: number, month: number, day: number) {
  return new Date(year, month, day, 12).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function frequencyLabel(bill: Bill) {
  if (!bill.is_recurring) return "One-time";
  if (bill.frequency === "quarterly") return "Every 3 months";
  return bill.frequency.charAt(0).toUpperCase() + bill.frequency.slice(1);
}

function nextOccurrenceFor(
  bill: Bill,
  getOccurrences: (bill: Bill, month: number, year: number) => number[],
  from = new Date(),
) {
  const today = new Date(
    from.getFullYear(),
    from.getMonth(),
    from.getDate(),
    12,
  );
  for (let offset = 0; offset < 72; offset += 1) {
    const absolute = from.getMonth() + offset;
    const month = absolute % 12;
    const year = from.getFullYear() + Math.floor(absolute / 12);
    for (const day of getOccurrences(bill, month, year)) {
      const date = new Date(year, month, day, 12);
      if (date >= today)
        return { day, month, year, date, iso: localDateString(date) };
    }
  }
  return null;
}

export function DesktopBillsDebtsPage({ isDebt, openBill, overdueAlerts }: {
  isDebt: boolean;
  openBill: (bill: Bill | null) => void;
  overdueAlerts: React.ReactNode;
}) {
  const router = useRouter();
  const {
    bills,
    getMonthlyBills,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getOverride,
    transactions,
    getPaidAmount,
    getDebtPlanForMonth,
  } = useBudget();
  const localDay = useLocalDay();
  const now = useMemo(() => new Date(`${localDay}T12:00:00`), [localDay]);
  const [debtSearch, setDebtSearch] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All Categories");
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [showPaid, setShowPaid] = useState(true);
  const [billTab, setBillTab] = useState("Overview");
  const [debtSort, setDebtSort] = useState<"snowball" | "balance" | "interest">(
    "snowball",
  );
  const [selectedCalendar, setCalendarCursor] = useState<{ month: number; year: number } | null>(null);
  const calendarCursor = selectedCalendar ?? { month: now.getMonth(), year: now.getFullYear() };

  const debtBills = useMemo(
    () => bills.filter((bill) => bill.is_debt),
    [bills],
  );
  const { currentRows, tableRows, upcomingRows, dueNextSeven, rowsForMonth } = useMemo(
    () => buildDesktopBillSchedule({
      bills,
      transactions,
      today: localDay,
      getMonthlyBills,
      getBillOccurrencesInMonth,
      getBillOccurrenceAmount,
      getPaidAmount,
      getOverride,
      nextOccurrence: (bill, getDays) => nextOccurrenceFor(bill, getDays, now),
    }),
    [bills, transactions, localDay, getMonthlyBills, getBillOccurrencesInMonth,
      getBillOccurrenceAmount, getPaidAmount, getOverride, now],
  );
  const calendarRows = useMemo(() => {
    if (billTab !== "Calendar" && billTab !== "Overview") return [];
    return calendarCursor.month === now.getMonth() && calendarCursor.year === now.getFullYear()
      ? currentRows
      : rowsForMonth(calendarCursor.month, calendarCursor.year);
  }, [billTab, calendarCursor.month, calendarCursor.year, currentRows, now, rowsForMonth]);

  const totalMonthly = currentRows.reduce((sum, row) => sum + row.scheduledAmount, 0);
  const paidThisMonth = currentRows.reduce(
    (sum, row) => sum + Math.min(row.scheduledAmount, row.paidAmount),
    0,
  );
  const remainingThisMonth = currentRows.reduce((sum, row) => sum + row.remainingAmount, 0);

  const categories = useMemo(
    () => Array.from(new Set(tableRows.map((row) => row.bill.category))).sort(),
    [tableRows],
  );
  const filteredBillRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = tableRows.filter((row) =>
      (!query ||
        row.bill.name.toLowerCase().includes(query) ||
        row.bill.category.toLowerCase().includes(query)) &&
      (categoryFilter === "All Categories" || row.bill.category === categoryFilter) &&
      (statusFilter === "All Status" || row.status === statusFilter) &&
      (showPaid || !row.isPaid),
    );
    return billTab === "By Category"
      ? filtered.sort((a, b) => a.bill.category.localeCompare(b.bill.category))
      : filtered;
  }, [billTab, categoryFilter, search, showPaid, statusFilter, tableRows]);

  const nextCategoryFilter = () => {
    const options = ["All Categories", ...categories];
    setCategoryFilter(
      options[(options.indexOf(categoryFilter) + 1) % options.length],
    );
  };

  const nextStatusFilter = () => {
    const options = ["All Status", "Upcoming", "Paid", "Overdue"];
    setStatusFilter(
      options[(options.indexOf(statusFilter) + 1) % options.length],
    );
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator
      >
        {overdueAlerts}
        {isDebt ? (
          <DebtsDesktop
            bills={debtBills}
            search={debtSearch}
            onSearch={setDebtSearch}
            sort={debtSort}
            onSort={setDebtSort}
            onAdd={() => openBill(null)}
            onOpen={openBill}
            onPlan={() => router.push("/snowball-plan" as never)}
            getOccurrences={getBillOccurrencesInMonth}
            datedPlan={getDebtPlanForMonth(now.getMonth(), now.getFullYear())}
            now={now}
          />
        ) : (
          <DesktopPage style={styles.pageReset}>
            <PageHeader
              title="Bills"
              description={`${MONTHS[now.getMonth()]} ${now.getFullYear()} · Track scheduled bills and upcoming payments.`}
              actions={
                <>
                  <LogoLibraryButton location="bills" />
                  <PrimaryButton
                    label="Add bill or transfer"
                    onPress={() => openBill(null)}
                  />
                </>
              }
            />
            <DataFreshnessLabel compact />
            <View style={styles.tabs} accessibilityRole="tablist">
              {[
                "Overview",
                "All Bills",
                "By Category",
                "Calendar",
                "Upcoming",
              ].map((tabName) => (
                <Pressable
                  key={tabName}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: billTab === tabName }}
                  onPress={() => setBillTab(tabName)}
                  style={[styles.tab, billTab === tabName && styles.tabActive]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      billTab === tabName && styles.tabTextActive,
                    ]}
                  >
                    {tabName}
                  </Text>
                </Pressable>
              ))}
            </View>
            <DesktopCard style={styles.metrics}>
              <BillMetric label="Scheduled this month" value={totalMonthly} icon="calendar"
                detail={formatCountStatus(new Set(currentRows.map((row) => row.bill.id)).size, "bill")} />
              <BillMetric label="Paid this month" value={paidThisMonth} icon="check-circle" color={palette.green}
                detail={formatCountStatus(currentRows.filter((row) => row.isPaid).length, "payment")} />
              <BillMetric label="Remaining this month" value={remainingThisMonth} icon="pie-chart" color={palette.purpleDark}
                detail={formatCountStatus(currentRows.filter((row) => row.remainingAmount > 0).length, "payment")} />
              <BillMetric label="Due in next 7 days" icon="clock" color={palette.amber}
                value={dueNextSeven.reduce((sum, row) => sum + row.remainingAmount, 0)}
                detail={formatCountStatus(dueNextSeven.length, "payment")} />
            </DesktopCard>
            {billTab !== "Overview" ? <TransferPlansShortcut compact /> : null}
            {billTab === "Overview" ||
            billTab === "Upcoming" ||
            billTab === "Calendar" ? (
              <View style={styles.billOverviewRow}>
                {billTab !== "Calendar" ? (
                  <UpcomingBills
                    rows={
                      billTab === "Upcoming"
                        ? upcomingRows
                        : upcomingRows.slice(0, 6)
                    }
                    onOpen={openBill}
                    onViewAll={
                      billTab === "Overview"
                        ? () => setBillTab("Upcoming")
                        : undefined
                    }
                  />
                ) : null}
                {billTab !== "Upcoming" ? (
                  <View style={billTab === "Overview" ? styles.calendarSide : styles.calendarFull}>
                    <BillCalendar
                      cursor={calendarCursor}
                      onPrevious={() => setCalendarCursor(
                        calendarCursor.month === 0
                          ? { month: 11, year: calendarCursor.year - 1 }
                          : { month: calendarCursor.month - 1, year: calendarCursor.year },
                      )}
                      onNext={() => setCalendarCursor(
                        calendarCursor.month === 11
                          ? { month: 0, year: calendarCursor.year + 1 }
                          : { month: calendarCursor.month + 1, year: calendarCursor.year },
                      )}
                      rows={calendarRows}
                      onOpenDate={(date) =>
                        router.push({
                          pathname: "/(tabs)/monthly",
                          params: {
                            openDate: date,
                            openDateAt: String(Date.now()),
                          },
                        } as never)
                      }
                    />
                    {billTab === "Overview" ? <TransferPlansShortcut compact /> : null}
                  </View>
                ) : null}
              </View>
            ) : null}
            {billTab !== "Calendar" && billTab !== "Upcoming" ? (
              <BillsTable
                rows={filteredBillRows}
                search={search}
                onSearch={setSearch}
                category={categoryFilter}
                onCategory={nextCategoryFilter}
                status={statusFilter}
                onStatus={nextStatusFilter}
                showPaid={showPaid}
                onShowPaid={setShowPaid}
                onOpen={openBill}
              />
            ) : null}
          </DesktopPage>
        )}
      </ScrollView>
    </View>
  );
}

function BillMetric({ label, detail, value, icon, color = palette.text }: {
  label: string;
  detail: string;
  value: number;
  icon: React.ComponentProps<typeof Feather>["name"];
  color?: string;
}) {
  return (
    <View style={styles.metric}>
      <View style={styles.metricHeader}>
        <Feather name={icon} size={15} color={color} />
        <Text style={styles.metricLabel}>{label}</Text>
      </View>
      <Text style={[styles.metricValue, { color }]}>{money(value)}</Text>
      <Text style={styles.rowMuted}>{detail}</Text>
    </View>
  );
}

function UpcomingBills({
  rows,
  onOpen,
  onViewAll,
}: {
  rows: BillRow[];
  onOpen: (bill: Bill) => void;
  onViewAll?: () => void;
}) {
  return (
    <DesktopCard style={styles.upcomingCard}>
      <CardHeader
        title="Upcoming Bills"
        action={
          onViewAll ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View all upcoming bills"
              onPress={onViewAll}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Text style={styles.textLink}>View all</Text>
            </Pressable>
          ) : undefined
        }
      />
      {rows.length ? (
        <>
          <View style={styles.upcomingTableHeader}>
            <Text style={[styles.upcomingHeaderText, styles.upcomingHeaderBill]}>Bill</Text>
            <Text style={[styles.upcomingHeaderText, styles.upcomingDate]}>Due date</Text>
            <Text style={[styles.upcomingHeaderText, styles.upcomingStatusColumn]}>Status</Text>
            <Text style={[styles.upcomingHeaderText, styles.upcomingAmountColumn]}>Scheduled</Text>
          </View>
          {rows.map((row) => {
            return (
              <Pressable
                {...ledgerRowProps}
                key={`${row.bill.id}-${row.iso}`}
                onPress={() => onOpen(row.bill)}
                style={({ pressed }) => [
                  styles.upcomingRow,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.upcomingBillCell}>
                  <MerchantBadge logoRef={row.bill.merchant_logo_ref} name={row.bill.name} category={row.bill.category} kind="bill" size={34} />
                  <View style={styles.merchantCopy}>
                    <Text style={styles.rowStrong}>{row.bill.name}</Text>
                    <Text style={styles.rowMuted}>{row.bill.category}</Text>
                  </View>
                </View>
                <View style={styles.upcomingDate}>
                  <Text style={styles.rowText}>
                    {displayDate(row.year, row.month, row.day)}
                  </Text>
                </View>
                <View style={styles.upcomingStatusColumn}>
                  <StatusBadge
                    label={row.status}
                    tone={row.isPaid ? "green" : "purple"}
                  />
                </View>
                <View style={styles.upcomingAmountColumn}>
                  <Text style={styles.upcomingAmount}>{money(row.scheduledAmount)}</Text>
                  {row.isPartial ? <Text style={styles.rowMuted}>{money(row.remainingAmount)} left</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </>
      ) : (
        <EmptyState
          title="No upcoming bills"
          message="Add a bill to start building your schedule."
        />
      )}
    </DesktopCard>
  );
}

function BillCalendar({
  cursor,
  onPrevious,
  onNext,
  rows,
  onOpenDate,
}: {
  cursor: { month: number; year: number };
  onPrevious: () => void;
  onNext: () => void;
  rows: BillRow[];
  onOpenDate: (date: string) => void;
}) {
  const today = useLocalDay();
  const firstDay = new Date(cursor.year, cursor.month, 1).getDay();
  const days = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const entries = useMemo(() => billCalendarEntries(rows), [rows]);
  return (
    <DesktopCard style={styles.overviewCard}>
      <CardHeader
        title={`${MONTHS[cursor.month]} ${cursor.year}`}
        action={
          <View style={styles.calendarActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={onPrevious} style={styles.chevron}>
              <Feather name="chevron-left" size={16} color={palette.muted} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={onNext} style={styles.chevron}>
              <Feather name="chevron-right" size={16} color={palette.muted} />
            </Pressable>
          </View>
        }
      />
      <View style={styles.weekHeader}>
        {WEEKDAYS.map((day) => (
          <Text key={day} style={styles.weekday}>
            {day}
          </Text>
        ))}
      </View>
      <View style={styles.calendarGrid}>
        {Array.from({ length: 42 }, (_, index) => {
          const day = index - firstDay + 1;
          const isToday = isoDate(cursor.year, cursor.month, day) === today;
          const entry = day >= 1 && day <= days ? entries.get(day) : undefined;
          return (
            <Pressable
              key={index}
              {...ledgerRowProps}
              accessibilityLabel={day >= 1 && day <= days
                ? `Open forecast for ${displayDate(cursor.year, cursor.month, day)}${entry ? ", " + money(entry.amount) : ""}`
                : undefined}
              disabled={day < 1 || day > days}
              onPress={() =>
                onOpenDate(isoDate(cursor.year, cursor.month, day))
              }
              style={({ pressed }) => [
                styles.calendarCell,
                isToday && styles.calendarToday,
                pressed && styles.pressed,
              ]}
            >
              {day >= 1 && day <= days ? (
                <>
                  <Text style={styles.calendarDay}>{day}</Text>
                  {entry ? (
                    <Text
                      style={[
                        styles.calendarAmount,
                        { color: entry.paid ? palette.green : palette.purple },
                      ]}
                      accessibilityLabel={`Amount ${money(entry.amount)}`}
                      numberOfLines={1}
                    >
                      {formatCompactCalendarAmount(entry.amount, formatCalendarBalance(entry.amount), 1_000)}
                    </Text>
                  ) : null}
                </>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={[styles.legendDot, { backgroundColor: palette.purple }]} />
        <Text style={styles.rowMuted}>Due</Text>
        <View style={[styles.legendDot, { backgroundColor: palette.green }]} />
        <Text style={styles.rowMuted}>Paid</Text>
      </View>
    </DesktopCard>
  );
}

function BillsTable({
  rows,
  search,
  onSearch,
  category,
  onCategory,
  status,
  onStatus,
  showPaid,
  onShowPaid,
  onOpen,
}: {
  rows: BillRow[];
  search: string;
  onSearch: (value: string) => void;
  category: string;
  onCategory: () => void;
  status: string;
  onStatus: () => void;
  showPaid: boolean;
  onShowPaid: (value: boolean) => void;
  onOpen: (bill: Bill) => void;
}) {
  return (
    <DesktopCard style={styles.tableCard}>
      <View style={styles.tableToolbar}>
        <DesktopSearch
          value={search}
          onChangeText={onSearch}
          placeholder="Search bills..."
        />
        <FilterButton
          label={category}
          onPress={onCategory}
          active={category !== "All Categories"}
        />
        <FilterButton
          label={status}
          onPress={onStatus}
          active={status !== "All Status"}
        />
        <Toggle label="Show Paid" value={showPaid} onChange={onShowPaid} />
      </View>
      <View style={table.header}>
        <Text style={[table.headerText, styles.colBill]}>Bill</Text>
        <Text style={[table.headerText, styles.colCategory]}>Category</Text>
        <Text style={[table.headerText, styles.colDate]}>Due Date</Text>
        <Text style={[table.headerText, styles.colAmount]}>Amount</Text>
        <Text style={[table.headerText, styles.colFrequency]}>Frequency</Text>
        <Text style={[table.headerText, styles.colStatus]}>Status</Text>
      </View>
      {rows.length ? (
        rows.map((row) => {
          return (
            <Pressable
              {...ledgerRowProps}
              key={`${row.bill.id}-${row.iso}`}
              onPress={() => onOpen(row.bill)}
              style={({ pressed }) => [table.row, styles.ledgerRow, pressed && styles.pressed]}
            >
              <View style={[styles.colBill, styles.merchantCell]}>
                <MerchantBadge logoRef={row.bill.merchant_logo_ref} name={row.bill.name} category={row.bill.category} kind="bill" size={30} />
                <View style={styles.merchantCopy}>
                  <Text style={table.cellStrong}>{row.bill.name}</Text>
                  {row.isPartial ? <Text style={styles.rowMuted}>{money(row.remainingAmount)} left</Text> : null}
                </View>
              </View>
              <View style={styles.colCategory}>
                <StatusBadge label={row.bill.category} tone="gray" truncate />
              </View>
              <Text style={[table.cellText, styles.colDate]}>
                {displayDate(row.year, row.month, row.day)}
              </Text>
              <Text style={[table.cellStrong, styles.colAmount]}>
                {money(row.scheduledAmount)}
              </Text>
              <Text style={[table.cellText, styles.colFrequency]}>
                {frequencyLabel(row.bill)}
              </Text>
              <View style={styles.colStatus}>
                <StatusBadge
                  label={row.status}
                  tone={row.isPaid ? "green" : row.status === "Overdue" ? "red" : "purple"}
                />
              </View>
            </Pressable>
          );
        })
      ) : (
        <EmptyState
          title="No bills found"
          message="Try changing your filters or add a new bill."
        />
      )}
    </DesktopCard>
  );
}

function DebtsDesktop({
  bills,
  search,
  onSearch,
  sort,
  onSort,
  onAdd,
  onOpen,
  onPlan,
  getOccurrences,
  datedPlan,
  now,
}: {
  bills: Bill[];
  search: string;
  onSearch: (value: string) => void;
  sort: "snowball" | "balance" | "interest";
  onSort: (value: "snowball" | "balance" | "interest") => void;
  onAdd: () => void;
  onOpen: (bill: Bill) => void;
  onPlan: () => void;
  getOccurrences: (bill: Bill, month: number, year: number) => number[];
  datedPlan: ReturnType<ReturnType<typeof useBudget>["getDebtPlanForMonth"]>;
  now: Date;
}) {
  const { getDebtMonthSettlements, householdTimeZone } = useBudget();
  useLocalDay();
  const pauseToday = localDateInTimeZone(new Date(), householdTimeZone);
  const settlements = getDebtMonthSettlements(now.getMonth(), now.getFullYear());
  const active = bills.filter((bill) => bill.balance > 0.005);
  const ordered = orderActiveDebtsForStrategy(active, "snowball");
  const rank = new Map(ordered.map((bill, index) => [bill.id, index + 1]));
  const total = active.reduce((sum, bill) => sum + bill.balance, 0);
  const forecastPaymentByDebtId = new Map(
    datedPlan?.payments.map(payment => [payment.billId, payment.totalPayment]) ?? [],
  );
  const forecastExtraByDebtId = new Map<string, number>();
  datedPlan?.allocations
    .filter(allocation => allocation.kind !== "required")
    .forEach(allocation => {
      forecastExtraByDebtId.set(
        allocation.targetBillId,
        (forecastExtraByDebtId.get(allocation.targetBillId) ?? 0) + allocation.amount,
      );
    });
  const categories = Array.from(
    new Set(active.map((bill) => bill.category)),
  ).map((category, index) => ({
    category,
    amount: active
      .filter((bill) => bill.category === category)
      .reduce((sum, bill) => sum + bill.balance, 0),
    color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
  }));
  const filtered = active
    .filter(
      (bill) =>
        !search.trim() ||
        bill.name.toLowerCase().includes(search.trim().toLowerCase()) ||
        bill.category.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((left, right) => {
      if (sort === "interest")
        return (
          right.interest_rate - left.interest_rate ||
          left.balance - right.balance
        );
      if (sort === "balance") return left.balance - right.balance;
      return (rank.get(left.id) ?? 999) - (rank.get(right.id) ?? 999);
    });
  const completedCount = bills.filter((bill) => bill.balance <= 0.005).length;
  const progress = bills.length
    ? Math.round((completedCount / bills.length) * 100)
    : 0;
  return (
    <DesktopPage style={styles.pageReset}>
      <View>
        <PageHeader
          title="Debts"
          description="Track balances, required payments and your snowball order."
          actions={<PrimaryButton label="Add Debt" onPress={onAdd} />}
        />
        <DataFreshnessLabel compact />
      </View>
      <View style={styles.debtOverviewRow}>
        <DesktopCard nativeID="guided-tour-bills" style={styles.debtOverviewCard}>
          <CardHeader title="Debt Payoff Progress" />
          <View style={styles.progressBody}>
            <View style={styles.progressCopy}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.progressTitle}>Total outstanding</Text>
                <Text style={styles.metricValue}>{money(total)}</Text>
              </View>
              <StatusBadge label={`${progress}% of debts paid off`} tone="green" />
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${progress}%` as never },
                ]}
              />
            </View>
            <View style={styles.progressLabels}>
              <Text style={styles.rowMuted}>{completedCount} paid off</Text>
              <Text style={styles.rowMuted}>{active.length} remaining</Text>
            </View>
            <Pressable {...ledgerRowProps} onPress={onPlan} style={styles.plannerLink}>
              <Feather name="target" size={16} color={palette.purpleDark} />
              <Text style={[styles.textLink, { flex: 1 }]}>Open Debt Payoff Planner</Text>
              <Feather name="arrow-right" size={16} color={palette.purpleDark} />
            </Pressable>
          </View>
        </DesktopCard>
        <DesktopCard style={styles.debtOverviewCard}>
          <CardHeader title="Balances by category" />
          <View style={styles.breakdownBody}>
            <View style={styles.breakdownBar}>
              {categories.map((item) => (
                <View
                  key={item.category}
                  style={{
                    flex: total > 0 ? item.amount / total : 1,
                    backgroundColor: item.color,
                  }}
                />
              ))}
            </View>
            {!categories.length ? <Text style={styles.rowMuted}>No outstanding balances</Text> : null}
            {categories.map((item) => (
              <View key={item.category} style={styles.breakdownRow}>
                <View
                  style={[styles.legendDot, { backgroundColor: item.color }]}
                />
                <Text style={[styles.rowText, { flex: 1 }]}>
                  {item.category}
                </Text>
                <Text style={styles.rowStrong}>{money(item.amount)}</Text>
                <Text style={styles.breakdownPct}>
                  {total ? Math.round((item.amount / total) * 100) : 0}%
                </Text>
              </View>
            ))}
          </View>
        </DesktopCard>
      </View>
      <DesktopCard style={styles.tableCard}>
        <View style={styles.tableToolbar}>
          <DesktopSearch
            value={search}
            onChangeText={onSearch}
            placeholder="Search debts..."
          />
          <View style={styles.sortBar}>
            {(["snowball", "balance", "interest"] as const).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: sort === option }}
                onPress={() => onSort(option)}
                style={[styles.sortOption, sort === option && styles.sortSelected]}
              >
                <Text style={[styles.tabText, sort === option && styles.tabTextActive]}>
                  {option === "snowball" ? "Snowball order" : option === "balance" ? "Smallest debt" : "Highest APR"}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={table.header}>
          <Text style={[table.headerText, styles.debtColName]}>Debt</Text>
          <Text style={[table.headerText, styles.debtColCategory]}>
            Category
          </Text>
          <Text style={[table.headerText, styles.debtColBalance]}>Balance</Text>
          <Text style={[table.headerText, styles.debtColApr]}>
            APR
          </Text>
          <Text style={[table.headerText, styles.debtColMinimum]}>
            {datedPlan ? "Forecast Payment" : "Required Payment"}
          </Text>
          <Text style={[table.headerText, styles.debtColDue]}>Due Date</Text>
          <Text style={[table.headerText, styles.debtColStatus]}>
            Snowball
          </Text>
        </View>
        {filtered.length ? (
          filtered.map((bill) => {
            const next = nextOccurrenceFor(bill, getOccurrences, now);
            const position = rank.get(bill.id);
            const activePause = bill.balance > 0.005 ? activeDebtPaymentPause(bill, pauseToday) : undefined;
            const nextPause = bill.balance > 0.005 ? bill.debt_payment_pauses?.filter(pause => pause.start_date > pauseToday).sort((left, right) => left.start_date.localeCompare(right.start_date))[0] : undefined;
            const paymentPause = activePause ?? nextPause;
            const pauseDate = paymentPause ? dateOnlyToLocalDate(activePause ? paymentPause.resume_date : paymentPause.start_date)?.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : undefined;
            const occurrenceCount = getOccurrences(bill, now.getMonth(), now.getFullYear()).length;
            const settlement = settlements.get(bill.id);
            const progress = settlement ? debtOccurrenceProgress(settlement) : undefined;
            const requiredMinimum = settlement?.configuredObligation ?? requiredDebtPlanTotal(bill, occurrenceCount);
            const forecastPayment = forecastPaymentByDebtId.get(bill.id) ?? requiredMinimum;
            const forecastExtra = forecastExtraByDebtId.get(bill.id) ?? 0;
            return (
              <Pressable
                {...ledgerRowProps}
                key={bill.id}
                onPress={() => onOpen(bill)}
                style={({ pressed }) => [table.row, styles.ledgerRow, pressed && styles.pressed]}
              >
                <View style={[styles.debtColName, styles.merchantCell]}>
                  <MerchantBadge logoRef={bill.merchant_logo_ref} name={bill.name} category={bill.category} kind="debt" size={30} />
                  <View style={styles.merchantCopy}>
                    <Text style={table.cellStrong}>{bill.name}</Text>
                    <Text style={styles.rowMuted}>
                      {bill.is_recurring ? "Recurring debt" : "Debt"}
                    </Text>
                    {settlement && settlement.status !== "scheduled" ? <Text style={styles.rowMuted}>{progress?.label}</Text> : null}
                  </View>
                </View>
                <View style={styles.debtColCategory}>
                  <StatusBadge label={bill.category} tone="gray" truncate />
                </View>
                <View style={styles.debtColBalance}>
                  <Text style={table.cellStrong}>{money(bill.balance)}</Text>
                </View>
                <Text style={[table.cellText, styles.debtColApr]}>
                  {bill.interest_rate.toFixed(2)}%
                </Text>
                <View style={styles.debtColMinimum}>
                  <Text style={table.cellStrong}>{money(forecastPayment)}</Text>
                  <Text style={styles.rowMuted}>{money(requiredMinimum)} required</Text>
                  {settlement && settlement.status !== "scheduled" ? <Text style={styles.rowMuted}>{money(settlement.paidAmount)} paid · {money(settlement.remainingRequired)} left</Text> : null}
                  {forecastExtra > 0.005 ? (
                    <Text style={styles.debtExtraText}>{money(forecastExtra)} snowball extra</Text>
                  ) : null}
                </View>
                <Text style={[table.cellText, styles.debtColDue]}>
                  {next ? displayDate(next.year, next.month, next.day) : "—"}
                </Text>
                <View style={[styles.debtColStatus, { gap: 5 }]}>
                  {paymentPause ? <>
                    <StatusBadge label={activePause ? "Payments paused" : "Pause scheduled"} tone="amber" />
                    <Text style={styles.rowMuted}>{activePause ? "Resumes" : "Starts"} {pauseDate}</Text>
                  </> : null}
                  <StatusBadge
                    label={
                      position === 1
                        ? "Smallest"
                        : position
                          ? `#${position}`
                          : "Excluded"
                    }
                    tone={position === 1 ? "green" : "purple"}
                  />
                </View>
              </Pressable>
            );
          })
        ) : (
          <EmptyState
            title="No debts found"
            message="Add a debt to begin your payoff plan."
            action={<PrimaryButton label="Add Debt" onPress={onAdd} />}
          />
        )}
      </DesktopCard>
    </DesktopPage>
  );
}

const ledgerRowProps = { accessibilityRole: "button", dataSet: { ledgerRow: "true" } } as const;

const styles = StyleSheet.create({
  ledgerRow: { paddingVertical: 10 },
  sortBar: { flexDirection: "row", alignItems: "center", gap: 4 },
  sortOption: { borderRadius: 9, paddingVertical: 10, paddingHorizontal: 12 },
  sortSelected: { backgroundColor: palette.purpleSoft },
  screen: { flex: 1, backgroundColor: palette.canvas },
  scroll: { flex: 1 },
  scrollContent: { minHeight: "100%" },
  pageReset: { flex: 0, gap: 16 },
  tabs: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 28,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    paddingHorizontal: 2,
    marginTop: -14,
  },
  tab: {
    height: 42,
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    paddingHorizontal: 1,
  },
  tabActive: { borderBottomColor: palette.purple },
  tabText: {
    color: palette.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  tabTextActive: { color: palette.purpleDark, fontFamily: "Inter_700Bold" },
  metrics: { flexDirection: "row", paddingVertical: 18, overflow: "hidden" },
  metric: {
    flex: 1, minWidth: 0, paddingHorizontal: 17,
    borderRightWidth: 1, borderRightColor: palette.borderSoft,
  },
  metricHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
  metricLabel: { flexShrink: 1, fontSize: 12, color: palette.textSecondary, fontFamily: "Inter_600SemiBold" },
  metricValue: { color: palette.text, fontSize: 23, fontFamily: "Inter_700Bold", letterSpacing: -0.6, marginTop: 7, fontVariant: ["tabular-nums"] },
  billOverviewRow: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  upcomingCard: { flex: 1.6, minWidth: 568, overflow: "hidden" },
  calendarSide: { flex: 1, minWidth: 370, gap: 14 },
  calendarFull: { width: "100%" },
  overviewCard: { width: "100%", minWidth: 0, overflow: "hidden" },
  textLink: {
    color: palette.purpleDark,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  upcomingRow: {
    minHeight: 62,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  upcomingTableHeader: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    backgroundColor: palette.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  upcomingHeaderText: {
    color: palette.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    textTransform: "uppercase",
    letterSpacing: 0.35,
  },
  upcomingHeaderBill: { flex: 1, paddingLeft: 46 },
  upcomingBillCell: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  merchantCell: { flexDirection: "row", alignItems: "center", gap: 9 },
  merchantCopy: { flex: 1, minWidth: 0 },
  upcomingDate: { flex: 0.6, minWidth: 96 },
  upcomingAmountColumn: { width: 104, textAlign: "right", alignItems: "flex-end" },
  upcomingAmount: {
    color: palette.text,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  upcomingStatusColumn: { width: 84, alignItems: "flex-start" },
  rowStrong: { color: palette.text, fontSize: 13, fontFamily: "Inter_700Bold" },
  rowText: {
    color: palette.textSecondary,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  rowMuted: {
    color: palette.muted,
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  calendarActions: { flexDirection: "row", gap: 4 },
  chevron: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  weekHeader: {
    height: 31,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  weekday: {
    flex: 1,
    textAlign: "center",
    color: palette.muted,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  calendarCell: {
    width: `${100 / 7}%` as never,
    minHeight: 43,
    alignItems: "center",
    paddingVertical: 5,
    paddingHorizontal: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: palette.borderSoft,
  },
  calendarToday: { backgroundColor: palette.purpleSoft, borderWidth: 1, borderColor: palette.purple },
  calendarDay: {
    color: palette.textSecondary,
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  calendarAmount: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    marginTop: 2,
  },
  legend: {
    minHeight: 38,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  tableCard: { overflow: "hidden" },
  tableToolbar: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flexWrap: "wrap",
    justifyContent: "space-between",
    padding: 14,
  },
  colBill: { flex: 1.55, minWidth: 100 },
  colCategory: { flex: 1, minWidth: 80 },
  colDate: { flex: 1, minWidth: 80 },
  colAmount: { flex: 0.8, minWidth: 70 },
  colFrequency: { flex: 0.9, minWidth: 70 },
  colStatus: { flex: 0.8, minWidth: 70 },
  debtOverviewRow: { flexDirection: "row", gap: 16 },
  debtOverviewCard: { flex: 1, minWidth: 0 },
  progressBody: { padding: 16 },
  plannerLink: {
    marginTop: 13, paddingHorizontal: 12, backgroundColor: palette.purpleSoft, borderRadius: 9,
    minHeight: 38, flexDirection: "row", gap: 9, alignItems: "center",
  },
  progressCopy: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  progressTitle: {
    color: palette.textSecondary,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  progressPercent: {
    color: palette.text,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  progressTrack: {
    height: 9,
    borderRadius: 7,
    backgroundColor: palette.borderSoft,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 7,
    backgroundColor: palette.green,
  },
  progressLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
  },
  breakdownBody: { padding: 15 },
  breakdownBar: {
    height: 9,
    borderRadius: 8,
    overflow: "hidden",
    flexDirection: "row",
    marginBottom: 10,
  },
  breakdownRow: {
    minHeight: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  breakdownPct: {
    width: 34,
    textAlign: "right",
    color: palette.muted,
    fontSize: 11,
  },
  debtColName: { flex: 1.65, minWidth: 130, paddingRight: 8 },
  debtColCategory: { flex: 0.92, minWidth: 76, paddingRight: 8 },
  debtColBalance: { flex: 1, minWidth: 98, paddingRight: 6 },
  debtColApr: { flex: 0.72, minWidth: 57 },
  debtColMinimum: { flex: 1.25, minWidth: 114, paddingRight: 8 },
  debtExtraText: { color: palette.green, fontSize: 11, marginTop: 2 },
  debtColDue: { flex: 1, minWidth: 93, paddingRight: 6 },
  debtColStatus: { flex: 1.1, minWidth: 88 },
  pressed: { opacity: 0.68 },
});
