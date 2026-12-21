import { moneyPrivacySearchSensitive } from "@/lib/moneyPrivacy";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { appearancePalette, DEFAULT_APPEARANCE, mixColor, type AppearancePreferences } from "@/lib/appearance";
import colors from "@/constants/colors";
import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";

// Web panels inherit the chosen accent and contrast, with their own canvas and surfaces.
// Keep the existing CSS variable names for pages that use the desktop palette.
const desktopLight = {
  "--fl-desktop-canvas": colors.light.background,
  "--fl-desktop-surface": colors.light.card,
  "--fl-desktop-surface-muted": colors.light.background,
  "--fl-desktop-border": colors.light.border,
  "--fl-desktop-border-soft": colors.light.muted,
  "--fl-desktop-text": colors.light.foreground,
  "--fl-desktop-text-secondary": "#4f636b",
  "--fl-desktop-muted": colors.light.mutedForeground,
  "--fl-desktop-faint": "#647981",
  "--fl-desktop-purple": colors.light.primary,
  "--fl-desktop-primary-foreground": colors.light.primaryForeground,
  "--fl-desktop-purple-strong": colors.light.primary,
  "--fl-desktop-purple-soft": colors.light.secondary,
  "--fl-desktop-green": colors.light.success,
  "--fl-desktop-green-soft": "#e0f6ec",
  "--fl-desktop-red": colors.light.destructive,
  "--fl-desktop-red-soft": "#fff0f0",
  "--fl-desktop-amber": colors.light.warning,
  "--fl-desktop-amber-soft": "#fff5df",
  "--fl-desktop-blue": "#1860a0",
  "--fl-desktop-blue-soft": "#eaf4ff",
};

const desktopDark: Record<keyof typeof desktopLight, string> = {
  "--fl-desktop-canvas": "#070d19",
  "--fl-desktop-surface": "#101928",
  "--fl-desktop-surface-muted": "#182439",
  "--fl-desktop-border": "#26354b",
  "--fl-desktop-border-soft": "#202d41",
  "--fl-desktop-text": "#f8fafc",
  "--fl-desktop-text-secondary": "#d0d5dd",
  "--fl-desktop-muted": "#a5b4c9",
  "--fl-desktop-faint": "#8b9db7",
  "--fl-desktop-purple": "#7445d8",
  "--fl-desktop-purple-strong": "#cdbbff",
  "--fl-desktop-purple-soft": "#292247",
  "--fl-desktop-green": "#4cdbb6",
  "--fl-desktop-green-soft": "#10362f",
  "--fl-desktop-red": "#fb7185",
  "--fl-desktop-red-soft": "#35141c",
  "--fl-desktop-amber": "#fbbf24",
  "--fl-desktop-amber-soft": "#33260a",
  "--fl-desktop-blue": "#60a5fa",
  "--fl-desktop-blue-soft": "#10264b",
  "--fl-desktop-primary-foreground": colors.dark.primaryForeground,
};

function desktopToken(name: keyof typeof desktopLight) {
  return `var(${name}, ${desktopLight[name]})`;
}

export const desktopPalette = {
  canvas: desktopToken("--fl-desktop-canvas"),
  surface: desktopToken("--fl-desktop-surface"),
  surfaceMuted: desktopToken("--fl-desktop-surface-muted"),
  border: desktopToken("--fl-desktop-border"),
  borderSoft: desktopToken("--fl-desktop-border-soft"),
  text: desktopToken("--fl-desktop-text"),
  textSecondary: desktopToken("--fl-desktop-text-secondary"),
  muted: desktopToken("--fl-desktop-muted"),
  faint: desktopToken("--fl-desktop-faint"),
  purple: desktopToken("--fl-desktop-purple"),
  primaryForeground: desktopToken("--fl-desktop-primary-foreground"),
  purpleDark: desktopToken("--fl-desktop-purple-strong"),
  purpleSoft: desktopToken("--fl-desktop-purple-soft"),
  green: desktopToken("--fl-desktop-green"),
  greenSoft: desktopToken("--fl-desktop-green-soft"),
  red: desktopToken("--fl-desktop-red"),
  redSoft: desktopToken("--fl-desktop-red-soft"),
  amber: desktopToken("--fl-desktop-amber"),
  amberSoft: desktopToken("--fl-desktop-amber-soft"),
  blue: desktopToken("--fl-desktop-blue"),
  blueSoft: desktopToken("--fl-desktop-blue-soft"),
};

