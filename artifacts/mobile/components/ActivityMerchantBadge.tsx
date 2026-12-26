import React from "react";
import { StyleSheet, View } from "react-native";
import { MerchantBadge } from "@/components/MerchantBadge";

type Props = React.ComponentProps<typeof MerchantBadge> & {
  reviewRingColor?: string;
};

/** The row announces the review status. The dot never takes space or taps. */
export function ActivityMerchantBadge({ reviewRingColor, ...props }: Props) {
  const badge = <MerchantBadge {...props} />;
  if (!reviewRingColor) return badge;
  return (
    <View pointerEvents="none" style={styles.anchor}>
      {badge}
      <View
        testID="activity-review-dot"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.dot, { borderColor: reviewRingColor }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: "relative", flexShrink: 0 },
  dot: {
    position: "absolute", right: -1, top: -1,
    width: 13, height: 13, borderRadius: 7, borderWidth: 2,
    backgroundColor: "#ef4444",
  },
});
