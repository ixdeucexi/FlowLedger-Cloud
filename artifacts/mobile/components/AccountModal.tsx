import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import { DatePickerField } from "@/components/DatePickerField";
import type { Account } from "@/context/BudgetContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { DESKTOP_MODAL_COMPACT, DESKTOP_MODAL_OVERLAY } from "@/lib/desktopModal";
import type { AccountType } from "@/lib/accounts";
import { parseAccountBalance } from "@/lib/moneyFormInput";

const TYPES: { value: AccountType; label: string }[] = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "cash", label: "Cash" },
];

function localToday(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

export function AccountModal({
  visible,
  account,
  mode,
  onClose,
  onSave,
  onReconcile,
}: {
  visible: boolean;
  account?: Account | null;
  mode: "add" | "edit" | "reconcile";
  onClose: () => void;
  onSave: (value: { name: string; account_type: AccountType; current_balance: number; balance_as_of: string }) => void | Promise<void>;
  onReconcile: (balance: number, asOfDate: string) => void | Promise<void>;
}) {
  const c = useColors();
  const isDesktop = useDesktopExperience();
  useBackDismiss(visible, onClose);

  const form = useRef<ScrollView>(null);
  const revealCalendar = useRef(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("checking");
  const [balance, setBalance] = useState("");
  const [date, setDate] = useState(localToday);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    revealCalendar.current = false;
    setName(account?.name ?? "");
    setType(account?.account_type ?? "checking");
    setBalance(account ? account.current_balance.toString() : "");
    setDate(account?.balance_as_of ?? localToday());
    setError("");
  }, [account, mode, visible]);

  const submit = async () => {
    if (saving) return;

    const amount = parseAccountBalance(balance);
    if (amount === null || !date || (mode !== "reconcile" && !name.trim())) {
      setError(mode === "reconcile" ? "Enter a valid balance and date." : "Enter an account name, balance, and date.");
      return;
    }

    setError("");
    setSaving(true);
    try {
      if (mode === "reconcile") await onReconcile(amount, date);
      else await onSave({ name: name.trim(), account_type: type, current_balance: amount, balance_as_of: date });
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType={isDesktop ? "fade" : "slide"} transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.overlay, isDesktop && DESKTOP_MODAL_OVERLAY]}>
        <Pressable accessibilityLabel="Close account editor" onPress={onClose} style={StyleSheet.absoluteFillObject} />
        <View style={[styles.sheet, { backgroundColor: c.background }, isDesktop && DESKTOP_MODAL_COMPACT]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
              {mode === "reconcile" ? "Reconcile account" : account ? "Edit Account" : "Add Account"}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close account form" style={styles.close} onPress={onClose}>
              <Feather name="x" size={22} color={c.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView
            ref={form}
            style={styles.form}
            contentContainerStyle={styles.formContent}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              if (!revealCalendar.current) return;
              revealCalendar.current = false;
              form.current?.scrollToEnd({ animated: false });
            }}
          >
            {mode === "reconcile" && account?.name ? (
              <Text style={[styles.accountName, { color: c.foreground }]}>{account.name}</Text>
            ) : null}
            {mode !== "reconcile" ? (
              <>
                <Text style={[styles.label, { color: c.mutedForeground }]}>Account name</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Main checking"
                  placeholderTextColor={c.mutedForeground}
                  style={[styles.input, { color: c.foreground, backgroundColor: c.card, borderColor: c.border }]}
                />

                <Text style={[styles.label, { color: c.mutedForeground }]}>Type</Text>
                <View style={styles.types}>
                  {TYPES.map(option => (
                    <Pressable
                      key={option.value}
                      onPress={() => setType(option.value)}
                      style={[styles.type, { backgroundColor: type === option.value ? c.primary : c.muted }]}
                    >
                      <Text style={[styles.typeText, { color: type === option.value ? c.primaryForeground : c.mutedForeground }]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            <Text style={[styles.label, { color: c.mutedForeground }]}>Current balance</Text>
            <TextInput sensitive
              value={balance}
              onChangeText={setBalance}
              keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "default"}
              placeholder="0.00"
              placeholderTextColor={c.mutedForeground}
              style={[styles.input, { color: c.foreground, backgroundColor: c.card, borderColor: c.border }]}
            />
            <DatePickerField
              label="Balance as of"
              value={date}
              onChange={setDate}
              onOpenChange={open => { revealCalendar.current = open; }}
              placeholder="Choose date"
            />
            {mode === "reconcile" ? (
              <Text style={[styles.help, { color: c.mutedForeground }]}>
                Enter the balance shown by your bank for this date. This becomes the trusted starting point for your forecast.
              </Text>
            ) : null}

            {error ? <Text style={[styles.error, { color: c.destructive }]}>{error}</Text> : null}
            <Pressable disabled={saving} onPress={submit} style={[styles.save, { backgroundColor: c.primary, opacity: saving ? 0.7 : 1 }]}>
              <Text style={[styles.saveText, { color: c.primaryForeground }]}>
                {saving ? "Saving..." : mode === "reconcile" ? "Confirm Reconciliation" : "Save Account"}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "94%" },
  form: { flexShrink: 1, flexGrow: 0 },
  formContent: { paddingHorizontal: 22, paddingBottom: 36 },
  accountName: { fontSize: 15, fontFamily: "Inter_600SemiBold", marginTop: 8 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 12, paddingLeft: 22, paddingRight: 10 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { flexShrink: 1, fontSize: 20, fontFamily: "Inter_700Bold" },
  label: { fontSize: 11, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", marginTop: 14, marginBottom: 6 },
  input: { height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, fontSize: 16 },
  types: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  type: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9 },
  typeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  help: { fontSize: 12, lineHeight: 18, marginTop: 10 },
  error: { fontSize: 12, lineHeight: 17, marginTop: 12, fontFamily: "Inter_700Bold" },
  save: { minHeight: 48, padding: 8, borderRadius: 11, alignItems: "center", justifyContent: "center", marginTop: 18 },
  saveText: { textAlign: "center", fontSize: 15, fontFamily: "Inter_700Bold" },
});
