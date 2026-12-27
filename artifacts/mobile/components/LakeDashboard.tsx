import React, { useState } from "react";
import { Platform, StyleSheet, useWindowDimensions } from "react-native";
import { PurchasePreview } from "@/components/PurchasePreview";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import Svg, {
  Circle,
  Defs,
  LinearGradient as Fill,
  Line,
  Path,
  Stop,
} from "react-native-svg";
import { AppText } from "@/components/AppText";
import {
  PrivacyView as View,
  PrivacyPressable as Pressable,
} from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useDashboardFinancialSnapshot } from "@/context/DashboardFinancialSnapshotContext";
import { useAuth } from "@/context/AuthContext";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { useThemeMode } from "@/context/ThemeContext";
import { isDashboardFinancialSnapshotReadyForScope } from "@/lib/dashboardFinancialSnapshot";
import type { PendingCheckingSummary } from "@/lib/plaidActivity";
import {
  availableRanges,
  balancePlot,
  nearestIndex,
  type PlotDay,
} from "@/lib/balancePlot";

type BalanceProps = {
  checking: string;
  savings: string;
  savingsCount: number;
  savingsOpen: boolean;
  onSwitch: () => void;
  pending: PendingCheckingSummary | null;
  onPending: () => void;
  forecastLow: string | null;
  belowFloor: boolean;
  bills: string | null;
  debt: string | null;
  payday: string | null;
  onBills: () => void;
  onDebt: () => void;
  onForecastLow: () => void;
  onPayday: () => void;
};