export function desktopThemeVariables(isDark: boolean, appearance: AppearancePreferences = DEFAULT_APPEARANCE) {
  const variables = isDark ? desktopDark : desktopLight;
  const c = appearancePalette(isDark ? "dark" : "light", appearance, colors[isDark ? "dark" : "light"]);
  const customized = appearance.accent !== "default" || appearance.contrast === "high";
  return {
    ...variables,
    "--fl-desktop-backdrop": appearance.backdrop === "plain" ? "none" : `radial-gradient(ellipse at 90% 0%, ${c.primary}${appearance.backdrop === "subtle" ? "07" : "14"}, transparent 65%)`,
    ...(customized ? {
      "--fl-desktop-canvas": c.background,
      "--fl-desktop-primary-foreground": c.primaryForeground,
      "--fl-desktop-surface": isDark ? appearance.contrast === "high" ? "#080c14" : "#101928" : "#ffffff",
      "--fl-desktop-border": appearance.contrast === "high" ? c.border : variables["--fl-desktop-border"],
      "--fl-desktop-border-soft": appearance.contrast === "high" ? c.border : variables["--fl-desktop-border-soft"],
      "--fl-desktop-text": c.foreground,
      "--fl-desktop-text-secondary": appearance.contrast === "high" ? c.foreground : variables["--fl-desktop-text-secondary"],
      "--fl-desktop-muted": c.mutedForeground,
      "--fl-desktop-purple": c.primary,
      "--fl-desktop-purple-strong": isDark ? mixColor(c.primary, "#ffffff", .6) : c.primary,
      "--fl-desktop-purple-soft": c.secondary,
    } : {}),
  } as never;
}

type FeatherName = React.ComponentProps<typeof Feather>["name"];

export function DesktopPage({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[styles.page, { backgroundImage: "var(--fl-desktop-backdrop, none)" } as never, style]}>{children}</View>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <View style={styles.pageHeader}>
      <View style={styles.pageHeaderCopy}>
        <Text accessibilityRole="header" style={styles.pageTitle}>
          {title}
        </Text>
        <Text style={styles.pageDescription}>{description}</Text>
      </View>
      {actions ? <View style={styles.pageActions}>{actions}</View> : null}
    </View>
  );
}

export function PrimaryButton({
  label,
  icon = "plus",
  onPress,
  disabled = false,
}: {
  label: string;
  icon?: FeatherName;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primaryButton,
        (pressed || disabled) && styles.controlPressed,
      ]}
    >
      <Feather name={icon} size={15} color={desktopPalette.primaryForeground} />
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon?: FeatherName;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.secondaryButton,
        pressed && styles.controlPressed,
      ]}
    >
      {icon ? (
        <Feather name={icon} size={15} color={desktopPalette.textSecondary} />
      ) : null}
      <Text style={styles.secondaryButtonText}>{label}</Text>
    </Pressable>
  );
}

export function DesktopCard({
  children,
  nativeID,
  style,
}: {
  children: React.ReactNode;
  nativeID?: string;
  style?: ViewStyle;
}) {
  return <View nativeID={nativeID} style={[styles.card, style]}>{children}</View>;
}

