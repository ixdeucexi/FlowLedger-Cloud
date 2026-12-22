import Feather from "@expo/vector-icons/Feather";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions } from "react-native";

import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { dateOnlyToLocalDate } from "@/lib/dateLabels";
import { MAX_PAYOFF_MONTHS } from "@/lib/snowball";
import { buildDebtPaymentSchedule, type DebtPaymentInstallment } from "@/lib/snowballPlanner";

const PAGE_SIZE = 5;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function PaymentRow({ payment, name, desktop, today, expanded, onPress }: {
  payment: DebtPaymentInstallment;
  name: string;
  desktop: boolean;
  today: string;
  expanded: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const narrow = !desktop && width / fontScale < 350;
  const date = dateOnlyToLocalDate(payment.date)?.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) ?? payment.date;
  const amount = dollars.format(payment.amount);
  const after = dollars.format(payment.balanceAfter);
  const status = payment.pending > 0 ? "Pending" : payment.date < today ? "Earlier this month" : payment.balanceAfter === 0 ? "Final payment" : "";
  const details: [string, number][] = [["Balance before", payment.balanceBefore]];
  if (payment.required > 0) details.push(["Required", payment.required]);
  if (payment.rollover > 0) details.push(["Extra / rollover", payment.rollover]);
  if (payment.extra > 0) details.push(["Extra payment", payment.extra]);
  details.push(["Balance after", payment.balanceAfter]);

  return (
    <View style={[s.row, { borderTopColor: c.border }]}>
      <Pressable
        testID="debt-installment"
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${date}, payment ${amount}, ${after} left${status ? ", " + status : ""}`}
        accessibilityState={{ expanded }}
        onPress={onPress}
        style={({ pressed }) => [s.line, s.payment, { opacity: pressed ? 0.65 : 1 }]}
      >
        {desktop && <Text style={[s.date, s.small, { color: c.foreground }]}>{date}</Text>}
        <View style={s.flex}>
          <Text style={[s.name, { color: c.foreground }]} numberOfLines={expanded ? undefined : 2}>{name}</Text>
          {!desktop && <Text style={[s.small, { color: c.mutedForeground }]}>{date}</Text>}
          {status ? <Text style={[s.status, { color: status === "Final payment" ? c.success : c.mutedForeground }]}>{status}</Text> : null}
          {narrow && <Text style={[s.name, { color: c.foreground }]} sensitive>{amount}</Text>}
          {narrow && <Text style={[s.small, { color: c.success }]}>{after} left</Text>}
        </View>
        {desktop && <>
          <Text sensitive style={[s.column, s.small, { color: c.mutedForeground }]}>{dollars.format(payment.required)}</Text>
          <Text sensitive style={[s.column, s.small, { color: c.mutedForeground }]}>{dollars.format(payment.rollover + payment.extra)}</Text>
        </>}
        {!narrow && <View style={desktop ? s.column : s.mobileAmount}>
          <Text sensitive style={[s.number, { color: c.foreground }]}>{amount}</Text>
          {!desktop && <Text style={[s.small, s.right, { color: c.success }]}>{after} left</Text>}
        </View>}
        {desktop && <Text sensitive style={[s.column, s.number, { color: c.success }]}>{after}</Text>}
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={17} color={c.primary} />
      </Pressable>
      {expanded && (
        <View style={[s.panel, { backgroundColor: c.primary + "0C", borderColor: c.primary + "35" }]}>
          <View style={desktop ? s.line : s.stack}>
            {details.map(([label, value]) => (
              <View key={label} style={desktop ? s.flex : s.detail}>
                <Text style={[s.small, { color: c.mutedForeground }]}>{label}</Text>
                <Text sensitive style={[s.value, { color: label === "Balance after" ? c.success : c.foreground }]}>{dollars.format(value)}</Text>
              </View>
            ))}
          </View>
          {payment.pending > 0 && <Text style={[s.small, { color: c.mutedForeground }]}>Includes {dollars.format(payment.pending)} pending.</Text>}
          {payment.amount > payment.balanceBefore && (
            <Text style={[s.small, { color: c.warning }]}>This payment exceeds the estimated balance. Check the payoff amount with your lender.</Text>
          )}
          <Text style={[s.small, { color: c.mutedForeground }]}>The starting balance includes any estimated interest for that month.</Text>
        </View>
      )}
    </View>
  );
}

export function DebtPaymentBreakdown({ today, forecastEnd }: { today: string; forecastEnd: string }) {
  const c = useColors();
  const desktop = useDesktopExperience();
  const { bills, settings, getDebtPlanForMonth, getRemainingDebtPlanForMonth, getDebtSourceCommitment } = useBudget();
  const [collapsed, setCollapsed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [extended, setExtended] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const horizonMonths = extended ? MAX_PAYOFF_MONTHS : settings.forecast_horizon_months;
  const schedule = useMemo(() => buildDebtPaymentSchedule({
    today, horizonMonths, getDebtPlanForMonth, getRemainingDebtPlanForMonth, getDebtSourceCommitment,
  }), [today, horizonMonths, getDebtPlanForMonth, getRemainingDebtPlanForMonth, getDebtSourceCommitment]);
  const debts = useMemo(() => {
    const names = new Map<string, string>();
    for (const row of schedule) names.set(row.billId, row.name);
    // Keep paused debts selectable even when the next payment falls outside Forecast.
    for (const bill of bills) {
      if (bill.is_debt && bill.balance > 0 && bill.include_in_snowball !== false) names.set(bill.id, bill.name);
    }
    // Keep same-name debts distinct when the user changes the date range or filter.
    const idsByName = new Map<string, string[]>();
    for (const [id, name] of names) {
      const key = name.trim().toLowerCase();
      const ids = idsByName.get(key);
      if (ids) ids.push(id);
      else idsByName.set(key, [id]);
    }
    for (const ids of idsByName.values()) {
      if (ids.length > 1) ids.sort().forEach((id, i) => names.set(id, `${names.get(id)} (${i + 1})`));
    }
    return names;
  }, [bills, schedule]);
  const filter = selected && debts.has(selected) ? selected : null;
  const payments = useMemo(() => filter ? schedule.filter(p => p.billId === filter) : schedule, [schedule, filter]);
  const pages = Math.ceil(payments.length / PAGE_SIZE);
  const page = Math.max(0, Math.min(pageIndex, pages - 1));
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, payments.length);
  const changePage = (index: number) => {
    setPageIndex(index);
    setOpenRow(null);
  };
  const choose = (id: string | null) => {
    setSelected(id);
    setChoosing(false);
    changePage(0);
  };
  const hasMoreDebt = useMemo(() => {
    const unpaid = new Set(filter ? [filter] : debts.keys());
    for (const row of payments) if (row.balanceAfter === 0) unpaid.delete(row.billId);
    return unpaid.size > 0;
  }, [debts, filter, payments]);
  const rangeLabel = extended ? `Long-term estimate · Up to ${MAX_PAYOFF_MONTHS / 12} years` : `Saved Forecast through ${forecastEnd}`;
  const pageButton = (label: string, icon: "chevron-left" | "chevron-right" | "chevrons-left" | "chevrons-right", index: number) => {
    const disabled = index < 0 || index >= pages || index === page;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
        disabled={disabled} onPress={() => changePage(index)}
        style={({ pressed }) => [s.arrow, { backgroundColor: c.primary + "12", opacity: disabled ? 0.35 : pressed ? 0.65 : 1 }]}
      >
        <Feather name={icon} size={18} color={c.primary} />
      </Pressable>
    );
  };

  return (
    <View testID="debt-payment-breakdown" style={[s.card, desktop && s.desktop, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={desktop ? s.line : s.stack}>
        <Pressable accessibilityRole="button" accessibilityLabel="Payment breakdown" accessibilityState={{ expanded: !collapsed }}
          onPress={() => { setCollapsed(!collapsed); setChoosing(false); }} style={[s.line, desktop && s.flex, { minHeight: 44 }]}
        >
          <View style={s.flex}>
            <Text style={[s.title, { color: c.foreground }]}>Payment breakdown</Text>
            <Text style={[s.small, { color: c.mutedForeground }]}>{rangeLabel}</Text>
          </View>
          <Feather name={collapsed ? "chevron-down" : "chevron-up"} size={20} color={c.mutedForeground} />
        </Pressable>
        {!collapsed && debts.size > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Filter by debt" accessibilityState={{ expanded: choosing }}
            accessibilityValue={{ text: filter ? debts.get(filter) : "All debts" }}
            onPress={() => setChoosing(!choosing)}
            style={[s.line, s.filter, desktop && { width: 280 }, { backgroundColor: c.background, borderColor: choosing ? c.primary : c.border }]}
          >
            <Feather name="filter" size={15} color={c.primary} />
            <Text style={[s.flex, s.value, { color: c.foreground }]} numberOfLines={2}>{filter ? debts.get(filter) : "All debts"}</Text>
            <Feather name={choosing ? "chevron-up" : "chevron-down"} size={17} color={c.primary} />
          </Pressable>
        )}
      </View>
      {!collapsed && <>
        {choosing && (
          <ScrollView nestedScrollEnabled style={[s.list, desktop && { width: 280, alignSelf: "flex-end" }, { borderColor: c.border }]}>
            {[null, ...debts.keys()].map(id => (
              <Pressable key={id ?? "all"} accessibilityRole="button" accessibilityState={{ selected: id === filter }}
                accessibilityLabel={id ? `Show ${debts.get(id)} payments` : "Show all payments"}
                onPress={() => choose(id)} style={[s.line, s.option, id === filter && { backgroundColor: c.primary + "15" }]}
              >
                <Text style={[s.flex, s.value, { color: c.foreground }]}>{id ? debts.get(id) : "All debts"}</Text>
                {id === filter && <Feather name="check" size={16} color={c.primary} />}
              </Pressable>
            ))}
          </ScrollView>
        )}
        <View>
          {payments.length ? <>
            {desktop && (
              <View style={[s.line, s.labels]}>
                {["Date", "Debt", "Required", "Extra incl. rollover", "Payment", "Balance left"].map((label, i) => (
                  <Text key={label} style={[s.value, i === 0 ? s.date : i === 1 ? s.flex : s.column, { color: c.mutedForeground }]}>{label}</Text>
                ))}
                <View style={{ width: 17 }} />
              </View>
            )}
            {payments.slice(start, end).map(payment => {
              const key = `${payment.billId}:${payment.date}`;
              return <PaymentRow key={key} payment={payment} name={debts.get(payment.billId) ?? payment.name}
                desktop={desktop} today={today} expanded={openRow === key}
                onPress={() => setOpenRow(openRow === key ? null : key)} />;
            })}
          </> : (
            <Text style={[s.small, { color: c.mutedForeground }]}>{settings.debtPayoffEnabled
              ? "No payments left in this date range."
              : "Turn on Debt Payoff Plan to see scheduled payments."}</Text>
          )}
          {pages > 1 && (
            <View style={[s.pager, { borderTopColor: c.border }]}>
              {pageButton("First payments", "chevrons-left", 0)}
              {pageButton("Previous payments", "chevron-left", page - 1)}
              <Text accessibilityLiveRegion="polite" style={[s.count, { color: c.foreground }]}>{start + 1 === end ? end : `${start + 1}–${end}`} of {payments.length}</Text>
              {pageButton("Next payments", "chevron-right", page + 1)}
              {pageButton("Last payments", "chevrons-right", pages - 1)}
            </View>
          )}
        </View>
        {(payments.length > 0 || hasMoreDebt) && settings.debtPayoffEnabled && (
          <View style={desktop ? s.line : s.stack}>
            <Text style={[s.small, desktop && s.flex, { color: c.mutedForeground }]}>
              {extended ? "Estimates assume your saved plan continues. Actual payments may vary." : "Select a payment for details. Changes appear here after you save."}
            </Text>
            {(extended || hasMoreDebt) && (
              <Pressable accessibilityRole="button" accessibilityLabel={extended ? "Show forecast range" : "Show longer estimate"}
                onPress={() => { setExtended(!extended); changePage(0); setChoosing(false); }}
                style={[s.line, s.extend, { backgroundColor: c.primary + "12" }]}
              >
                <Feather name={extended ? "calendar" : "trending-down"} size={16} color={c.primary} />
                <Text style={[s.value, { color: c.primary }]}>{extended ? "Show forecast range" : "Show longer estimate"}</Text>
              </Pressable>
            )}
          </View>
        )}
      </>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 23, padding: 16, gap: 12 },
  desktop: { borderRadius: 18, padding: 20 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: 9 },
  stack: { gap: 9 },
  title: { fontFamily: "Inter_800ExtraBold", fontSize: 20, letterSpacing: -0.35 },
  small: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 17 },
  name: { fontFamily: "Inter_700Bold", fontSize: 14 },
  status: { fontFamily: "Inter_700Bold", fontSize: 11 },
  filter: { borderWidth: 1, borderRadius: 13, minHeight: 46, paddingHorizontal: 13, paddingVertical: 8 },
  list: { maxHeight: 228, borderWidth: 1, borderRadius: 13 },
  option: { minHeight: 45, paddingVertical: 10, paddingHorizontal: 14 },
  row: { borderTopWidth: 1 },
  payment: { minHeight: 52, paddingVertical: 12 },
  labels: { paddingVertical: 9 },
  date: { width: 128 },
  column: { flex: 0.68, minWidth: 0, textAlign: "right" },
  mobileAmount: { maxWidth: "53%", gap: 2 },
  right: { textAlign: "right" },
  number: { fontFamily: "Inter_800ExtraBold", fontSize: 15, fontVariant: ["tabular-nums"], textAlign: "right" },
  panel: { gap: 10, padding: 13, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  detail: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 4 },
  value: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  pager: { borderTopWidth: 1, flexDirection: "row", gap: 3, alignItems: "center", justifyContent: "center", paddingTop: 12 },
  count: { fontSize: 12, fontFamily: "Inter_700Bold", textAlign: "center", flexShrink: 1, paddingHorizontal: 4 },
  arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  extend: { paddingHorizontal: 14, minHeight: 44, borderRadius: 12, justifyContent: "center" },
});
