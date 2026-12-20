import { usePrivacyAlerts } from "@/hooks/usePrivacyAlerts";
import { transferExpected } from "@/lib/transferMutation";
import { parseMoneyInput } from "@/lib/moneyFormInput";
import Feather from "@expo/vector-icons/Feather";
import * as Haptics from "@/lib/haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyTextInput as TextInput, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";

import colors from "@/constants/colors";
import { ConfirmActionOverlay } from "@/components/ConfirmActionModal";
import { AccountForecastPicker } from "@/components/AccountForecastPicker";
import type { ForecastAccountRef } from "@/lib/accountForecasts";
import { DatePickerField } from "@/components/DatePickerField";
import { FloSafetyStopModal } from "@/components/FloSafetyStopModal";
import type { Transaction } from "@/context/BudgetContext";
import { useBudget } from "@/context/BudgetContext";
import { useColors } from "@/hooks/useColors";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { DESKTOP_MODAL_OVERLAY, DESKTOP_MODAL_REGULAR } from "@/lib/desktopModal";
import { localDateString } from "@/lib/dateLabels";
import { type SafetyStopWarning } from "@/lib/safetyStop";
import type { ConfirmActionOptions } from "@/lib/confirmAction";
import { transactionDebtId } from "@/lib/transactionDebt";
import { bucketAvailability, bucketHolds } from "@/lib/spendingBuckets";

interface Props {
  visible: boolean;
  onClose: () => void;
  onSave: (tx: Omit<Transaction, "id"> | Transaction) => void | Promise<unknown>;
  onDelete?: (id: string) => void | Promise<unknown>;
  onDeleteTransfer?: (transferGroupId: string) => void | Promise<unknown>;
  editTx?: Transaction | null;
  defaultDate?: string;
  initialValues?: Partial<Omit<Transaction, "id">>;
  creationContext?: "pending_charge" | "bucket_purchase";
  bucketId?: string;
}

