import { DesktopAddMenu } from "@/components/desktop/DesktopAddMenu";
import { mobileProfile } from "@/components/MobileBrandHeader";
import { desktopSettingsDestination } from "@/lib/settingsNavigation";
import type { DesktopAddAction } from "@/lib/desktopActions";
import { floContext } from "@/components/FloLauncher";
import { FlowWordmark } from "@/components/FlowWordmark";
import { MoneyPrivacyToggle } from "@/components/privacy/MoneyPrivacyControls";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useThemeMode } from "@/context/ThemeContext";
import Feather from "@expo/vector-icons/Feather";
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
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

// Only mounted in the web shell. Keep keyboard focus and pointer feedback local to the website.
const desktopStyles = `
  #fl-website :is([role=button],[role=link],[role=menuitem]):focus-visible,
  #fl-website [data-ledger-row]:focus-visible {
    outline: 2px solid var(--fl-desktop-purple-strong);
    outline-offset: -2px;
  }
  #fl-website :is([role=menuitem],[data-ledger-row]):is(:hover,:focus-visible),
  #fl-website #fl-toolbar [role=button]:not([aria-expanded]):hover {
    background-color: var(--fl-desktop-surface-muted) !important;
  }
  #fl-website #fl-toolbar [aria-expanded]:hover {
    filter: brightness(1.08);
  }
  #fl-website :is([role=button],[role=link],[role=menuitem]) {
    cursor: pointer;
  }
  #fl-website [aria-disabled=true] { cursor: default; }
  #fl-website [data-fl-tip]:is(:hover,:focus-visible)::after {
    content: attr(aria-label);
    position: fixed;
    left: 70px;
    z-index: 100;
    background: var(--fl-desktop-text);
    color: var(--fl-desktop-surface);
    padding: 7px 12px;
    font: 600 12px Inter_600SemiBold, sans-serif;
    border-radius: 7px;
    pointer-events: none;
  }
`;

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
      {...(collapsed ? { dataSet: { flTip: "true" } } : {})}
      accessibilityState={{ selected: active }}
      aria-current={active ? "page" : undefined}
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
      <Feather name={icon} size={18} color={active ? palette.purpleDark : palette.textSecondary} />
      {!collapsed ? (
        <Text style={[styles.navLabel, active && styles.navLabelActive]}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

type PlanMenuProps = { onAdd: (action: DesktopAddAction) => void };

function PlanMenu({ onAdd }: PlanMenuProps) {
  const [open, setOpen] = useState(false);
  const panel = useRef<View>(null);
  const trigger = useRef<View>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const root = panel.current as unknown as HTMLElement | null;
      if (!root?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <View ref={panel}>
      <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel="Add new"
        aria-expanded={open} aria-haspopup="menu"
        accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)}
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
        <Feather name="plus" size={16} color={palette.primaryForeground} />
        <Text style={styles.addText}>Add new</Text>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={14} color={palette.primaryForeground} />
      </Pressable>
      {open ? <DesktopAddMenu style={styles.menu} onSelect={action => {
        setOpen(false);
        onAdd(action);
      }} /> : null}
    </View>
  );
}

