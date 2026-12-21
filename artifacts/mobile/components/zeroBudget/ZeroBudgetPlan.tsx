import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlanViewSelector } from "@/components/PlanViewSelector";
import { PremiumBackdrop } from "@/components/PremiumBackdrop";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import type { CategoryPlanRow, ZeroBudgetSummary } from "@/lib/categoryPlanning";
import { BudgetCategories } from "./BudgetCategories";
import { BudgetEditor } from "./BudgetEditor";
import { BudgetSheet } from "./BudgetSheet";
import { DraftBar } from "./DraftBar";
import { MonthlyOverview } from "./MonthlyOverview";
import { type BudgetFilter, money } from "./presentation";

interface PlanProps {
  embedded: boolean;
  month: number;
  year: number;
  monthLabel: string;
  summary: ZeroBudgetSummary;
  rows: CategoryPlanRow[];
  overspentCount: number;
  overspentTotal: number;
  amounts: Record<string, number>;
  billAmounts: ReadonlyMap<string, number>;
  dirty: ReadonlySet<string>;
  saving: boolean;
  ready: boolean;
  error: string;
  message: string;
  canEdit: boolean;
  canEditCategory: (category: string) => boolean;
  viewer: boolean;
  conflict: boolean;
  repeat: boolean;
  onRepeat: (value: boolean) => void;
  onApply: (name: string, value: string) => void;
  onMove: (row: CategoryPlanRow) => void;
  onMonth: (delta: number) => void;
  onBack: () => void;
  onRetry: () => void;
  onIncome: () => void;
  onCopy: () => void;
  onReset: (onRestarted: () => void) => void;
  onDiscard: () => void;
  onSave: () => void;
  bank: React.ReactNode;
  move: React.ReactNode;
}

type Panel = "guide" | "options" | "destination" | { category: string } | null;