export function AddTransactionModal({ visible, onClose, onSave, onDelete, onDeleteTransfer, editTx, defaultDate, initialValues, creationContext, bucketId }: Props) {
  const privacyAlerts = usePrivacyAlerts();
  const c = useColors();
  const isDesktop = useDesktopExperience();
  const { categories, bills, transactions, goals, pendingPlanMatches, pendingBankTransactions, previewTransactionSafetyStop, previewBucketPurchaseSafetyStop, saveTransfer, forecastAccounts, accountForecastReady, selectedForecastAccountRef, resolveTransactionAccountRef, activeHousehold, canEditHousehold } = useBudget();
  const formScopeKey = `${activeHousehold?.householdId ?? "local"}:${activeHousehold?.budgetId ?? "local"}`;
  const formScopeRef = useRef<string | null>(visible ? formScopeKey : null);
  const formAccessRef = useRef({ scopeKey: formScopeKey, canEdit: canEditHousehold, visible });
  formAccessRef.current = { scopeKey: formScopeKey, canEdit: canEditHousehold, visible };
  useEffect(() => {
    if (!visible) formScopeRef.current = null;
    else if (formScopeRef.current === null) formScopeRef.current = formScopeKey;
  }, [visible, formScopeKey]);
  const sourceAccountLocked = creationContext === "pending_charge" || Boolean(editTx?.plaid_account_id || editTx?.source === "plaid" || editTx?.source === "plaid_sync");
  const activeForecastAccounts = forecastAccounts.filter(account => account.active && !account.unavailableReason);
  const bucketPurchase = creationContext === "bucket_purchase";
  const bucket = bucketPurchase ? goals?.find(goal => goal.id === bucketId) : undefined;
  const bucketName = bucket?.name;
  const bucketRemaining = useMemo(() => bucket
    ? bucketAvailability(bucket, bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions)).available
    : 0, [bucket, pendingPlanMatches, pendingBankTransactions, transactions]);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Other");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(defaultDate ?? localDateString());
  const [isExpense, setIsExpense] = useState(true);
  const [isTransfer, setIsTransfer] = useState(false);
  const [accountRef, setAccountRef] = useState<ForecastAccountRef | null>(null);
  const [transferToAccountRef, setTransferToAccountRef] = useState<ForecastAccountRef | null>(null);
  const [linkedBillId, setLinkedBillId] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const transferIntentRef = useRef<{ groupId: string; fromId: string; toId: string } | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmActionOptions | null>(null);
  const [safetyStop, setSafetyStop] = useState<SafetyStopWarning | null>(null);
  const [pendingStandardTx, setPendingStandardTx] = useState<Omit<Transaction, "id"> | Transaction | null>(null);
  const transferMate = editTx?.transfer_group_id
    ? transactions.find(transaction => transaction.transfer_group_id === editTx.transfer_group_id && transaction.id !== editTx.id)
    : undefined;
  const activeDebts = bills
    .filter(bill => bill.is_debt && Number(bill.balance) > 0)
    .slice()
    .sort((left, right) =>
      Number(left.balance) - Number(right.balance) || left.name.localeCompare(right.name),
    );
  const editDebtId = editTx ? transactionDebtId(editTx, bills) : undefined;
  const selectedDebt = linkedBillId
    ? bills.find(bill => bill.id === linkedBillId && bill.is_debt)
    : undefined;

  const requestClose = () => {
    if (savingRef.current) return;
    if (safetyStop) { setSafetyStop(null); setPendingStandardTx(null); }
    else onClose();
  };
  useBackDismiss(visible, requestClose, true, Boolean(safetyStop));

  useEffect(() => {
    setSaveError(null);
    setConfirmation(null);
    setPendingStandardTx(null);
    setSafetyStop(null);
    if (editTx) {
      setAmount(Math.abs(editTx.amount).toString());
      setCategory(editTx.category);
      setNote(editTx.note);
      setDate(editTx.date);
      setIsExpense(editTx.amount < 0);
      setIsTransfer(Boolean(editTx.transfer_group_id));
      setAccountRef(resolveTransactionAccountRef(editTx.amount < 0 || !editTx.transfer_group_id ? editTx : transferMate ?? {}));
      setTransferToAccountRef(editTx.transfer_group_id ? resolveTransactionAccountRef(editTx.amount < 0 ? transferMate ?? {} : editTx) : null);
      setLinkedBillId(editDebtId);
    } else {
      const initialAmount = Number(initialValues?.amount);
      const hasInitialAmount = Number.isFinite(initialAmount) && initialAmount !== 0;
      const init = initialValues?.date ?? defaultDate ?? localDateString();
      setAmount(hasInitialAmount ? Math.abs(initialAmount).toString() : "");
      setCategory(initialValues?.category || "Other");
      setNote(initialValues?.note || "");
      setDate(init);
      setIsExpense(creationContext === "pending_charge" || bucketPurchase || !hasInitialAmount || initialAmount < 0);
      setIsTransfer(false);
      const hasInitialAccount = initialValues?.forecast_account_ref !== undefined || Boolean(initialValues?.account_id || initialValues?.plaid_account_id);
      setAccountRef(hasInitialAccount ? resolveTransactionAccountRef(initialValues ?? {}) : creationContext === "pending_charge" ? null : selectedForecastAccountRef ?? null);
      setTransferToAccountRef(null);
      setLinkedBillId(undefined);
    }
  }, [editTx, visible, defaultDate, transferMate, editDebtId, initialValues?.amount, initialValues?.category, initialValues?.note, initialValues?.date, initialValues?.account_id, initialValues?.forecast_account_ref, initialValues?.plaid_account_id, creationContext, bucketPurchase]);

  useEffect(() => { transferIntentRef.current = null; }, [visible, editTx?.id]);

  const previewSafetyStop = (tx: Omit<Transaction, "id"> | Transaction) => bucketPurchase && bucketId
    ? previewBucketPurchaseSafetyStop(bucketId, tx) : previewTransactionSafetyStop(tx, editTx?.id);

  const saveStandardTransaction = async (payload: Omit<Transaction, "id"> | Transaction) => {
    if (savingRef.current) return;
    if (!formAccessRef.current.canEdit || !formAccessRef.current.visible || formScopeRef.current !== formAccessRef.current.scopeKey) { setSaveError("Your household or editing access changed. Close this editor and try again."); return; }
    const payloadAccountRef = payload.forecast_account_ref;
    if (!sourceAccountLocked && payloadAccountRef && (!accountForecastReady || !activeForecastAccounts.some(account => account.ref === payloadAccountRef))) { setSaveError("This account is unavailable. Choose an active account or leave it unassigned."); return; }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(payload);
      setPendingStandardTx(null);
      setSafetyStop(null);
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save this transaction. Please try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (savingRef.current || saving) return;
    if (!formAccessRef.current.canEdit || !formAccessRef.current.visible || formScopeRef.current !== formAccessRef.current.scopeKey) { setSaveError("Your household or editing access changed. Close this editor and try again."); return; }
    if ((!sourceAccountLocked || creationContext === "pending_charge") && accountRef && (!accountForecastReady || !activeForecastAccounts.some(account => account.ref === accountRef))) { setSaveError("This account is unavailable. Choose an active account or leave it unassigned."); return; }
    if (creationContext === "pending_charge" && !accountRef) { setSaveError("The bank account for this payment is unavailable. Refresh and try again."); return; }
    const parsed = parseMoneyInput(amount);
    if (parsed === null || parsed <= 0) { privacyAlerts.formError("Check amount", "Enter a positive amount with up to two decimal places. Use commas only for thousands, such as 1,200.50."); return; }
    if (bucketPurchase && (!bucket || bucket.closed_at || bucket.archived_at || parsed > bucketRemaining + 0.005)) {
      setSaveError(!bucket || bucket.closed_at || bucket.archived_at ? "Reopen this bucket before adding a purchase." : "This purchase is more than the money left. Adjust the bucket budget first.");
      return;
    }
    if (isTransfer && (!accountForecastReady || !accountRef || !transferToAccountRef || accountRef === transferToAccountRef
      || !activeForecastAccounts.some(account => account.ref === accountRef)
      || !activeForecastAccounts.some(account => account.ref === transferToAccountRef))) {
      setSaveError("Pick two different active accounts for this transfer.");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (isTransfer) {
      const fromName = forecastAccounts.find(account => account.ref === accountRef)?.name ?? "account";
      const toName = forecastAccounts.find(account => account.ref === transferToAccountRef)?.name ?? "account";
      const fromTx = editTx && editTx.amount < 0 ? editTx : transferMate;
      const toTx = editTx && editTx.amount >= 0 ? editTx : transferMate;
      if (editTx && (!fromTx || !toTx)) { setSaveError("Both sides of this transfer are required. Refresh and try again."); return; }
      const intent = transferIntentRef.current ??= { groupId: editTx?.transfer_group_id ?? `transfer_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        fromId: fromTx?.id ?? `transfer_from_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        toId: toTx?.id ?? `transfer_to_${Date.now()}_${Math.random().toString(36).slice(2)}` };
      savingRef.current = true; setSaving(true); setSaveError(null);
      try {
        await saveTransfer({ ...intent, amount: parsed, date, fromAccountRef: accountRef!, toAccountRef: transferToAccountRef!,
          fromAccountId: accountRef!.startsWith("manual:") ? accountRef!.slice(7) : "",
          toAccountId: transferToAccountRef!.startsWith("manual:") ? transferToAccountRef!.slice(7) : "",
          fromNote: note.trim() || `Transfer to ${toName}`, toNote: note.trim() || `Transfer from ${fromName}`,
          expected: fromTx && toTx ? [transferExpected(fromTx), transferExpected(toTx)] : null });
        transferIntentRef.current = null; onClose();
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "Could not save transfer. Please try again.");
      } finally { savingRef.current = false; setSaving(false); }
      return;
    }
    const data: Omit<Transaction, "id"> = {
      amount: bucketPurchase || isExpense ? -parsed : parsed,
      category: isExpense ? category : "Income",
      note: note.trim(),
      date,
      account_id: sourceAccountLocked ? editTx?.account_id ?? initialValues?.account_id : accountRef?.startsWith("manual:") ? accountRef.slice(7) : undefined,
      forecast_account_ref: sourceAccountLocked && editTx ? editTx.forecast_account_ref ?? null : accountRef,
      linked_bill_id: !bucketPurchase && isExpense ? linkedBillId : undefined,
    };
    const payload = editTx ? { ...editTx, ...data, id: editTx.id } : data;
    const warning = creationContext === "pending_charge" ? null : previewSafetyStop(payload);
    if (warning) {
      setPendingStandardTx(payload);
      setSafetyStop(warning);
      return;
    }
    await saveStandardTransaction(payload);
    return;
  };

  const handleDelete = async () => {
    if (!editTx || !onDelete || saving || !formAccessRef.current.canEdit || !formAccessRef.current.visible || formScopeRef.current !== formAccessRef.current.scopeKey) return;
    const isEditingTransfer = Boolean(editTx.transfer_group_id);
    const runDelete = async () => {
      if (!formAccessRef.current.canEdit || !formAccessRef.current.visible || formScopeRef.current !== formAccessRef.current.scopeKey) { setSaveError("Your household or editing access changed. Close this editor and try again."); return; }
      setSaving(true);
      try {
        if (isEditingTransfer && editTx.transfer_group_id && onDeleteTransfer) await onDeleteTransfer(editTx.transfer_group_id);
        else await onDelete(editTx.id);
        onClose();
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "Could not delete this transaction. Please try again.");
      } finally {
        setSaving(false);
      }
    };
    setConfirmation({
      title: isEditingTransfer ? "Delete Transfer" : "Delete Transaction",
      message: isEditingTransfer
        ? "Move both sides of this transfer to Recently Deleted?"
        : "Move this transaction to Recently Deleted? You can restore it from Settings.",
      confirmText: "Delete",
      destructive: true,
      onConfirm: runDelete,
    });
  };

  const inputStyle = [styles.input, { backgroundColor: c.card, color: c.foreground, borderColor: c.border }];
  const labelStyle = [styles.label, { color: c.mutedForeground }];

  return (
    <Modal
      visible={visible}
      animationType={isDesktop ? "fade" : "slide"}
      transparent
      onRequestClose={() => confirmation ? setConfirmation(null) : requestClose()}
    >
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.overlay, isDesktop && DESKTOP_MODAL_OVERLAY]}>
        <Pressable accessibilityLabel="Close transaction editor" onPress={requestClose} disabled={saving} style={StyleSheet.absoluteFillObject} />
        <View style={[styles.container, { backgroundColor: c.background }, isDesktop && DESKTOP_MODAL_REGULAR]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: c.foreground }]}>{editTx ? "Edit Transaction" : bucketPurchase ? "Record purchase" : creationContext === "pending_charge" ? "Create Transaction" : "Add Transaction"}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close transaction editor" disabled={saving} onPress={requestClose} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Feather name="x" size={22} color={c.mutedForeground} /></Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={isDesktop} keyboardShouldPersistTaps="handled">
            {bucketPurchase ? (
              <View style={[styles.pendingContext, { backgroundColor: c.primary + "12", borderColor: c.primary + "45" }]}><Feather name="shopping-bag" size={18} color={c.primary} /><Text style={[styles.pendingContextText, { color: c.foreground }]}>This purchase uses the money set aside in {bucketName || "this bucket"}. It is recorded once in Activity and added to the bucket.</Text></View>
            ) : creationContext === "pending_charge" ? (
              <View style={[styles.pendingContext, { backgroundColor: c.primary + "12", borderColor: c.primary + "45" }]}>
                <Feather name="clock" size={18} color={c.primary} />
                <Text style={[styles.pendingContextText, { color: c.foreground }]}>This reserves the charge now. When it posts, an exact match replaces this entry automatically on sync. Changes need your review.</Text>
              </View>
            ) : <View style={[styles.typeToggle, { backgroundColor: c.muted, borderRadius: 10 }]}>
              <Pressable
                onPress={() => { setIsTransfer(false); setIsExpense(true); }}
                style={[styles.typeBtn, { backgroundColor: !isTransfer && isExpense ? c.destructive : "transparent", borderRadius: 8 }]}
              >
                <Text style={[styles.typeBtnText, { color: !isTransfer && isExpense ? "#fff" : c.mutedForeground }]}>Expense</Text>
              </Pressable>
              <Pressable
                onPress={() => { setIsTransfer(false); setIsExpense(false); setLinkedBillId(undefined); setCategory("Income"); }}
                style={[styles.typeBtn, { backgroundColor: !isTransfer && !isExpense ? c.success : "transparent", borderRadius: 8 }]}
              >
                <Text style={[styles.typeBtnText, { color: !isTransfer && !isExpense ? "#fff" : c.mutedForeground }]}>Income</Text>
              </Pressable>
              {(!editTx || editTx.transfer_group_id) && activeForecastAccounts.length >= 2 && (
                <Pressable
                  onPress={() => { setIsTransfer(true); setLinkedBillId(undefined); setCategory("Transfer"); }}
                  style={[styles.typeBtn, { backgroundColor: isTransfer ? c.primary : "transparent", borderRadius: 8 }]}
                >
                  <Text style={[styles.typeBtnText, { color: isTransfer ? c.primaryForeground : c.mutedForeground }]}>Transfer</Text>
                </Pressable>
              )}
            </View>}

            <Text style={labelStyle}>Amount ($)</Text>
            <TextInput sensitive style={inputStyle} value={amount} onChangeText={setAmount} placeholder="0.00" placeholderTextColor={c.mutedForeground} keyboardType="decimal-pad" />

            {bucketPurchase ? <Text style={[styles.helpText, { color: c.mutedForeground, marginTop: 7 }]}>${bucketRemaining.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} left in this bucket</Text> : null}
            <DatePickerField label="Date" value={date} onChange={setDate} placeholder="Choose transaction date" />

            <Text style={labelStyle}>{!isTransfer && !isExpense ? "Income name" : "Note"}</Text>
            <TextInput
              style={inputStyle}
              value={note}
              onChangeText={setNote}
              placeholder={!isTransfer && !isExpense ? "e.g. Bonus, refund, or side job" : "What was it for?"}
              placeholderTextColor={c.mutedForeground}
            />

            {!isTransfer && isExpense && <>
              <Text style={labelStyle}>Category</Text>
              <View style={styles.categoryGrid}>
                {categories.map(cat => (
                  <Pressable
                    key={cat}
                    onPress={() => setCategory(cat)}
                    style={[styles.chip, { backgroundColor: category === cat ? c.primary : c.muted, borderRadius: 8 }]}
                  >
                    <Text style={[styles.chipText, { color: category === cat ? c.primaryForeground : c.mutedForeground }]}>{cat}</Text>
                  </Pressable>
                ))}
              </View>
            </>}

            {!bucketPurchase && creationContext !== "pending_charge" && !isTransfer && isExpense && (activeDebts.length > 0 || selectedDebt) && <>
              <Text style={labelStyle}>Apply Toward Debt (Optional)</Text>
              <Text style={[styles.helpText, { color: c.mutedForeground }]}>Reduces the debt on this date.</Text>
              <View style={styles.categoryGrid}>
                <Pressable onPress={() => setLinkedBillId(undefined)} style={[styles.chip, { backgroundColor: !linkedBillId ? c.primary : c.muted, borderRadius: 8 }]}>
                  <Text style={[styles.chipText, { color: !linkedBillId ? c.primaryForeground : c.mutedForeground }]}>No debt</Text>
                </Pressable>
                {activeDebts.map(debt => (
                  <Pressable
                    key={debt.id}
                    onPress={() => { setLinkedBillId(debt.id); setCategory("Debt"); if (!note.trim()) setNote(debt.name); }}
                    style={[styles.chip, { backgroundColor: linkedBillId === debt.id ? c.primary : c.muted, borderRadius: 8 }]}
                  >
                    <Text style={[styles.chipText, { color: linkedBillId === debt.id ? c.primaryForeground : c.mutedForeground }]}>{debt.name} · ${debt.balance.toFixed(2)}</Text>
                  </Pressable>
                ))}
              </View>
              {selectedDebt ? (
                <View
                  accessibilityLabel={`Selected debt ${selectedDebt.name}`}
                  style={[styles.selectedDebt, { backgroundColor: c.primary + "12", borderColor: c.primary + "48" }]}
                >
                  <View style={[styles.selectedDebtIcon, { backgroundColor: c.primary + "22" }]}>
                    <Feather name="check-circle" size={16} color={c.primary} />
                  </View>
                  <View style={styles.selectedDebtCopy}>
                    <Text style={[styles.selectedDebtLabel, { color: c.primary }]}>Selected debt</Text>
                    <Text style={[styles.selectedDebtName, { color: c.foreground }]} numberOfLines={1}>{selectedDebt.name}</Text>
                  </View>
                  <Text style={[styles.selectedDebtBalance, { color: c.mutedForeground }]}>${Number(selectedDebt.balance).toFixed(2)} balance</Text>
                </View>
              ) : null}
            </>}

            <View style={{ marginTop: 14 }}>
              <AccountForecastPicker label={isTransfer ? "From account" : "Account"} value={accountRef} onChange={setAccountRef}
                includeHousehold={false} allowUnassigned={!isTransfer} disabled={saving || !canEditHousehold || sourceAccountLocked} />
              {sourceAccountLocked ? <Text style={[styles.helpText, { color: c.mutedForeground, marginTop: 6 }]}>This account comes from the bank connection.</Text> : null}
            </View>

            {isTransfer ? <View style={{ marginTop: 14 }}>
              <AccountForecastPicker label="To account" value={transferToAccountRef} onChange={setTransferToAccountRef}
                includeHousehold={false} allowUnassigned={false} disabled={saving || !canEditHousehold} />
            </View> : null}

            {saveError ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.helpText, { color: c.destructive, marginTop: 14 }]}>{saveError}</Text> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={bucketPurchase ? "Save bucket purchase" : undefined}
              disabled={saving || !canEditHousehold}
              onPress={handleSave}
              style={({ pressed }) => [styles.saveBtn, { backgroundColor: c.primary, borderRadius: colors.radius, opacity: saving ? 0.55 : pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.saveBtnText, { color: c.primaryForeground }]}>{saving ? "Saving…" : editTx ? "Update" : bucketPurchase ? "Save purchase" : isTransfer ? "Add Transfer" : creationContext === "pending_charge" ? "Create Transaction" : "Add Transaction"}</Text>
            </Pressable>

            {editTx && onDelete && (
              <Pressable
                onPress={handleDelete}
                disabled={saving || !canEditHousehold}
                style={({ pressed }) => [styles.deleteBtn, { borderColor: c.destructive, opacity: pressed ? 0.8 : 1 }]}
              >
                <Feather name="trash-2" size={15} color={c.destructive} />
                <Text style={[styles.deleteBtnText, { color: c.destructive }]}>{editTx.transfer_group_id ? "Delete Transfer" : "Delete Transaction"}</Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
        <FloSafetyStopModal
          manageBackHistory={false}
          visible={Boolean(safetyStop)}
          warning={safetyStop}
          onKeepEditing={() => {
            setSafetyStop(null);
            setPendingStandardTx(null);
          }}
          onScheduleAnyway={pendingStandardTx ? () => { void saveStandardTransaction(pendingStandardTx); } : undefined}
        />
      </KeyboardAvoidingView>
      <ConfirmActionOverlay request={confirmation} onClose={() => setConfirmation(null)} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
  container: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: "90%" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  title: { fontSize: 20, fontFamily: "Inter_700Bold" },
  pendingContext: { minHeight: 58, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  pendingContextText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  typeToggle: { flexDirection: "row", padding: 4, gap: 4, marginBottom: 4 },
  typeBtn: { flex: 1, paddingVertical: 10, alignItems: "center" },
  typeBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  label: { fontSize: 12, fontFamily: "Inter_500Medium", marginBottom: 6, marginTop: 14, textTransform: "uppercase", letterSpacing: 0.5 },
  input: { height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16, fontFamily: "Inter_400Regular" },
  helpText: { fontSize: 11, lineHeight: 16, marginBottom: 5 },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: { maxWidth: "100%", minWidth: 0, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { flexShrink: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  deleteBtn:     { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderWidth: 1, borderRadius: 12, marginTop: 20 },
  deleteBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  saveBtn: { height: 52, alignItems: "center", justifyContent: "center", marginTop: 12, marginBottom: 24 },
  saveBtnText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  selectedDebt: { minHeight: 58, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  selectedDebtIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  selectedDebtCopy: { flex: 1, minWidth: 0 },
  selectedDebtLabel: { fontSize: 10, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.45 },
  selectedDebtName: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 2 },
  selectedDebtBalance: { fontSize: 11, fontFamily: "Inter_600SemiBold", textAlign: "right" },
});