export function SummaryMetricCard({
  label,
  value,
  detail,
  icon,
  tone = "purple",
}: {
  label: string;
  value: string;
  detail: string;
  icon: FeatherName;
  tone?: "purple" | "green" | "red" | "amber" | "blue";
}) {
  const tones = {
    purple: {
      color: desktopPalette.purple,
      background: desktopPalette.purpleSoft,
    },
    green: {
      color: desktopPalette.green,
      background: desktopPalette.greenSoft,
    },
    red: { color: desktopPalette.red, background: desktopPalette.redSoft },
    amber: {
      color: desktopPalette.amber,
      background: desktopPalette.amberSoft,
    },
    blue: { color: desktopPalette.blue, background: desktopPalette.blueSoft },
  }[tone];
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricCopy}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text
          style={[
            styles.metricValue,
            {
              color: tone === "red" ? desktopPalette.red : desktopPalette.text,
            },
          ]}

        >
          {value}
        </Text>
        <Text style={styles.metricDetail} >
          {detail}
        </Text>
      </View>
      <View style={[styles.metricIcon, { backgroundColor: tones.background }]}>
        <Feather name={icon} size={21} color={tones.color} />
      </View>
    </View>
  );
}

export function CardHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.cardHeader}>
      <Text style={styles.cardTitle}>{title}</Text>
      {action}
    </View>
  );
}

export function StatusBadge({
  label,
  tone = "purple",
  truncate = false,
}: {
  label: string;
  tone?: "purple" | "green" | "red" | "amber" | "blue" | "gray";
  truncate?: boolean;
}) {
  const colors = {
    purple: [desktopPalette.purpleSoft, desktopPalette.purpleDark],
    green: [desktopPalette.greenSoft, desktopPalette.green],
    red: [desktopPalette.redSoft, desktopPalette.red],
    amber: [desktopPalette.amberSoft, desktopPalette.amber],
    blue: [desktopPalette.blueSoft, desktopPalette.blue],
    gray: [desktopPalette.surfaceMuted, desktopPalette.textSecondary],
  }[tone];
  return (
    <View style={[styles.badge, truncate && styles.badgeConstrained, { backgroundColor: colors[0] }]}>
      <Text numberOfLines={truncate ? 1 : undefined} style={[styles.badgeText, truncate && styles.badgeTextConstrained, { color: colors[1] }]}>{label}</Text>
    </View>
  );
}

export function DesktopSearch({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  return (
    <View style={styles.desktopSearch}>
      <Feather name="search" size={15} color={desktopPalette.faint} />
      <TextInput
        accessibilityLabel={placeholder}
        value={value} sensitive={moneyPrivacySearchSensitive(value)}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={desktopPalette.faint}
        style={styles.desktopSearchInput}
      />
    </View>
  );
}

export function FilterButton({
  label,
  onPress,
  active = false,
}: {
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filterButton,
        active && styles.filterButtonActive,
        pressed && styles.controlPressed,
      ]}
    >
      <Text
        style={[
          styles.filterButtonText,
          active && styles.filterButtonTextActive,
        ]}
      >
        {label}
      </Text>
      <Feather
        name="chevron-down"
        size={14}
        color={active ? desktopPalette.purple : desktopPalette.muted}
      />
    </Pressable>
  );
}

export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={styles.toggleRow}
    >
      <Text style={styles.toggleLabel}>{label}</Text>
      <View style={[styles.toggle, value && styles.toggleOn]}>
        <View style={[styles.toggleKnob, value && styles.toggleKnobOn]} />
      </View>
    </Pressable>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.stateWrap}>
      <View style={styles.stateIcon}>
        <Feather name="inbox" size={22} color={desktopPalette.purple} />
      </View>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {action}
    </View>
  );
}