/** Both sides share the same height and use the exact formatted snapshot values. */
export function LakeBalanceCard(props: BalanceProps) {
  const { savingsOpen, onSwitch, savingsCount } = props;
  const { hidden, toggle } = useMoneyPrivacy();
  const { appearance } = useThemeMode();
  const { width } = useWindowDimensions();
  const wide = width >= 760;
  const tight = width < 360;
  const inset = wide ? 34 : tight ? 13 : 18;
  const pending = props.pending && props.pending.pendingCount > 0 ? props.pending : null;
  const title = savingsOpen ? "Savings balance" : "Checking balance";
  const switchTo = savingsOpen ? "Show checking" : "Show savings";
  const balance = savingsOpen ? props.savings : props.checking;
  const splitRows = width < 460;
  const stats = [
    { name: "Forecast low", value: props.forecastLow, warning: props.belowFloor, onPress: props.onForecastLow },
    { name: "Next payday", value: props.payday, onPress: props.onPayday },
    { name: "Bills left", value: props.bills, onPress: props.onBills },
    { name: "Debt payments", value: props.debt, onPress: props.onDebt },
  ].filter((item) => item.value !== null);
  const maxSize = wide ? 55 : tight ? 34 : 39;
  const amountSize = hidden
    ? maxSize
    : Math.min(
        maxSize,
        Math.floor(
          (wide ? 575 : width - 76) / (0.6 * Math.max(1, balance.length)),
        ),
      );
  const body = (
    <View
      style={{
        minHeight: wide ? 238 : splitRows && stats.length ? 236 : 201,
        paddingHorizontal: inset,
        paddingVertical: wide ? 23 : 17,
        justifyContent: "center",
      }}
    >
      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title + ". " + switchTo}
          onPress={onSwitch}
          style={[s.row, { minHeight: 40, gap: 6 }]}
        >
          <AppText
            style={{
              color: "#fff",
              fontSize: wide ? 17 : 15,
              fontWeight: "500",
            }}
          >
            {title}
          </AppText>
          <Feather name="chevron-down" size={17} color="#fff" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? "Show amounts" : "Hide amounts"}
          accessibilityState={{ selected: hidden }}
          onPress={toggle}
          style={s.eye}
        >
          <Feather
            name={hidden ? "eye-off" : "eye"}
            size={20}
            color="#ecfffc"
          />
        </Pressable>
      </View>
      <AppText
        tone="number"
        sensitive
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.55}
        style={{
          fontSize: amountSize,
          color: "#fff",
          lineHeight: maxSize + 8,
          fontWeight: "600",
        }}
      >
        {balance}
      </AppText>
      <View
        style={[
          s.row,
          {
            marginTop: wide ? 23 : splitRows ? 12 : 19,
            minHeight: wide ? 54 : splitRows && stats.length ? 102 : 48,
            maxWidth: 680,
            flexWrap: splitRows ? "wrap" : "nowrap",
            rowGap: 10,
          },
        ]}
      >
        {!savingsOpen && stats.length ? (
          stats.map(({ name, value, onPress, warning }, index) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={
                name + (index >= 2 ? " this month, " : ", ") + value + (warning ? ", below your safety floor" : "")
              }
              onPress={onPress}
              style={({ pressed }) => [
                s.stat,
                { opacity: pressed ? 0.76 : 1 },
                splitRows ? { width: "50%" } : { flex: index ? 1 : 1.06 },
                (splitRows ? index % 2 === 1 : index > 0) && {
                  borderLeftWidth: 1,
                  borderLeftColor: "#ffffff52",
                  paddingLeft: wide || splitRows ? 18 : 9,
                },
              ]}
            >
              <View style={[s.row, { gap: 4 }]}>
                <AppText
                  numberOfLines={1}
                  style={{
                    color: "#eefbfa",
                    fontSize: wide ? 14 : 12,
                    fontWeight: "500",
                  }}
                >
                  {name}
                </AppText>
                {index === 0 && (width < 460 || width > 525) && (
                  <Feather name="info" color="#d4edeb" size={12} />
                )}
              </View>
              <AppText
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                style={{
                  color: warning ? "#ffdc85" : "#fff",
                  letterSpacing: -0.45,
                  fontSize: wide
                    ? 20
                    : (value?.length ?? 0) > 10 || (!splitRows && width < 520)
                      ? 14
                      : 16,
                  fontWeight: "600",
                }}
              >
                {value}
              </AppText>
            </Pressable>
          ))
        ) : savingsOpen && pending ? (
          <AppText style={s.sub}>
            {savingsCount} savings {savingsCount === 1 ? "account" : "accounts"}
          </AppText>
        ) : (
          <Pressable
            onPress={onSwitch}
            accessibilityRole="button"
            style={[s.row, { minHeight: 46, gap: 8 }]}
          >
            {savingsOpen && savingsCount != null && (
              <AppText style={s.sub}>
                {savingsCount} {savingsCount === 1 ? "account" : "accounts"} ·
              </AppText>
            )}
            <AppText style={s.sub}>{switchTo}</AppText>
            <Feather name="arrow-right" color="white" size={17} />
          </Pressable>
        )}
      </View>
    </View>
  );
  return (
    <View style={s.hero}>
      <FlowBackdrop highContrast={appearance.contrast === "high"} />
      {body}
      {pending && (
        <BalanceActivity
          summary={pending}
          inset={inset}
          savingsOpen={savingsOpen}
          onPress={savingsOpen ? onSwitch : props.onPending}
        />
      )}
    </View>
  );
}

