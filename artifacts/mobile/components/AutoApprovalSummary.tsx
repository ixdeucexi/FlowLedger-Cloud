import Feather from "@expo/vector-icons/Feather";
import React, { useRef } from "react";
import { AccessibilityInfo, findNodeHandle, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccessibleIconButton } from "@/components/AccessiblePressable";
import { MatchedPaymentDecision } from "@/components/MatchedPaymentDecision";
import { MerchantBadge } from "@/components/MerchantBadge";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { surfaceColor } from "@/constants/surfaces";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { scheduleWebStartupBackgroundWork } from "@/lib/webStartupCover";
import { overlayActivity } from "@/lib/overlayActivity";
import { nextApprovalBatch, type AutoApprovalReceipt } from "@/lib/autoApprovalReceipts";

type DialogProps = {
  receipts: readonly AutoApprovalReceipt[];
  onOpen: (receipt: AutoApprovalReceipt) => void;
  onClose: () => void;
};

type Props = Omit<DialogProps, "onClose"> & {
  canEditHousehold: boolean;
  waitingForMatches: boolean;
  onAcknowledge: (ids: readonly string[]) => void;
};

export function AutoApprovalSummary({ receipts, canEditHousehold, waitingForMatches, onAcknowledge, onOpen }: Props) {
  const [batch, setBatch] = React.useState<ReturnType<typeof nextApprovalBatch> | null>(null);
  const visible = receipts.filter(row => batch?.ids.has(row.transaction.id));
  const showing = visible.length > 0;
  React.useEffect(() => {
    if (showing || waitingForMatches || !receipts.length) return;
    let cancel: (() => void) | undefined;
    const schedule = () => {
      cancel?.();
      if (!overlayActivity.getSnapshot()) {
        cancel = scheduleWebStartupBackgroundWork(() => {
          if (!overlayActivity.getSnapshot()) setBatch(nextApprovalBatch(receipts, canEditHousehold));
        }, 350);
      }
    };
    const unsubscribe = overlayActivity.subscribe(schedule);
    schedule();
    return () => { unsubscribe(); cancel?.(); };
  }, [showing, waitingForMatches, receipts, canEditHousehold]);

  if (!showing) return null;
  const close = () => {
    onAcknowledge(visible.map(row => row.transaction.id));
    setBatch(null);
  };
  if (batch?.decision && canEditHousehold) {
    const id = visible[0].transaction.id;
    return <MatchedPaymentDecision key={id} transactionId={id} autoMatched onClose={close} />;
  }
  return <ApprovalDialog receipts={visible} onClose={close} onOpen={receipt => { close(); onOpen(receipt); }} />;
}