export function ZeroBudgetPlan(p: PlanProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const desktop = useDesktopExperience();
  const { width, height } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const contentY = useRef(0);
  const categoriesY = useRef(0);
  const [wide, setWide] = useState(desktop);
  const [panel, setPanel] = useState<Panel>(null);
  const [filter, setFilter] = useState<BudgetFilter>("all");
  const [search, setSearch] = useState<string | null>(null);
  const { leftToAssign, plannedIncome } = p.summary;
  const hasIncome = plannedIncome > 0;
  const count = p.dirty.size;
  const bottom = desktop ? 0 : insets.bottom + 92;
  const accent = c.isDark ? "#60dfca" : c.primary;
  const editing =
    panel && typeof panel === "object"
      ? p.rows.find((r) => r.category === panel.category && p.canEditCategory(r.category))
      : undefined;
  const close = () => setPanel(null);
  useEffect(() => {
    if (!p.ready || (panel && panel !== "guide" && (!p.canEdit || (typeof panel === "object" && !editing))))
      setPanel(null);
  }, [panel, p.ready, p.canEdit, editing]);

  const jumpToCategories = (nextFilter: BudgetFilter = "all") => {
    setPanel(null);
    setFilter(nextFilter);
    setSearch(null);
    scroll.current?.scrollTo({ y: Math.max(0, contentY.current + categoriesY.current - 8), animated: true });
  };
  const action = (
    icon: React.ComponentProps<typeof Feather>["name"],
    title: string,
    description: string,
    onPress: () => void,
    options: { disabled?: boolean; warn?: boolean; label?: string } = {},
  ) => {
    const color = options.warn ? c.destructive : accent;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={options.label ?? title}
        disabled={options.disabled}
        onPress={onPress}
        style={({ pressed }) => [s.action, { opacity: options.disabled ? 0.55 : pressed ? 0.7 : 1 }]}
      >
        <View style={[s.icon, { backgroundColor: color + "16" }]}>
          <Feather name={icon} size={19} color={color} />
        </View>
        <View style={s.flex}>
          <Text style={[s.strong, { color: options.warn ? c.destructive : c.foreground }]}>{title}</Text>
          <Text style={[s.note, { color: c.mutedForeground }]}>{description}</Text>
        </View>
        {!options.disabled && <Feather name="chevron-right" size={17} color={c.mutedForeground} />}
      </Pressable>
    );
  };

  const needsAttention = p.overspentCount > 0;
  const alert = p.conflict
    ? "Your saved budget changed. Reload it before saving your edits."
    : p.error
      ? p.error
      : !p.ready
        ? "Loading saved budgets…"
        : count
          ? ""
          : p.message;
  const leftLabel =
    leftToAssign < 0 ? "Over income by " + money(-leftToAssign) : money(leftToAssign) + " left to budget";
  const titleSize = width < 365 ? 22 : 27;
  const padding = desktop ? 24 : width < 370 ? 12 : wide ? 28 : 16;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: c.background, paddingTop: desktop ? 12 : insets.top }}
    >
      <PremiumBackdrop variant="green" />
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        onLayout={(e) => setWide(desktop || e.nativeEvent.layout.width >= 835)}
        contentContainerStyle={[
          s.page,
          {
            maxWidth: desktop ? 1800 : wide ? 1160 : 680,
            paddingHorizontal: padding,
            paddingBottom: p.ready && count && !p.viewer ? 20 : bottom + 24,
          },
        ]}
      >
        <View style={[s.header, desktop && s.toolbar]}>
          {!p.embedded && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={p.onBack}
              style={[s.icon, { backgroundColor: c.card }]}
            >
              <Feather name="arrow-left" color={c.foreground} size={21} />
            </Pressable>
          )}
          <View style={s.flex}>
            {p.embedded ? (
              <PlanViewSelector textStyle={{ fontSize: titleSize }} switchBlocked={Boolean(count || p.saving)} />
            ) : (
              <Text accessibilityRole="header" style={[s.title, { fontSize: titleSize, color: c.foreground }]}>
                Zero Budget
              </Text>
            )}
            {desktop && <Text style={[s.note, { color: c.mutedForeground }]}>Assign your income and track spending by category.</Text>}
          </View>
          {desktop && !p.viewer && (
            <Pressable
              accessibilityRole="button"
              disabled={!p.canEdit}
              onPress={() => setPanel("destination")}
              style={({ pressed }) => [s.guide, s.toolButton, { backgroundColor: c.primary, borderColor: c.primary, opacity: !p.canEdit ? 0.5 : pressed ? 0.7 : 1 }]}
            >
              <Feather name="repeat" size={15} color={c.primaryForeground} />
              <Text style={[s.guideText, { color: c.primaryForeground }]}>Move money</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="How Zero Budget works"
            disabled={!p.ready}
            accessibilityState={{ disabled: !p.ready }}
            onPress={() => setPanel("guide")}
            style={({ pressed }) => [
              s.guide,
              desktop && s.toolButton,
              { backgroundColor: c.card, borderColor: c.border, opacity: !p.ready ? 0.45 : pressed ? 0.6 : 1 },
            ]}
          >
            <Feather name="book-open" size={17} color={accent} />
            {(width > 365 || p.viewer) && <Text style={[s.guideText, { color: c.foreground }]}>Guide</Text>}
          </Pressable>
          {!p.viewer && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Budget options"
              disabled={!p.canEdit}
              onPress={() => setPanel("options")}
              style={({ pressed }) => [
                s.icon,
                desktop && s.toolButton,
                {
                  borderWidth: 1,
                  backgroundColor: c.card,
                  borderColor: c.border,
                  opacity: !p.canEdit ? 0.45 : pressed ? 0.7 : 1,
                },
              ]}
            >
              <Feather name="more-horizontal" size={22} color={c.foreground} />
            </Pressable>
          )}
        </View>
        {!!alert && (
          <View style={[s.notice, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text
              accessibilityLiveRegion="polite"
              style={[s.note, { flex: 1, color: p.conflict || p.error ? c.warning : c.foreground }]}
            >
              {alert}
            </Text>
            {(p.conflict || p.error) && (
              <Pressable accessibilityRole="button" onPress={p.onRetry} style={s.retry}>
                <Text style={[s.guideText, { color: accent }]}>
                  {p.conflict ? "Reload saved budgets" : "Retry loading budgets"}
                </Text>
              </Pressable>
            )}
          </View>
        )}
        {p.viewer && (
          <Text style={[s.note, { color: c.mutedForeground }]}>
            View only · A household editor can update the budget.
          </Text>
        )}
        {p.ready && (
          <View
            onLayout={(e) => {
              contentY.current = e.nativeEvent.layout.y;
            }}
            style={{ flexDirection: desktop ? "row-reverse" : wide ? "row" : "column", alignItems: "flex-start", gap: desktop ? 18 : wide ? 22 : 15 }}
          >
            <View style={desktop ? s.summaryRail : { width: wide ? "40%" : "100%", gap: 12 }}>
              <MonthlyOverview
                summary={p.summary}
                month={p.month}
                year={p.year}
                monthLabel={p.monthLabel}
                saving={p.saving}
                canEdit={p.canEdit}
                changeMonth={p.onMonth}
                onIncome={p.onIncome}
              />
              {!hasIncome && !p.viewer ? (
                <View style={[s.tip, { backgroundColor: c.card, borderColor: c.border }]}>
                  {action("plus", "Add income", "Start with what you expect to earn this month.", p.onIncome, {
                    disabled: !p.canEdit,
                  })}
                </View>
              ) : leftToAssign < 0 ? (
                <View style={[s.tip, { backgroundColor: c.warning + "0d", borderColor: c.warning + "45" }]}>
                  {action(
                    "sliders",
                    "Adjust your plan",
                    `Reduce category amounts by ${money(-leftToAssign)} to fit your income.`,
                    () => jumpToCategories(),
                  )}
                </View>
              ) : !p.viewer && (wide || p.summary.assigned === 0) ? (
                <View style={[s.tip, { backgroundColor: c.card, borderColor: c.border }]}>
                  {action(
                    leftToAssign === 0 ? "check" : "target",
                    leftToAssign === 0 ? "Every dollar has a job" : "Plan your month",
                    leftToAssign === 0
                      ? "All income is assigned. Track spending by category."
                      : "Give each dollar a job until you have $0 left to budget.",
                    () => setPanel("guide"),
                  )}
                </View>
              ) : null}
              {needsAttention && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Show overspent categories"
                  onPress={() => jumpToCategories("over")}
                  style={({ pressed }) => [
                    s.notice,
                    {
                      borderColor: c.warning + "44",
                      backgroundColor: c.warning + "10",
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <Feather name="alert-circle" size={18} color={c.warning} />
                  <Text style={[s.guideText, { flex: 1, color: c.warning }]}>
                    {p.overspentCount} {p.overspentCount === 1 ? "category" : "categories"} over by{" "}
                    {money(p.overspentTotal)}
                  </Text>
                  <Feather name="chevron-right" size={17} color={c.warning} />
                </Pressable>
              )}
              {p.bank}
            </View>
            <View
              onLayout={(e) => {
                categoriesY.current = e.nativeEvent.layout.y;
              }}
              style={wide ? s.flex : { width: "100%" }}
            >
              <BudgetCategories
                desktop={desktop}
                rows={p.rows}
                amounts={p.amounts}
                filter={filter}
                onFilter={setFilter}
                search={search}
                onSearch={setSearch}
                canEdit={p.canEdit}
                canEditCategory={p.canEditCategory}
                dirty={p.dirty}
                onEdit={(row) => setPanel({ category: row.category })}
              />
            </View>
          </View>
        )}
      </ScrollView>
      {p.ready && count > 0 && !p.viewer ? (
        <DraftBar
          count={count}
          left={leftToAssign}
          repeat={p.repeat}
          saving={p.saving}
          canSave={p.canEdit}
          bottom={height < 450 && !desktop ? Math.min(bottom, height * 0.24) : bottom}
          wide={wide}
          month={p.monthLabel}
          changeRepeat={p.onRepeat}
          save={p.onSave}
          discard={p.onDiscard}
          message={p.saving || p.conflict ? "" : p.message}
        />
      ) : null}
      {p.ready && panel === "guide" && (
        <BudgetSheet
          title="Plan your month"
          subtitle="The goal is $0 left to budget. Your bank balance can still be positive."
          onClose={close}
        >
          {action(
            "trending-up",
            "1. Check your income",
            hasIncome
              ? money(plannedIncome) + " planned for " + p.monthLabel + "."
              : "Start with your take-home pay for the month.",
            () => {
              close();
              p.onIncome();
            },
            { disabled: !p.canEdit },
          )}
          {action(
            "pie-chart",
            "2. Set category amounts",
            "Start with bills, then plan groceries, savings and other spending. Tap any category to edit it.",
            () => jumpToCategories(),
          )}
          {action(
            "target",
            "3. Balance your plan",
            !hasIncome
              ? "Add income first, then assign it until you have $0 left to budget."
              : leftLabel +
                  ". " +
                  (leftToAssign < 0
                    ? "Lower a category amount to stay within your income."
                    : leftToAssign > 0
                      ? "Assign the rest where you need it most."
                      : "All planned income is assigned."),
            () => jumpToCategories(),
          )}
          <View style={[s.tip, { paddingVertical: 13, borderColor: c.border, backgroundColor: c.muted }]}>
            <Text style={[s.note, { color: c.foreground }]}>
              Tap Apply amount to preview each edit. Choose This month only or Every month, then tap Save changes.
            </Text>
          </View>
        </BudgetSheet>
      )}
      {panel === "options" && p.canEdit && (
        <BudgetSheet title="Budget options" subtitle={p.monthLabel} onClose={close}>
          {action(
            "trending-up",
            hasIncome ? "Review income" : "Add income",
            "Update expected pay and other income.",
            () => {
              close();
              p.onIncome();
            },
          )}
          {action("repeat", "Move money", "Choose the category that needs more money.", () =>
            setPanel("destination"),
          )}
          {action(
            "copy",
            "Copy previous month",
            count ? "Save or discard your edits first." : "Use last month’s saved amounts for this month.",
            () => {
              close();
              p.onCopy();
            },
            { disabled: count > 0 },
          )}
          {action(
            "rotate-ccw",
            "Start over",
            "Start a new draft with all category amounts at zero.",
            () => {
              close();
              p.onReset(() => {
                setFilter("all");
                setSearch(null);
              });
            },
            { warn: true, label: `Start over ${p.monthLabel} budget` },
          )}
        </BudgetSheet>
      )}
      {panel === "destination" && p.canEdit && (
        <BudgetSheet title="Move money" subtitle="Which category needs more money?" onClose={close}>
          {p.rows
            .filter((row) => p.canEditCategory(row.category))
            .map((row) => (
              <View key={row.category}>
                {action(
                  "arrow-down-left",
                  row.category,
                  money(Math.abs(row.remaining)) + (row.remaining < 0 ? " over" : " left"),
                  () => {
                    close();
                    p.onMove(row);
                  },
                )}
              </View>
            ))}
        </BudgetSheet>
      )}
      {editing && p.canEdit && (
        <BudgetEditor
          key={JSON.stringify([
            editing.category,
            Object.hasOwn(p.amounts, editing.category) ? p.amounts[editing.category] : null,
          ])}
          row={editing}
          initialValue={Object.hasOwn(p.amounts, editing.category) ? p.amounts[editing.category]!.toFixed(2) : ""}
          billTotal={p.billAmounts.get(editing.category) ?? 0}
          unassigned={leftToAssign}
          monthLabel={p.monthLabel}
          onApply={(value) => {
            p.onApply(editing.category, value);
            close();
          }}
          onMove={() => {
            close();
            p.onMove(editing);
          }}
          onClose={close}
        />
      )}
      {p.move}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  toolbar: { marginBottom: 4 },
  toolButton: { borderRadius: 11, minHeight: 40, height: 40 },
  summaryRail: { width: "35%", minWidth: 286, maxWidth: 428, gap: 12 },
  page: { width: "100%", alignSelf: "center", paddingTop: 10, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { letterSpacing: -0.8, fontFamily: "Inter_800ExtraBold" },
  flex: { flex: 1, minWidth: 0, gap: 3 },
  guide: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 16,
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  guideText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  icon: { width: 44, height: 44, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  notice: {
    minHeight: 49,
    borderRadius: 16,
    paddingVertical: 9,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: 1,
  },
  tip: { paddingHorizontal: 13, paddingVertical: 9, borderWidth: 1, borderRadius: 18 },
  retry: { justifyContent: "center", minHeight: 44, flexShrink: 1 },
  action: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54 },
  strong: { fontFamily: "Inter_700Bold", fontSize: 16, letterSpacing: -0.25 },
  note: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19 },
});
