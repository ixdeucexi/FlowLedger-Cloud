import { floContext } from "@/components/FloLauncher";
import { FlowWordmark } from "@/components/FlowWordmark";
import { MoneyPrivacyToggle } from "@/components/privacy/MoneyPrivacyControls";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useThemeMode } from "@/context/ThemeContext";
import Feather from "@expo/vector-icons/Feather";
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions } from "react-native";

import {
  desktopPalette as palette,
  desktopThemeVariables,
} from "@/components/desktop/DesktopUI";
import { useAuth } from "@/context/AuthContext";
import { useAppDiscovery } from "@/context/AppDiscoveryContext";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import {
  desktopTabsForPlanning,
  isDesktopPlanningTabActive,
  type DesktopPlanningTab,
} from "@/lib/appTabs";
import { readInterfacePreferences, updateInterfacePreferences } from "@/lib/interfacePreferences";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

function SidebarLink({
  label, icon, active, collapsed, compact, onPress,
}: {
  label: string;
  icon: FeatherName;
  active: boolean;
  collapsed: boolean;
  compact: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => [
        styles.navItem,
        compact && styles.navItemCompact,
        collapsed && styles.navItemCollapsed,
        hovered && styles.navItemHovered,
        active && styles.navItemActive,
        pressed && styles.pressed,
      ]}
    >
      <Feather name={icon} size={20} color={active ? palette.purpleDark : palette.textSecondary} />
      {!collapsed ? (
        <Text style={[styles.navLabel, active && styles.navLabelActive]}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function DesktopChrome({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ view?: string; section?: string }>();
  const { width, height } = useWindowDimensions();
  const { signOut, user } = useAuth();
  const { activeHousehold, settings } = useBudget();
  const colors = useColors();
  const { appearance } = useThemeMode();
  const { openCommands, openNotifications, openSearch, unreadNotificationCount } = useAppDiscovery();
  const [collapsed, setCollapsed] = useState(width < 1180);

  const preferenceScope = user && activeHousehold
    ? { userId: user.id, householdId: activeHousehold.householdId }
    : null;

  useEffect(() => {
    if (!preferenceScope) return;
    let active = true;
    void readInterfacePreferences(preferenceScope.userId, preferenceScope.householdId).then(preferences => {
      if (active && typeof preferences.sidebarCollapsed === "boolean") {
        setCollapsed(preferences.sidebarCollapsed);
      }
    });
    return () => { active = false; };
  }, [preferenceScope?.householdId, preferenceScope?.userId]);

  const navigation = useMemo(
    () => desktopTabsForPlanning(settings.zeroBasedBudgetEnabled),
    [settings.zeroBasedBudgetEnabled],
  );
  const isCollapsed = collapsed;
  const sidebarWidth = isCollapsed ? 76 : 232;
  const compact = height < 940;
  const short = height < 800;
  const layout = { collapsed, compact };
  const savingsActive = isDesktopPlanningTabActive("more", pathname, null) && params.section === "goals";

  const renderTab = (tab: DesktopPlanningTab) => (
    <SidebarLink
      key={tab.name}
      {...layout}
      label={tab.title}
      icon={tab.name === "index" ? "grid" : tab.icon as FeatherName}
      active={!savingsActive && isDesktopPlanningTabActive(tab.name, pathname, params.view ?? null)}
      onPress={() => {
        if (tab.name === "more" && savingsActive) {
          router.push({ pathname: "/(tabs)/more", params: { section: "" } });
        } else {
          router.push(tab.view
            ? { pathname: tab.pathname, params: { view: tab.view } } as never
            : tab.pathname as never);
        }
      }}
    />
  );

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    if (preferenceScope) {
      void updateInterfacePreferences(preferenceScope.userId, preferenceScope.householdId, {
        sidebarCollapsed: next,
      });
    }
  };

  return (
    <View
      style={[
        styles.root,
        desktopThemeVariables(colors.isDark, appearance),
        { backgroundColor: palette.canvas },
      ]}
    >
      <View style={[styles.sidebar, { width: sidebarWidth }]}>
        <Pressable
          accessibilityLabel="FlowLedger home"
          accessibilityRole="link"
          onPress={() => router.push("/(tabs)")}
          style={[styles.brand, compact && styles.brandCompact, short && styles.brandShort, isCollapsed && styles.brandCollapsed]}
        >
          <FlowWordmark iconOnly={isCollapsed} />
        </Pressable>

        <ScrollView
          style={styles.navScroll}
          contentContainerStyle={[
            styles.navContent,
            isCollapsed && styles.navContentCollapsed,
            compact && styles.navContentCompact,
            short && styles.navContentShort,
          ]}
        >
          {navigation.filter(tab => tab.name !== "reports" && tab.name !== "more").map(renderTab)}
          <View style={[styles.divider, compact && styles.dividerCompact]} />
          {!isCollapsed ? <Text style={styles.navEyebrow}>Planning</Text> : null}
          <SidebarLink
            {...layout}
            label="Savings"
            icon="target"
            active={savingsActive}
            onPress={() => router.push({ pathname: "/(tabs)/more", params: { section: "goals" } })}
          />
          <SidebarLink
            {...layout}
            label="Simulator"
            icon="sliders"
            active={pathname === "/plan-simulator"}
            onPress={() => router.push("/plan-simulator")}
          />
          {navigation.filter(tab => tab.name === "reports").map(renderTab)}
          <SidebarLink
            {...layout}
            label="Ask Flo"
            icon="message-circle"
            active={pathname === "/flo"}
            onPress={() => router.push({ pathname: "/(tabs)/flo", params: { sourceRoute: pathname, entityType: floContext(pathname).entityType } })}
          />

          <View style={styles.spacer} />
          <View style={[styles.discoveryActions, isCollapsed && styles.discoveryActionsCollapsed]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search FlowLedger"
              accessibilityHint="Search this household's bills, debts, buckets, goals, activity, reports, and settings"
              onPress={openSearch}
              style={({ pressed }) => [styles.discoveryButton, isCollapsed && styles.discoveryButtonCollapsed, pressed && styles.pressed]}
            >
              <Feather name="search" size={17} color={palette.muted} />
              {!isCollapsed ? <Text style={styles.discoveryText}>Search</Text> : null}
              {!isCollapsed ? <Text style={styles.discoveryShortcut}>/</Text> : null}
            </Pressable>
            <View style={[styles.discoverySecondaryRow, isCollapsed && styles.discoverySecondaryColumn]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open quick actions"
                onPress={openCommands}
                style={({ pressed }) => [styles.discoverySmallButton, isCollapsed && styles.discoverySmallButtonCollapsed, pressed && styles.pressed]}
              >
                <Feather name="zap" size={16} color={palette.purple} />
                {!isCollapsed ? <Text style={styles.discoverySmallText}>Actions</Text> : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ""}`}
                onPress={openNotifications}
                style={({ pressed }) => [styles.discoverySmallButton, isCollapsed && styles.discoverySmallButtonCollapsed, pressed && styles.pressed]}
              >
                <View>
                  <Feather name="bell" size={16} color={palette.muted} />
                  {unreadNotificationCount ? <View style={styles.notificationDot} /> : null}
                </View>
                {!isCollapsed ? <Text style={styles.discoverySmallText}>Alerts</Text> : null}
                {!isCollapsed && unreadNotificationCount ? <View style={styles.notificationBadge}><Text style={styles.notificationBadgeText}>{Math.min(unreadNotificationCount, 99)}</Text></View> : null}
              </Pressable>
            </View>
          </View>
          <MoneyPrivacyToggle label={!isCollapsed} />
        </ScrollView>

        <View style={[styles.settingsRow, isCollapsed && styles.navContentCollapsed]}>
          {navigation.filter(tab => tab.name === "more").map(renderTab)}
        </View>
        <View style={[styles.sidebarFooter, short && styles.sidebarFooterShort, isCollapsed && styles.sidebarFooterCollapsed]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={() => void signOut()}
            style={({ pressed }) => [
              styles.footerButton,
              isCollapsed && styles.footerButtonCollapsed,
              pressed && styles.pressed,
            ]}
          >
            <Feather name="log-out" size={18} color={palette.muted} />
            {!isCollapsed ? (
              <Text style={styles.footerText}>Sign Out</Text>
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            onPress={toggleSidebar}
            style={({ pressed }) => [
              styles.footerButton,
              isCollapsed && styles.footerButtonCollapsed,
              pressed && styles.pressed,
            ]}
          >
            <Feather
              name={isCollapsed ? "chevrons-right" : "chevrons-left"}
              size={18}
              color={palette.muted}
            />
          </Pressable>
        </View>
      </View>

      <View style={styles.main}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: "row",
    overflow: "hidden",
  },
  sidebar: {
    backgroundColor: palette.surface,
    borderRightWidth: 1,
    borderRightColor: palette.border,
    overflow: "hidden",
  },
  brand: {
    height: 106,
    paddingHorizontal: 26,
    flexDirection: "row",
    alignItems: "center",
  },
  brandCompact: { height: 86 },
  brandShort: { height: 62 },
  brandCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
  navScroll: { flex: 1, minHeight: 0 },
  navContent: { flexGrow: 1, paddingHorizontal: 17, paddingVertical: 6, gap: 6 },
  navContentCollapsed: { paddingHorizontal: 12 },
  navContentCompact: { gap: 4 },
  navContentShort: { gap: 2, paddingVertical: 3 },
  divider: { height: 1, backgroundColor: palette.border, marginVertical: 14 },
  dividerCompact: { marginVertical: 8 },
  spacer: { minHeight: 6, flex: 1 },
  discoveryActions: { gap: 7 },
  discoveryActionsCollapsed: { alignItems: "center" },
  discoveryButton: { minHeight: 42, borderWidth: 1, borderColor: palette.border, borderRadius: 11, backgroundColor: palette.surfaceMuted, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 9 },
  discoveryButtonCollapsed: { width: 48, justifyContent: "center", paddingHorizontal: 0 },
  discoveryText: { flex: 1, color: palette.textSecondary, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  discoveryShortcut: { color: palette.faint, fontFamily: "Inter_700Bold", fontSize: 12 },
  discoverySecondaryRow: { flexDirection: "row", gap: 7 },
  discoverySecondaryColumn: { flexDirection: "column" },
  discoverySmallButton: { flex: 1, minHeight: 38, borderWidth: 1, borderColor: palette.border, borderRadius: 10, paddingHorizontal: 4, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  discoverySmallButtonCollapsed: { width: 48, flex: 0, paddingHorizontal: 0 },
  discoverySmallText: { color: palette.muted, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  notificationDot: { position: "absolute", right: -4, top: -4, width: 7, height: 7, borderRadius: 4, backgroundColor: palette.red },
  notificationBadge: { minWidth: 19, height: 19, borderRadius: 10, backgroundColor: palette.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  notificationBadgeText: { color: "#ffffff", fontFamily: "Inter_800ExtraBold", fontSize: 9 },
  navEyebrow: {
    color: palette.muted,
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.3,
    textTransform: "uppercase",
    paddingHorizontal: 16,
    paddingTop: 3,
    paddingBottom: 7,
  },
  navItem: {
    minHeight: 47,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  navItemCompact: { minHeight: 41 },
  navItemCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
  navItemHovered: { backgroundColor: palette.surfaceMuted },
  navItemActive: { backgroundColor: palette.purpleSoft },
  navLabel: {
    flex: 1,
    minWidth: 0,
    color: palette.textSecondary,
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  navLabelActive: {
    color: palette.purpleDark,
    fontFamily: "Inter_700Bold",
  },
  settingsRow: { paddingHorizontal: 17, paddingBottom: 4 },
  sidebarFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    gap: 3,
  },
  sidebarFooterShort: { paddingVertical: 6 },
  sidebarFooterCollapsed: { flexDirection: "column", paddingHorizontal: 0 },
  footerButton: {
    minHeight: 40,
    minWidth: 40,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  footerButtonCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
  footerText: {
    color: palette.muted,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  main: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    backgroundColor: palette.canvas,
  },
  pressed: { opacity: 0.66 },
});
