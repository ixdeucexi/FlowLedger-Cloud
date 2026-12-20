import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import type { ComponentProps } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";

import { FloLauncher } from "@/components/FloLauncher";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { useColors } from "@/hooks/useColors";
import type { SettingsSectionMeta } from "@/lib/settingsHub";
import { isCompactSettingsLayout } from "@/lib/settingsLayout";

interface SettingsSectionHeaderProps {
  section: SettingsSectionMeta;
  onBack: () => void;
  backLabel?: string;
}

export function SettingsSectionHeader({ section, onBack, backLabel = "More" }: SettingsSectionHeaderProps) {
  const colors = useColors();
  const isDesktop = useDesktopExperience();
  const { width: viewportWidth } = useWindowDimensions();
  const compactLayout = isCompactSettingsLayout(viewportWidth);

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Back to ${backLabel}`}
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [styles.backRow, { opacity: pressed ? 0.65 : 1 }]}
        >
          <Feather name="chevron-left" size={22} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>{backLabel}</Text>
        </Pressable>
        {!isDesktop && <FloLauncher desktop={false} inline />}
      </View>
      <View style={[styles.headingRow, compactLayout && styles.headingRowCompact]}>
        <View style={[styles.icon, { backgroundColor: colors.primary + "16" }]}>
          <Feather name={section.icon as ComponentProps<typeof Feather>["name"]} size={21} color={colors.primary} />
        </View>
        <View style={styles.headingCopy}>
          <Text style={[styles.title, { color: colors.foreground }]}>{section.label}</Text>
          <Text style={[styles.description, { color: colors.mutedForeground }]}>{section.description}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 18 },
  toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 },
  backRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 },
  backText: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 11 },
  headingRowCompact: { alignItems: "flex-start", flexDirection: "column", gap: 8 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  headingCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 26, fontFamily: "Inter_800ExtraBold", letterSpacing: -0.65 },
  description: { fontSize: 12, fontFamily: "Inter_500Medium", lineHeight: 17, marginTop: 2 },
});
