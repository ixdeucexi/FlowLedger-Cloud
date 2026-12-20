import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import { usePathname, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Alert, Platform, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FloLogo } from "@/components/FloLogo";
import { useMembership } from "@/context/MembershipContext";
import { useColors } from "@/hooks/useColors";
import { useFloLauncherPreference } from "@/hooks/useFloLauncherPreference";
import { createFloUndoPressGate, hideFloOnBudgetPage } from "@/lib/floLauncherVisibility";
import { useBudget } from "@/context/BudgetContext";
import * as Haptics from "@/lib/haptics";

const UNDO_DURATION_MS = 5000;

const CONTEXT_BY_PATH: Record<
  string,
  { label: string; entityType: string }
> = {
  "/": {
    label: "Ask about my plan",
    entityType: "dashboard",
  },
  "/(tabs)": {
    label: "Ask about my plan",
    entityType: "dashboard",
  },
  "/(tabs)/bills": {
    label: "Ask about debts & bills",
    entityType: "bills",
  },
  "/bills": {
    label: "Ask about debts & bills",
    entityType: "bills",
  },
  "/(tabs)/transactions": {
    label: "Ask about activity",
    entityType: "transactions",
  },
  "/transactions": {
    label: "Ask about activity",
    entityType: "transactions",
  },
  "/(tabs)/monthly": {
    label: "Ask about my forecast",
    entityType: "forecast",
  },
  "/monthly": {
    label: "Ask about my forecast",
    entityType: "forecast",
  },
  "/(tabs)/category-budget": {
    label: "Ask about categories",
    entityType: "categories",
  },
  "/category-budget": {
    label: "Ask about categories",
    entityType: "categories",
  },
  "/snowball-plan": {
    label: "Ask about payoff",
    entityType: "debt_plan",
  },
  "/planned-debt-payment": {
    label: "Ask about this payment",
    entityType: "debt_payment",
  },
  "/plan-simulator": {
    label: "Ask about this scenario",
    entityType: "simulation",
  },
};

export function floContext(pathname: string) {
  return CONTEXT_BY_PATH[pathname] ?? { label: "Ask Flo", entityType: "account" };
}

