import Feather from "@expo/vector-icons/Feather";
import React, { useMemo } from "react";
import { StyleSheet } from "react-native";
import { MerchantBadge } from "@/components/MerchantBadge";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyTextInput as TextInput,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import { useColors } from "@/hooks/useColors";
import type { CategoryPlanRow } from "@/lib/categoryPlanning";
import { type BudgetFilter, money, visibleBudgetRows } from "./presentation";

interface CategoryProps {
  desktop?: boolean;
  rows: CategoryPlanRow[];
  amounts: Readonly<Record<string, number>>;
  filter: BudgetFilter;
  search: string | null;
  dirty: ReadonlySet<string>;
  canEdit: boolean;
  canEditCategory: (name: string) => boolean;
  onEdit: (row: CategoryPlanRow) => void;
  onFilter: (filter: BudgetFilter) => void;
  onSearch: (search: string | null) => void;
}

const filters = [
  ["all", "All"],
  ["over", "Over"],
  ["watch", "Watch"],
  ["available", "Available"],
] as const;

export function BudgetCategories({
  desktop = false,
  rows,
  amounts,
  filter,
  search,
  dirty,
  canEdit,
  canEditCategory,
  onEdit,
  onFilter,
  onSearch,
}: CategoryProps) {
  const c = useColors();
  const { hidden } = useMoneyPrivacy();
  const visible = useMemo(() => visibleBudgetRows(rows, filter, search ?? ""), [rows, filter, search]);
  const teal = c.isDark ? "#60dfca" : "#007668";
  const hint =
    filter === "over"
      ? "Spending is higher than the amount planned."
      : filter === "watch"
        ? "These categories have used about 85% or more."
        : canEdit
          ? desktop ? "Select a category to edit its budget." : "Tap a category to set its amount or move money."
          : "See how much you’ve spent in each category.";
  return (
    <View style={[s.panel, desktop && s.desktopPanel, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={s.heading}>
        <Text accessibilityRole="header" style={[s.headingText, { color: c.foreground }]}>
          Categories
        </Text>
        {desktop ? (
          <View style={[s.searchBox, { borderColor: c.border, backgroundColor: c.background }]}>
            <Feather name="search" size={15} color={c.mutedForeground} />
            <TextInput
              accessibilityLabel="Find a category"
              autoCorrect={false}
              value={search ?? ""}
              onChangeText={onSearch}
              placeholder="Find a category"
              placeholderTextColor={c.mutedForeground}
              style={[s.searchField, { color: c.foreground }]}
            />
            {!!search && <Pressable accessibilityRole="button" accessibilityLabel="Clear category search" onPress={() => onSearch(null)}>
              <Feather name="x" size={16} color={c.mutedForeground} />
            </Pressable>}
          </View>
        ) : <Pressable
          accessibilityRole="button"
          accessibilityLabel={search == null ? "Search categories" : "Close category search"}
          style={({ pressed }) => [s.searchButton, { backgroundColor: pressed ? c.muted : "transparent" }]}
          onPress={() => onSearch(search == null ? "" : null)}
        >
          <Feather name={search == null ? "search" : "x"} size={20} color={c.foreground} />
        </Pressable>}
      </View>
      {desktop || search == null ? (
        <Text style={[s.hint, { color: c.mutedForeground }]}>{hint}</Text>
      ) : (
        <TextInput
          accessibilityLabel="Find a category"
          autoFocus
          autoCorrect={false}
          value={search}
          onChangeText={onSearch}
          placeholder="Find a category"
          placeholderTextColor={c.mutedForeground}
          style={[s.input, { color: c.foreground, backgroundColor: c.muted, borderColor: c.border }]}
        />
      )}
      <View style={[s.filters, desktop && s.desktopFilters, { backgroundColor: c.muted }]}>
        {filters.map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === id }}
            onPress={() => onFilter(id)}
            style={({ pressed }) => [
              s.filter,
              desktop && s.desktopFilter,
              {
                backgroundColor: filter === id ? c.primary : "transparent",
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[s.filterText, { color: filter === id ? c.primaryForeground : c.mutedForeground }]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {desktop && !!visible.length && (
        <View style={[s.columns, s.columnHead, { borderColor: c.border, backgroundColor: c.background }]}>
          {["Category", "Budget", "Spent", "Remaining"].map((title, index) => (
            <Text key={title} style={[s.columnTitle, index === 0 ? s.category : index === 3 ? s.actionColumn : s.amountColumn, { color: c.mutedForeground }]}>
              {title}
            </Text>
          ))}
        </View>
      )}
      {visible.length === 0 && (
        <View style={s.empty}>
          <Feather name={search ? "search" : "check-circle"} color={teal} size={26} />
          <Text style={[s.emptyTitle, { color: c.foreground }]}>
            {search
              ? "No matching categories"
              : filter === "over"
                ? "No categories over budget"
                : filter === "watch"
                  ? "Nothing to watch right now"
                  : "No categories here yet"}
          </Text>
          {filter !== "all" || search ? (
            <Pressable
              accessibilityRole="button"
              style={s.filter}
              onPress={() => {
                onFilter("all");
                onSearch(null);
              }}
            >
              <Text style={[s.name, { color: teal }]}>Show all categories</Text>
            </Pressable>
          ) : (
            <Text style={[s.meta, { color: c.mutedForeground }]}>Manage categories in Settings.</Text>
          )}
        </View>
      )}
      {visible.map((row, index) => {
        const { category, spent, budgeted, remaining, status } = row;
        const historical = !canEditCategory(category);
        const editable = canEdit && !historical;
        const color = status === "over" ? c.destructive : status === "watch" ? c.warning : teal;
        const empty = !budgeted && !spent && !Object.hasOwn(amounts, category);
        const changed = dirty.has(category);
        const amount =
          status === "over"
            ? money(-remaining) + " over"
            : empty
              ? editable
                ? "Set budget"
                : "No budget"
              : money(remaining) + " left";
        const reserve = row.snowballReserve ? money(row.snowballReserve) + " set aside for snowball" : "";
        const detail = empty ? (changed ? "Draft" : "")
          : money(spent) + " spent of " + money(budgeted) + (reserve ? " · " + reserve : "");
        const usage = (budgeted > 0 || spent > 0) && !hidden && (
          <View style={[s.track, { backgroundColor: c.border }]}>
            <View style={[s.fill, { backgroundColor: color, width: `${budgeted ? Math.min(100, (spent / budgeted) * 100) : 100}%` }]} />
          </View>
        );
        if (desktop) {
          return (
            <Pressable
              key={category}
              disabled={!editable}
              accessibilityRole={editable ? "button" : undefined}
              accessibilityLabel={editable ? "Edit budget for " + category : undefined}
              accessibilityHint={editable ? [amount, detail].filter(Boolean).join(". ") : undefined}
              onPress={() => onEdit(row)}
              style={({ pressed }) => [s.columns, { borderTopWidth: index ? 1 : 0, borderColor: c.border, backgroundColor: pressed ? c.muted : "transparent" }]}
            >
              <View style={[s.category, s.categoryCell]}>
                <MerchantBadge category={category} name={category} size={32} fallbackIcon="tag" fallbackBackground="#ede8ff" fallbackColor="#6b50ad" />
                <View style={s.rowContent}>
                  <Text style={[s.cellText, { color: c.foreground }]}>{category}</Text>
                  {historical || changed ? <Text style={[s.tag, { color: historical ? c.mutedForeground : teal }]}>{historical ? "Past category" : "Draft"}</Text> : null}
                  {usage}
                  {reserve ? <Text sensitive style={[s.meta, { color: c.mutedForeground }]}>{reserve}</Text> : null}
                </View>
              </View>
              <Text style={[s.amountColumn, s.cellText, { color: c.foreground }]}>{empty ? "—" : money(budgeted)}</Text>
              <Text style={[s.amountColumn, s.cellText, { color: c.mutedForeground }]}>{empty ? "—" : money(spent)}</Text>
              <View style={[s.actionColumn, s.actionCell]}>
                <Text style={[s.cellText, { flexShrink: 1, textAlign: "right", color: empty && !editable ? c.mutedForeground : color }]}>
                  {empty || status === "over" ? amount : money(remaining)}
                </Text>
                {editable && <Feather name="chevron-right" size={14} color={c.mutedForeground} />}
              </View>
            </Pressable>
          );
        }
        return (
          <Pressable
            key={category}
            accessibilityRole={editable ? "button" : undefined}
            accessibilityLabel={editable ? "Edit budget for " + category : undefined}
            accessibilityHint={editable ? [amount, detail].filter(Boolean).join(". ") : undefined}
            disabled={!editable}
            onPress={() => onEdit(row)}
            style={({ pressed }) => [
              s.row,
              {
                borderTopWidth: index ? 1 : 0,
                borderTopColor: c.border,
                backgroundColor: pressed ? c.muted : "transparent",
              },
            ]}
          >
            <MerchantBadge
              category={category}
              name={category}
              size={38}
              fallbackIcon="tag"
              fallbackBackground="#ede8ff"
              fallbackColor="#6b50ad"
            />
            <View style={s.rowContent}>
              <View style={s.line}>
                <Text style={[s.name, { color: c.foreground }]}>{category}</Text>
                <Text style={[s.value, { color: empty && !editable ? c.mutedForeground : color }]}>{amount}</Text>
              </View>
              {usage}
              {detail || historical ? (
                <View style={s.line}>
                  {!!detail && <Text style={[s.meta, { color: c.mutedForeground }]}>{detail}</Text>}
                  {historical ? (
                    <Text style={[s.meta, { color: c.mutedForeground }]}>Past category</Text>
                  ) : changed && !empty ? (
                    <Text style={[s.tag, { color: teal }]}>Draft</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
            {editable && <Feather name="chevron-right" size={16} color={c.mutedForeground} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  desktopPanel: { paddingTop: 15, borderRadius: 16, overflow: "hidden" },
  searchBox: { width: "45%", maxWidth: 256, marginRight: 10, flexDirection: "row", alignItems: "center", paddingHorizontal: 11, gap: 7, borderWidth: 1, borderRadius: 10 },
  searchField: { flex: 1, minWidth: 0, minHeight: 36, fontFamily: "Inter_500Medium", fontSize: 13 },
  desktopFilters: { marginHorizontal: 16, marginBottom: 14, borderRadius: 11, alignSelf: "flex-start" },
  desktopFilter: { minHeight: 31, borderRadius: 8, paddingHorizontal: 15 },
  columns: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  columnHead: { borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 10 },
  columnTitle: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  category: { flex: 1.8, minWidth: 0 },
  categoryCell: { flexDirection: "row", gap: 9, alignItems: "center" },
  amountColumn: { flex: 1, minWidth: 0, textAlign: "right" },
  actionColumn: { flex: 1.45, minWidth: 0, textAlign: "right" },
  actionCell: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 3 },
  cellText: { fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 18, fontVariant: ["tabular-nums"] },
  panel: { paddingVertical: 7, borderRadius: 22, borderWidth: 1, minWidth: 0 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 6,
  },
  headingText: { flexShrink: 1, fontSize: 21, letterSpacing: -0.7, fontFamily: "Inter_800ExtraBold" },
  hint: { marginHorizontal: 16, fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19 },
  searchButton: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  input: {
    minHeight: 46,
    borderWidth: 1,
    fontSize: 16,
    borderRadius: 13,
    paddingHorizontal: 12,
    marginHorizontal: 12,
    fontFamily: "Inter_500Medium",
  },
  filters: {
    marginHorizontal: 11,
    marginTop: 12,
    marginBottom: 4,
    flexDirection: "row",
    flexWrap: "wrap",
    padding: 3,
    borderRadius: 15,
  },
  filter: {
    minWidth: 44,
    minHeight: 40,
    borderRadius: 12,
    paddingHorizontal: 7,
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 14, paddingVertical: 15 },
  rowContent: { minWidth: 0, flex: 1, gap: 7 },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 3,
  },
  name: { fontFamily: "Inter_700Bold", fontSize: 15, letterSpacing: -0.25, maxWidth: "100%" },
  value: { fontFamily: "Inter_700Bold", fontSize: 14, letterSpacing: -0.3, maxWidth: "100%" },
  meta: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 17, flexShrink: 1 },
  tag: { fontFamily: "Inter_700Bold", fontSize: 12 },
  track: { width: "100%", height: 5, borderRadius: 9 },
  fill: { height: 5, borderRadius: 9 },
  empty: { padding: 23, alignItems: "center", gap: 9 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 15, textAlign: "center" },
});
