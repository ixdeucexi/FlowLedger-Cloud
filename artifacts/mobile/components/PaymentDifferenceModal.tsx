import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Platform, ScrollView, StyleSheet } from "react-native";
import { useBudget } from "@/context/BudgetContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { useLocalDay } from "@/hooks/useLocalDay";
import { paymentDifferenceOffer, type PaymentDifference } from "@/lib/autoBillSavings";
import { localDateInTimeZone } from "@/lib/dailyCheckingClose";
import { compactDateOnly } from "@/lib/dateLabels";
import { FloDialogHeader, floDialogStyles } from "./FloDialogHeader";
import { FloPaymentVoice } from "./FloPaymentVoice";
import { DatePickerField } from "./DatePickerField";
import { PrivacyPressable as Pressable, PrivacyText as Text, PrivacyView as View } from "./privacy/PrivacyPrimitives";

const dollars = (amount: number) => "$" + amount.toFixed(2);

/** Shown only after the payment has committed. Keeping the difference
 * available or dismissing this dialog must never generate another write. */
export function PaymentDifferenceModal(props: PaymentDifference & { onClose: () => void }) {
  const { billId, paidDate, actual, budgeted, transactionId, onClose } = props;
  const c = useColors();
  const {
    settings, bills, transactions, extraPayments, forecastAccounts, pendingPlanMatches,
    getRemainingDebtPlanForMonth, previewDebtSnowball, applyDebtSnowballPayment,
    householdTimeZone, canEditHousehold, startupCoreReady, accountForecastReady,
    accountForecastError, plannedTransfersReady, plannedTransfersError, loadError, saveError,
  } = useBudget();
  const [ready, setReady] = useState(Platform.OS === "web");
  const [date, setDate] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const applying = useRef(false);
  const bill = bills.find(b => b.id === billId);
  const difference = dollars((Math.round(budgeted * 100) - Math.round(actual * 100)) / 100);
  const keep = () => { if (!applying.current) onClose(); };
  useBackDismiss(true, keep);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setReady(true), 350);
    return () => clearTimeout(timer);
  }, [ready]);

  const day = useLocalDay();
  const today = useMemo(() => localDateInTimeZone(new Date(), householdTimeZone), [day, householdTimeZone]);
  const [year, month] = today.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  const planReady = canEditHousehold && startupCoreReady && accountForecastReady && !accountForecastError
    && plannedTransfersReady && !plannedTransfersError && !loadError && !saveError;
  const offer = useMemo(() => planReady ? paymentDifferenceOffer({
    today, settings, bills, transactions, extraPayments, forecastAccounts, pendingPlanMatches,
    getRemainingDebtPlanForMonth, previewDebtSnowball,
  }, { billId, paidDate, actual, budgeted, transactionId }, date) : undefined,
  [planReady, today, settings, bills, transactions, extraPayments, forecastAccounts, pendingPlanMatches,
    getRemainingDebtPlanForMonth, previewDebtSnowball, billId, paidDate, actual, budgeted, transactionId, date]);

  const route = async () => {
    if (!offer || applying.current || error) return;
    applying.current = true;
    setSaving(true);
    try {
      await applyDebtSnowballPayment(offer.preview, offer.sources, offer.existingId);
      onClose();
    } catch {
      setError("I saved your original payment, but I couldn’t verify the extra one. Check your payoff plan before trying again.");
    } finally {
      applying.current = false;
      setSaving(false);
    }
  };

  if (!ready) return null;
  const payoffEnabled = settings.debtPayoffEnabled;
  const canPickDate = planReady && payoffEnabled && bills.some(b => b.is_debt && b.balance > 0 && b.include_in_snowball !== false);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={keep} statusBarTranslucent>
      <ScrollView contentContainerStyle={styles.overlay} keyboardShouldPersistTaps="handled">
        <View accessibilityViewIsModal style={[styles.card, floDialogStyles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <FloDialogHeader
            topic="Payment"
            accessory={!error && !saving ? <FloPaymentVoice /> : null}
          />
          <View style={styles.message}>
            <Text style={[floDialogStyles.body, { color: c.mutedForeground }]}>
              {`I’ve marked ${bill?.name ?? "this payment"} as paid. You paid ${dollars(actual)} of the ${dollars(budgeted)} you planned.`}
            </Text>
            {!error ? (
              <Text accessibilityRole="header" style={[floDialogStyles.title, { color: c.foreground }]}>
                {offer || canPickDate ? "What would you like to do with the " : "You have "}
                <Text style={{ color: c.isDark ? "#63e4c9" : "#006a60" }}>{difference}</Text>
                {offer || canPickDate ? " left over?" : " left over."}
              </Text>
            ) : null}
          </View>
          {error ? <Text accessibilityRole="alert" style={[styles.body, { color: c.destructive }]}>{error}</Text> : (
            <>
              <Pressable
                accessibilityRole="button" disabled={saving}
                style={[styles.button, styles.keep, { backgroundColor: c.primary, opacity: saving ? 0.6 : 1 }]} onPress={keep}
              >
                <Feather name="check-circle" size={18} color={c.primaryForeground} />
                <Text style={[styles.buttonText, { color: c.primaryForeground }]}>Keep {difference} available</Text>
              </Pressable>
              {offer ? (
                <Pressable
                  accessibilityRole="button" accessibilityLabel="Add available money to Snowball"
                  accessibilityHint={`Plan ${difference} extra for ${offer.target} on ${offer.preview.paymentDate}`}
                  disabled={saving} onPress={() => void route()}
                  style={[styles.button, { backgroundColor: c.primary + "0f", borderColor: c.primary + "52", borderWidth: 1 }]}
                >
                  <Text style={[styles.buttonText, { color: c.foreground }]}>
                    {saving ? "Saving…" : `Add ${difference} to ${offer.target}`}
                  </Text>
                  <Text style={[styles.caption, { color: c.mutedForeground }]}>
                    {compactDateOnly(offer.preview.paymentDate)} · Extra debt payment
                  </Text>
                </Pressable>
              ) : (
                <Text style={[styles.body, { color: c.mutedForeground }]}>
                  {!payoffEnabled ? "Your debt payoff plan is off, so I’ll leave this money available."
                    : !planReady ? "I can’t check your payoff plan right now, so I’ll leave this money available."
                    : date ? "This date doesn’t fit your plan. Choose another date or keep the difference available."
                    : "I couldn’t find an upcoming debt payment that can safely take the full amount."}
                </Text>
              )}
              {date && canPickDate && !saving ? (
                <DatePickerField label="Extra payment date" value={date} onChange={setDate} minDate={today} maxDate={end} />
              ) : null}
              {canPickDate && !saving ? (
                <Pressable accessibilityRole="button" style={styles.link} onPress={() => setDate(date ? undefined : today)}>
                  <Text style={[styles.buttonText, { color: c.primary }]}>{date ? "Use next payment" : "Pick a payment date"}</Text>
                </Pressable>
              ) : null}
            </>
          )}
          {!error && <Text style={[styles.note, { color: c.mutedForeground }]}>Your regular payments stay the same.</Text>}
          {error ? (
            <Pressable accessibilityRole="button" style={styles.button} onPress={keep}>
              <Text style={[styles.buttonText, { color: c.primary }]}>Done</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flexGrow: 1, justifyContent: "center", backgroundColor: "rgba(0,0,0,0.68)", padding: 18 },
  card: { width: "100%", maxWidth: 430, alignSelf: "center", borderRadius: 24, borderWidth: 1, padding: 20, gap: 14 },
  message: { gap: 7, paddingHorizontal: 2 },
  keep: { flexDirection: "row", gap: 9 },
  note: { fontSize: 13, lineHeight: 18, textAlign: "center", fontFamily: "Inter_400Regular" },
  body: { fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22 },
  button: { minHeight: 52, borderRadius: 15, padding: 13, alignItems: "center", justifyContent: "center", gap: 4 },
  buttonText: { flexShrink: 1, fontFamily: "Inter_700Bold", textAlign: "center", fontSize: 15 },
  caption: { textAlign: "center", fontFamily: "Inter_500Medium", fontSize: 13 },
  link: { minHeight: 44, marginVertical: -6, justifyContent: "center" },
});
