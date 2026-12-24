import React from "react";
import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { FloLogo } from "@/components/FloLogo";
import { PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

type Props = { topic: string; accessory?: React.ReactNode };

/** Keep the speaker and topic together, leaving the full width for the question. */
export function FloDialogHeader({ topic, accessory }: Props) {
  return (
    <LinearGradient
      colors={["#092d41", "#034e55", "#08685e"]}
      start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }}
      style={styles.banner}
    >
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox="0 0 350 72" preserveAspectRatio="none">
          <Path d="M110 88C243 99 241 -16 365 -8M158 92C268 95 268 14 365 14M210 99C294 90 299 38 365 37"
            fill="none" stroke="#74ebd2" strokeOpacity={0.09} strokeWidth={12} />
        </Svg>
      </View>
      <FloLogo size={48} />
      <View style={styles.label}>
        <Text style={styles.name}>Flo</Text>
        <Text accessibilityRole="header" style={styles.topic}>{topic}</Text>
      </View>
      {accessory}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  banner: { alignSelf: "stretch", borderRadius: 18, overflow: "hidden", flexDirection: "row", alignItems: "center", gap: 11, padding: 12 },
  label: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: "#fff", fontSize: 18, lineHeight: 22, fontFamily: "Inter_800ExtraBold", letterSpacing: -0.4 },
  topic: { color: "#c9f7ee", fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
});

export const floDialogStyles = StyleSheet.create({
  card: { borderRadius: 26, padding: 18, borderWidth: 1 },
  title: { fontFamily: "Inter_700Bold", fontSize: 21, lineHeight: 27, letterSpacing: -0.45, textAlign: "left" },
  body: { fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22, textAlign: "left" },
  primary: { borderRadius: 16, minHeight: 50 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,20,30,0.24)" },
});
