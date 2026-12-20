import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { StyleSheet } from "react-native";
import { BucketThumbnail } from "@/components/BucketVisual";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";

type Props = {
  title: string;
  type: "bill" | "debt" | "manual" | "bucket";
  bucketId?: string;
  dateLabel?: string;
  pendingAmount: number;
  postedAmount: number;
  note?: string;
  available: boolean;
  canEdit: boolean;
  approving: boolean;
  actionLabel?: string;
  onApprove: () => void;
  onChange?: () => void;
};

const money = (value: number) => Math.abs(value).toLocaleString("en-US", { style: "currency", currency: "USD" });
const types = { bill: "Bill", debt: "Debt payment", manual: "Manual transaction", bucket: "Spending bucket" };
const icons = { bill: "file-text", debt: "credit-card", manual: "edit-3", bucket: "archive" } as const;

/** A saved choice is distinct from a suggested match. Only an explicit action can settle it. */
export function PostedApprovalCard({
  title, type, bucketId, pendingAmount, postedAmount, dateLabel, note, available, canEdit,
  approving, actionLabel = "Approve match", onApprove, onChange,
}: Props) {
  const c = useColors();
  const accent = c.isDark ? "#5DE1C4" : "#007568";
  const changed = Math.abs(Math.abs(postedAmount) - Math.abs(pendingAmount)) > 0.005;
  return (
    <View style={[s.card, { backgroundColor: accent + "0D", borderColor: accent + "55" }]}>
      <View style={s.heading}>
        {type === "bucket" && bucketId ? (
          <BucketThumbnail goalId={bucketId} name={title} size={36} />
        ) : (
          <View style={[s.icon, { backgroundColor: accent + "1A" }]}>
            <Feather name={icons[type]} size={18} color={accent} />
          </View>
        )}
        <View style={s.copy}>
          <Text style={[s.caption, { color: accent }]}>{type === "bucket" ? "Assigned while pending" : "Matched while pending"}</Text>
          <Text accessibilityRole="header" style={[s.title, { color: c.foreground }]}>{title}</Text>
          <Text style={[s.detail, { color: c.mutedForeground }]}>{types[type]}{dateLabel ? ` · ${dateLabel}` : ""}</Text>
        </View>
      </View>
      <View style={[s.amounts, { borderColor: c.border }]}>
        <Text style={[s.detail, { color: c.mutedForeground }]}>Pending {money(pendingAmount)}</Text>
        <Text style={[s.caption, { color: c.foreground }]}>Posted {money(postedAmount)}</Text>
      </View>
      {changed ? (
        <Text style={[s.caption, { color: c.foreground }]}>
          {money(Math.abs(postedAmount) - Math.abs(pendingAmount))} {Math.abs(postedAmount) > Math.abs(pendingAmount) ? "more" : "less"} than pending.
        </Text>
      ) : null}
      {note ? <Text style={[s.detail, { color: c.foreground }]}>{note}</Text> : null}
      {available && canEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel} for ${title}`}
          accessibilityState={{ disabled: approving, busy: approving }}
          disabled={approving}
          onPress={onApprove}
          style={({ pressed }) => [s.button, { backgroundColor: c.primary, opacity: approving || pressed ? 0.68 : 1 }]}
        >
          <Feather name="check" size={17} color={c.primaryForeground} />
          <Text style={[s.label, { color: c.primaryForeground }]}>{approving ? "Saving…" : actionLabel}</Text>
        </Pressable>
      ) : null}
      {onChange && canEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change match"
          disabled={approving}
          onPress={onChange}
          style={({ pressed }) => [s.button, { backgroundColor: c.card, borderColor: c.border, borderWidth: 1, opacity: approving || pressed ? 0.68 : 1 }]}
        >
          <Text style={[s.label, { color: c.foreground }]}>Change match</Text>
        </Pressable>
      ) : null}
      {!canEdit ? <Text style={[s.detail, { color: c.mutedForeground }]}>A household editor can approve this match.</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { padding: 14, gap: 10, borderWidth: 1, borderRadius: 16 },
  heading: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: "Inter_800ExtraBold", fontSize: 17, lineHeight: 22 },
  caption: { fontFamily: "Inter_700Bold", fontSize: 13, lineHeight: 19, flexShrink: 1 },
  detail: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 19, flexShrink: 1 },
  amounts: { borderTopWidth: 1, paddingTop: 10, flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6 },
  button: { minHeight: 46, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: "Inter_700Bold", fontSize: 14, textAlign: "center", flexShrink: 1 },
});
