import Feather from "@expo/vector-icons/Feather";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";

import { floContext } from "@/components/FloLauncher";
import { FlowWordmark } from "@/components/FlowWordmark";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useAppDiscovery } from "@/context/AppDiscoveryContext";
import { useAuth } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import { tabBadgeValue } from "@/lib/tabBadge";

// Share the tab layout's settled, grouped count across all mobile headers.
export const OverdueDebtCountContext = React.createContext(0);

// Avoid displaying the email address on shared screens when no name is set.
export function mobileProfile(user: ReturnType<typeof useAuth>["user"]) {
  const metadata = user?.user_metadata;
  const savedName = [metadata?.full_name, metadata?.name, metadata?.display_name, metadata?.given_name]
    .find(value => typeof value === "string" && value.trim() && !value.includes("@"));
  const names: string[] = savedName ? savedName.trim().split(/\s+/) : [];
  const initials = [names[0], names.length > 1 ? names[names.length - 1] : undefined]
    .map(name => Array.from(name ?? "")[0] ?? "")
    .join("")
    .toLocaleUpperCase();
  return { firstName: names[0], initials };
}

export function MobileBrandHeader() {
  const c = useColors();
  const router = useRouter();
  const pathname = usePathname();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const debtActive = pathname === "/bills" && view === "debt";
  const overdueDebtCount = React.useContext(OverdueDebtCountContext);
  const debtBadge = tabBadgeValue(overdueDebtCount);
  const { width, fontScale } = useWindowDimensions();
  const { user } = useAuth();
  const { initials } = mobileProfile(user);
  const { openNotifications, unreadNotificationCount } = useAppDiscovery();
  const compact = width < 385 || fontScale > 1.1;
  const button = [styles.control, compact && styles.compact, { borderColor: c.border, backgroundColor: c.card }];
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="FlowLedger home"
        onPress={() => router.navigate("/(tabs)")}
        style={styles.brand}
      >
        <FlowWordmark dashboard compact={width < 360 || fontScale > 1.1} iconOnly={width < 310 || fontScale > 1.35} />
      </Pressable>
      <View style={[styles.controls, compact && styles.tight]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={debtBadge ? `Debt, ${overdueDebtCount} past-due debt${overdueDebtCount === 1 ? "" : "s"}` : "Debt"}
          accessibilityState={{ selected: debtActive }}
          aria-pressed={debtActive}
          hitSlop={3}
          onPress={() => router.navigate({ pathname: "/(tabs)/bills", params: { view: "debt" } })}
          style={({ pressed }) => [
            styles.debt,
            compact && styles.debtCompact,
            { backgroundColor: debtActive ? c.primary : c.secondary },
            pressed && styles.pressed,
          ]}
        >
          {width >= 410 && !compact ? <Feather name="credit-card" size={15} color={debtActive ? c.primaryForeground : c.secondaryForeground} /> : null}
          <Text style={[styles.debtLabel, { color: debtActive ? c.primaryForeground : c.secondaryForeground }]}>Debt</Text>
          {debtBadge ? (
            <View style={[styles.badge, { backgroundColor: c.destructive, borderColor: c.card }]}>
              <Text style={[styles.count, { color: c.destructiveForeground }]}>{debtBadge}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ask Flo"
          hitSlop={3}
          onPress={() => router.push({ pathname: "/(tabs)/flo", params: { sourceRoute: pathname, entityType: floContext(pathname).entityType } })}
          style={({ pressed }) => [button, pressed && styles.pressed]}
        >
          <LinearGradient colors={["#36d8ac", "#01858b", "#224570"]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.spark}>
            <Svg width={16} height={16} viewBox="0 0 16 16">
              <Path fill="#fff" d="M8 0 10.1 5.9 16 8 10.1 10.1 8 16 5.9 10.1 0 8 5.9 5.9Z" />
            </Svg>
          </LinearGradient>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ""}`}
          hitSlop={3}
          onPress={openNotifications}
          style={({ pressed }) => [button, pressed && styles.pressed]}
        >
          <Feather name="bell" size={19} color={c.foreground} />
          {unreadNotificationCount > 0 ? (
            <View style={[styles.badge, { backgroundColor: c.destructive, borderColor: c.card }]}>
              <Text style={[styles.count, { color: c.destructiveForeground }]}>{unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Settings"
          hitSlop={3}
          onPress={() => router.push({ pathname: "/(tabs)/more", params: { section: "overview" } })}
          style={({ pressed }) => [
            button,
            { backgroundColor: c.secondary, borderColor: c.secondary },
            pressed && styles.pressed,
          ]}
        >
          {initials
            ? <Text style={[styles.initials, { color: c.secondaryForeground }]}>{initials}</Text>
            : <Feather name="user" size={18} color={c.secondaryForeground} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 18 },
  brand: { minHeight: 40, justifyContent: "center" },
  controls: { flexDirection: "row", alignItems: "center", gap: 10, marginLeft: "auto" },
  tight: { gap: 6 },
  debt: { flexDirection: "row", gap: 5, alignItems: "center", justifyContent: "center", minHeight: 38, paddingHorizontal: 11, borderRadius: 19 },
  debtCompact: { minHeight: 34, paddingHorizontal: 8 },
  debtLabel: { fontSize: 12, fontWeight: "700" },
  control: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  compact: { width: 34, height: 34 },
  pressed: { opacity: 0.72 },
  initials: { fontSize: 13, fontWeight: "700" },
  badge: { position: "absolute", top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  count: { fontSize: 9, fontWeight: "700" },
  spark: { width: 22, height: 22, borderRadius: 11, justifyContent: "center", alignItems: "center" },
});
