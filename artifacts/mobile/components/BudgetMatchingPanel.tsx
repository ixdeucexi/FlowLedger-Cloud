import React from "react";
import Feather from "@expo/vector-icons/Feather";
import { StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { MerchantBadge } from "@/components/MerchantBadge";
import { useColors } from "@/hooks/useColors";
import type { BudgetMatchingTab } from "@/lib/budgetMatching";

type PendingRow = { id: string; name: string; category?: string; logoRef?: string | null; amount: string; date: string; account: string; status?: string; bucket?: string; unavailable: boolean };
type Props = {
  expanded: boolean;
  onToggle: () => void;
  accountLabel?: string;
  tab: BudgetMatchingTab;
  onTabChange: (tab: BudgetMatchingTab) => void;
  pending: PendingRow[];
  pendingCount: number;
  postedCount: number;
  matchingCount?: number;
  autoMatchedCount: number;
  ready: boolean;
  canEdit: boolean;
  canAssignBucket: boolean;
  onOpenPending: (id: string) => void;
  onAssignBucket: (id: string) => void;
  accountPicker: React.ReactNode;
  children: React.ReactNode;
};

/** The disclosure and its tabs never navigate away from the monthly draft. */
export function BudgetMatchingPanel({
  expanded, onToggle, accountLabel, tab, onTabChange, pending, pendingCount, postedCount,
  autoMatchedCount, matchingCount = 0, ready, canEdit, canAssignBucket, onOpenPending, onAssignBucket, accountPicker, children,
}: Props) {
  const c = useColors();
  const teal = c.isDark ? "#54d7c1" : "#006e61";
  const summary = !ready ? "Loading activity…"
    : pendingCount || postedCount ? `${pendingCount} pending · ${postedCount} to review`
      : matchingCount ? "Matching…" : "Nothing to review";
  const matched = ready && autoMatchedCount > 0 ? `${autoMatchedCount} auto-matched` : "";
  return (
    <View style={[styles.panel, { borderColor: c.border, backgroundColor: c.card }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Bank activity"
        accessibilityHint={[summary, matched, ready && accountLabel].filter(Boolean).join(". ")}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        onPress={onToggle}
        style={({ pressed }) => [styles.header, { opacity: pressed ? 0.75 : 1 }]}
      >
        <View style={[styles.icon, { backgroundColor: teal + "1A" }]}>
          <Feather name="repeat" size={18} color={teal} />
        </View>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: c.foreground }]}>Bank activity</Text>
          <View style={styles.summary}>
            <Text style={[styles.copy, { color: c.mutedForeground }]}>{summary}</Text>
            {matched ? <Text style={[styles.copy, { color: teal }]}>{matched}</Text> : null}
          </View>
          {ready && accountLabel && !expanded ? <Text style={[styles.copy, { color: c.mutedForeground }]}>{accountLabel}</Text> : null}
        </View>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={19} color={c.mutedForeground} />
      </Pressable>
      {expanded && ready ? (
        <View style={[styles.content, { borderColor: c.border }]}>
          {accountPicker}
          <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: c.muted }]}>
            {(["pending", "posted"] as const).map(value => (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityLabel={`Show ${value} budget activity`}
                accessibilityState={{ selected: tab === value }}
                aria-selected={tab === value}
                onPress={() => onTabChange(value)}
                style={[styles.tab, { backgroundColor: tab === value ? c.primary : "transparent" }]}
              >
                <Text style={[styles.tabText, { color: tab === value ? c.primaryForeground : c.foreground }]}>
                  {value === "pending" ? "Pending" : "Posted"} ({value === "pending" ? pendingCount : postedCount})
                </Text>
              </Pressable>
            ))}
          </View>
          {tab === "posted" ? children : <>
            {pending.length ? <>
              <Text style={[styles.copy, { color: c.mutedForeground }]}>
                {!canEdit ? "A household editor can match pending payments."
                  : canAssignBucket ? "Match a payment now. It counts toward spending once your bank posts it."
                    : "Payments count toward spending once your bank posts them."}
              </Text>
              {pending.map(row => (
                <View key={row.id} style={[styles.pending, { borderColor: c.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${row.status ? "View pending match for" : "Match pending payment"} ${row.name}`}
                    accessibilityState={{ disabled: !canEdit || row.unavailable }}
                    disabled={!canEdit || row.unavailable}
                    onPress={() => onOpenPending(row.id)}
                    style={({ pressed }) => [styles.row, { opacity: pressed ? 0.75 : 1 }]}
                  >
                    <MerchantBadge transaction name={row.name} category={row.category} logoRef={row.logoRef} size={30} />
                    <View style={styles.rowCopy}>
                      <Text style={[styles.name, { color: c.foreground }]}>{row.name}</Text>
                      <Text style={[styles.copy, { color: c.mutedForeground }]}>{row.date} · {row.account}</Text>
                      {row.bucket || row.status ? (
                        <Text style={[styles.copy, { color: teal }]}>{row.bucket ? `Bucket · ${row.bucket}` : row.status}</Text>
                      ) : null}
                    </View>
                    <View style={styles.rowAmount}>
                      <Text style={[styles.amount, { color: c.foreground }]}>{row.amount}</Text>
                      {canEdit && !row.unavailable ? <Feather name="chevron-right" size={16} color={c.mutedForeground} /> : null}
                    </View>
                  </Pressable>
                  {canEdit && canAssignBucket && !row.unavailable && (!row.status || row.bucket) && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={row.bucket ? `Change bucket for ${row.name}` : `Assign to bucket for ${row.name}`}
                      onPress={() => onAssignBucket(row.id)}
                      style={({ pressed }) => [styles.bucket, { backgroundColor: teal + "16", opacity: pressed ? 0.75 : 1 }]}
                    >
                      <Feather name="archive" size={16} color={teal} />
                      <Text style={[styles.name, { color: teal }]}>{row.bucket ? "Change bucket" : "Assign to bucket"}</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </> : <Text style={[styles.copy, { color: c.mutedForeground }]}>No pending payments for this month and account.</Text>}
          </>}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14 },
  icon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  heading: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  summary: { flexDirection: "row", flexWrap: "wrap", columnGap: 10 },
  copy: { flexShrink: 1, fontSize: 12, lineHeight: 17, fontFamily: "Inter_500Medium" },
  content: { borderTopWidth: 1, gap: 12, paddingVertical: 14 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 4, padding: 4, borderRadius: 15 },
  tab: { flexGrow: 1, flexBasis: 96, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  tabText: { fontSize: 13, textAlign: "center", fontFamily: "Inter_700Bold" },
  pending: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 44, flexWrap: "wrap" },
  rowCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 130, minWidth: 0, gap: 3 },
  rowAmount: { marginLeft: "auto", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6 },
  bucket: { maxWidth: "100%", minHeight: 44, alignSelf: "flex-start", flexDirection: "row", gap: 7, alignItems: "center", paddingHorizontal: 14, borderRadius: 12 },
  name: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_700Bold" },
  amount: { flexShrink: 1, fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
});
