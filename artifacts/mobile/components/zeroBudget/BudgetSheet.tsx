import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { surfaceColor } from "@/constants/surfaces";
import { useColors } from "@/hooks/useColors";
import { useBackDismiss } from "@/hooks/useBackDismiss";

interface SheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function BudgetSheet({ title, subtitle, onClose, children }: SheetProps) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const center = width >= 620;
  const padding = width < 370 ? 16 : 21;
  useBackDismiss(true, onClose);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: center ? "center" : "flex-end",
          paddingTop: insets.top + 12,
          paddingBottom: center ? 12 + insets.bottom : 0,
        }}
      >
        <Pressable
          accessible={false}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(2,6,23,0.68)" }]}
        />
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 480,
            maxHeight: "100%",
            backgroundColor: surfaceColor(c.isDark ? "dark" : "light", "modal"),
            borderColor: c.border,
            borderWidth: 1,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            borderBottomLeftRadius: center ? 26 : 0,
            borderBottomRightRadius: center ? 26 : 0,
          }}
        >
          {!center ? (
            <View
              style={{
                width: 40,
                height: 4,
                marginTop: 10,
                backgroundColor: c.mutedForeground,
                opacity: 0.38,
                borderRadius: 2,
                alignSelf: "center",
              }}
            />
          ) : null}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{
              padding,
              gap: 16,
              paddingTop: center ? 16 : 10,
              paddingBottom: padding + (center ? 0 : insets.bottom),
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 5, paddingTop: 6 }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontSize: 23,
                    letterSpacing: -0.6,
                    fontFamily: "Inter_800ExtraBold",
                    color: c.foreground,
                  }}
                >
                  {title}
                </Text>
                {subtitle && (
                  <Text
                    style={{
                      fontFamily: "Inter_500Medium",
                      fontSize: 14,
                      lineHeight: 20,
                      color: c.mutedForeground,
                    }}
                  >
                    {subtitle}
                  </Text>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: c.muted,
                  opacity: pressed ? 0.65 : 1,
                  justifyContent: "center",
                  alignItems: "center",
                })}
              >
                <Feather name="x" size={20} color={c.foreground} />
              </Pressable>
            </View>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
