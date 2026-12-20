import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useMoneyPrivacy } from "@/context/MoneyPrivacyContext";
import type { CalendarCategory } from "@/lib/calendarColors";

const shortLabels: Record<CalendarCategory, string> = {
  income: "In", bill: "Bill", debt: "Debt", spending: "Out", plan: "Plan", risk: "Risk",
};

/** A seven-column grid needs a whole-word fallback. The day keeps its full details. */
export function CalendarEventLabel({ label, category, color }: {
  label: string;
  category: CalendarCategory;
  color: string;
}) {
  const { hidden } = useMoneyPrivacy();
  const [width, setWidth] = useState(0);
  const name = label.replace(/ [+-]?\$[\d,]+$/, "").replace(/ debt payment$/i, "");
  const short = category === "risk" && name.startsWith("Overdue ·") ? "Late" : shortLabels[category];
  const firstWord = name.split(" ")[0];
  const choices = [...new Set([label, name, firstWord.length >= 3 ? firstWord : "", short])].filter(Boolean);
  return (
    <View
      accessibilityLabel={label}
      style={styles.slot}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
    >
      <FittedLabel key={JSON.stringify([width, hidden, label, category])} width={width} choices={choices} color={color} />
    </View>
  );
}

function FittedLabel({ choices, color, width }: { choices: string[]; color: string; width: number }) {
  const [index, setIndex] = useState(0);
  return (
    <Text
      key={index}
      style={[styles.text, { color }]}
      onLayout={event => {
        if (width > 0 && event.nativeEvent.layout.width > width && index + 1 < choices.length) {
          setIndex(index + 1);
        }
      }}
    >
      {choices[index]}
    </Text>
  );
}

const styles = StyleSheet.create({
  slot: { flexDirection: "row", justifyContent: "center", overflow: "hidden" },
  text: { flexShrink: 0, fontSize: 9, lineHeight: 12, fontFamily: "Inter_600SemiBold" },
});
