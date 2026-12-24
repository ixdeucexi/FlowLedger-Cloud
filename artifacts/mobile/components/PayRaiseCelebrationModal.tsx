import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useReducedMotion } from "@/hooks/useReducedMotion";

interface Props {
  debtName?: string;
  difference: number;
  monthlyDifference: number;
  onClose: () => void;
  onViewDebt: () => void;
  visible: boolean;
}

const FIREWORK_PARTICLES = [
  { color: "#a855f7", x: -118, y: -48 }, { color: "#22d3ee", x: -92, y: -104 },
  { color: "#facc15", x: -42, y: -128 }, { color: "#fb7185", x: 18, y: -132 },
  { color: "#34d399", x: 74, y: -108 }, { color: "#60a5fa", x: 112, y: -58 },
  { color: "#f97316", x: 126, y: 4 }, { color: "#e879f9", x: 104, y: 62 },
  { color: "#2dd4bf", x: 58, y: 98 }, { color: "#fde047", x: 4, y: 112 },
  { color: "#818cf8", x: -56, y: 94 }, { color: "#fb7185", x: -104, y: 54 },
] as const;

function money(amount: number) {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PayRaiseCelebrationModal({ debtName, difference, monthlyDifference, onClose, onViewDebt, visible }: Props) {
  const c = useColors();
  const reduceMotion = useReducedMotion();
  const fireworkProgress = useRef(new Animated.Value(0)).current;
  useBackDismiss(visible, onClose);
  useEffect(() => {
    if (!visible || reduceMotion) {
      fireworkProgress.stopAnimation();
      fireworkProgress.setValue(0);
      return;
    }
    fireworkProgress.setValue(0);
    Animated.sequence([
      Animated.delay(160),
      Animated.timing(fireworkProgress, {
        duration: 1_450,
        easing: Easing.out(Easing.cubic),
        toValue: 1,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fireworkProgress, reduceMotion, visible]);
  const advice = debtName
    ? `You could put the extra ${money(difference)} toward ${debtName} each payday to pay it off sooner.`
    : `You can keep the extra ${money(difference)} available until you decide how to use it.`;

  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={onClose}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable style={styles.overlay} onPress={onClose}>
          <Pressable accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]} onPress={() => {}}>
            <View pointerEvents="none" style={styles.fireworks}>
              {FIREWORK_PARTICLES.map((particle, index) => (
                <Animated.View
                  key={`${particle.x}:${particle.y}`}
                  style={[
                    styles.particle,
                    {
                      backgroundColor: particle.color,
                      opacity: fireworkProgress.interpolate({ inputRange: [0, 0.08, 0.72, 1], outputRange: [0, 1, 0.92, 0] }),
                      transform: [
                        { translateX: fireworkProgress.interpolate({ inputRange: [0, 1], outputRange: [0, particle.x] }) },
                        { translateY: fireworkProgress.interpolate({ inputRange: [0, 1], outputRange: [0, particle.y] }) },
                        { rotate: fireworkProgress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${180 + index * 37}deg`] }) },
                        { scale: fireworkProgress.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.3, 1.15, 0.7] }) },
                      ],
                    },
                  ]}
                />
              ))}
            </View>
            <FloDialogHeader topic="Paycheck update" accessory={<Feather name="trending-up" size={23} color="#cbffea" />} />
            <Text accessibilityRole="header" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>Congratulations on your raise!</Text>
            <Text style={[floDialogStyles.body, styles.message, { color: c.mutedForeground }]}>I noticed your paycheck went up. Here’s what that means for your plan.</Text>
            <View style={[styles.breakdown, { backgroundColor: c.background, borderColor: c.border }]}>
              <View style={styles.row}>
                <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>More each paycheck</Text>
                <Text style={[styles.rowValue, { color: c.success }]}>{money(difference)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={[styles.rowLabel, { color: c.mutedForeground }]}>Monthly increase (est.)</Text>
                <Text style={[styles.rowValue, { color: c.success }]}>{money(monthlyDifference)}</Text>
              </View>
            </View>
            <View style={[styles.advice, { backgroundColor: c.secondary, borderColor: c.border }]}>
              <Feather name="info" size={18} color={c.secondaryForeground} />
              <Text style={[styles.adviceText, { color: c.foreground }]}>{advice}</Text>
            </View>
            {debtName ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`View Snowball for ${debtName}`} onPress={onViewDebt} style={[floDialogStyles.primary, styles.primary, { backgroundColor: c.primary }]}>
                <Text style={[styles.primaryText, { color: c.primaryForeground }]}>View Snowball</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Close raise celebration" onPress={onClose} style={debtName ? [styles.secondary, { borderColor: c.border }] : [floDialogStyles.primary, styles.primary, { backgroundColor: c.primary }]}>
              <Text style={[debtName ? styles.secondaryText : styles.primaryText, { color: debtName ? c.foreground : c.primaryForeground }]}>Keep my current plan</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, backgroundColor: "rgba(2,6,23,0.72)" },
  overlay: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 18 },
  card: { width: "100%", maxWidth: 480, overflow: "hidden" },
  fireworks: { position: "absolute", left: "50%", top: 50, zIndex: 1 },
  particle: { position: "absolute", width: 8, height: 14, borderRadius: 3 },
  title: { marginTop: 16 },
  message: { marginTop: 8 },
  breakdown: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 10, marginTop: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12, rowGap: 4 },
  rowLabel: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  rowValue: { fontSize: 14, fontFamily: "Inter_800ExtraBold" },
  advice: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: 16, borderWidth: 1, padding: 12, marginTop: 14 },
  adviceText: { flex: 1, fontSize: 14, lineHeight: 20, fontFamily: "Inter_600SemiBold" },
  primary: { alignItems: "center", justifyContent: "center", marginTop: 16, padding: 12 },
  primaryText: { fontSize: 15, fontFamily: "Inter_700Bold", textAlign: "center" },
  secondary: { minHeight: 46, padding: 12, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 10 },
  secondaryText: { fontSize: 14, textAlign: "center", fontFamily: "Inter_700Bold" },
});