const currency = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** The bank can include holds in available balance. Never subtract them again. */
function BalanceActivity({
  summary, inset, savingsOpen, onPress,
}: {
  summary: PendingCheckingSummary;
  inset: number;
  savingsOpen: boolean;
  onPress: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const { hidden } = useMoneyPrivacy();
  const { pendingCount, pendingOutflow, pendingInflow, availableBalance } = summary;
  const wide = width >= 760;
  const compact = width < 360;
  const available = currency(availableBalance);
  const outgoing = pendingOutflow > 0 ? `−${currency(pendingOutflow)}` : null;
  const incoming = pendingInflow > 0 ? `+${currency(pendingInflow)}` : null;
  const amounts = [outgoing, incoming].filter((value) => value !== null);
  if (!amounts.length) amounts.push(currency(0));
  const label = `${pendingCount} pending transaction${pendingCount === 1 ? "" : "s"}`;
  const details = hidden ? "Amounts hidden" : `${amounts.join(", ")}. ${available} available`;
  const textSize = wide ? 18 : compact ? 15 : 16;
  const line = textSize + 4;
  const valueStyle = { fontSize: textSize, lineHeight: line };
  const labelStyle = [s.activityLabel, { fontSize: wide ? 14 : 12 }];
  // Allow room for the sign and cents. Drop the decorative clock before
  // stacking the metrics on small displays or with larger accessibility fonts.
  const column = (width - 2 * inset - 28) / 2;
  const amountWidth = (length: number) => Math.ceil(length * textSize * 0.65 * fontScale);
  const longest = Math.max(...amounts.map((value) => value.length));
  const stack = !wide && (fontScale > 1.2 || amountWidth(longest) > column - 8 ||
    amountWidth(available.length) > column - 42);
  const showClock = wide || stack || amountWidth(longest) <= column - 48;
  // The savings shortcut occupies the same space as the checking activity.
  const height = 22 + amounts.length * line + (stack ? 32 + line : 0);
  const minHeight = 24 + Math.ceil(fontScale * height);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={savingsOpen ? "Show checking" : `${label}. ${details}. Open Activity`}
      onPress={onPress}
      style={({ pressed }) => [
        s.activity, { paddingHorizontal: inset, minHeight },
        pressed && s.activityPressed,
      ]}
    >
      {savingsOpen ? (
        <View style={[s.row, { flex: 1, gap: 10 }]}>
          <Feather name="credit-card" size={18} color="#defff7" />
          <AppText style={s.sub}>Show checking</AppText>
        </View>
      ) : (
        <View style={s.activityMetrics}>
          {showClock && (
            <View style={s.activityIcon}>
              <Feather name="clock" size={18} color="#ffdc91" />
            </View>
          )}
          <View style={[s.activityValues, stack && s.activityStack]}>
            <View style={[s.activityMetric, !stack && { flex: 1 }]}>
              <AppText style={labelStyle}>Pending ({pendingCount})</AppText>
              {amounts.map((value) => (
                <AppText
                  key={value}
                  sensitive
                  style={[
                    s.activityAmount,
                    valueStyle,
                    { color: value === outgoing ? "#ffdc91" : "#9df5d8" },
                  ]}
                >
                  {value}
                </AppText>
              ))}
            </View>
            <View style={[
              s.activityMetric,
              !stack && { width: "50%", paddingLeft: showClock ? 6 : 28 },
            ]}>
              <AppText style={labelStyle}>Available</AppText>
              <AppText sensitive style={[s.activityAmount, valueStyle]}>{available}</AppText>
            </View>
          </View>
        </View>
      )}
      {wide && !savingsOpen && <AppText style={s.activityAction}>View activity</AppText>}
      <Feather name="chevron-right" size={19} color="#d4f4ef" />
    </Pressable>
  );
}

const shortDate = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });

/** Consume only the already scoped projection. Never run a second forecast on the dashboard. */
export function BalanceForecast({
  savingsOpen,
  compact,
}: {
  savingsOpen?: boolean;
  compact?: boolean;
}) {
  const { dashboardFinancialSnapshot: snapshot } =
    useDashboardFinancialSnapshot();
  const { user } = useAuth();
  const { activeHousehold } = useBudget();
  if (
    !isDashboardFinancialSnapshotReadyForScope(
      snapshot,
      user?.id,
      activeHousehold?.householdId,
      activeHousehold?.budgetId ?? null,
    )
  )
    return null;
  return (
    <ForecastPanel
      key={snapshot.key}
      days={snapshot.value.model.decisionForecastDays}
      title={savingsOpen ? "Checking forecast" : "Balance forecast"}
      compact={compact}
    />
  );
}