function ApprovalDialog({ receipts, onOpen, onClose }: DialogProps) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 700;
  const reducedMotion = useReducedMotion();
  const titleRef = useRef<Text>(null);
  const title = `${receipts.length} transaction${receipts.length === 1 ? "" : "s"} auto-approved`;
  const accent = c.isDark ? "#5eead4" : c.success;
  useBackDismiss(true, onClose);

  const focusTitle = () => {
    if (Platform.OS === "web") return;
    const node = findNodeHandle(titleRef.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };

  return (
    <Modal
      visible transparent
      animationType={reducedMotion ? "none" : compact ? "slide" : "fade"}
      onShow={focusTitle}
      onRequestClose={onClose}
      accessibilityLabel={title}
    >
      <View style={[styles.backdrop, {
        justifyContent: compact ? "flex-end" : "center",
        paddingTop: Math.max(insets.top, 12),
        paddingBottom: compact ? 0 : Math.max(insets.bottom, 12),
        paddingHorizontal: Math.max(insets.left, insets.right),
      }]}>
        <Pressable accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onPress={onClose} style={StyleSheet.absoluteFillObject} />
        <View accessibilityViewIsModal style={[
          styles.dialog,
          compact && styles.sheet,
          { backgroundColor: surfaceColor(c.mode, "modal"), borderColor: c.border },
        ]}>
          <View style={[styles.header, { backgroundColor: accent + "0D" }]}>
            <View style={[styles.icon, { backgroundColor: accent + "1A" }]}>
              <Feather name="check-circle" size={20} color={accent} />
            </View>
            <Text style={[styles.eyebrow, { color: accent }]}>Activity updated</Text>
            <AccessibleIconButton accessibilityLabel="Close auto-approval summary" icon="x" color={c.mutedForeground} onPress={onClose} />
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            <Text ref={titleRef} accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>{title}</Text>
            <Text style={[styles.subtitle, { color: c.mutedForeground }]}>
              FlowLedger matched your posted {receipts.length === 1 ? "charge" : "charges"} to your plan without moving money.
            </Text>
            {receipts.map(receipt => (
              <Pressable
                key={receipt.transaction.id}
                accessibilityRole="button"
                accessibilityLabel={`${receipt.merchant}, ${receipt.money}, ${receipt.date}. Matched to ${receipt.kind}, ${receipt.target}. ${receipt.savingText ?? ""}`.trim()}
                accessibilityHint="Open transaction details in Activity"
                onPress={() => onOpen(receipt)}
                style={({ pressed }) => [styles.card, {
                  backgroundColor: pressed ? c.muted : c.card,
                  borderColor: pressed ? accent : c.border,
                }]}
              >
                <View style={styles.row}>
                  <MerchantBadge transaction name={receipt.merchant} category={receipt.transaction.category} size={36} />
                  <View style={styles.details}>
                    <View style={styles.line}>
                      <Text style={[styles.merchant, { color: c.foreground }]}>{receipt.merchant}</Text>
                      <Text sensitive style={[styles.amount, { color: c.foreground }]}>−{receipt.money}</Text>
                    </View>
                    <Text style={[styles.date, { color: c.mutedForeground }]}>{receipt.date}</Text>
                  </View>
                  <Feather name="chevron-right" size={17} color={c.mutedForeground} />
                </View>
                <View style={[styles.destination, { borderTopColor: c.border }]}>
                  <Text style={[styles.kind, { color: c.mutedForeground }]}>{receipt.kind}</Text>
                  <Text style={[styles.target, { color: c.foreground }]}>{receipt.target}</Text>
                </View>
                {receipt.savingText ? <Text style={[styles.saving, { color: accent }]}>{receipt.savingText}</Text> : null}
              </Pressable>
            ))}
          </ScrollView>
          <View style={[styles.footer, { paddingBottom: compact ? Math.max(insets.bottom, 16) : 18, borderTopColor: c.border }]}>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.done, { backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 }]}>
              <Text style={[styles.doneText, { color: c.primaryForeground }]}>Done</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(2,6,23,0.72)", alignItems: "center" },
  dialog: { width: 500, maxHeight: "88%", borderRadius: 24, borderWidth: 1, overflow: "hidden" },
  sheet: { width: "100%", borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 },
  header: { paddingLeft: 18, paddingRight: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  eyebrow: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase" },
  scroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  content: { padding: 18, gap: 10 },
  title: { fontFamily: "Inter_800ExtraBold", fontSize: 21, lineHeight: 27, letterSpacing: -0.5 },
  subtitle: { fontFamily: "Inter_500Medium", fontSize: 14, lineHeight: 20, marginBottom: 5 },
  card: { borderWidth: 1, borderRadius: 17, padding: 13, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  details: { flex: 1, minWidth: 0, gap: 2 },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 8, rowGap: 2 },
  merchant: { maxWidth: "100%", fontFamily: "Inter_700Bold", fontSize: 16, lineHeight: 21 },
  amount: { maxWidth: "100%", fontFamily: "Inter_700Bold", fontSize: 16, lineHeight: 21, fontVariant: ["tabular-nums"] },
  date: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 17 },
  destination: { borderTopWidth: 1, paddingTop: 9, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 10, rowGap: 3 },
  kind: { maxWidth: "100%", fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 18 },
  target: { maxWidth: "100%", fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 18 },
  saving: { fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 19 },
  footer: { paddingHorizontal: 18, paddingTop: 14, borderTopWidth: 1 },
  done: { minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 15, padding: 12 },
  doneText: { fontFamily: "Inter_700Bold", fontSize: 15 },
});
