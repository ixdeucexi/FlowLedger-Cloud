import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef } from "react";
import { AccessibilityInfo, findNodeHandle, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { InAppNotification, InAppNotificationTone } from "@/lib/notificationCenter";
import { MakeBillSavingsAvailable } from "@/components/MakeBillSavingsAvailable";
import { AccessibleIconButton } from "@/components/AccessiblePressable";

type Props = {
  visible: boolean;
  notifications: InAppNotification[];
  readIds: string[];
  onOpen: (notification: InAppNotification) => void;
  onRead: (id: string) => void;
  onDismiss: (id: string) => void;
  onMarkAllRead: () => void;
  onClose: () => void;
};

const ICONS: Record<InAppNotification["type"], React.ComponentProps<typeof Feather>["name"]> = {
  bill: "file-text",
  bill_savings: "trending-down",
  auto_approval: "check-circle",
  forecast: "alert-triangle",
  goal: "target",
  debt: "credit-card",
  review: "check-square",
  tip: "book-open",
};

function timestampLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function NotificationCenterModal({ visible, notifications, readIds, onOpen, onRead, onDismiss, onMarkAllRead, onClose }: Props) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 700;
  const reduceMotion = useReducedMotion();
  const read = new Set(readIds);
  const titleRef = useRef<Text>(null);
  const unread = notifications.filter(item => !read.has(item.id)).length;
  useBackDismiss(visible, onClose);

  useEffect(() => {
    if (!visible || Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, visible]);

  useEffect(() => {
    if (!visible || Platform.OS === "web") return;
    const timer = setTimeout(() => {
      const node = findNodeHandle(titleRef.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 120);
    return () => clearTimeout(timer);
  }, [visible]);

  const toneColor = (tone: InAppNotificationTone) => tone === "risk" ? c.destructive : tone === "watch" ? c.warning : tone === "safe" ? c.success : c.primary;

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? "none" : compact ? "slide" : "fade"} onRequestClose={onClose}>
      <View style={[styles.backdrop, compact && styles.backdropCompact]}>
        <Pressable accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFillObject} onPress={onClose} />
        <View
          accessibilityLabel="Notifications dialog"
          accessibilityViewIsModal
          style={[
            styles.dialog,
            compact && styles.dialogCompact,
            { backgroundColor: c.isDark ? "#080c17" : "#ffffff", borderColor: c.border, paddingTop: compact ? Math.max(insets.top, 12) : 0, paddingBottom: compact ? Math.max(insets.bottom, 14) : 0 },
          ]}
        >
          <View style={[styles.header, width < 360 && styles.smallHeader, { borderBottomColor: c.border }]}>
            <View style={styles.headerCopy}>
              <Text ref={titleRef} accessibilityRole="header" style={[styles.title, width < 360 && styles.smallTitle, { color: c.foreground }]}>Notifications</Text>
              <Text style={[styles.subtitle, { color: c.mutedForeground }]}>{unread ? `${unread} unread for this household` : "You’re all caught up"}</Text>
            </View>
            {unread ? (
              <Pressable accessibilityRole="button" onPress={onMarkAllRead} style={styles.markAllButton}>
                <Text style={[styles.markAllText, { color: c.primary }]}>Mark all read</Text>
              </Pressable>
            ) : null}
            <AccessibleIconButton accessibilityLabel="Close notifications" icon="x" size={22} color={c.mutedForeground} onPress={onClose} style={styles.closeButton} />
          </View>
          <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            {notifications.map(notification => {
              const color = toneColor(notification.tone);
              const isUnread = !read.has(notification.id);
              return (
                <View key={notification.id} style={[styles.item, { borderColor: c.border, backgroundColor: isUnread ? c.primary + "0C" : c.card }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${isUnread ? "Unread. " : ""}${notification.title}. ${notification.body}`}
                    onPress={() => onOpen(notification)}
                    style={({ pressed }) => [styles.itemMain, { opacity: pressed ? 0.72 : 1 }]}
                  >
                    <View style={[styles.itemIcon, { backgroundColor: color + "17", borderColor: color + "32" }]}>
                      <Feather name={ICONS[notification.type]} size={18} color={color} />
                    </View>
                    <View style={styles.itemCopy}>
                      <View style={styles.itemTitleRow}>
                        <Text style={[styles.itemTitle, { color: c.foreground }]}>{notification.title}</Text>
                        {isUnread ? <View accessibilityLabel="Unread" style={[styles.unreadDot, { backgroundColor: c.primary }]} /> : null}
                      </View>
                      <Text style={[styles.itemBody, { color: c.mutedForeground }]}>{notification.body}</Text>
                      <Text style={[styles.itemTime, { color }]}>{notification.type === "tip" ? "Account tip · " : ""}{timestampLabel(notification.timestamp)}</Text>
                    </View>
                    <Feather name="chevron-right" size={17} color={c.mutedForeground} />
                  </Pressable>
                  {notification.type === "bill_savings" ? (
                    <View style={styles.savingsActions}>
                      <Pressable accessibilityRole="button" onPress={() => onOpen(notification)} style={styles.markAllButton}>
                        <Text style={[styles.markAllText, { color: c.primary }]}>View details</Text>
                      </Pressable>
                      {notification.rolloverTransactionId ? (
                        <MakeBillSavingsAvailable transactionId={notification.rolloverTransactionId} onPress={() => onRead(notification.id)} />
                      ) : null}
                    </View>
                  ) : null}
                  <AccessibleIconButton accessibilityLabel={`Dismiss ${notification.title}`} icon="x" size={16} color={c.mutedForeground} onPress={() => onDismiss(notification.id)} style={styles.dismissButton} />
                </View>
              );
            })}
            {notifications.length === 0 ? (
              <View style={styles.empty}>
                <View style={[styles.emptyIcon, { backgroundColor: c.success + "16" }]}><Feather name="check-circle" size={26} color={c.success} /></View>
                <Text style={[styles.emptyTitle, { color: c.foreground }]}>You&apos;re all caught up</Text>
                <Text style={[styles.emptyBody, { color: c.mutedForeground }]}>Auto-approved transactions, bill reminders, forecast warnings, milestones, and account tips will appear here.</Text>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(2,6,23,0.72)", alignItems: "flex-end", paddingTop: 72, paddingRight: 28, paddingBottom: 28 },
  backdropCompact: { paddingTop: 0, paddingRight: 0, paddingBottom: 0, justifyContent: "flex-end", alignItems: "center" },
  dialog: { width: 430, maxWidth: "94%", maxHeight: "86%", borderRadius: 22, borderWidth: 1, overflow: "hidden", shadowColor: "#7c3aed", shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 16 } },
  dialogCompact: { width: "100%", maxWidth: "100%", height: "100%", maxHeight: "100%", borderRadius: 0 },
  header: { minHeight: 76, borderBottomWidth: 1, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", gap: 10 },
  smallHeader: { paddingHorizontal: 10, gap: 4 },
  smallTitle: { fontSize: 18 },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontFamily: "Inter_800ExtraBold", fontSize: 21, letterSpacing: -0.3 },
  subtitle: { fontFamily: "Inter_500Medium", fontSize: 12, marginTop: 3 },
  markAllButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 7 },
  markAllText: { fontFamily: "Inter_700Bold", fontSize: 12 },
  closeButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  list: { padding: 12, gap: 9 },
  item: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  itemMain: { minHeight: 96, padding: 13, flexDirection: "row", alignItems: "flex-start", gap: 11 },
  itemIcon: { width: 40, height: 40, borderRadius: 13, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  itemCopy: { flex: 1, minWidth: 0 },
  itemTitleRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  itemTitle: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 14, lineHeight: 19 },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  itemBody: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 18, marginTop: 3 },
  itemTime: { fontFamily: "Inter_700Bold", fontSize: 10, marginTop: 7 },
  savingsActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingLeft: 12, paddingRight: 50, paddingBottom: 10 },
  dismissButton: { position: "absolute", right: 3, bottom: 3, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", paddingHorizontal: 26, paddingVertical: 64 },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 15 },
  emptyTitle: { fontFamily: "Inter_800ExtraBold", fontSize: 18 },
  emptyBody: { fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 20, textAlign: "center", marginTop: 7 },
});
