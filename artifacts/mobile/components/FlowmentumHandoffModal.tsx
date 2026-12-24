import { PrivacyPressable as Pressable, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, Modal, ScrollView, StyleSheet } from "react-native";

import { AppText } from "@/components/AppText";
import { FloDialogHeader, floDialogStyles } from "@/components/FloDialogHeader";
import { useColors } from "@/hooks/useColors";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FLOWMENTUM_PROTECTED_DAYS } from "@/lib/flowmentumHandoff";

interface FlowmentumHandoffModalProps {
  visible: boolean;
  isAdminPreview?: boolean;
  onDismiss: () => void;
  onExplore: () => void;
}

const CELEBRATION_PARTICLES = [
  { color: "#a855f7", x: -126, y: -42 }, { color: "#22d3ee", x: -100, y: -96 },
  { color: "#facc15", x: -52, y: -124 }, { color: "#fb7185", x: 4, y: -132 },
  { color: "#34d399", x: 62, y: -116 }, { color: "#60a5fa", x: 108, y: -76 },
  { color: "#f97316", x: 132, y: -18 }, { color: "#e879f9", x: 118, y: 42 },
  { color: "#2dd4bf", x: 76, y: 88 }, { color: "#fde047", x: 20, y: 108 },
  { color: "#818cf8", x: -44, y: 98 }, { color: "#fb7185", x: -106, y: 54 },
] as const;

export function FlowmentumHandoffModal({
  visible,
  isAdminPreview = false,
  onDismiss,
  onExplore,
}: FlowmentumHandoffModalProps) {
  const c = useColors();
  const reduceMotion = useReducedMotion();
  const celebration = useRef(new Animated.Value(0)).current;
  const floEntrance = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible || reduceMotion) {
      celebration.stopAnimation();
      floEntrance.stopAnimation();
      celebration.setValue(0);
      floEntrance.setValue(visible ? 1 : 0);
      return;
    }

    celebration.setValue(0);
    floEntrance.setValue(0);
    Animated.parallel([
      Animated.spring(floEntrance, {
        toValue: 1,
        friction: 5,
        tension: 72,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(celebration, {
          toValue: 1,
          duration: 1_650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [celebration, floEntrance, reduceMotion, visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={onDismiss}>
      <ScrollView contentContainerStyle={styles.backdrop}>
        <View accessibilityViewIsModal style={[floDialogStyles.card, styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <View pointerEvents="none" style={styles.fireworks}>
            {CELEBRATION_PARTICLES.map((particle, index) => (
              <Animated.View
                key={`${particle.x}:${particle.y}`}
                style={[
                  styles.particle,
                  {
                    backgroundColor: particle.color,
                    opacity: celebration.interpolate({
                      inputRange: [0, 0.08, 0.72, 1],
                      outputRange: [0, 1, 0.92, 0],
                    }),
                    transform: [
                      { translateX: celebration.interpolate({ inputRange: [0, 1], outputRange: [0, particle.x] }) },
                      { translateY: celebration.interpolate({ inputRange: [0, 1], outputRange: [0, particle.y] }) },
                      { rotate: celebration.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${180 + index * 37}deg`] }) },
                      { scale: celebration.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.3, 1.15, 0.7] }) },
                    ],
                  },
                ]}
              />
            ))}
          </View>
          <FloDialogHeader
            topic={isAdminPreview ? "Admin preview" : "Savings milestone"}
            accessory={
              <Pressable accessibilityRole="button" accessibilityLabel="Close milestone introduction" onPress={onDismiss} style={floDialogStyles.close}>
                <Feather name="x" size={21} color="#fff" />
              </Pressable>
            }
          />
          <AppText accessibilityRole="header" tone="title" style={[floDialogStyles.title, styles.title, { color: c.foreground }]}>
            You’ve covered six months of bills!
          </AppText>
          <View style={[styles.milestone, { backgroundColor: c.success + "10", borderColor: c.success + "40" }]}>
            <Animated.View style={{ opacity: floEntrance, transform: [{ scale: floEntrance.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }}>
              <AppText tone="number" style={[styles.milestoneNumber, { color: c.success }]}>{FLOWMENTUM_PROTECTED_DAYS}</AppText>
            </Animated.View>
            <View style={styles.milestoneCopy}>
              <AppText tone="title" style={[styles.milestoneTitle, { color: c.foreground }]}>protected days</AppText>
              <AppText style={[styles.milestoneText, { color: c.mutedForeground }]}>Based on your Must Pay expenses.</AppText>
            </View>
          </View>

          <AppText style={[floDialogStyles.body, styles.body, { color: c.foreground }]}>
            If you’re curious about market research, I can show you Flowmentum, FlowLedger’s sister site.
          </AppText>

          <View style={[styles.protectionNote, { backgroundColor: c.warning + "10", borderColor: c.warning + "45" }]}>
            <Feather name="shield" size={17} color={c.warning} />
            <AppText style={[styles.protectionText, { color: c.foreground }]}>
              Keep your FlowLedger backup protected. Never use bill money or your safety floor.
            </AppText>
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={onDismiss}
              style={({ pressed }) => [styles.secondaryButton, { borderColor: c.border, opacity: pressed ? 0.72 : 1 }]}
            >
              <AppText style={[styles.secondaryText, { color: c.foreground }]}>Not now</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Explore Flowmentum website"
              onPress={onExplore}
              style={({ pressed }) => [floDialogStyles.primary, styles.primaryButton, { backgroundColor: c.primary, opacity: pressed ? 0.78 : 1 }]}
            >
              <AppText style={[styles.primaryText, { color: c.primaryForeground }]}>Explore Flowmentum</AppText>
              <Feather name="external-link" size={15} color={c.primaryForeground} />
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flexGrow: 1, backgroundColor: "rgba(2,6,23,0.72)", alignItems: "center", justifyContent: "center", padding: 18 },
  card: { width: "100%", maxWidth: 500, overflow: "hidden" },
  fireworks: { position: "absolute", left: "50%", top: 50, zIndex: 1 },
  particle: { position: "absolute", width: 8, height: 14, borderRadius: 3 },
  title: { marginTop: 16 },
  milestone: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, borderRadius: 16, borderWidth: 1, padding: 14, marginTop: 14 },
  milestoneNumber: { fontSize: 34, lineHeight: 38, fontFamily: "Inter_800ExtraBold", letterSpacing: -1 },
  milestoneCopy: { flexGrow: 1, flexBasis: 120 },
  milestoneTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  milestoneText: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium", marginTop: 2 },
  body: { marginTop: 15 },
  protectionNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: 16, borderWidth: 1, padding: 12, marginTop: 14 },
  protectionText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: "Inter_600SemiBold" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 17 },
  secondaryButton: { flexGrow: 1, flexBasis: 100, minHeight: 46, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", padding: 12 },
  secondaryText: { fontSize: 14, fontFamily: "Inter_700Bold", textAlign: "center" },
  primaryButton: { flexGrow: 2, flexBasis: 202, flexShrink: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, padding: 12 },
  primaryText: { flexShrink: 1, fontSize: 15, fontFamily: "Inter_700Bold", textAlign: "center" },
});