function ForecastPanel({
  days,
  title,
  compact,
}: {
  days: readonly PlotDay[];
  title: string;
  compact?: boolean;
}) {
  const c = useColors();
  const router = useRouter();
  const { hidden } = useMoneyPrivacy();
  const ranges = availableRanges(days);
  const [period, setPeriod] = useState(() =>
    Math.min(30, ranges[ranges.length - 1] ?? 0),
  );
  const [choose, setChoose] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [size, setSize] = useState(0);
  const window = useWindowDimensions();
  const wide = !compact && window.width >= 1024;
  const height = wide ? 201 : 138;
  const left = wide ? 55 : 43;
  const width = Math.max(1, size - left - 8);
  const chart =
    !hidden && size > 0 ? balancePlot(days, period, width, height) : null;
  const index = selected ?? chart?.selected ?? 0;
  const point = chart?.points[index];
  const lowest = chart?.points[chart.low];
  const route = (date?: string) =>
    date
      ? router.push({
          pathname: "/(tabs)/monthly",
          params: { openDate: date, openDateAt: String(Date.now()) },
        })
      : router.push("/(tabs)/monthly");
  const rangeTitle = period + (period === 1 ? " day" : " days");
  const link = {
    color: c.primary,
    fontSize: wide ? 14 : 12,
    fontWeight: "600" as const,
  };
  return (
    <View
      style={[
        s.panel,
        wide && { flexGrow: 1, justifyContent: "space-between" },
        {
          backgroundColor: c.card,
          borderColor: c.border,
          paddingHorizontal: wide ? 23 : 14,
        },
      ]}
    >
      <View
        style={[s.row, { justifyContent: "space-between", flexWrap: "wrap" }]}
      >
        <AppText
          accessibilityRole="header"
          style={{
            fontWeight: "700",
            color: c.foreground,
            fontSize: wide ? 20 : 17,
            letterSpacing: -0.5,
          }}
        >
          {title}
        </AppText>
        {period > 0 && !hidden && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Forecast range, " + rangeTitle}
            accessibilityState={{
              expanded: choose,
              disabled: ranges.length < 2,
            }}
            disabled={ranges.length < 2}
            onPress={() => setChoose(!choose)}
            style={[s.row, s.period, { borderColor: c.border }]}
          >
            <AppText
              style={{ color: c.foreground, fontSize: 12, fontWeight: "600" }}
            >
              {rangeTitle}
            </AppText>
            {ranges.length > 1 && (
              <Feather
                name={choose ? "chevron-up" : "chevron-down"}
                size={15}
                color={c.foreground}
              />
            )}
          </Pressable>
        )}
      </View>
      {choose && !hidden && (
        <View
          style={[
            s.row,
            { marginTop: 7, justifyContent: "flex-end", flexWrap: "wrap" },
          ]}
        >
          {ranges.map((n) => (
            <Pressable
              key={n}
              onPress={() => {
                setChoose(false);
                setSelected(null);
                setPeriod(n);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: n === period }}
              style={[
                s.period,
                {
                  borderColor: c.border,
                  backgroundColor: n === period ? c.secondary : c.card,
                },
              ]}
            >
              <AppText style={link}>
                {n} {n === 1 ? "day" : "days"}
              </AppText>
            </Pressable>
          ))}
        </View>
      )}
      {!hidden && days[0] ? <PurchasePreview start={days[0].date} /> : null}
      <View
        onLayout={(event) =>
          setSize(Math.round(event.nativeEvent.layout.width))
        }
        style={{
          height: height + 83,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        {chart && point ? (
          <Plot
            chart={chart}
            width={width}
            height={height}
            left={left}
            index={index}
            onSelect={setSelected}
            open={route}
          />
        ) : (
          <AppText style={{ color: c.mutedForeground }}>
            {hidden
              ? "Forecast hidden in Privacy Mode"
              : size > 0
                ? "No daily forecast available"
                : ""}
          </AppText>
        )}
      </View>
      <View style={[s.row, s.footer, { borderTopColor: c.border }]}>
        {lowest && chart ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              "Open " + period + "-day low, " +
              shortDate(lowest.date) +
              ", " +
              currency(lowest.balance)
            }
            onPress={() => route(lowest.date)}
            style={[s.row, { flex: 1, minHeight: 43, marginRight: 7 }]}
          >
            <AppText
              style={{ color: c.mutedForeground, fontSize: wide ? 13 : 11.5 }}
            >
              {period}-day low{" "}
              <AppText
                style={{
                  fontWeight: "700",
                  fontSize: wide ? 13 : 11.5,
                  color: lowest.balance < 0 ? c.destructive : c.foreground,
                }}
              >
                {currency(lowest.balance)}
              </AppText>{" "}
              on {shortDate(lowest.date)}
            </AppText>
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <Pressable
          onPress={() => route()}
          accessibilityRole="button"
          style={[s.row, { gap: 5, minHeight: 43 }]}
        >
          <AppText style={link}>Forecast</AppText>
          <Feather name="arrow-right" size={16} color={c.primary} />
        </Pressable>
      </View>
    </View>
  );
}

type PlotProps = {
  chart: NonNullable<ReturnType<typeof balancePlot>>;
  width: number;
  height: number;
  left: number;
  index: number;
  onSelect: (index: number) => void;
  open: (iso: string) => void;
};

function Plot({
  chart,
  width,
  height,
  left,
  index,
  onSelect,
  open,
}: PlotProps) {
  const c = useColors();
  const { points, line, axis } = chart;
  const current = points[index];
  const maximum = points.length - 1;
  const accent = c.isDark ? "#46d7be" : c.primary;
  const tooltip = shortDate(current.date) + "   " + currency(current.balance);
  const bubbleWidth = Math.min(
    width + left,
    Math.max(118, tooltip.length * 6.9 + 18),
  );
  const tickCount = Math.min(maximum, width > 385 ? 5 : width > 216 ? 3 : 2);
  const axisFormat = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  });
  const labels = axis.map((t) => axisFormat.format(t.value));
  const distinctLabels = new Set(labels).size === labels.length;
  const change = (i: number) => onSelect(Math.min(maximum, Math.max(0, i)));
  return (
    <View style={{ position: "absolute", left, top: 45, width, height }}>
      <Svg
        pointerEvents="none"
        width={width}
        height={height}
        style={{ overflow: "visible" }}
      >
        <Defs>
          <Fill id="lakeFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={accent} stopOpacity={0.19} />
            <Stop offset="1" stopColor={accent} stopOpacity={0.015} />
          </Fill>
        </Defs>
        {axis.map((t, i) => (
          <Line
            key={i}
            x1={0}
            x2={width}
            y1={t.y}
            y2={t.y}
            stroke={t.value === 0 ? c.mutedForeground : c.border}
            strokeDasharray="4 4"
          />
        ))}
        <Path d={line + " V" + height + " H0 Z"} fill="url(#lakeFill)" />
        <Path
          d={line}
          fill="none"
          stroke={accent}
          strokeWidth={2.75}
          strokeLinecap="round"
        />
        <Line
          x1={current.x}
          y1={current.y}
          x2={current.x}
          y2={height}
          stroke={accent}
          strokeDasharray="4 4"
        />
        <Circle
          cx={current.x}
          cy={current.y}
          r={6}
          stroke={c.card}
          fill={accent}
          strokeWidth={2}
        />
      </Svg>
      {axis.map((t, i) => {
        const value = distinctLabels
          ? labels[i]
          : t.value.toLocaleString("en-US", { maximumFractionDigits: 2 });
        return (
          <AppText
            key={i}
            numberOfLines={1}
            style={[
              s.tick,
              {
                top: t.y - 7,
                left: -left,
                width: left - 3,
                fontSize: Math.min(11, (left - 3) / (value.length * 0.62)),
                color: c.mutedForeground,
              },
            ]}
          >
            {value}
          </AppText>
        );
      })}
      {Array.from({ length: tickCount + 1 }, (_, i) => {
        const item =
          points[tickCount ? Math.round((maximum * i) / tickCount) : 0];
        return (
          <AppText
            key={i}
            style={[
              s.tick,
              {
                top: height + 11,
                left: item.x - (i === 0 ? 0 : i === tickCount ? 47 : 24),
                width: 48,
                textAlign:
                  i === 0 ? "left" : i === tickCount ? "right" : "center",
                color: c.mutedForeground,
              },
            ]}
          >
            {i === 0 ? "Today" : shortDate(item.date)}
          </AppText>
        );
      })}
      <View
        style={StyleSheet.absoluteFill}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Explore projected daily balances"
        accessibilityValue={{
          min: 1,
          max: points.length,
          now: index + 1,
          text: tooltip,
        }}
        accessibilityActions={[
          { name: "increment" },
          { name: "decrement" },
          { name: "activate" },
        ]}
        onAccessibilityAction={({ nativeEvent }) =>
          nativeEvent.actionName === "activate"
            ? open(current.date)
            : change(index + (nativeEvent.actionName === "increment" ? 1 : -1))
        }
        onTouchStart={
          Platform.OS === "web"
            ? undefined
            : (e) =>
                change(
                  nearestIndex(e.nativeEvent.locationX, width, points.length),
                )
        }
        onTouchMove={
          Platform.OS === "web"
            ? undefined
            : (e) =>
                change(
                  nearestIndex(e.nativeEvent.locationX, width, points.length),
                )
        }
        onPointerDown={
          Platform.OS === "web"
            ? (e) =>
                change(
                  nearestIndex(e.nativeEvent.offsetX, width, points.length),
                )
            : undefined
        }
        onPointerMove={
          Platform.OS === "web"
            ? (e) =>
                change(
                  nearestIndex(e.nativeEvent.offsetX, width, points.length),
                )
            : undefined
        }
        {...(Platform.OS === "web"
          ? {
              tabIndex: 0 as const,
              "aria-valuemin": 1,
              "aria-valuemax": points.length,
              "aria-valuenow": index + 1,
              "aria-valuetext": tooltip,
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "ArrowRight" || e.key === "ArrowUp")
                  change(index + 1);
                else if (e.key === "ArrowLeft" || e.key === "ArrowDown")
                  change(index - 1);
                else if (e.key === "End") change(maximum);
                else if (e.key === "Home") change(0);
                else if (e.key === "Enter") open(current.date);
                else return;
                e.preventDefault();
              },
            }
          : {})}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Open forecast for " + tooltip}
        onPress={() => open(current.date)}
        hitSlop={4}
        style={[
          s.tip,
          {
            top: current.y - 40,
            left: Math.min(
              width - bubbleWidth + 5,
              Math.max(-left, current.x - bubbleWidth / 2),
            ),
            width: bubbleWidth,
          },
        ]}
      >
        <AppText
          numberOfLines={1}
          style={{ fontSize: 11.5, color: "white", fontWeight: "600" }}
        >
          {tooltip}
        </AppText>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  hero: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: "#043641",
    borderRadius: 22,
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "center" },
  eye: {
    width: 42,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  stat: { minWidth: 0, minHeight: 44, justifyContent: "center", gap: 5 },
  sub: { fontWeight: "600", color: "#ffffff", fontSize: 14 },
  activity: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingVertical: 9, backgroundColor: "rgba(0, 22, 33, 0.32)",
    borderTopWidth: 1, borderTopColor: "rgba(212, 255, 245, 0.22)",
  },
  activityPressed: { backgroundColor: "rgba(0, 22, 33, 0.55)" },
  activityIcon: {
    width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(255, 212, 126, 0.13)",
  },
  activityMetrics: { flex: 1, maxWidth: 680, flexDirection: "row", alignItems: "center", gap: 10 },
  activityValues: { flex: 1, minWidth: 0, flexDirection: "row" },
  activityStack: { flexDirection: "column", gap: 10 },
  activityMetric: { minWidth: 0, gap: 2 },
  activityLabel: { color: "#d1ebe8", fontWeight: "500" },
  activityAmount: { color: "#fff", fontWeight: "700", letterSpacing: -0.3, fontVariant: ["tabular-nums"] },
  activityAction: { marginLeft: "auto", marginRight: 6, color: "#b1f6e4", fontSize: 14, fontWeight: "600" },
  panel: {
    width: "100%",
    minWidth: 0,
    borderRadius: 21,
    borderWidth: 1,
    paddingTop: 15,
    paddingBottom: 10,
  },
  footer: { borderTopWidth: 1, paddingTop: 5, justifyContent: "space-between" },
  period: {
    gap: 7,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 10,
    minHeight: 35,
    justifyContent: "center",
  },
  tick: {
    position: "absolute",
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
  tip: {
    position: "absolute",
    height: 30,
    borderRadius: 8,
    backgroundColor: "#11383b",
    alignItems: "center",
    justifyContent: "center",
  },
});
