import Feather from "@expo/vector-icons/Feather";
import React, { useLayoutEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { MerchantLogoLibrary } from "@/components/MerchantLogoLibrary";
import { useColors } from "@/hooks/useColors";

export function LogoLibraryButton({ location, onOpenChange }: {
  location: "bills" | "appearance" | "admin";
  onOpenChange?: (open: boolean) => void;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    onOpenChange?.(true);
    return () => onOpenChange?.(false);
  }, [open, onOpenChange]);
  const compact = location === "bills";
  const review = location === "admin";
  const label = review ? "Review logo submissions" : "Logo library";
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.button,
          compact ? styles.compact : styles.setting,
          {
            backgroundColor: compact ? c.secondary : c.card,
            borderColor: c.border,
            opacity: pressed ? 0.72 : 1,
          },
        ]}
      >
        <Feather name="image" size={compact ? 15 : 19} color={c.primary} />
        <View style={compact ? undefined : styles.copy}>
          <Text style={[compact ? styles.small : styles.title, { color: compact ? c.primary : c.foreground }]}>
            {label}
          </Text>
          {!compact && (
            <Text style={[styles.caption, { color: c.mutedForeground }]}>
              {review ? "Approve or decline new logos and manage published artwork." : "Browse merchant logos or suggest one for everyone."}
            </Text>
          )}
        </View>
        {!compact && <Feather name="chevron-right" size={18} color={c.mutedForeground} />}
      </Pressable>
      {open && <MerchantLogoLibrary visible initialReview={review} onClose={() => setOpen(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1 },
  compact: { minHeight: 40, gap: 6, paddingHorizontal: 11, borderRadius: 12, borderWidth: 0 },
  setting: { padding: 15, marginBottom: 12 },
  copy: { flex: 1, gap: 4 },
  small: { fontSize: 13, fontFamily: "Inter_700Bold" },
  title: { fontSize: 15, fontFamily: "Inter_700Bold" },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular" },
});