export function LoadingState({
  label = "Loading your data...",
}: {
  label?: string;
}) {
  return (
    <View style={styles.stateWrap}>
      <Text style={styles.stateTitle}>{label}</Text>
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.stateWrap}>
      <Text style={[styles.stateTitle, { color: desktopPalette.red }]}>
        Something went wrong
      </Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {onRetry ? (
        <SecondaryButton
          label="Try again"
          icon="refresh-cw"
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}

export const desktopTableStyles = StyleSheet.create({
  table: { overflow: "hidden" },
  header: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: desktopPalette.borderSoft,
    backgroundColor: desktopPalette.surfaceMuted,
  },
  headerText: {
    color: desktopPalette.muted,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: desktopPalette.borderSoft,
  },
  cellText: {
    color: desktopPalette.textSecondary,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  cellStrong: {
    color: desktopPalette.text,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
});

const styles = StyleSheet.create({
  page: { flex: 1, minWidth: 0, minHeight: 0, width: "100%", maxWidth: 1800, alignSelf: "center", backgroundColor: desktopPalette.canvas, padding: 22, paddingHorizontal: 24 },
  pageHeader: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 18,
    marginBottom: 14,
  },
  pageHeaderCopy: { flex: 1, minWidth: 215 },
  pageTitle: {
    color: desktopPalette.text,
    fontSize: 27,
    lineHeight: 33,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.9,
  },
  pageDescription: {
    color: desktopPalette.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  pageActions: { maxWidth: "100%", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  primaryButton: {
    minHeight: 38,
    borderRadius: 9,
    backgroundColor: desktopPalette.purple,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  primaryButtonText: {
    color: desktopPalette.primaryForeground,
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  secondaryButton: {
    minHeight: 38,
    borderRadius: 9,
    backgroundColor: desktopPalette.surface,
    borderWidth: 1,
    borderColor: desktopPalette.border,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  secondaryButtonText: {
    color: desktopPalette.textSecondary,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  card: {
    borderWidth: 1,
    borderColor: desktopPalette.border,
    borderRadius: 15,
    backgroundColor: desktopPalette.surface,
  },
  metricCard: {
    flex: 1,
    minWidth: 210,
    minHeight: 106,
    borderWidth: 1,
    borderColor: desktopPalette.border,
    borderRadius: 15,
    backgroundColor: desktopPalette.surface,
    padding: 15,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  metricCopy: { flex: 1, minWidth: 122 },
  metricLabel: {
    color: desktopPalette.textSecondary,
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    marginBottom: 8,
  },
  metricValue: {
    color: desktopPalette.text,
    fontSize: 22,
    lineHeight: 26,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: -0.4,
  },
  metricDetail: {
    color: desktopPalette.muted,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 5,
  },
  metricIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cardHeader: {
    minHeight: 49,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: desktopPalette.borderSoft,
  },
  cardTitle: {
    color: desktopPalette.text,
    fontSize: 17,
    letterSpacing: -0.45,
    fontFamily: "Inter_700Bold",
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  badgeConstrained: { minWidth: 0, maxWidth: "100%" },
  badgeTextConstrained: { minWidth: 0, flexShrink: 1 },
  desktopSearch: {
    flex: 1,
    minWidth: 180,
    maxWidth: 330,
    height: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: desktopPalette.border,
    borderRadius: 9,
    backgroundColor: desktopPalette.surface,
    paddingHorizontal: 11,
  },
  desktopSearchInput: {
    flex: 1,
    color: desktopPalette.text,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    outlineStyle: "none",
  } as never,
  filterButton: {
    minHeight: 38,
    minWidth: 118,
    borderWidth: 1,
    borderColor: desktopPalette.border,
    borderRadius: 9,
    backgroundColor: desktopPalette.surface,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  filterButtonActive: {
    borderColor: desktopPalette.purple,
    backgroundColor: desktopPalette.purpleSoft,
  },
  filterButtonText: {
    color: desktopPalette.textSecondary,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  filterButtonTextActive: { color: desktopPalette.purpleDark },
  toggleRow: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  toggleLabel: {
    color: desktopPalette.textSecondary,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  toggle: {
    width: 34,
    height: 20,
    padding: 2,
    borderRadius: 10,
    backgroundColor: desktopPalette.faint,
  },
  toggleOn: { backgroundColor: desktopPalette.purple },
  toggleKnob: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#ffffff",
  },
  toggleKnobOn: { marginLeft: 14 },
  stateWrap: {
    minHeight: 170,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  stateIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: desktopPalette.purpleSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  stateTitle: {
    color: desktopPalette.text,
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  stateMessage: {
    maxWidth: 360,
    color: desktopPalette.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 5,
    marginBottom: 12,
  },
  controlPressed: { opacity: 0.68 },
});
