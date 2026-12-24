import React, { useEffect, useRef, useState } from "react";
import { useBudget } from "@/context/BudgetContext";
import { singlePartialBillMatch } from "@/lib/billOccurrencePayment";
import { FullPaymentPromptModal } from "./FullPaymentPromptModal";
import { PaymentDifferenceModal } from "./PaymentDifferenceModal";

type Props = {
  transactionId: string;
  autoMatched?: boolean;
  onClose: () => void;
};

/** Both manual and automatic matches are already posted. Confirm only the
 * remaining obligation, never add another payment or change the debt balance. */
export function MatchedPaymentDecision({ transactionId, autoMatched, onClose }: Props) {
  const { transactions, bills, canEditHousehold, closeMatchedBillPayment } = useBudget();
  const posted = transactions.find(t => t.id === transactionId);
  const allocation = posted?.review_allocations?.[0];
  const bill = bills.find(b => b.id === allocation?.targetId);
  const occurrenceDate = allocation?.occurrenceDate;
  const live = canEditHousehold && !!bill && !!posted && !!occurrenceDate
    && (!autoMatched || posted.auto_matched === true)
    && singlePartialBillMatch(transactions, bill.id, occurrenceDate)?.id === transactionId;
  // Pin the amount and occurrence the user saw, including across live syncs.
  const [payment] = useState(() => live && allocation?.plannedAmount ? {
    transactionId, billId: bill.id, billName: bill.name, paidDate: posted.date,
    occurrenceDate, actual: allocation.amount, budgeted: allocation.plannedAmount,
  } : null);
  const [saving, setSaving] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const current = live && payment?.billId === bill?.id && payment?.occurrenceDate === occurrenceDate
    && payment?.paidDate === posted?.date && payment?.actual === allocation?.amount
    && payment?.budgeted === allocation?.plannedAmount;
  useEffect(() => {
    if (!closed && !saving && !current) onClose();
  }, [closed, current, onClose, saving]);

  if (!payment) return null;
  if (closed) return <PaymentDifferenceModal {...payment} onClose={onClose} />;

  const markPaid = async () => {
    if (!current || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      await closeMatchedBillPayment(payment.billId, payment.occurrenceDate, payment.actual, payment.budgeted, transactionId);
      setClosed(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not mark this payment paid. Try again.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const dismiss = () => { if (!inFlight.current) onClose(); };
  return (
    <FullPaymentPromptModal
      visible
      autoMatched={autoMatched}
      prompt={payment}
      saving={saving}
      error={error}
      onClose={dismiss}
      onKeepPartial={dismiss}
      onFullPayment={() => void markPaid()}
    />
  );
}
