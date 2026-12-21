import Feather from "@expo/vector-icons/Feather";
import React from "react";
import { StyleSheet } from "react-native";

import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import {
  settingsSectionById,
  TOOLS_AND_LISTS,
  type SettingsDestinationId,
  type SettingsSectionId,
  type SettingsStatus,
  visibleSettingsGroups,
} from "@/lib/settingsHub";
import { desktopPalette as p, PageHeader, SecondaryButton } from "./DesktopUI";

type DirectoryProps = {
  active: SettingsSectionId;
  householdName: string;
  householdRole: string;
  identity: string;
  membershipLabel: string;
  isAdmin: boolean;
  statuses: Partial<Record<SettingsDestinationId, SettingsStatus>>;
  onOpenSection: (section: SettingsSectionId) => void;
};

const toolColors = {
  buckets: [p.blue, p.blueSoft],
  goals: [p.green, p.greenSoft],
  review: [p.amber, p.amberSoft],
  reports: [p.purpleDark, p.purpleSoft],
  subscriptions: [p.blue, p.blueSoft],
};
type IconName = React.ComponentProps<typeof Feather>["name"];

function Status({ status }: { status?: SettingsStatus }) {
  if (!status) return null;
  const alert = status.tone === "attention";
  return (
    <View style={[s.badge, alert && { backgroundColor: p.amberSoft }]}>
      <Text style={[s.caption, alert && { color: p.amber }]}>{status.label}</Text>
    </View>
  );
}

/** The global toolbar already provides search, notifications and quick actions. */
export default function DesktopSettingsDirectory({
  active, householdName, householdRole, identity, membershipLabel, isAdmin, statuses, onOpenSection,
}: DirectoryProps) {
  const groups = visibleSettingsGroups(isAdmin);
  if (active !== "overview") {
    const current = settingsSectionById(active);
    const group = [TOOLS_AND_LISTS, ...groups].find(item => item.sectionIds.some(id => id === active));
    if (!group) return null;
    return (
      <View style={s.heading}>
        <PageHeader
          title={current.label}
          description={current.description}
          actions={<SecondaryButton label="All settings" icon="settings" onPress={() => onOpenSection("overview")} />}
        />
        <View style={s.tabs}>
          {group.sectionIds.map(id => {
            const selected = id === active;
            const section = settingsSectionById(id);
            const color = selected ? p.purpleDark : p.textSecondary;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => { if (!selected) onOpenSection(id); }}
                style={({ pressed }) => [s.tab, selected && s.selectedTab, pressed && s.pressed]}
              >
                <Feather name={section.icon as IconName} size={15} color={color} />
                <Text style={[s.tabLabel, { color }]}>{section.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View style={s.directory}>
      <PageHeader
        title="Settings"
        description="Manage your household, plan and preferences."
        actions={(
          <View style={s.identity}>
            <View style={[s.icon, { backgroundColor: p.greenSoft }]}>
              <Feather name="users" size={17} color={p.green} />
            </View>
            <View style={s.copy}>
              <Text style={s.label}>{householdName}</Text>
              <Text style={s.caption}>{identity} · {householdRole}</Text>
            </View>
            <Status status={{ label: membershipLabel }} />
          </View>
        )}
      />
      <View style={s.tools}>
        <Text accessibilityRole="header" style={s.title}>{TOOLS_AND_LISTS.label}</Text>
        <View style={s.shortcuts}>
          {TOOLS_AND_LISTS.sectionIds.map(id => {
            const section = settingsSectionById(id);
            const [color, backgroundColor] = toolColors[id];
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityHint={section.description}
                onPress={() => onOpenSection(id)}
                style={({ pressed }) => [s.panel, s.tile, pressed && s.pressed]}
              >
                <View style={s.tileHeading}>
                  <View style={[s.icon, { backgroundColor }]}>
                    <Feather name={section.icon as IconName} size={17} color={color} />
                  </View>
                  <Feather name="arrow-up-right" size={15} color={p.muted} />
                </View>
                <Text style={s.label}>{section.label}</Text>
                <Text style={[s.caption, statuses[id]?.tone === "attention" && { color: p.amber }]}>
                  {statuses[id]?.label ?? section.description}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={s.grid}>
        {groups.map(group => (
          <View key={group.id} style={[s.panel, s.group]}>
            <Text accessibilityRole="header" style={[s.title, s.groupHeading]}>{group.label}</Text>
            {group.sectionIds.map(id => {
              const section = settingsSectionById(id);
              return (
                <Pressable
                  key={id}
                  nativeID={id === "setup" ? "guided-tour-more" : undefined}
                  accessibilityRole="button"
                  onPress={() => onOpenSection(id)}
                  style={({ pressed }) => [s.row, pressed && s.pressed]}
                >
                  <Feather name={section.icon as IconName} size={17} color={p.muted} />
                  <View style={s.copy}>
                    <Text style={s.label}>{section.label}</Text>
                    <Text style={s.caption}>{section.description}</Text>
                  </View>
                  <Status status={statuses[id]} />
                  <Feather name="chevron-right" size={15} color={p.muted} />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  heading: { gap: 14, marginBottom: 18 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 5, borderBottomColor: p.border, borderBottomWidth: 1 },
  tab: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, paddingHorizontal: 11, borderBottomWidth: 2, borderBottomColor: "transparent" },
  selectedTab: { borderBottomColor: p.purpleDark },
  tabLabel: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  directory: { gap: 20 },
  identity: { flexDirection: "row", alignItems: "center", gap: 11, maxWidth: 460, flexShrink: 1 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold", color: p.text, letterSpacing: -0.25 },
  tools: { gap: 11 },
  shortcuts: { flexDirection: "row", gap: 12 },
  panel: { borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, borderRadius: 16, minWidth: 0 },
  tile: { padding: 14, flex: 1, gap: 3 },
  tileHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  icon: { alignItems: "center", justifyContent: "center", width: 34, height: 34, borderRadius: 11 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 18, alignItems: "flex-start" },
  group: { flexBasis: "46%", flexGrow: 1, paddingHorizontal: 17, paddingBottom: 3 },
  groupHeading: { paddingVertical: 15 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: p.borderSoft },
  copy: { flexShrink: 1, flexGrow: 1, gap: 3, minWidth: 0 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: p.text },
  caption: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 17, color: p.muted },
  badge: { alignSelf: "center", maxWidth: "35%", borderRadius: 7, backgroundColor: p.surfaceMuted, paddingHorizontal: 8, paddingVertical: 4 },
  pressed: { opacity: .68 },
});
