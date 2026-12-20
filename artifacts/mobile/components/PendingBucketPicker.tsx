import Feather from "@expo/vector-icons/Feather";
import React, { useState } from "react";
import { StyleSheet } from "react-native";

import { BucketThumbnail } from "@/components/BucketVisual";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";
import { spendingBucketMatch } from "@/lib/spendingBuckets";

type BucketOption = { id: string; name: string; available: number; held: number; account: string };

type Props = {
  amount: number;
  options: readonly BucketOption[];
  assignment?: { target_id: string; target_name: string };
  saving: boolean;
  onAssign: (bucketId: string) => void;
  onRemove: () => void;
};

const dollars = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Preview the reservation within the existing matching sheet. Selection alone never saves. */
export function PendingBucketPicker({ amount, options, assignment, saving, onAssign, onRemove }: Props) {
  const c = useColors();
  const [choice, setChoice] = useState<string | null>(null);
  const current = options.find(item => item.id === assignment?.target_id);
  const overage = current ? spendingBucketMatch(amount, current.available).extra : 0;
  const alternatives = options.filter(item => item.id !== assignment?.target_id);
  const accent = c.isDark ? "#5DE1C4" : "#007568";
  return (
    <View style={s.group}>
      {assignment ? (
        <View style={[s.option, { backgroundColor: accent + "10", borderColor: accent + "55" }]}>
          <View style={s.line}>
            <BucketThumbnail goalId={assignment.target_id} name={current?.name ?? assignment.target_name} size={36} />
            <View style={s.copy}>
              <Text style={[s.label, { color: accent }]}>Assigned to</Text>
              <Text style={[s.name, { color: c.foreground }]}>{current?.name ?? assignment.target_name}</Text>
              {current ? <Text style={[s.detail, { color: c.mutedForeground }]}>
                {dollars(Math.max(0, current.available - amount))} left after this charge
              </Text> : null}
              {overage > 0.005 ? <Text style={[s.detail, { color: c.warning }]}>
                {dollars(overage)} over budget. Review the extra amount when it posts.
              </Text> : null}
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove bucket assignment"
            disabled={saving}
            onPress={onRemove}
            style={({ pressed }) => [s.button, { backgroundColor: c.destructive + "12", opacity: saving || pressed ? 0.6 : 1 }]}
          >
            <Feather name="minus-circle" size={16} color={c.destructive} />
            <Text style={[s.label, { color: c.destructive }]}>Remove assignment</Text>
          </Pressable>
        </View>
      ) : null}
      <Text accessibilityRole="header" style={[s.title, { color: c.foreground }]}>
        {assignment ? "Change bucket" : "Assign to bucket"}
      </Text>
      <Text style={[s.detail, { color: c.mutedForeground }]}>
        {alternatives.length ? "This sets the money aside. When the charge posts, exact matches are approved automatically on sync. Changes and overages need review."
          : assignment ? "No other open spending buckets are available for this account." : "No open spending buckets with money left for this account."}
      </Text>
      {alternatives.map(option => {
        const selected = choice === option.id;
        const { applied, extra } = spendingBucketMatch(amount, option.available);
        const reserved = extra > 0.005 && option.held > 0.005;
        return (
          <View key={option.id} style={[s.option, { backgroundColor: selected ? accent + "0C" : c.card, borderColor: selected ? accent : c.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Choose ${option.name}, ${dollars(option.available)} available`}
              accessibilityState={{ expanded: selected, disabled: saving }}
              disabled={saving}
              onPress={() => setChoice(selected ? null : option.id)}
              style={({ pressed }) => [s.line, { opacity: pressed ? 0.7 : 1 }]}
            >
              <BucketThumbnail goalId={option.id} name={option.name} size={36} />
              <View style={s.copy}>
                <Text style={[s.name, { color: c.foreground }]}>{option.name}</Text>
                <Text style={[s.detail, { color: c.mutedForeground }]}>{option.account === "Unassigned" ? "No account set" : option.account}</Text>
                <Text style={[s.label, { color: accent }]}>{dollars(option.available)} available</Text>
                {option.held > 0.005 ? <Text style={[s.detail, { color: c.mutedForeground }]}>{dollars(option.held)} already set aside</Text> : null}
              </View>
              <Feather name={selected ? "check-circle" : "circle"} size={19} color={selected ? accent : c.mutedForeground} />
            </Pressable>
            {selected ? (
              <View style={[s.preview, { borderColor: c.border }]}>
                <Text accessibilityLiveRegion="polite" style={[s.label, { color: c.foreground }]}>
                  {dollars(Math.max(0, option.available - applied))} left after this charge
                </Text>
                {extra > 0.005 ? <Text accessibilityRole="alert" style={[s.detail, { color: c.warning }]}>
                  {reserved ? `Other charges are using this bucket. It needs ${dollars(extra)} more. Choose another bucket or adjust its budget first.` : `${dollars(extra)} over budget. Review the extra amount when this charge posts.`}
                </Text> : null}
                {!reserved && <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Assign to ${option.name}`}
                  accessibilityState={{ disabled: saving, busy: saving }}
                  disabled={saving}
                  onPress={() => onAssign(option.id)}
                  style={({ pressed }) => [s.button, { backgroundColor: c.primary, opacity: saving || pressed ? 0.65 : 1 }]}
                >
                  <Feather name="check" size={16} color={c.primaryForeground} />
                  <Text style={[s.label, { color: c.primaryForeground }]}>{saving ? "Saving…" : "Assign to bucket"}</Text>
                </Pressable>}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  group: { gap: 9 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 18, fontFamily: "Inter_700Bold" },
  name: { fontSize: 15, lineHeight: 20, fontFamily: "Inter_700Bold" },
  detail: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  label: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_700Bold", flexShrink: 1 },
  option: { padding: 13, borderWidth: 1, borderRadius: 16, gap: 11 },
  button: { minHeight: 44, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, padding: 10 },
  preview: { borderTopWidth: 1, paddingTop: 11, gap: 10 },
});
