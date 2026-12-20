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
          ? "Tap a category to set its amount or move money."
          : "See how much you’ve spent in each category.";
  return (
    <View style={[s.panel, { backgroundColor: c.card, borderColor: c.border }]}>
      <View style={s.heading}>
        <Text accessibilityRole="header" style={[s.headingText, { color: c.foreground }]}>
          Categories
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={search == null ? "Search categories" : "Close category search"}
          style={({ pressed }) => [s.searchButton, { backgroundColor: pressed ? c.muted : "transparent" }]}
          onPress={() => onSearch(search == null ? "" : null)}
        >
          <Feather name={search == null ? "search" : "x"} size={20} color={c.foreground} />
        </Pressable>
      </View>
      {search == null ? (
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
      <View style={[s.filters, { backgroundColor: c.muted }]}>
        {filters.map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === id }}
            onPress={() => onFilter(id)}
            style={({ pressed }) => [
              s.filter,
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
        const detail = empty ? (changed ? "Draft" : "") : money(spent) + " spent of " + money(budgeted);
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
              {(budgeted > 0 || spent > 0) && !hidden && (
                <View style={[s.track, { backgroundColor: c.border }]}>
                  <View
                    style={[
                      s.fill,
                      {
                        backgroundColor: color,
                        width: `${budgeted ? Math.min(100, (spent / budgeted) * 100) : 100}%`,
                      },
                    ]}
                  />
                </View>
              )}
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