export function FloLauncher({ desktop, inline = false }: { desktop: boolean; inline?: boolean }) {
  const c = useColors();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { isFeatureLocked } = useMembership();
  const preference = useFloLauncherPreference();
  const { settings } = useBudget();
  const currentScope = useRef(preference.scope);
  currentScope.current = preference.scope;
  const held = useRef(false);
  const undoPress = useRef(createFloUndoPressGate()).current;
  const [undoScope, setUndoScope] = useState<typeof preference.scope | null>(
    null,
  );
  const showUndo = undoScope === preference.scope && !preference.enabled;
  useEffect(() => {
    if (!undoScope) return;
    const timer = setTimeout(() => setUndoScope(null), UNDO_DURATION_MS);
    return () => clearTimeout(timer);
  }, [undoScope]);

  if (
    (!inline && [
      "/more", "/reports", "/review", "/transfers", "/accounts", "/how-flowledger-works",
      "/plan-simulator", "/planned-debt-payment", "/snowball-plan",
    ].includes(pathname)) ||
    !preference.ready ||
    hideFloOnBudgetPage(pathname, settings.zeroBasedBudgetEnabled) ||
    isFeatureLocked("flo_basic") ||
    pathname.endsWith("/flo") ||
    (!preference.enabled && !showUndo)
  )
    return null;
  const context = floContext(pathname);
  // The top bar and sidebar already offer contextual help. Leave the chart
  // and calendar unobstructed unless this household opted into a second shortcut.
  if (!showUndo && !preference.explicitlyEnabled && !preference.error &&
      ["dashboard", "transactions", "forecast", "bills"].includes(context.entityType)) return null;
  const saveVisibility = async (enabled: boolean) => {
    const scope = preference.scope;
    const saved = await preference.setEnabled(enabled);
    if (scope !== currentScope.current) return;
    if (!saved) {
      Alert.alert(
        "Flo shortcut",
        "Couldn't save this change. Your previous setting is unchanged. Please try again.",
      );
      return;
    }
    undoPress.reset();
    setUndoScope(enabled ? null : scope);
    void Haptics.selectionAsync().catch(() => undefined);
  };

  return (
    <View
      pointerEvents="box-none"
      style={inline ? styles.inlineSlot : [
        styles.slot,
        {
          right: (desktop ? 24 : 16) + insets.right,
          bottom: (desktop ? 24 : 98) + insets.bottom,
        },
      ]}
    >
      {preference.error && !inline ? (
        <Text
          accessibilityRole="alert"
          style={{
            color: c.foreground,
            backgroundColor: c.card,
            maxWidth: 220,
            padding: 8,
          }}
        >
          {preference.error}
        </Text>
      ) : null}
      {showUndo ? (
        <Pressable
          key="flo-undo"
          accessibilityRole="button"
          accessibilityLabel="Undo hiding the Flo shortcut"
          disabled={preference.saving}
          onPointerDown={() => {
            if (Platform.OS === "web") undoPress.begin();
          }}
          onPressIn={(event) => {
            undoPress.pressIn(Platform.OS, event.nativeEvent);
          }}
          onPress={() => {
            // A touch ending on the newly rendered Undo is not a new press.
            if (!undoPress.consume()) return;
            void saveVisibility(true);
          }}
          onAccessibilityTap={() => {
            void saveVisibility(true);
          }}
          style={[
            inline ? styles.undoInline : styles.undoButton,
            { backgroundColor: c.card, borderColor: c.primary + "70" },
          ]}
        >
          {inline ? (
            <Text style={{ color: c.primary, fontFamily: "Inter_700Bold", fontSize: 11 }}>Undo</Text>
          ) : (
            <>
              <Feather name="eye-off" size={16} color={c.mutedForeground} />
              <Text style={{ color: c.mutedForeground }}>Flo hidden</Text>
              <Text style={{ color: c.primary, fontFamily: "Inter_700Bold" }}>
                {preference.saving ? "Saving…" : "Undo"}
              </Text>
            </>
          )}
        </Pressable>
      ) : (
        <Pressable
          key="flo-launcher"
          accessibilityRole="button"
          accessibilityLabel={context.label}
          accessibilityHint="Tap to open Flo. Hold to hide this shortcut. Turn it back on in Settings or Customize Dashboard."
          delayLongPress={650}
          disabled={preference.saving}
          onPressIn={() => {
            held.current = false;
          }}
          onLongPress={() => {
            held.current = true;
            void saveVisibility(false);
          }}
          onPress={() => {
            if (held.current) return;
            router.push({
              pathname: "/(tabs)/flo",
              params: {
                sourceRoute: pathname,
                entityType: context.entityType,
              },
            } as never);
          }}
          style={({ pressed }) => [
            styles.button,
            inline ? styles.buttonInline : desktop && styles.buttonDesktop,
            {
              backgroundColor: c.card,
              borderColor: c.primary + "70",
              opacity: pressed || preference.saving ? 0.7 : 1,
            },
          ]}
        >
          <FloLogo size={inline ? 28 : desktop ? 30 : 34} />
          {desktop && !inline ? (
            <Text style={[styles.label, { color: c.foreground }]}>
              {context.label}
            </Text>
          ) : null}
          {desktop && !inline ? (
            <Feather name="arrow-up-right" size={15} color={c.primary} />
          ) : null}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inlineSlot: { flexShrink: 0, alignSelf: "center" },
  buttonInline: { width: 44, height: 44, borderRadius: 22, elevation: 0, shadowOpacity: 0 },
  undoInline: { width: 44, minHeight: 44, borderWidth: 1, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  slot: { position: "absolute", zIndex: 35 },
  button: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#7c3aed",
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  buttonDesktop: {
    width: 188,
    borderRadius: 16,
    paddingHorizontal: 10,
    flexDirection: "row",
    gap: 8,
  },
  label: { flex: 1, fontSize: 11, fontFamily: "Inter_800ExtraBold" },
  undoButton: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
  },
});