function WorkspaceToolbar({ onAdd }: PlanMenuProps) {
  const router = useRouter();
  const { user } = useAuth();
  const { initials } = mobileProfile(user);
  const { openCommands, openNotifications, openSearch, unreadNotificationCount } = useAppDiscovery();
  return (
    <View nativeID="fl-toolbar" style={styles.toolbar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Search FlowLedger"
        accessibilityHint="Search this household's bills, debts, buckets, goals, activity, reports, and settings"
        onPress={openSearch} style={styles.search}>
        <Feather name="search" size={16} color={palette.muted} />
        <Text style={styles.searchText}>Search FlowLedger</Text>
        <Text style={styles.shortcut}>/</Text>
      </Pressable>
      <View style={styles.spacer} />
      <Pressable accessibilityRole="button" accessibilityLabel="Open quick actions"
        onPress={openCommands} style={styles.commands}>
        <Feather name="zap" size={15} color={palette.purpleDark} />
        <Text style={styles.commandText}>Quick actions</Text>
      </Pressable>
      <PlanMenu onAdd={onAdd} />
      <View style={styles.verticalDivider} />
      <MoneyPrivacyToggle />
      <Pressable accessibilityRole="button"
        accessibilityLabel={`Open notifications${unreadNotificationCount ? `, ${unreadNotificationCount} unread` : ""}`}
        onPress={openNotifications} style={styles.alerts}>
        <Feather name="bell" size={18} color={palette.textSecondary} />
        {unreadNotificationCount > 0 ? (
          <View style={styles.notificationBadge}>
            <Text style={styles.notificationBadgeText}>{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable accessibilityRole="link" accessibilityLabel="Open Settings"
        onPress={() => router.push({ pathname: "/(tabs)/more", params: { section: "overview" } })}
        style={styles.profile}>
        {initials ? <Text style={styles.profileText}>{initials}</Text> : <Feather name="user" size={17} color={palette.purpleDark} />}
      </Pressable>
    </View>
  );
}

export function DesktopChrome({ children, onAdd }: PlanMenuProps & { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ view?: string; section?: string }>();
  const { width, height } = useWindowDimensions();
  const { signOut, user } = useAuth();
  const { activeHousehold, settings } = useBudget();
  const colors = useColors();
  const { appearance } = useThemeMode();
  const [sidebarPreference, setSidebarPreference] = useState<boolean>();
  const collapsed = sidebarPreference ?? width < 1180;

  const preferenceScope = user && activeHousehold
    ? { userId: user.id, householdId: activeHousehold.householdId }
    : null;

  useEffect(() => {
    setSidebarPreference(undefined);
    if (!preferenceScope) return;
    let active = true;
    void readInterfacePreferences(preferenceScope.userId, preferenceScope.householdId).then(preferences => {
      if (active && typeof preferences.sidebarCollapsed === "boolean") {
        setSidebarPreference(preferences.sidebarCollapsed);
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
  const compact = height < 815;
  const short = height < 800;
  const layout = { collapsed, compact };
  const destination = desktopSettingsDestination(pathname, params.section);

  const renderTab = (tab: DesktopPlanningTab) => (
    <SidebarLink
      key={tab.name}
      {...layout}
      label={tab.title}
      icon={tab.name === "index" ? "grid" : tab.icon as FeatherName}
      active={destination ? tab.name === destination : isDesktopPlanningTabActive(tab.name, pathname, params.view ?? null)}
      onPress={() => {
        if (tab.name === "more") {
          router.push({ pathname: "/(tabs)/more", params: { section: "overview" } });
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
    setSidebarPreference(next);
    if (preferenceScope) {
      void updateInterfacePreferences(preferenceScope.userId, preferenceScope.householdId, {
        sidebarCollapsed: next,
      });
    }
  };

  return (
    <View nativeID="fl-website"
      style={[
        styles.root,
        desktopThemeVariables(colors.isDark, appearance),
        { backgroundColor: palette.canvas },
      ]}
    >
      {React.createElement("style", null, desktopStyles)}
      <View role="navigation" style={[styles.sidebar, { width: sidebarWidth }]}>
        <Pressable
          accessibilityLabel="FlowLedger home"
          accessibilityRole="link"
          onPress={() => router.push("/(tabs)")}
          style={[styles.brand, isCollapsed && styles.brandCollapsed]}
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
          {!isCollapsed ? <Text style={styles.navEyebrow}>Workspace</Text> : null}
          {navigation.filter(tab => tab.name === "index").map(renderTab)}
          <SidebarLink {...layout} label="Accounts" icon="layers" active={destination === "accounts"}
            onPress={() => router.push("/(tabs)/accounts")} />
          {navigation.filter(tab => tab.name === "transactions" || tab.name === "bills" || tab.name === "debt").map(renderTab)}
          <SidebarLink {...layout} label="Transfers" icon="shuffle" active={pathname === "/transfers"}
            onPress={() => router.push("/(tabs)/transfers")} />
          <SidebarLink {...layout} label="Review" icon="check-square" active={destination === "review"}
            onPress={() => router.push("/(tabs)/review")} />
          <View style={[styles.divider, compact && styles.dividerCompact]} />
          {!isCollapsed ? <Text style={styles.navEyebrow}>Planning</Text> : null}
          {navigation.filter(tab => tab.name === "monthly").map(renderTab)}
          <SidebarLink
            {...layout}
            label="Savings"
            icon="target"
            active={destination === "goals"}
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

      <View style={styles.main}>
        <WorkspaceToolbar onAdd={onAdd} />
        <View style={styles.viewport}>{children}</View>
      </View>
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
    height: 64, paddingHorizontal: 24, flexDirection: "row", alignItems: "center",
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  brandCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
  navScroll: { flex: 1, minHeight: 0 },
  navContent: { paddingHorizontal: 14, paddingVertical: 21, gap: 3 },
  navContentCollapsed: { paddingHorizontal: 13 },
  navContentCompact: { gap: 2 },
  navContentShort: { paddingVertical: 9 },
  divider: { height: 1, backgroundColor: palette.borderSoft, marginVertical: 13, marginHorizontal: 9 },
  dividerCompact: { marginVertical: 6 },
  spacer: { flexGrow: 1 },
  toolbar: {
    zIndex: 20, height: 64, paddingHorizontal: 24, backgroundColor: palette.surface,
    borderBottomWidth: 1, borderBottomColor: palette.border, flexDirection: "row", alignItems: "center", gap: 10,
  },
  search: {
    minWidth: 196, width: "36%", maxWidth: 520, flexShrink: 1, height: 37,
    borderWidth: 1, borderColor: palette.border, backgroundColor: palette.canvas, borderRadius: 10,
    paddingHorizontal: 11, gap: 10, flexDirection: "row", alignItems: "center",
  },
  searchText: { flex: 1, color: palette.muted, fontFamily: "Inter_500Medium", fontSize: 13 },
  shortcut: {
    color: palette.muted, fontSize: 11, fontFamily: "Inter_600SemiBold", backgroundColor: palette.surface,
    borderWidth: 1, borderColor: palette.border, borderRadius: 5, width: 20, lineHeight: 19, textAlign: "center",
  },
  commands: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 9 },
  commandText: { color: palette.textSecondary, fontSize: 13, fontFamily: "Inter_600SemiBold" },
  add: {
    height: 36, paddingHorizontal: 13, flexDirection: "row", alignItems: "center",
    gap: 6, backgroundColor: palette.purple, borderRadius: 9,
  },
  addText: { color: palette.primaryForeground, fontSize: 13, fontFamily: "Inter_700Bold" },
  menu: { top: 43, right: 0 },
  verticalDivider: { width: 1, height: 22, backgroundColor: palette.border, marginHorizontal: 6 },
  alerts: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  notificationBadge: {
    position: "absolute", top: -2, right: -2, minWidth: 17, height: 17, borderRadius: 9,
    backgroundColor: "#be3455", borderWidth: 1, borderColor: palette.surface, alignItems: "center",
    justifyContent: "center", paddingHorizontal: 3,
  },
  notificationBadgeText: { color: "#ffffff", fontFamily: "Inter_800ExtraBold", fontSize: 9 },
  profile: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.purpleSoft, alignItems: "center", justifyContent: "center" },
  profileText: { fontFamily: "Inter_700Bold", fontSize: 13, color: palette.purpleDark },
  viewport: { flex: 1, minHeight: 0, minWidth: 0, overflow: "hidden" },
  navEyebrow: {
    color: palette.muted,
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.3,
    textTransform: "uppercase",
    paddingHorizontal: 16,
    paddingTop: 3,
    paddingBottom: 7,
  },
  navItem: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  navItemCompact: { minHeight: 36 },
  navItemCollapsed: { justifyContent: "center", paddingHorizontal: 0 },
  navItemHovered: { backgroundColor: palette.surfaceMuted },
  navItemActive: { backgroundColor: palette.purpleSoft },
  navLabel: {
    flex: 1,
    minWidth: 0,
    color: palette.textSecondary,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  navLabelActive: {
    color: palette.purpleDark,
    fontFamily: "Inter_700Bold",
  },
  settingsRow: { paddingHorizontal: 14, paddingBottom: 4 },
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
