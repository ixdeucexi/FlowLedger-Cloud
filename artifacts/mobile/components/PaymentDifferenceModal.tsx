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
      setError("Your payment is saved. We couldn’t verify the extra payment. Check your payoff plan before trying again.");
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
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <View style={styles.header}>
            <Feather name="check-circle" color={c.success} size={18} />
            <Text style={[styles.status, { color: c.success }]}>{bill?.name ?? "Payment"} marked paid</Text>
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
            What would you like to do with {difference}?
          </Text>
          <Text style={[styles.body, { color: c.mutedForeground }]}>
            {dollars(actual)} paid of {dollars(budgeted)} planned. Future payments stay the same.
          </Text>
          {error ? <Text accessibilityRole="alert" style={[styles.body, { color: c.destructive }]}>{error}</Text> : (
            <>
              <Pressable
                accessibilityRole="button" disabled={saving}
                style={[styles.button, { backgroundColor: c.primary }]} onPress={keep}
              >
                <Text style={[styles.buttonText, { color: c.primaryForeground }]}>Keep {difference} available</Text>
              </Pressable>
              {offer ? (
                <Pressable
                  accessibilityRole="button" accessibilityLabel="Add available money to Snowball"
                  accessibilityHint={`Plan ${difference} extra for ${offer.target} on ${offer.preview.paymentDate}`}
                  disabled={saving} onPress={() => void route()}
                  style={[styles.button, { backgroundColor: c.background, borderColor: c.border, borderWidth: 1 }]}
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
                  {!payoffEnabled ? "Debt payoff is turned off."
                    : !planReady ? "Your payoff plan is unavailable right now."
                    : date ? "This date doesn’t fit your plan. Choose another date or keep the difference available."
                    : "No upcoming debt payment can safely take the full difference."}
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
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  status: { flexShrink: 1, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  title: { fontFamily: "Inter_700Bold", fontSize: 23, lineHeight: 30, letterSpacing: -0.45 },
  body: { fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22 },
  button: { minHeight: 52, borderRadius: 15, padding: 13, alignItems: "center", justifyContent: "center", gap: 4 },
  buttonText: { fontFamily: "Inter_700Bold", textAlign: "center", fontSize: 15 },
  caption: { fontFamily: "Inter_500Medium", fontSize: 13 },
  link: { minHeight: 44, justifyContent: "center" },
});
