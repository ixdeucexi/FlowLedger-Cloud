import { plannedTransferScheduledDate, normalizePlannedTransferData, normalizePlannedTransfer, normalizePlannedTransferOccurrence, mergePlannedTransferRows, type PlannedAccountTransfer, type PlannedTransferOccurrence, type PlannedTransferPatch, type PlannedTransferOccurrencePatch, type PlannedTransferIssue } from "@/lib/plannedAccountTransfers";
import { acknowledgeHouseholdNicknameRead, mergeHouseholdNicknameRead, type HouseholdNicknameIntent, acknowledgeHouseholdNameRead, mergeHouseholdNameRead, normalizeHouseholdName, type HouseholdNameIntent } from "@/lib/householdNames";
import { billTransferCutoff, billTransferExpected, mergeConvertedBill, verifyBillTransferConversion } from "@/lib/billTransferConversion";
import { mergeAccountNameRead, acknowledgeAccountNameRead, verifiedRoutingMetadataPatch, mergeRoutingMetadata, normalizeAccountDisplayName, type AccountNameIntent } from "@/lib/accountNameMetadata";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { buildAccountForecast, buildForecastAccountCatalog, forecastPlanCoverageForRange, normalizeAccountForecastPreference, parseForecastAccountRef, resolveForecastAccountReference, transactionForecastAccountRef, type ForecastAccountRef, type ForecastAccountDescriptor, type AccountForecastPreference, type AccountForecastResult, type ForecastRoutingEntity, type ForecastRoutingPatch, type ForecastPlanCoverage, type ForecastRoutingChange } from "@/lib/accountForecasts";
import { transferExpected, assertUnallocatedEdit, type TransferMutation } from "@/lib/transferMutation";
import { previewBucketPurchase, previewBucketBudget } from "@/lib/bucketPurchasePreview";
import { bucketPurchaseRpc } from "@/lib/bucketPurchaseApi";
import { bucketPurchaseAllocation, bucketPurchaseTransaction, isBucketLinkedManualPurchase, type BucketPurchaseIntent } from "@/lib/bucketPurchases";
import { previewTransactionSafetyStop as previewCanonicalTransactionSafetyStop } from "@/lib/transactionSafetyStop";
import type { SafetyStopWarning } from "@/lib/safetyStop";
import type {
  Bill,
  MonthlyOverride,
  BillDateMove,
  Transaction,
  PendingBankTransaction,
  ReviewAllocation,
  Account,
  ConnectedBankAccount,
  IncomeItem,
  Goal,
  DecisionRecord,
  SnowballAllocation,
  SnowballFundingSource,
  ExtraPayment,
  Settings,
  CashFlow,
  DailyBalance,
} from "@/lib/financialProjectionTypes";
export type {
  Bill,
  MonthlyOverride,
  BillDateMove,
  Transaction,
  PendingBankTransaction,
  ReviewAllocation,
  Account,
  ConnectedBankAccount,
  IncomeAmountEntry,
  IncomeItem,
  Goal,
  DecisionRecord,
  SnowballAllocation,
  SnowballFundingSource,
  ExtraPayment,
  Settings,
  CashFlow,
  GoalExpense,
  DailyBalance,
} from "@/lib/financialProjectionTypes";
import {
  DEFAULT_SETTINGS,
  normalizeSettingsRow,
  normalizeBillRow,
  normalizeBillDateMoveRow,
  normalizeStoredBillDateMoves,
  normalizeGoalRow,
  normalizeExtraPaymentRow,
  normalizeTransactionRow,
  accountAwareTransactionCollections,
  depositoryPendingBankRows,
  normalizePendingBankRows,
  normalizePendingPlanMatchRow,
  normalizeConnectedBankRows,
  normalizeAccountRow,
  normalizeMonthlyOverrideRow,
} from "@/lib/financialProjectionInput";
export { normalizeTransactionRow } from "@/lib/financialProjectionInput";
import {
  toAccountSnapshot,
  getGoalRemainingAmount,
  hasPendingSnowballBalanceApply,
  safeLocalDateInTimeZone,
} from "@/lib/financialProjection";
import { createFinancialProjectionReader } from "@/lib/financialProjectionReader";
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { useSegments } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { DashboardFinancialSnapshotContextProvider } from "@/context/DashboardFinancialSnapshotContext";
import { allocateSnowballExtra, orderDebts, type DatedSnowballMonthPlanResult, type SnowballProjectionResult } from "@/lib/snowball";
import { previewCanonicalDebtSnowball } from "@/lib/debtSnowballPreview";
import { requiredDebtPlanTotal, upsertSnowballPlanById } from "@/lib/debtPaymentPlan";
import { isValidExtraPaymentPlan, plannedDebtAmountError, type DebtSourceCommitment, type DebtMonthSettlement } from "@/lib/debtPlanDomain";

import { diagnosticErrorCode } from "@/lib/diagnosticPolicy";
import {
  BILL_EDITABLE_FIELDS,
  billEditableDbPatch,
  billEditablePatch,
  billEditableValuesEqual,
  normalizedBillEditableFields,
  type BillEditableBaseline,
  type BillEditableField,
} from "@/lib/billEditPersistence";
import {
  activeVersionedPatch,
  assertFinancialMutationScope,
  classifyTransactionRestoreState,
  enqueueMutationByKey,
  enqueueMutationByKeys,
  isAlreadyReviewedError,
  monthlyOverridePatchDbPayload,
  reconciledTransactionMatchesIntent,
  rollbackVersionedPatch,
  runRecoverableFinancialMutation,
  runSingleFlight,
  type FinancialMutationScope,
} from "@/lib/financialMutationRecovery";
import { assertFinancialMutationOnline, knownNetworkStatus, subscribeNetworkStatus } from "@/lib/networkStatus";
import { decisionDbPayload } from "@/lib/decisionPersistence";
import { recordDiagnostic } from "@/lib/diagnostics";
import { isDevDemoMode } from "@/lib/demoMode";
import { billOccurrenceMoveConflicts, billSeriesEndDateBefore, isBillActiveForMonth, moveSettledBillOverrideDate, resolveBillDateMoves, resolveIncomeMatchOccurrenceDate } from "@/lib/schedule";
import { accountUpdatesOperatingAnchor, connectedCheckingObservedAnchor, evaluateForecastConfidence, operatingAccountAnchor, type ForecastConfidence, type ImportedTransactionRow } from "@/lib/accounts";
import { loadAllDailyCheckingCloses, localDateInTimeZone, overlayCompletedDailyCheckingCloses, reuseDailyCheckingCloseLoadState, reuseDailyCheckingCloseSnapshots, shouldApplyDailyCheckingCloseLoad, type DailyCheckingCloseLoadState, type DailyCheckingCloseSnapshot } from "@/lib/dailyCheckingClose";
import { type DecisionResult, type DecisionScenario } from "@/lib/decisions";
import {
  acceptHouseholdInviteCode,
  createHouseholdInviteCode,
  loadHouseholdActivity,
  leaveHousehold as leaveHouseholdRecord,
  loadHouseholdMemberships,
  loadHouseholdNicknames,
  saveHouseholdNickname as saveHouseholdNicknameRecord,
  loadHouseholdMembers,
  loadRemoteActiveHouseholdId,
  removeHouseholdMember as removeHouseholdMemberRecord,
  renameHousehold as renameHouseholdRecord,
  readStoredActiveHouseholdId,
  saveActiveHouseholdId,
  updateHouseholdMemberRole as updateHouseholdMemberRoleRecord,
  verifyCurrentHouseholdMembership,
  writeStoredActiveHouseholdId,
  type HouseholdActivity,
  type HouseholdInviteRole,
  type HouseholdMember,
  type HouseholdMembership,
  type HouseholdRole,
} from "@/lib/households";
import { canEditHouseholdPlan, canManageHouseholdMembers } from "@/lib/householdPermissions";
import { isActiveTransaction, isConfirmedBillMatch, manualActivityMatchCandidates } from "@/lib/billMatching";
import { singlePartialBillMatch } from "@/lib/billOccurrencePayment";
import { countReviewQueue } from "@/lib/reviewCenter";
import { normalizePlanningTools } from "@/lib/planningMode";
import { canonicalDebtPaymentMethod } from "@/lib/debtOrder";
import { addDebtPaymentPause, editDebtPaymentPauseHistory, isDebtPaymentPauseDate, normalizeDebtPaymentPauses, resumeDebtPaymentPause, type DebtPaymentPause, type DebtPaymentPauseEditInput } from "@/lib/debtPaymentPause";
import { dateOnlyToLocalDate, localDateString } from "@/lib/dateLabels";
import { bucketHolds, bucketAvailability, isEligibleSpendingBucketMatch, spendingBucketSummary, validateCreateSpendingBucketMatch } from "@/lib/spendingBuckets";
import { hasBucketRemainderFunding, latestBucketRemainderAvailableDate, removeBucketRemainderFundingSource, resizeSnowballFundingSources } from "@/lib/snowballFunding";
import { canonicalConnectedAccounts, isInferredPendingBankHold, pendingPlaidActivityWithBalanceHolds } from "@/lib/plaidActivity";

import { isBillEligibleForUpcomingPlan } from "@/lib/billEligibility";

import { type PendingPlanMatch } from "@/lib/pendingPlanMatches";
import { canReleaseBillSaving, availableBillSaving, type AutoBillSaving } from "@/lib/autoBillSavings";
import { confirmedApprovalIds } from "@/lib/autoApprovalReceipts";
import { autoPendingApprovals } from "@/lib/autoPendingApproval";
import { livePendingMatches, matchingPostedIds, submitPendingApprovals } from "@/lib/autoApprovalRunner";
import { householdResolutionIsCurrent, loadResolvedHouseholdSelection, PWA_RESUME_STALE_MS, scopedRequestIsCurrent, shouldRefreshPlanOnResume, shouldReleaseBudgetLoading, shouldShowBudgetLoadError } from "@/lib/resumePolicy";
import {
  householdResolutionChangesCommittedScope,
  ownsLegacyPersonalRows,
} from "@/lib/householdDataScope";
import { dateIdKeysetFilter, loadAllDateIdKeysetRows } from "@/lib/pagedQuery";
import { debtSyncRefreshPlan, replaceRowsById, rowsExactlyMatchRequestedIds } from "@/lib/debtSyncResult";
import { goalAffordabilityFromProjectedBalance } from "@/lib/goalAffordability";
import {
  createPendingActivityTransactionAtomically,
  updateManualAccountWithAnchorAtomically,
} from "@/lib/atomicFinancialMutations";
import {
  budgetPlanCacheCanHydrateBeforeMembership,
  budgetPlanCacheWriteMatchesHydratedRecord,
  clearBudgetPlanCachesForUser,
  readBudgetPlanCache,
  writeBudgetPlanCache,
  type BudgetPlanCacheRecord,
} from "@/lib/budgetPlanCache";
import {
  normalizedSettingsFields,
  settingsDbPatch,
  type SettingsField,
  type SettingsPatch,
} from "@/lib/settingsPersistence";
import {
  buildCanonicalPlanSimulationBaseline,
  type PlanSimulationBaseline,
  type PlanSimulationHorizon,
} from "@/lib/planSimulator";
import { DEFAULT_CATEGORIES, normalizeCategoryInput, categoryMatches, fallbackCategoryList, assertCategoryName, assertCategoryEditable, remapTransactionCategory, categorySaveIntent, categoryFailureIsResolved, type CategorySaveIntent } from "@/lib/categoryCatalog";
import {
  hasCategoryBudgetCache,
  loadCategoryBudgetsExact,
  readCategoryBudgetCache,
  subscribeCategoryBudgets,
  remapCategoryBudgetCaches,
  type CategoryBudgetScope,
} from "@/lib/categoryBudgetStore";
import {
  buildDashboardFinancialSnapshot,
  dashboardFinancialSnapshotKey,
  selectRecentDashboardActivity,
  sumPostedDashboardIncome,
  type DashboardFinancialSnapshotIdentity,
  type DashboardFinancialSnapshotState,
} from "@/lib/dashboardFinancialSnapshot";
import { dashboardDecisionForecastMonthLimit } from "@/lib/dashboardFinancialModel";
import {
  dashboardSnapshotAfterBuildError,
  selectDashboardFinancialSnapshotForRender,
} from "@/lib/dashboardSnapshotSelection";
import {
  millisecondsUntilHouseholdDateChanges,
  subscribeHouseholdDateResumeEvents,
} from "@/lib/householdDateEpoch";
import { authoritativeFreshnessTimestamp, financialProjectionPreparationMonths, indexRecordsByMonth, reuseStructurallyEqualFinancialValue, startCancellableStageQueue } from "@/lib/financialProjectionCache";
import {
  currentWebStartupCoverGeneration,
  scheduleWebStartupBackgroundWork,
} from "@/lib/webStartupCover";

// ─── Types ─────────────────────────────────────────────────────────────────────

type MonthlyOverridePatch = Partial<Omit<MonthlyOverride, "id" | "bill_id" | "month" | "year">>;

interface MonthlyOverrideWriteIntent {
  key: string;
  token: string;
  stableId: string;
  billId: string;
  month: number;
  year: number;
  patch: MonthlyOverridePatch;
  userId: string;
  householdId?: string;
  budgetId?: string | null;
}

export interface ReconcileTransactionInput {
  transactionId: string;
  resolution: "bill" | "income" | "goal" | "decision" | "snowball" | "manual" | "category" | "transfer";
  targetId?: string;
  occurrenceDate?: string;
  plannedAmount?: number;
  settlement?: "exact" | "full" | "partial" | "split" | "extra_principal";
  extraCategory?: string;
  earlyIncome?: {
    bankDate: string;
    incomeName: string;
    skipped: boolean;
    manualId?: string;
    manualDate?: string;
  };
}

export interface CreateSpendingBucketForTransactionInput {
  transactionId: string;
  name: string;
  targetAmount: number;
  targetDate: string;
}

export interface CreateSpendingBucketForTransactionResult {
  goalId: string;
  settlement: "exact" | "partial";
  appliedAmount: number;
  remainingAmount: number;
}

export interface GoalAffordability {
  projectedBalance: number;
  canAfford: boolean;
  shortfall: number;
}

export interface CloseSpendingBucketRouteInput {
  bucketId: string;
  expectedSpent: number;
  expectedRemainder: number;
  preview: SnowballProjectionResult;
  sources: SnowballFundingSource[];
  existingPaymentId?: string;
}

export interface CloseSpendingBucketRouteResult {
  spent: number;
  routed: number;
  paymentId: string;
}

export type DashboardFilter = "bills" | "debt" | "paid" | "unpaid" | null;
export type SaveStatus = "idle" | "saving" | "saved" | "failed";

// ─── Context shape ─────────────────────────────────────────────────────────────

interface BudgetContextType {
  plannedAccountTransfers: PlannedAccountTransfer[];
  plannedTransferOccurrences: PlannedTransferOccurrence[];
  plannedTransfersReady: boolean;
  plannedTransfersError: string | null;
  savePlannedAccountTransfer: (id: string, patch: PlannedTransferPatch, expectedRevision: number | null) => Promise<PlannedAccountTransfer>;
  convertBillToPlannedTransfer: (bill: Bill, patch: PlannedTransferPatch) => Promise<PlannedAccountTransfer>;
  deletePlannedAccountTransfer: (id: string, expectedRevision: number) => Promise<void>;
  savePlannedTransferOccurrence: (id: string, date: string, patch: PlannedTransferOccurrencePatch, expectedTemplateRevision: number, expectedRevision: number | null) => Promise<PlannedTransferOccurrence>;
  getPlannedTransferIssues: (month: number, year: number, ref?: ForecastAccountRef | null) => PlannedTransferIssue[];
  bills: Bill[];
  overrides: MonthlyOverride[];
  billDateMoves: BillDateMove[];
  transactions: Transaction[];
  deletedTransactions: Transaction[];
  pendingBankTransactions: PendingBankTransaction[];
  pendingPlanMatches: PendingPlanMatch[];
  autoMatchingTransactionIds: ReadonlySet<string>;
  newAutoApprovalIds: readonly string[];
  acknowledgeAutoApprovals: (ids: readonly string[]) => void;
  autoBillSavings: readonly AutoBillSaving[];
  canMakeBillSavingsAvailable: (transactionId: string) => boolean;
  makeBillSavingsAvailable: (transactionId: string) => Promise<void>;
  incomes: IncomeItem[];
  goals: Goal[];
  extraPayments: ExtraPayment[];
  categories: string[];
  settings: Settings;
  accounts: Account[];
  connectedBankAccounts: ConnectedBankAccount[];
  forecastAccounts: ForecastAccountDescriptor[];
  accountForecastPreferences: AccountForecastPreference[];
  accountForecastReady: boolean;
  accountForecastError: string | null;
  selectedForecastAccountRef: ForecastAccountRef | null;
  setSelectedForecastAccountRef: (ref: ForecastAccountRef | null) => void;
  hiddenForecastAccountRefs: ForecastAccountRef[];
  forecastVisibilityReady: boolean;
  forecastVisibilityError: string | null;
  setAccountForecastVisible: (ref: ForecastAccountRef, visible: boolean) => Promise<void>;
  getAccountForecast: (ref: ForecastAccountRef, month: number, year: number) => AccountForecastResult;
  saveAccountForecastPreference: (ref: ForecastAccountRef, patch: { savings_apy?: number | null; safety_floor?: number | null }, expectedUpdatedAt?: string | null) => Promise<void>;
  setForecastAccountRouting: (type: ForecastRoutingEntity, id: string, patch: ForecastRoutingPatch, expected: ForecastRoutingPatch) => Promise<void>;
  renameForecastAccount: (ref: ForecastAccountRef, name: string | null, expectedName: string) => Promise<void>;
  setForecastAccountRoutingBatch: (changes: ForecastRoutingChange[]) => Promise<void>;
  getForecastPlanCoverage: (month: number, year: number, ref?: ForecastAccountRef | null) => ForecastPlanCoverage;
  resolveTransactionAccountRef: (row: { source?: string; account_id?: string | null; plaid_account_id?: string | null; forecast_account_ref?: string | null }) => ForecastAccountRef | null;
  /** Every retained Plaid account identity used to classify historical activity. */
  transactionAccountIdentities: ConnectedBankAccount[];
  householdTimeZone: string;
  decisions: DecisionRecord[];
  households: HouseholdMembership[];
  householdMembers: HouseholdMember[];
  householdActivity: HouseholdActivity[];
  householdDetailsReady: boolean;
  categoriesReady: boolean;
  activeHousehold: HouseholdMembership | null;
  householdRole: HouseholdRole | null;
  canEditHousehold: boolean;
  forecastConfidence: ForecastConfidence;
  loading: boolean;
  /** True after an exact-scope cached or live core has committed for use. */
  startupCoreReady: boolean;
  loadError: string | null;
  dataUpdatedAt: string | null;
  retryBudgetLoad: () => void;
  refreshBankData: (options?: { savedOnly?: boolean }) => Promise<void>;
  demoMode: boolean;
  selectedYear: number;
  setSelectedYear: (y: number) => void;
  dashboardFilter: DashboardFilter;
  setDashboardFilter: (f: DashboardFilter) => void;
  saveStatus: SaveStatus;
  saveError: string | null;
  retryLastSave: () => Promise<void>;
  clearSaveError: () => void;
  refreshHouseholds: () => Promise<void>;
  renameActiveHousehold: (name: string, expectedName: string) => Promise<void>;
  saveActiveHouseholdNickname: (nickname: string | null, expectedNickname: string | null) => Promise<void>;
  refreshHouseholdNicknames: () => Promise<void>;
  refreshHouseholdsForPrivacy: () => Promise<void>;
  refreshHouseholdActivity: () => Promise<void>;
  switchHousehold: (householdId: string) => Promise<void>;
  createHouseholdInvite: (role?: HouseholdInviteRole) => Promise<string>;
  acceptHouseholdInvite: (code: string) => Promise<void>;
  updateHouseholdMemberRole: (memberUserId: string, role: HouseholdInviteRole) => Promise<void>;
  removeHouseholdMember: (memberUserId: string) => Promise<void>;
  leaveActiveHousehold: () => Promise<void>;

  addBill: (bill: Omit<Bill, "id" | "created_at">) => Promise<string>;
  updateBill: (
    bill: Bill,
    editableFields: readonly BillEditableField[],
    baseline?: BillEditableBaseline,
  ) => Promise<void>;
  pauseDebtPayments: (billId: string, input: { startDate: string; resumeDate: string; redirectPayment: boolean }) => Promise<void>;
  resumeDebtPayments: (billId: string, pauseId: string) => Promise<void>;
  editDebtPaymentPause: (billId: string, expectedPause: DebtPaymentPause, input: DebtPaymentPauseEditInput) => Promise<void>;
  stopFutureBill: (id: string) => Promise<void>;
  deleteBill: (id: string) => Promise<void>;
  deleteBillMistake: (id: string) => Promise<void>;
  getBillById: (id: string) => Bill | undefined;

  getOverride: (billId: string, month: number, year: number) => MonthlyOverride | undefined;
  getAmount: (bill: Bill, month: number, year: number) => number;
  getPaidAmount: (billId: string, month: number, year: number) => number;
  setPaidAmount: (billId: string, month: number, year: number, amount: number, paidDate?: string) => Promise<void>;
  closeMatchedBillPayment: (billId: string, occurrenceDate: string, expectedAmount: number, expectedPlanned: number, expectedTransactionId?: string) => Promise<void>;
  setCustomAmount: (billId: string, month: number, year: number, amount: number | undefined) => Promise<void>;
  setPlannedDebtAmount: (billId: string, month: number, year: number, amount: number | undefined) => Promise<void>;
  getCustomDueDay: (billId: string, month: number, year: number) => number | undefined;
  setCustomDueDay: (billId: string, month: number, year: number, day: number | undefined) => Promise<void>;
  setBillOccurrenceAmount: (billId: string, occurrenceDate: string, amount: number | undefined) => Promise<void>;
  skipBillOccurrence: (billId: string, occurrenceDate: string) => Promise<void>;
  endBillSeriesBeforeOccurrence: (billId: string, occurrenceDate: string) => Promise<void>;
  moveBillOccurrence: (billId: string, fromDate: string, toDate: string) => Promise<void>;
  removeBillOccurrenceMove: (id: string) => Promise<void>;
  getBillDateMoveForOccurrence: (billId: string, fromDate: string) => BillDateMove | undefined;
  getBillDateMovesForMonth: (month: number, year: number) => BillDateMove[];
  getMonthlyBills: (month: number, year: number) => Bill[];
  getBillOccurrencesInMonth: (bill: Bill, month: number, year: number) => number[];
  getBillOccurrenceAmount: (bill: Bill, occurrenceDate: string) => number;
  getBillMonthlyTotal: (bill: Bill, month: number, year: number) => number;
  getBillEffectiveMonthlyTotal: (bill: Bill, month: number, year: number) => number;
  getDebtMonthSettlements: (month: number, year: number) => Map<string, DebtMonthSettlement>;
  getDebtSourceCommitment: (billId: string, occurrenceDate: string) => DebtSourceCommitment | undefined;
  getDebtPlanForMonth: (month: number, year: number) => DatedSnowballMonthPlanResult | null;
  getDebtPayoffMonths: () => ReadonlyMap<string, { month: number; year: number }>;
  getRemainingDebtPlanForMonth: (month: number, year: number) => DatedSnowballMonthPlanResult | null;

  runSnowball: (month: number, year: number, extraAmount: number) => SnowballAllocation[];
  previewDebtSnowball: (month: number, year: number, extraAmount?: number, additionalSafeCredit?: number, paymentDateOverride?: string, editingPaymentId?: string) => SnowballProjectionResult;
  applyDebtSnowballPayment: (preview: SnowballProjectionResult, sources?: SnowballFundingSource[], existingPaymentId?: string) => Promise<void>;
  saveExtraPayment: (month: number, year: number, amount: number, allocations: SnowballAllocation[], paymentDate?: string, sources?: SnowballFundingSource[]) => Promise<void>;
  removeDebtSnowballPayment: (month: number, year: number) => Promise<void>;
  finalizeBillPayment: (billId: string, month: number, year: number, actualAmount: number, paidDate: string, adjustPlannedAmount?: boolean, retry?: "dialog") => Promise<{ budgeted: number; actual: number; surplus: number }>;
  getExtraPayment: (month: number, year: number) => ExtraPayment | undefined;
  deleteExtraPayment: (id: string) => Promise<void>;

  addTransaction: (tx: Omit<Transaction, "id">) => Promise<string>;
  updateTransaction: (tx: Transaction) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  restoreDeletedTransaction: (id: string) => Promise<void>;
  undoRecentChange: (changeId: string) => Promise<void>;
  saveTransfer: (input: TransferMutation) => Promise<void>;
  deleteTransfer: (transferGroupId: string) => Promise<void>;
  matchTransactionToBill: (transactionId: string, billId: string, occurrenceDate?: string, plannedAmount?: number) => Promise<void>;
  unmatchTransactionFromBill: (transactionId: string) => Promise<void>;
  matchPendingTransactionToBill: (pendingPlaidTransactionId: string, billId: string, occurrenceDate: string, plannedAmount: number) => Promise<void>;
  matchPendingTransactionToManual: (pendingPlaidTransactionId: string, manualTransactionId: string) => Promise<void>;
  createTransactionForPendingCharge: (pendingPlaidTransactionId: string, tx: Omit<Transaction, "id">) => Promise<string>;
  matchPendingTransactionToBucket: (pendingPlaidTransactionId: string, bucketId: string) => Promise<void>;
  removePendingPlanMatch: (matchId: string) => Promise<void>;
  reconcileTransaction: (input: ReconcileTransactionInput) => Promise<void>;
  createSpendingBucketForTransaction: (input: CreateSpendingBucketForTransactionInput) => Promise<CreateSpendingBucketForTransactionResult>;
  undoTransactionReconciliation: (transactionId: string) => Promise<void>;
  removeReviewSurplusFunding: (transactionId: string) => Promise<void>;
  getTransactionsForMonth: (month: number, year: number) => Transaction[];

  addIncome: (item: Omit<IncomeItem, "id">) => Promise<string>;
  updateIncome: (item: IncomeItem) => Promise<void>;
  deleteIncome: (id: string) => Promise<void>;
  getMonthlyIncome: (month?: number, year?: number) => number;
  getIncomeOccurrencesInMonth: (month: number, year: number) => { income: IncomeItem; days: number[]; effectiveAmount: number }[];

  addBucketPurchase: (input: BucketPurchaseIntent) => Promise<string>;
  removeBucketPurchase: (transactionId: string) => Promise<void>;
  previewBucketPurchaseSafetyStop: (bucketId: string, transaction: Omit<Transaction, "id"> | Transaction) => SafetyStopWarning | null;
  previewBucketBudgetSafetyStop: (goal: Goal) => SafetyStopWarning | null;

  addGoal: (goal: Omit<Goal, "id" | "created_at">) => Promise<string>;
  updateGoal: (goal: Goal) => Promise<void>;
  closeSpendingBucket: (id: string) => Promise<{ spent: number; released: number }>;
  closeSpendingBucketAndRouteRemainder: (input: CloseSpendingBucketRouteInput) => Promise<CloseSpendingBucketRouteResult>;
  reopenSpendingBucket: (id: string, remainingAllocations?: SnowballAllocation[]) => Promise<void>;
  archiveSpendingBucket: (id: string) => Promise<void>;
  restoreArchivedSpendingBucket: (id: string) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  checkGoalAffordability: (goal: Goal, month: number, year: number) => GoalAffordability;

  getCashFlow: (month: number, year: number) => CashFlow;
  getDailyBalances: (month: number, year: number) => DailyBalance[];
  previewTransactionSafetyStop: (transaction: Omit<Transaction, "id"> | Transaction, existingId?: string) => SafetyStopWarning | null;
  getCalendarDailyBalances: (month: number, year: number) => DailyBalance[];
  getPlanSimulationBaseline: (horizonMonths: PlanSimulationHorizon, startDate?: string) => PlanSimulationBaseline;

  addCategory: (name: string) => Promise<void>;
  updateCategory: (oldName: string, newName: string) => Promise<void>;
  deleteCategory: (name: string) => Promise<void>;

  updateSettings: (s: Partial<Settings>) => Promise<void>;
  importBills: (imported: Omit<Bill, "id" | "created_at">[]) => Promise<void>;
  addAccount: (account: Omit<Account, "id" | "created_at" | "last_reconciled_at">) => Promise<void>;
  updateAccount: (account: Account) => Promise<void>;
  updateConnectedBankAccountDisplayName: (accountId: string, displayName: string | null) => Promise<void>;
  reconcileAccount: (accountId: string, balance: number, asOfDate: string) => Promise<void>;
  archiveAccount: (accountId: string) => Promise<void>;
  importStatementTransactions: (accountId: string, rows: ImportedTransactionRow[]) => Promise<{ imported: number; duplicates: number }>;
  saveDecision: (scenario: DecisionScenario, result: DecisionResult, status?: DecisionRecord["status"]) => Promise<DecisionRecord>;
  updateDecision: (decision: DecisionRecord) => Promise<void>;
  deleteDecision: (id: string) => Promise<void>;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function parseCategoryMutationResult(
  value: unknown,
  fallbackName: string,
): { categoryName: string; categories: string[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The saved category could not be verified.");
  }
  const record = value as { categoryName?: unknown; categories?: unknown };
  const categoryName = normalizeCategoryInput(
    typeof record.categoryName === "string" ? record.categoryName : fallbackName,
  );
  if (!categoryName) throw new Error("The saved category name is invalid.");
  if (!Array.isArray(record.categories) || record.categories.some(item => typeof item !== "string")) {
    throw new Error("The saved category list could not be verified.");
  }
  const persisted = record.categories as string[];
  return { categoryName, categories: fallbackCategoryList(persisted) };
}

const diagnosticPlatform = (): "web" | "ios" | "android" | "unknown" =>
  Platform.OS === "web" || Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "unknown";

function genId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function ensureSaved(
  operation: PromiseLike<{ error: { message: string } | null }>,
  action: string
): Promise<void> {
  const { error } = await operation;
  if (error) throw new Error(`${action}: ${error.message}`);
}

function withLoadTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function endOfCurrentMonthYMD() {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
}

function reorderDebtPriorities(bills: Bill[]): Bill[] {
  // Assign priorities by ascending debt balance: smallest debt = #1 (snowball order)
  const activeDebts = bills
    .filter(b => b.is_debt && b.balance > 0.009)
    .sort((a, b) => a.balance - b.balance);
  const closedDebts = bills
    .filter(b => b.is_debt && b.balance <= 0.009)
    .sort((a, b) => a.name.localeCompare(b.name));
  const debtsSorted = [...activeDebts, ...closedDebts];
  const priorityMap = new Map(debtsSorted.map((b, i) => [b.id, i + 1]));
  return bills.map(b => b.is_debt ? { ...b, priority: priorityMap.get(b.id) ?? 1 } : b);
}

function monthKey(year: number, month: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

function dateFromParts(year: number, month: number, day: number) {
  return `${monthKey(year, month)}-${String(day).padStart(2, "0")}`;
}

function assertYearlyBillSchedule(bill: Pick<Bill, "frequency" | "is_debt" | "next_payment_date" | "start_date">) {
  if (bill.frequency !== "yearly") return;
  if (bill.is_debt) throw new Error("Yearly is available for bills. Choose another debt payment frequency.");
  if (!dateOnlyToLocalDate(bill.next_payment_date ?? bill.start_date ?? "")) {
    throw new Error("Choose a valid first payment date for this yearly bill.");
  }
}

function billStartMonth(bill: Pick<Bill, "start_date" | "created_at">): { year: number; month: number } {
  const parsed = parseYmd(bill.start_date || bill.created_at);
  if (parsed) return { year: parsed.year, month: parsed.month };
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function pastActiveMonthsForBill(bill: Bill, beforeMonth: number, beforeYear: number): { year: number; month: number }[] {
  const start = billStartMonth(bill);
  const months: { year: number; month: number }[] = [];
  let cursor = new Date(start.year, start.month, 1);
  const stop = new Date(beforeYear, beforeMonth, 1);
  let guard = 0;
  while (cursor < stop && guard < 240) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    if (isBillActiveForMonth(bill, month, year)) months.push({ year, month });
    cursor = new Date(year, month + 1, 1);
    guard += 1;
  }
  return months;
}

function parseYmd(date: string): { year: number; month: number; day: number } | null {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  if (![year, month, day].every(Number.isFinite)) return null;
  return { year, month: month - 1, day };
}

function billDateMoveStorageKey(userId?: string, householdId?: string | null) {
  return `flowledger-bill-date-moves-${userId ?? "local"}-${householdId ?? "personal"}`;
}

function readStoredBillDateMoves(userId?: string, householdId?: string | null): BillDateMove[] {
  if (Platform.OS !== "web") return [];
  try {
    const raw = globalThis.localStorage?.getItem(billDateMoveStorageKey(userId, householdId));
    return normalizeStoredBillDateMoves(raw ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

function writeStoredBillDateMoves(userId: string | undefined, moves: BillDateMove[], householdId?: string | null) {
  if (Platform.OS !== "web") return;
  globalThis.localStorage?.setItem(billDateMoveStorageKey(userId, householdId), JSON.stringify(moves));
}

function billDateMoveDbPayload(move: Pick<BillDateMove, "bill_id" | "from_date" | "to_date" | "custom_amount" | "is_skipped">, userId: string, scope?: HouseholdMembership | null) {
  return {
    user_id: userId,
    bill_id: move.bill_id,
    from_date: move.from_date.slice(0, 10),
    to_date: move.to_date.slice(0, 10),
    custom_amount: move.custom_amount ?? null,
    is_skipped: move.is_skipped === true,
    move_reason: "manual",
    updated_at: new Date().toISOString(),
    ...(scope ? { household_id: scope.householdId, budget_id: scope.budgetId } : {}),
  };
}

function billDateMoveConflictTarget(scope?: HouseholdMembership | null) {
  return scope?.householdId ? "household_id,bill_id,from_date" : "user_id,bill_id,from_date";
}

async function upsertBillDateMoveRow(move: Pick<BillDateMove, "bill_id" | "from_date" | "to_date" | "custom_amount" | "is_skipped">, userId: string, scope?: HouseholdMembership | null) {
  const payload = billDateMoveDbPayload(move, userId, scope);
  const preferredConflict = billDateMoveConflictTarget(scope);
  const saved = await supabase
    .from("bill_date_moves")
    .upsert(payload, { onConflict: preferredConflict })
    .select("*")
    .single();
  if (!saved.error || preferredConflict === "user_id,bill_id,from_date") return saved;

  const message = saved.error.message.toLowerCase();
  const canFallback = message.includes("unique") || message.includes("constraint") || message.includes("schema cache") || message.includes("conflict");
  if (!canFallback) return saved;

  return supabase
    .from("bill_date_moves")
    .upsert(payload, { onConflict: "user_id,bill_id,from_date" })
    .select("*")
    .single();
}

async function loadBillDateMoves(uid: string, scope?: HouseholdMembership | null): Promise<BillDateMove[]> {
  const stored = readStoredBillDateMoves(uid, scope?.householdId);
  const remoteBase = supabase.from("bill_date_moves").select("*");
  const remoteQuery = scope
    ? ownsLegacyPersonalRows(scope)
      ? remoteBase.or(`household_id.eq.${scope.householdId},and(household_id.is.null,user_id.eq.${uid})`)
      : remoteBase.eq("household_id", scope.householdId)
    : remoteBase.eq("user_id", uid);
  const remote = await remoteQuery.order("from_date");

  if (remote.error) {
    return stored;
  }

  // Once the server responds, it is authoritative. Re-uploading stale local
  // rows would recreate dates that were deliberately reset or deleted.
  const remoteMoves = (remote.data ?? []).map(normalizeBillDateMoveRow);
  writeStoredBillDateMoves(uid, remoteMoves, scope?.householdId);
  return remoteMoves;
}

const markSnowballSourcesPending = (sources: SnowballFundingSource[]) =>
  sources.map(source => ({ ...source, pendingBalanceApply: true }));

function demoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(day, new Date(year, month + 1, 0).getDate())).padStart(2, "0")}`;
}

function createDemoBudgetData(today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth();
  const now = new Date().toISOString();
  const startDate = demoDate(year, month, 1);
  const paidDate = demoDate(year, month, Math.max(1, Math.min(today.getDate(), 21)));
  const nextMonth = (month + 1) % 12;
  const nextMonthYear = month === 11 ? year + 1 : year;
  const bills: Bill[] = reorderDebtPriorities([
    { id: "demo-rent", name: "Rent", amount: 1450, category: "Housing", priority: 1, is_debt: false, balance: 0, interest_rate: 0, due_day: 1, is_recurring: true, frequency: "monthly", created_at: now, start_date: startDate, last_reviewed_at: now },
    { id: "demo-utilities", name: "Utilities", amount: 185, category: "Utilities", priority: 2, is_debt: false, balance: 0, interest_rate: 0, due_day: 10, is_recurring: true, frequency: "monthly", created_at: now, start_date: startDate, last_reviewed_at: now },
    { id: "demo-card", name: "Harbor Card", amount: 75, category: "Debt", priority: 1, is_debt: true, balance: 940, interest_rate: 18.9, due_day: 15, is_recurring: true, frequency: "monthly", created_at: now, start_date: startDate, include_in_snowball: true, last_reviewed_at: now },
    { id: "demo-auto", name: "Auto Loan", amount: 310, category: "Debt", priority: 2, is_debt: true, balance: 6200, interest_rate: 6.2, due_day: 28, is_recurring: true, frequency: "monthly", created_at: now, start_date: startDate, include_in_snowball: true, last_reviewed_at: now },
  ]);
  const overrides: MonthlyOverride[] = [
    { id: "demo-override-rent", bill_id: "demo-rent", month, year, paid_amount: 1450, actual_amount: 1450, paid_date: paidDate },
    { id: "demo-override-utilities", bill_id: "demo-utilities", month, year, paid_amount: 185, actual_amount: 185, paid_date: paidDate },
    { id: "demo-override-card", bill_id: "demo-card", month, year, paid_amount: 75, actual_amount: 75, paid_date: paidDate },
  ];
  const incomes: IncomeItem[] = [
    { id: "demo-paycheck", name: "Paycheck", amount: 2300, frequency: "biweekly", start_date: startDate, next_payment_date: demoDate(year, month, 29), amount_history: [], last_reviewed_at: now },
  ];
  const transactions: Transaction[] = [
    { id: "demo-market", date: demoDate(year, month, Math.max(1, today.getDate() - 3)), amount: -86.42, category: "Groceries", note: "Neighborhood Market" },
    { id: "demo-fuel", date: demoDate(year, month, Math.max(1, today.getDate() - 2)), amount: -44.17, category: "Transportation", note: "Fuel" },
    { id: "demo-pay", date: demoDate(year, month, Math.max(1, today.getDate() - 1)), amount: 2300, category: "Income", note: "Paycheck" },
  ];
  const goals: Goal[] = [
    { id: "demo-emergency", name: "Emergency Fund", target_amount: 5000, current_amount: 1800, target_date: `${year + 1}-06-30`, created_at: now, goal_type: "savings" },
    { id: "demo-holiday", name: "Holiday Gifts", target_amount: 1200, current_amount: 350, target_date: `${year}-12-15`, created_at: now, goal_type: "planned_expense", calendar_marker_only: false },
  ];
  const accounts: Account[] = [
    { id: "demo-checking", name: "Harbor Checking", account_type: "checking", current_balance: 3240, balance_as_of: localDateString(today), last_reconciled_at: now, is_active: true, created_at: now },
    { id: "demo-savings", name: "Rainy Day Savings", account_type: "savings", current_balance: 1800, balance_as_of: localDateString(today), last_reconciled_at: now, is_active: true, created_at: now },
  ];
  const decisions: DecisionRecord[] = [
    {
      id: "demo-decision-vacation", name: "Weekend getaway", decision_type: "one_time_purchase",
      scenario: { name: "Weekend getaway", type: "one_time_purchase", amount: 450, date: demoDate(nextMonthYear, nextMonth, 10) },
      result: { verdict: "safe", lowestBalance: 1180, lowestBalanceDate: demoDate(nextMonthYear, nextMonth, 12), monthlyCashFlowChange: 0, saferAmount: 450, explanation: "This stays above your safety floor through the next payday.", affectedDates: [demoDate(nextMonthYear, nextMonth, 10)] },
      status: "calendar", calendar_date: demoDate(nextMonthYear, nextMonth, 10), created_at: now,
    },
  ];
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    starting_balance: 3240,
    starting_balance_date: localDateString(today),
    calendar_start_date: startDate,
    onboarding_completed: true,
  };
  return { bills, overrides, billDateMoves: [] as BillDateMove[], transactions, incomes, goals, extraPayments: [] as ExtraPayment[], categories: DEFAULT_CATEGORIES, accounts, decisions, settings };
}

function normalizeDailyCheckingCloseRows(rows: any[]): DailyCheckingCloseSnapshot[] {
  return rows.flatMap(row => {
    const checkingBalance = Number(row.checking_balance);
    const accountCount = Number(row.account_count);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.balance_date ?? ""))) return [];
    if (!Number.isFinite(checkingBalance) || !Number.isFinite(accountCount) || accountCount < 1) return [];
    return [{
      balance_date: String(row.balance_date),
      checking_balance: checkingBalance,
      observed_at: String(row.observed_at),
      account_count: accountCount,
      source: "plaid_sync" as const,
    }];
  });
}

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function scheduleBudgetBackgroundWork(
  work: () => void,
  delayMs: number,
): () => void {
  if (Platform.OS === "web") {
    const coverGeneration = currentWebStartupCoverGeneration();
    return scheduleWebStartupBackgroundWork(work, delayMs, coverGeneration);
  }
  const timer = setTimeout(work, delayMs);
  return () => clearTimeout(timer);
}

function useRevisionedState<T>(
  initialValue: T | (() => T),
) {
  const [state, setState] = useState(() => ({
    value: typeof initialValue === "function"
      ? (initialValue as () => T)()
      : initialValue,
    revision: 0,
  }));
  const setValue = useCallback((next: React.SetStateAction<T>) => {
    setState(current => {
      const value = typeof next === "function"
        ? (next as (previous: T) => T)(current.value)
        : next;
      const committedValue = reuseStructurallyEqualFinancialValue(
        current.value,
        value,
      );
      return Object.is(committedValue, current.value)
        ? current
        : { value: committedValue, revision: current.revision + 1 };
    });
  }, []);
  return [state.value, setValue, state.revision] as const;
}

// ─── Context ───────────────────────────────────────────────────────────────────

const BudgetContext = createContext<BudgetContextType | undefined>(undefined);

// ─── Provider ──────────────────────────────────────────────────────────────────

export function BudgetProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const userScopeIdRef = useRef<string | null>(userId);
  const financialScopeGenerationRef = useRef(0);
  if (userScopeIdRef.current !== userId) financialScopeGenerationRef.current += 1;
  userScopeIdRef.current = userId;
  const financialDataUserIdRef = useRef<string | null>(userId);
  const demoMode = isDevDemoMode();

  const [bills,         setBills,         billsRevision] = useRevisionedState<Bill[]>([]);
  const [overrides,     setOverrides,     overridesRevision] = useRevisionedState<MonthlyOverride[]>([]);
  const [billDateMoves, setBillDateMoves, billDateMovesRevision] = useRevisionedState<BillDateMove[]>([]);
  const [transactions,  setTransactions,  transactionsRevision] = useRevisionedState<Transaction[]>([]);
  const demoManualMatchTargets = useRef(new Map<string, Transaction>());
  const demoManualBankRestore = useRef(new Map<string, Pick<Transaction, "linked_bill_id" | "note" | "debt_applied_amount" | "debt_applied_bill_id" | "user_edited_at">>());
  const [deletedTransactions, setDeletedTransactions, deletedTransactionsRevision] = useRevisionedState<Transaction[]>([]);
  const [pendingBankTransactions, setPendingBankTransactions, pendingBankTransactionsRevision] = useRevisionedState<PendingBankTransaction[]>([]);
  const [pendingPlanMatches, setPendingPlanMatches, pendingPlanMatchesRevision] = useRevisionedState<PendingPlanMatch[]>([]);
  const heldByBucket = useMemo(() => bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions), [pendingPlanMatches, pendingBankTransactions, transactions]);
  const [incomes,       setIncomes,       incomesRevision] = useRevisionedState<IncomeItem[]>([]);
  const [goals,         setGoals,         goalsRevision] = useRevisionedState<Goal[]>([]);
  // Never persist decision authority in the on-device cache.
  const [savingsRead, setSavingsRead] = useState<{
    scope: string; request: number; rows: AutoBillSaving[];
  } | null>(null);
  const [extraPayments, setExtraPayments, extraPaymentsRevision] = useRevisionedState<ExtraPayment[]>([]);
  const [categories,    setCategories,    categoriesRevision] = useRevisionedState<string[]>(DEFAULT_CATEGORIES);
  const [accounts,      setAccounts,      accountsRevision] = useRevisionedState<Account[]>([]);
  const [connectedBankAccounts, setConnectedBankAccounts, connectedBankAccountsRevision] = useRevisionedState<ConnectedBankAccount[]>([]);
  const [plannedAccountTransfers, setPlannedAccountTransfers, plannedTransfersRevision] = useRevisionedState<PlannedAccountTransfer[]>([]);
  const [plannedTransferOccurrences, setPlannedTransferOccurrences, plannedOccurrencesRevision] = useRevisionedState<PlannedTransferOccurrence[]>([]);
  const [plannedTransfersReadyScope, setPlannedTransfersReadyScope] = useState<string | null>(null);
  const [plannedTransfersError, setPlannedTransfersError] = useState<string | null>(null);
  const plannedDataScopeRef = useRef<string | null>(null);
  const plannedTransferQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const [accountForecastPreferences, setAccountForecastPreferences] = useState<AccountForecastPreference[]>([]);
  const [accountForecastPreferenceScope, setAccountForecastPreferenceScope] = useState<string | null>(null);
  const [accountForecastError, setAccountForecastError] = useState<string | null>(null);
  const [selectedForecastAccountRef, setSelectedForecastAccountRef] = useState<ForecastAccountRef | null>(null);
  const [storedHiddenForecastAccountRefs, setHiddenForecastAccountRefs] = useState<ForecastAccountRef[]>([]);
  const [forecastVisibilityReadyScope, setForecastVisibilityReadyScope] = useState<string | null>(null);
  const [forecastVisibilityError, setForecastVisibilityError] = useState<string | null>(null);
  const forecastVisibilityWriteRef = useRef(Promise.resolve());
  const forecastVisibilityStateRef = useRef<{ scope: string | null; version: number; refs: ForecastAccountRef[]; ready: boolean }>({ scope: null, version: 0, refs: [], ready: false });
  const accountNameVersionRef = useRef(0);
  const accountNameIntentsRef = useRef<AccountNameIntent[]>([]);
  const accountRenameQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const [dailyCheckingCloses, setDailyCheckingCloses] = useState<DailyCheckingCloseSnapshot[]>([]);
  const [dailyCheckingCloseLoad, setDailyCheckingCloseLoad] = useState<DailyCheckingCloseLoadState>({
    scopeKey: null,
    status: "loading",
  });
  const [householdTimeZone, setHouseholdTimeZone, householdTimeZoneRevision] = useRevisionedState("UTC");
  const [transactionAccountIdentities, setTransactionAccountIdentities, transactionAccountIdentitiesRevision] = useRevisionedState<ConnectedBankAccount[]>([]);
  const [decisions,     setDecisions,     decisionsRevision] = useRevisionedState<DecisionRecord[]>([]);
  const [households,    setHouseholds]    = useState<HouseholdMembership[]>([]);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [householdActivity, setHouseholdActivity] = useState<HouseholdActivity[]>([]);
  const [householdDetailsReadyScopeKey, setHouseholdDetailsReadyScopeKey] = useState<string | null>(null);
  const [categoriesReadyScopeKey, setCategoriesReadyScopeKey] = useState<string | null>(null);
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null);
  const [settings,      setSettings,      settingsRevision] = useRevisionedState<Settings>(DEFAULT_SETTINGS);
  const [loading,       setLoading]       = useState(true);
  const [startupCoreReadyScopeKey, setStartupCoreReadyScopeKey] = useState<string | null>(null);
  const [loadError,     setLoadError]     = useState<string | null>(null);
  const [dataUpdatedAt, setDataUpdatedAt] = useState<string | null>(null);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const [selectedYear,  setSelectedYear]  = useState(new Date().getFullYear());
  const [dashboardFilter, setDashboardFilter] = useState<DashboardFilter>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const loaded = useRef(false);
  const overridesRef = useRef<MonthlyOverride[]>([]);
  const billDateMovesRef = useRef<BillDateMove[]>([]);
  const accountsRef = useRef<Account[]>([]);
  const authoritativeAccountsByIdRef = useRef(new Map<string, Account>());
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  // UI state may include queued optimistic edits. CAS baselines must instead
  // come from the last row returned by the database for each household scope.
  const authoritativeSettingsByScopeRef = useRef(new Map<string, Settings>());
  const connectedBankAccountsRef = useRef<ConnectedBankAccount[]>([]);
  const transactionAccountIdentitiesRef = useRef<ConnectedBankAccount[]>([]);
  const householdsRef = useRef<HouseholdMembership[]>([]);
  const householdNicknameVersionRef = useRef(0);
  const householdNicknameIntentsRef = useRef<HouseholdNicknameIntent[]>([]);
  const householdNicknameInFlightRef = useRef(new Set<string>());
  const householdNameVersionRef = useRef(0);
  const householdNameIntentsRef = useRef<HouseholdNameIntent[]>([]);
  const householdRenameInFlightRef = useRef(new Set<string>());
  const retrySaveRef = useRef<null | (() => Promise<void>)>(null);
  const retrySavePromiseRef = useRef<Promise<void> | null>(null);
  const saveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveOperationSequenceRef = useRef(0);
  const saveLifecycleGenerationRef = useRef(0);
  const saveGenerationByOperationRef = useRef(new Map<number, number>());
  const activeSaveOperationsRef = useRef(new Set<number>());
  const failedSaveOperationRef = useRef<number | null>(null);
  const failedSaveOperationsRef = useRef(new Map<number, { message: string; retry: () => Promise<void>; intent?: CategorySaveIntent }>());
  const saveIntentByOperationRef = useRef(new Map<number, CategorySaveIntent>());
  const saveIntentTokensRef = useRef(new Map<string, CategorySaveIntent>());
  const retryingSaveFailureRef = useRef<number | null>(null);
  const retryParentByOperationRef = useRef(new Map<number, number>());
  const billOverrideRetryIdsRef = useRef(new Map<string, Map<string, string>>());
  const billEditFieldTokensRef = useRef(new Map<string, Map<BillEditableField, string>>());
  const billWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const debtPaymentPauseInFlightRef = useRef(new Set<string>());
  const monthlyOverrideStableIdsRef = useRef(new Map<string, string>());
  const monthlyOverrideFieldTokensRef = useRef(new Map<string, Map<string, string>>());
  const monthlyOverrideAppliedFieldTokensRef = useRef(new Map<string, Map<string, string>>());
  const monthlyOverrideWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const accountEditTokensRef = useRef(new Map<string, string>());
  const accountWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const settingsFieldTokensRef = useRef(new Map<string, Map<SettingsField, string>>());
  const settingsWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const transactionEditTokensRef = useRef(new Map<string, string>());
  const transactionWriteQueuesRef = useRef(new Map<string, Promise<unknown>>());
  const householdScopeRef = useRef<HouseholdMembership | null>(null);
  const loadRequestRef = useRef(0);
  const bankRefreshRequestRef = useRef(0);
  const attemptedAutoMatches = useRef(new Set<string>());
  const awaitingApprovalRead = useRef(new Set<string>());
  const [newAutoApprovalIds, setNewAutoApprovalIds] = useState<readonly string[]>([]);
  const acknowledgeAutoApprovals = useCallback((ids: readonly string[]) => {
    const viewed = new Set(ids);
    setNewAutoApprovalIds(previous => previous.filter(id => !viewed.has(id)));
  }, []);
  const autoApprovalInFlight = useRef(new Set<number>());
  const approvalReloadAfter = useRef<number | null>(null);
  const dailyCheckingCloseRequestRef = useRef(0);
  const householdResolutionRequestRef = useRef(0);
  const householdDetailsRequestRef = useRef(0);
  const householdActivityRequestRef = useRef(0);
  const postCoreSecondaryCancelRef = useRef<(() => void) | null>(null);
  const postCoreDebtCancelRef = useRef<(() => void) | null>(null);
  const planCacheWriteCancelRef = useRef<(() => void) | null>(null);
  const dailyCheckingClosePublishCancelRef = useRef<(() => void) | null>(null);
  const planCacheHydrationWriteSkipRef = useRef<{
    scopeKey: string;
    dataUpdatedAt: string;
    activeHousehold: HouseholdMembership;
    households: HouseholdMembership[];
    categories: string[];
    dailyCheckingCloses: DailyCheckingCloseSnapshot[];
  } | null>(null);
  const authoritativeFreshnessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dashboardDataRevisionRef = useRef("none");
  const pendingAuthoritativeFreshnessRef = useRef<{
    beforeRevision: string;
    requestId: number;
    updatedAt: string;
  } | null>(null);
  const startupCoreReadyScopeKeyRef = useRef<string | null>(null);
  const scopeTransitionPendingRef = useRef<string | null>(null);
  const userTransitionPendingRef = useRef(false);
  const scopeCoreLoadWaitersRef = useRef(new Map<string, Set<{
    resolve: () => void;
    reject: (error: Error) => void;
  }>>());
  const plaidSyncPromiseRef = useRef<Promise<void> | null>(null);
  const lastPlaidSyncAtRef = useRef(0);
  const lastPlanRefreshAtRef = useRef(0);
  const backgroundRefreshPendingRef = useRef(false);
  useEffect(() => { overridesRef.current = overrides; }, [overrides]);
  useEffect(() => { billDateMovesRef.current = billDateMoves; }, [billDateMoves]);
  useEffect(() => { accountsRef.current = accounts; }, [accounts]);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { connectedBankAccountsRef.current = connectedBankAccounts; }, [connectedBankAccounts]);
  useEffect(() => { transactionAccountIdentitiesRef.current = transactionAccountIdentities; }, [transactionAccountIdentities]);
  useEffect(() => { householdsRef.current = households; }, [households]);
  useEffect(() => () => {
    postCoreSecondaryCancelRef.current?.();
    postCoreDebtCancelRef.current?.();
    planCacheWriteCancelRef.current?.();
    dailyCheckingClosePublishCancelRef.current?.();
    if (authoritativeFreshnessTimerRef.current) {
      clearTimeout(authoritativeFreshnessTimerRef.current);
    }
  }, []);

  const updateStartupCoreReadyScopeKey = useCallback((scopeKey: string | null) => {
    startupCoreReadyScopeKeyRef.current = scopeKey;
    setStartupCoreReadyScopeKey(scopeKey);
  }, []);

  const clearScopedFinancialData = useCallback(() => {
    postCoreSecondaryCancelRef.current?.();
    postCoreSecondaryCancelRef.current = null;
    postCoreDebtCancelRef.current?.();
    postCoreDebtCancelRef.current = null;
    dailyCheckingClosePublishCancelRef.current?.();
    dailyCheckingClosePublishCancelRef.current = null;
    planCacheWriteCancelRef.current?.();
    planCacheWriteCancelRef.current = null;
    planCacheHydrationWriteSkipRef.current = null;
    householdDetailsRequestRef.current += 1;
    householdActivityRequestRef.current += 1;
    setHouseholdDetailsReadyScopeKey(null);
    setCategoriesReadyScopeKey(null);
    updateStartupCoreReadyScopeKey(null);
    scopeCoreLoadWaitersRef.current.forEach(waiters => {
      waiters.forEach(waiter => waiter.reject(new Error("The active household changed.")));
    });
    scopeCoreLoadWaitersRef.current.clear();
    setBills([]);
    setOverrides([]);
    overridesRef.current = [];
    setBillDateMoves([]);
    billDateMovesRef.current = [];
    setTransactions([]);
    setDeletedTransactions([]);
    setPendingBankTransactions([]);
    setPendingPlanMatches([]);
    awaitingApprovalRead.current.clear();
    setNewAutoApprovalIds([]);
    setSavingsRead(null);
    setIncomes([]);
    setGoals([]);
    setExtraPayments([]);
    setCategories(DEFAULT_CATEGORIES);
    setAccounts([]);
    accountsRef.current = [];
    authoritativeAccountsByIdRef.current.clear();
    setConnectedBankAccounts([]);
    connectedBankAccountsRef.current = [];
    dailyCheckingCloseRequestRef.current += 1;
    setDailyCheckingCloses([]);
    setDailyCheckingCloseLoad({ scopeKey: null, status: "loading" });
    setHouseholdTimeZone("UTC");
    setTransactionAccountIdentities([]);
    transactionAccountIdentitiesRef.current = [];
    setDecisions([]);
    setPlannedAccountTransfers([]); setPlannedTransferOccurrences([]); setPlannedTransfersReadyScope(null); setPlannedTransfersError(null); plannedDataScopeRef.current = null;
    setSettings(DEFAULT_SETTINGS);
    settingsRef.current = DEFAULT_SETTINGS;
    authoritativeSettingsByScopeRef.current.clear();
    setDataUpdatedAt(null);
    pendingAuthoritativeFreshnessRef.current = null;
    if (authoritativeFreshnessTimerRef.current) {
      clearTimeout(authoritativeFreshnessTimerRef.current);
      authoritativeFreshnessTimerRef.current = null;
    }
  }, [updateStartupCoreReadyScopeKey]);

  const resetSaveLifecycle = useCallback(() => {
    saveLifecycleGenerationRef.current += 1;
    saveGenerationByOperationRef.current.clear();
    activeSaveOperationsRef.current.clear();
    retryParentByOperationRef.current.clear();
    saveIntentByOperationRef.current.clear();
    saveIntentTokensRef.current.clear();
    billOverrideRetryIdsRef.current.clear();
    billEditFieldTokensRef.current.clear();
    billWriteQueuesRef.current.clear();
    monthlyOverrideStableIdsRef.current.clear();
    monthlyOverrideFieldTokensRef.current.clear();
    monthlyOverrideAppliedFieldTokensRef.current.clear();
    monthlyOverrideWriteQueuesRef.current.clear();
    accountEditTokensRef.current.clear();
    accountWriteQueuesRef.current.clear();
    authoritativeAccountsByIdRef.current.clear();
    settingsFieldTokensRef.current.clear();
    settingsWriteQueuesRef.current.clear();
    authoritativeSettingsByScopeRef.current.clear();
    transactionEditTokensRef.current.clear();
    transactionWriteQueuesRef.current.clear();
    failedSaveOperationRef.current = null;
    failedSaveOperationsRef.current.clear();
    retryingSaveFailureRef.current = null;
    retrySaveRef.current = null;
    retrySavePromiseRef.current = null;
    if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
    setSaveError(null);
    setSaveStatus("idle");
  }, []);

  const activeHousehold = useMemo(
    () => households.find(household => household.householdId === activeHouseholdId) ?? null,
    [households, activeHouseholdId],
  );
  const plannedTransferScopeKey = userId && activeHousehold?.householdId && activeHousehold.budgetId
    ? `${userId}:${activeHousehold.householdId}:${activeHousehold.budgetId}` : null;
  const autoBillSavings = useMemo(() => {
    if (demoMode || !savingsRead || savingsRead.scope !== plannedTransferScopeKey || !savingsRead.rows.length) return [];
    // A manual Undo may refresh transactions before the next full plan read.
    const matched = new Set(transactions.filter(t => t.auto_matched && t.review_status === "matched"
      && t.review_resolution === "bill" && !t.removed_at && !t.deleted_at).map(t => t.id));
    return savingsRead.rows.filter(row => matched.has(row.transaction_id));
  }, [demoMode, savingsRead, plannedTransferScopeKey, transactions]);
  const plannedTransfersReady = demoMode || Boolean(plannedTransferScopeKey && plannedTransferScopeKey === plannedTransfersReadyScope);
  const publishPlannedTransferData = useCallback((data: { transfers: PlannedAccountTransfer[]; occurrences: PlannedTransferOccurrence[] }, scopeKey: string) => {
    const sameScope = plannedDataScopeRef.current === scopeKey;
    plannedDataScopeRef.current = scopeKey;
    setPlannedAccountTransfers(previous => mergePlannedTransferRows(sameScope ? previous : [], data.transfers));
    setPlannedTransferOccurrences(previous => mergePlannedTransferRows(sameScope ? previous : [], data.occurrences));
    setPlannedTransfersReadyScope(scopeKey); setPlannedTransfersError(null);
  }, []);
  const householdRole = activeHousehold?.role ?? null;
  const canEditHousehold = canEditHouseholdPlan(activeHousehold?.role);
  const secondaryDataScopeKey = userId && activeHousehold?.householdId
    ? `${userId}:${activeHousehold.householdId}`
    : null;
  const householdDetailsReady = demoMode || Boolean(
    secondaryDataScopeKey && householdDetailsReadyScopeKey === secondaryDataScopeKey,
  );
  const categoriesReady = demoMode || Boolean(
    secondaryDataScopeKey && categoriesReadyScopeKey === secondaryDataScopeKey,
  );
  const startupCoreReady = demoMode || Boolean(
    secondaryDataScopeKey && startupCoreReadyScopeKey === secondaryDataScopeKey,
  );
  const replaceActiveHouseholdScope = useCallback((next: HouseholdMembership | null) => {
    if (householdScopeRef.current?.householdId !== next?.householdId) resetSaveLifecycle();
    if (householdScopeRef.current?.householdId !== next?.householdId || householdScopeRef.current?.budgetId !== next?.budgetId) financialScopeGenerationRef.current += 1;
    householdScopeRef.current = next;
    setActiveHouseholdId(next?.householdId ?? null);
  }, [resetSaveLifecycle]);

  const hydrateBudgetPlanCache = useCallback((
    cache: BudgetPlanCacheRecord,
    authoritativeHousehold?: HouseholdMembership,
    authoritativeHouseholds?: HouseholdMembership[],
  ) => {
    // The disk snapshot predates the approval. Keep the current matching UI
    // until a full, fresh read has reconciled the write (or failed).
    if (autoApprovalInFlight.current.has(financialScopeGenerationRef.current) || approvalReloadAfter.current !== null) return false;
    const nicknameKnown = [...cache.households, ...householdsRef.current];
    const sourceHousehold = authoritativeHousehold ?? { ...cache.household, nicknameReady: false, nicknameError: null };
    const nextHousehold = mergeHouseholdNicknameRead(mergeHouseholdNameRead([sourceHousehold], cache.userId, 0, householdNameIntentsRef.current), cache.userId, -1, householdNicknameIntentsRef.current, nicknameKnown, true)[0];
    if (
      cache.userId !== financialDataUserIdRef.current
      || cache.household.householdId !== nextHousehold.householdId
      || cache.household.budgetId !== nextHousehold.budgetId
    ) return false;

    let cachedTransfers: ReturnType<typeof normalizePlannedTransferData>;
    try { cachedTransfers = normalizePlannedTransferData({ transfers: cache.data.plannedAccountTransfers, occurrences: cache.data.plannedTransferOccurrences }, nextHousehold.householdId, nextHousehold.budgetId!); }
    catch { return false; }
    const cachedAccountsBase = cache.data.accounts
      .filter((account: any) => account?.account_type !== "credit_card")
      .map(normalizeAccountRow);
    const nameScope = `${cache.userId}:${nextHousehold.householdId}:${nextHousehold.budgetId}`;
    const cachedAccounts = mergeAccountNameRead(cachedAccountsBase,"manual",nameScope,0,accountNameIntentsRef.current);
    const cachedIdentities = mergeAccountNameRead(normalizeConnectedBankRows(cache.data.transactionAccountIdentities),"bank",nameScope,0,accountNameIntentsRef.current);
    const cachedBankAccounts = mergeAccountNameRead(normalizeConnectedBankRows(cache.data.connectedBankAccounts),"bank",nameScope,0,accountNameIntentsRef.current);
    const cachedTimeZone = cache.data.householdTimeZone || "UTC";
    let cachedBalanceDate: string;
    try {
      cachedBalanceDate = localDateInTimeZone(new Date(cache.dataUpdatedAt), cachedTimeZone);
    } catch {
      return false;
    }
    const cachedTransactions = [
      ...cache.data.transactions,
      ...cache.data.deletedTransactions,
    ].map(normalizeTransactionRow);
    const transactionCollections = accountAwareTransactionCollections(
      cachedTransactions,
      cachedIdentities,
    );
    const cachedSettings = {
      ...DEFAULT_SETTINGS,
      ...cache.data.settings,
      paymentMethod: canonicalDebtPaymentMethod(
        (cache.data.settings as Partial<Settings>).paymentMethod,
      ),
    } as Settings;
    const cachedCategories = fallbackCategoryList(cache.data.categories);
    const cachedCloses = normalizeDailyCheckingCloseRows(cache.data.dailyCheckingCloses);
    const nextHouseholds = mergeHouseholdNicknameRead(mergeHouseholdNameRead(authoritativeHouseholds ?? cache.households.map(row => ({ ...row, nicknameReady: false, nicknameError: null })), cache.userId, 0, householdNameIntentsRef.current), cache.userId, -1, householdNicknameIntentsRef.current, nicknameKnown, true);
    planCacheHydrationWriteSkipRef.current = {
      scopeKey: `${cache.userId}:${nextHousehold.householdId}`,
      dataUpdatedAt: cache.dataUpdatedAt,
      // Compare against what is actually durable, not an authoritative
      // membership supplied beside hydration. A changed role/name/list must
      // rewrite the record even when financial freshness is unchanged.
      activeHousehold: cache.household,
      households: cache.households,
      categories: cachedCategories,
      dailyCheckingCloses: cachedCloses,
    };
    householdsRef.current = nextHouseholds;
    setHouseholds(current => reuseStructurallyEqualFinancialValue(current, nextHouseholds));
    replaceActiveHouseholdScope(nextHousehold);
    setBills(reorderDebtPriorities(cache.data.bills.map(normalizeBillRow)));
    const cachedOverrides = cache.data.overrides.map(normalizeMonthlyOverrideRow);
    setOverrides(cachedOverrides);
    overridesRef.current = cachedOverrides;
    const cachedMoves = cache.data.billDateMoves.map(normalizeBillDateMoveRow);
    setBillDateMoves(cachedMoves);
    billDateMovesRef.current = cachedMoves;
    setTransactions(transactionCollections.active);
    setDeletedTransactions(transactionCollections.deleted);
    setPendingBankTransactions(pendingPlaidActivityWithBalanceHolds(
      normalizePendingBankRows(cache.data.pendingBankTransactions),
      cachedBankAccounts,
      cachedBalanceDate,
    ));
    setPendingPlanMatches(cache.data.pendingPlanMatches.map(normalizePendingPlanMatchRow));
    setIncomes(cache.data.incomes.map((income: any) => ({
      ...income,
      amount: Number(income.amount),
      amount_history: Array.isArray(income.amount_history) ? income.amount_history : [],
    })));
    setGoals(cache.data.goals.map(normalizeGoalRow));
    setExtraPayments(cache.data.extraPayments.map(normalizeExtraPaymentRow).filter(isValidExtraPaymentPlan));
    setCategories(cachedCategories);
    setCategoriesReadyScopeKey(`${cache.userId}:${nextHousehold.householdId}`);
    setAccounts(cachedAccounts);
    accountsRef.current = cachedAccounts;
    authoritativeAccountsByIdRef.current = new Map(
      cachedAccounts.map(account => [account.id, account]),
    );
    const canonicalBankAccounts = canonicalConnectedAccounts(cachedBankAccounts);
    setConnectedBankAccounts(canonicalBankAccounts);
    connectedBankAccountsRef.current = canonicalBankAccounts;
    setTransactionAccountIdentities(cachedIdentities);
    transactionAccountIdentitiesRef.current = cachedIdentities;
    setDailyCheckingCloses(cachedCloses);
    setDailyCheckingCloseLoad({
      scopeKey: `${cache.userId}:${nextHousehold.householdId}`,
      status: "ready",
    });
    setHouseholdTimeZone(cachedTimeZone);
    setDecisions(cache.data.decisions.map((decision: any) => ({
      ...decision,
      calendar_date: decision.calendar_date ?? undefined,
      applied_change: decision.applied_change ?? undefined,
    })));
    publishPlannedTransferData(cachedTransfers, nameScope);
    setSettings(cachedSettings);
    settingsRef.current = cachedSettings;
    authoritativeSettingsByScopeRef.current.set(
      `${cache.userId}:${nextHousehold.householdId}`,
      cachedSettings,
    );
    // Exact-scope cache hydration is the fast/offline startup contract. The
    // authoritative discovery guard prevents this same scope from being
    // falsely cleared while its background refresh is still in flight.
    updateStartupCoreReadyScopeKey(`${cache.userId}:${nextHousehold.householdId}`);
    setDataUpdatedAt(cache.dataUpdatedAt);
    lastPlanRefreshAtRef.current = Date.parse(cache.dataUpdatedAt) || 0;
    loaded.current = true;
    setLoadError(null);
    setLoading(false);
    return true;
  }, [replaceActiveHouseholdScope, updateStartupCoreReadyScopeKey, publishPlannedTransferData]);

  useEffect(() => {
    if (householdScopeRef.current?.householdId === activeHousehold?.householdId) {
      if (householdScopeRef.current?.budgetId !== activeHousehold?.budgetId) financialScopeGenerationRef.current += 1;
      householdScopeRef.current = activeHousehold;
    }
  }, [activeHousehold]);

  useEffect(() => {
    if (
      demoMode
      || !userId
      || !activeHousehold
      || !dataUpdatedAt
      || !loaded.current
      || !categoriesReady
      || !plannedTransfersReady
      || plannedTransfersError
    ) return;
    planCacheWriteCancelRef.current?.();
    planCacheWriteCancelRef.current = null;
    const scopeKey = `${userId}:${activeHousehold.householdId}`;
    const hydratedWrite = planCacheHydrationWriteSkipRef.current;
    const hydratedContentUnchanged = Boolean(
      hydratedWrite
      && reuseStructurallyEqualFinancialValue(
        hydratedWrite.activeHousehold,
        activeHousehold,
      ) === hydratedWrite.activeHousehold
      && reuseStructurallyEqualFinancialValue(
        hydratedWrite.households,
        households,
      ) === hydratedWrite.households
      && reuseStructurallyEqualFinancialValue(
        hydratedWrite.categories,
        categories,
      ) === hydratedWrite.categories
      && reuseDailyCheckingCloseSnapshots(
        hydratedWrite.dailyCheckingCloses,
        dailyCheckingCloses,
      ) === hydratedWrite.dailyCheckingCloses
    );
    if (budgetPlanCacheWriteMatchesHydratedRecord(
      hydratedWrite,
      { scopeKey, dataUpdatedAt },
      hydratedContentUnchanged,
    )) {
      // The exact saved record is already durable. Do not stringify and write
      // the same multi-megabyte graph merely because it was just hydrated.
      planCacheHydrationWriteSkipRef.current = null;
      return;
    }
    if (hydratedWrite) planCacheHydrationWriteSkipRef.current = null;
    const cache: BudgetPlanCacheRecord = {
      version: 1,
      userId,
      household: activeHousehold,
      households,
      savedAt: new Date().toISOString(),
      dataUpdatedAt,
      data: {
        bills,
        overrides,
        billDateMoves,
        transactions,
        deletedTransactions,
        pendingBankTransactions,
        pendingPlanMatches,
        incomes,
        goals,
        extraPayments,
        categories,
        accounts,
        connectedBankAccounts,
        dailyCheckingCloses,
        householdTimeZone,
        transactionAccountIdentities,
        decisions,
        plannedAccountTransfers, plannedTransferOccurrences,
        settings: settings as unknown as Record<string, unknown>,
      },
    };
    planCacheWriteCancelRef.current = scheduleBudgetBackgroundWork(() => {
      planCacheWriteCancelRef.current = null;
      void writeBudgetPlanCache(cache).then(written => {
        if (!written) console.warn("Verified plan cache could not be updated.");
      });
    }, 250);
    return () => {
      planCacheWriteCancelRef.current?.();
      planCacheWriteCancelRef.current = null;
    };
  }, [
    accounts,
    activeHousehold,
    billDateMoves,
    bills,
    categories,
    categoriesReady,
    connectedBankAccounts,
    dailyCheckingCloses,
    dataUpdatedAt,
    decisions,
    plannedAccountTransfers, plannedTransferOccurrences, plannedTransfersReady, plannedTransfersError,
    deletedTransactions,
    demoMode,
    extraPayments,
    goals,
    householdTimeZone,
    households,
    incomes,
    overrides,
    pendingBankTransactions,
    pendingPlanMatches,
    settings,
    transactionAccountIdentities,
    transactions,
    userId,
  ]);

  const assertCanEditHousehold = useCallback((action = "change this household plan") => {
    if (!canEditHouseholdPlan(householdScopeRef.current?.role)) {
      throw new Error(`View-only household access cannot ${action}.`);
    }
    if (!demoMode) assertFinancialMutationOnline();
  }, [demoMode]);

  const scopedPayload = useCallback(<T extends Record<string, unknown>>(payload: T): T & { household_id?: string; budget_id?: string | null } => {
    const scope = householdScopeRef.current;
    if (!scope) return payload;
    return {
      ...payload,
      household_id: scope.householdId,
      budget_id: scope.budgetId,
    };
  }, []);

  const applyHouseholdSelect = useCallback((query: any, uid: string, scope = householdScopeRef.current) => {
    if (!scope) return query.eq("user_id", uid);
    if (ownsLegacyPersonalRows(scope)) {
      return query.or(`household_id.eq.${scope.householdId},and(household_id.is.null,user_id.eq.${uid})`);
    }
    return query.eq("household_id", scope.householdId);
  }, []);

  const loadAllTransactions = useCallback((uid: string, scope = householdScopeRef.current) => loadAllDateIdKeysetRows<any>((cursor, pageSize) => {
    let query = applyHouseholdSelect(
      supabase.from("transactions")
        .select("*")
        .order("date", { ascending: false })
        .order("id", { ascending: false })
        .limit(pageSize),
      uid, scope,
    );
    if (cursor) query = query.or(dateIdKeysetFilter(cursor));
    return query;
  }, 1_000), [applyHouseholdSelect]);

  const loadDailyCheckingCloses = useCallback((scope?: HouseholdMembership | null) => {
    if (!scope?.householdId) return Promise.resolve({ data: [], error: null });
    return loadAllDailyCheckingCloses(async (from, to) => {
      const result = await supabase
        .from("household_daily_checking_closes")
        .select("balance_date,checking_balance,observed_at,account_count,source")
        .eq("household_id", scope.householdId)
        .order("balance_date", { ascending: false })
        .range(from, to);
      return result as any;
    });
  }, []);

  const refreshDailyCheckingCloses = useCallback((
    scope: HouseholdMembership | null | undefined,
    isCurrent: () => boolean,
  ) => {
    const requestGeneration = ++dailyCheckingCloseRequestRef.current;
    const scopeKey = scope?.householdId
      ? `${financialDataUserIdRef.current ?? "signed-out"}:${scope.householdId}`
      : null;
    const publish = (commit: () => void) => {
      if (Platform.OS !== "web") {
        commit();
        return;
      }
      dailyCheckingClosePublishCancelRef.current?.();
      dailyCheckingClosePublishCancelRef.current = scheduleBudgetBackgroundWork(() => {
        dailyCheckingClosePublishCancelRef.current = null;
        if (!shouldApplyDailyCheckingCloseLoad(
          requestGeneration,
          dailyCheckingCloseRequestRef.current,
          isCurrent(),
        )) return;
        React.startTransition(commit);
      }, 0);
    };
    publish(() => {
      setDailyCheckingCloseLoad(current => (
        current.scopeKey === scopeKey && current.status === "ready"
          ? current
          : reuseDailyCheckingCloseLoadState(current, { scopeKey, status: "loading" })
      ));
    });
    // Recorded closes are display-only. Start them beside the financial load,
    // but never make startup/resume or data freshness wait for paged history.
    void loadDailyCheckingCloses(scope).then(result => {
      if (result.error) {
        console.warn("Daily checking history deferred", result.error.message);
        if (shouldApplyDailyCheckingCloseLoad(
          requestGeneration,
          dailyCheckingCloseRequestRef.current,
          isCurrent(),
        )) {
          publish(() => {
            setDailyCheckingCloseLoad(current => (
              current.scopeKey === scopeKey && current.status === "ready"
                ? current
                : reuseDailyCheckingCloseLoadState(current, { scopeKey, status: "error" })
            ));
          });
        }
        return;
      }
      if (!shouldApplyDailyCheckingCloseLoad(
        requestGeneration,
        dailyCheckingCloseRequestRef.current,
        isCurrent(),
      )) return;
      publish(() => {
        const nextRows = normalizeDailyCheckingCloseRows(result.data ?? []);
        setDailyCheckingCloses(current => reuseDailyCheckingCloseSnapshots(current, nextRows));
        setDailyCheckingCloseLoad(current => reuseDailyCheckingCloseLoadState(
          current,
          { scopeKey, status: "ready" },
        ));
      });
    }).catch(error => {
      // Retain the last successful same-scope history. After a scope clear,
      // past balances stay unavailable until a guarded history load succeeds.
      console.warn("Daily checking history deferred", error);
      if (shouldApplyDailyCheckingCloseLoad(
        requestGeneration,
        dailyCheckingCloseRequestRef.current,
        isCurrent(),
      )) {
        publish(() => {
          setDailyCheckingCloseLoad(current => (
            current.scopeKey === scopeKey && current.status === "ready"
              ? current
              : reuseDailyCheckingCloseLoadState(current, { scopeKey, status: "error" })
          ));
        });
      }
    });
  }, [loadDailyCheckingCloses]);

  const deleteRowIdempotently = useCallback(async (
    table: "bills" | "extra_payments" | "incomes" | "goals" | "decisions",
    id: string,
    action: string,
  ) => {
    if (!user) throw new Error(`Sign in to ${action.toLowerCase()}.`);
    const scope = householdScopeRef.current;
    const deleted = await supabase.from(table).delete().eq("id", id).select("id").maybeSingle();
    if (deleted.error) throw new Error(`${action}: ${deleted.error.message}`);
    if (deleted.data) return;

    // A zero-row DELETE is valid after a committed response was lost, but it
    // can also mean RLS rejected a stale editor role. Verify live membership
    // and authoritative absence before showing the retry as saved.
    if (scope && !ownsLegacyPersonalRows(scope)) {
      const memberships = await loadHouseholdMemberships(user.id);
      const current = memberships.find(membership => membership.householdId === scope.householdId);
      if (!canEditHouseholdPlan(current?.role)) {
        throw new Error(`${action}: your access to this household changed. Refresh before trying again.`);
      }
    }
    const remaining = await applyHouseholdSelect(supabase.from(table).select("id"), user.id)
      .eq("id", id)
      .maybeSingle();
    if (remaining.error) throw new Error(`Verify ${action.toLowerCase()}: ${remaining.error.message}`);
    if (remaining.data) throw new Error(`${action}: the item still exists. Refresh and try again.`);
  }, [applyHouseholdSelect, user]);

  const recalculateAndRefreshDebtMinimums = useCallback(async () => {
    if (!user) return;
    const rollover = await supabase.rpc("recalculate_debt_minimum_boosts", {
      p_household_id: householdScopeRef.current?.householdId ?? null,
    });
    if (rollover.error) throw new Error(`Recalculate debt minimum: ${rollover.error.message}`);

    const refreshed = await applyHouseholdSelect(supabase.from("bills").select("*"), user.id);
    if (refreshed.error) throw new Error(`Refresh debts: ${refreshed.error.message}`);
    setBills(reorderDebtPriorities((refreshed.data ?? []).map(normalizeBillRow)));
  }, [user, applyHouseholdSelect]);

  const loadScopedSettings = useCallback(async (uid: string, scope?: HouseholdMembership | null) => {
    if (scope) {
      const householdResult = await supabase
        .from("household_settings")
        .select("*")
        .eq("household_id", scope.householdId)
        .maybeSingle();
      if (!householdResult.error) return householdResult;
      const message = householdResult.error.message.toLowerCase();
      if (!message.includes("household_settings") && !message.includes("schema cache")) {
        return householdResult;
      }
    }
    return supabase.from("settings").select("*").eq("user_id", uid).maybeSingle();
  }, []);

  const waitForScopeCoreLoad = useCallback((householdId: string) => {
    if (
      loaded.current
      && scopeTransitionPendingRef.current !== householdId
      && householdScopeRef.current?.householdId === householdId
    ) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const waiters = scopeCoreLoadWaitersRef.current.get(householdId) ?? new Set();
      waiters.add({ resolve, reject });
      scopeCoreLoadWaitersRef.current.set(householdId, waiters);
    });
  }, []);

  const settleScopeCoreLoad = useCallback((householdId: string, error?: Error) => {
    const waiters = scopeCoreLoadWaitersRef.current.get(householdId);
    if (!waiters) return;
    scopeCoreLoadWaitersRef.current.delete(householdId);
    waiters.forEach(waiter => {
      if (error) waiter.reject(error);
      else waiter.resolve();
    });
  }, []);

  const refreshHouseholdDetails = useCallback(async (scope?: HouseholdMembership | null) => {
    const requestId = ++householdDetailsRequestRef.current;
    const requestUserId = financialDataUserIdRef.current;
    const readyScopeKey = requestUserId && scope?.householdId
      ? `${requestUserId}:${scope.householdId}`
      : null;
    if (!scope) {
      setHouseholdMembers([]);
      setHouseholdActivity([]);
      setHouseholdDetailsReadyScopeKey(null);
      return;
    }
    const [members, activity] = await Promise.all([
      loadHouseholdMembers(scope.householdId),
      loadHouseholdActivity(scope.householdId, 12),
    ]);
    if (!scopedRequestIsCurrent({
      requestId,
      currentRequestId: householdDetailsRequestRef.current,
      householdId: scope.householdId,
      currentHouseholdId: householdScopeRef.current?.householdId,
    }) || requestUserId !== financialDataUserIdRef.current) return;
    setHouseholdMembers(members);
    setHouseholdActivity(activity);
    setHouseholdDetailsReadyScopeKey(readyScopeKey);
  }, []);

  const resolveHouseholds = useCallback(async (uid: string, loadDetails = true) => {
    const resolutionRequestId = ++householdResolutionRequestRef.current;
    const nameReadVersion = householdNameVersionRef.current;
    const nicknameReadVersion = ++householdNicknameVersionRef.current;
    const resolution = await loadResolvedHouseholdSelection({
      loadHouseholds: () => loadHouseholdMemberships(uid),
      readStoredHouseholdId: () => readStoredActiveHouseholdId(uid),
      readRemoteHouseholdId: () => loadRemoteActiveHouseholdId(uid),
    });
    if (
      !householdResolutionIsCurrent({
        requestId: resolutionRequestId,
        currentRequestId: householdResolutionRequestRef.current,
        requestUserId: uid,
        currentUserId: financialDataUserIdRef.current,
      })
      || uid !== userScopeIdRef.current
    ) {
      throw new Error("Household resolution was superseded by a newer session or request");
    }
    const memberships = mergeHouseholdNicknameRead(mergeHouseholdNameRead(resolution.households, uid, nameReadVersion, householdNameIntentsRef.current), uid, nicknameReadVersion, householdNicknameIntentsRef.current, householdsRef.current);
    householdNicknameIntentsRef.current = acknowledgeHouseholdNicknameRead(memberships, uid, nicknameReadVersion, householdNicknameIntentsRef.current);
    householdNameIntentsRef.current = acknowledgeHouseholdNameRead(memberships, uid, nameReadVersion, householdNameIntentsRef.current);
    const next = memberships.find(row => row.householdId === resolution.activeHousehold?.householdId) ?? null;
    const nextHouseholdId = next?.householdId ?? null;
    // Compare at commit time. The exact cached scope may have hydrated while
    // household discovery was in flight; treating the pre-request null as the
    // current scope clears readiness and creates a page -> loader flash.
    const committedHouseholdId = householdScopeRef.current?.householdId ?? null;
    const scopeChanged = householdResolutionChangesCommittedScope(
      committedHouseholdId,
      nextHouseholdId,
    );
    if (scopeChanged) {
      bankRefreshRequestRef.current += 1;
      clearScopedFinancialData();
      setHouseholdMembers([]);
      setHouseholdActivity([]);
      loaded.current = false;
      scopeTransitionPendingRef.current = committedHouseholdId && nextHouseholdId
        ? nextHouseholdId
        : null;
      setLoading(nextHouseholdId !== null);
    }
    // Commit only after membership, household, budget, and selection reads all
    // completed successfully. When the authoritative selection changes, old
    // financial arrays are cleared in the same render before the new label can
    // be exposed; the new scope stays loading until its core query commits.
    householdsRef.current = memberships;
    setHouseholds(current => reuseStructurallyEqualFinancialValue(current, memberships));
    if (!next) {
      replaceActiveHouseholdScope(null);
      setHouseholdMembers([]);
      setHouseholdActivity([]);
      return null;
    }
    const remoteActive = resolution.remoteHouseholdId;
    replaceActiveHouseholdScope(next);
    if (remoteActive !== next.householdId) {
      // Local selection is authoritative on this device. Syncing that preference
      // to another device is useful, but it is not part of loading financial data.
      void saveActiveHouseholdId(uid, next.householdId).catch(error => {
        console.warn("Active household preference sync deferred", error);
      });
    } else {
      void writeStoredActiveHouseholdId(uid, next.householdId);
    }
    if (loadDetails) {
      void refreshHouseholdDetails(next).catch(error => {
        console.warn("Household details refresh skipped", error);
      });
    }
    return next;
  }, [clearScopedFinancialData, refreshHouseholdDetails, replaceActiveHouseholdScope]);

  const markSaveStarted = useCallback((intent?: CategorySaveIntent, dialog = false) => {
    const operationId = ++saveOperationSequenceRef.current;
    activeSaveOperationsRef.current.add(operationId);
    saveGenerationByOperationRef.current.set(operationId, saveLifecycleGenerationRef.current);
    if (intent) saveIntentByOperationRef.current.set(operationId, intent);
    const matchingFailure = intent ? [...failedSaveOperationsRef.current.entries()].find(([, failure]) => failure.intent?.key === intent.key)?.[0] : undefined;
    const retryParent = dialog ? null : intent ? matchingFailure ?? null : retryingSaveFailureRef.current;
    if (retryParent !== null) {
      retryParentByOperationRef.current.set(operationId, retryParent);
      if (retryingSaveFailureRef.current === retryParent) retryingSaveFailureRef.current = null;
    }
    if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
    if (failedSaveOperationRef.current === null) {
      setSaveError(null);
      setSaveStatus("saving");
    }
    return operationId;
  }, []);

  const markSaveCompleted = useCallback((operationId?: number, failedInDialog = false) => {
    const intent = operationId === undefined ? undefined : saveIntentByOperationRef.current.get(operationId);
    const staleIntent = !!intent && saveIntentTokensRef.current.get(intent.key) !== intent;
    const operationGeneration = operationId === undefined
      ? saveLifecycleGenerationRef.current
      : saveGenerationByOperationRef.current.get(operationId);
    if (operationId !== undefined) {
      saveGenerationByOperationRef.current.delete(operationId);
      saveIntentByOperationRef.current.delete(operationId);
    }
    if (operationGeneration !== saveLifecycleGenerationRef.current) {
      clearScopedFinancialData();
      return;
    }
    if (operationId !== undefined) activeSaveOperationsRef.current.delete(operationId);
    const retryParent = operationId === undefined
      ? undefined
      : retryParentByOperationRef.current.get(operationId);
    if (operationId !== undefined) retryParentByOperationRef.current.delete(operationId);
    if (intent && !staleIntent) saveIntentTokensRef.current.delete(intent.key);
    if (!staleIntent && retryParent !== undefined) failedSaveOperationsRef.current.delete(retryParent);
    if (!staleIntent && retryParent !== undefined && failedSaveOperationRef.current === retryParent) {
      const nextFailure = failedSaveOperationsRef.current.entries().next().value as
        | [number, { message: string; retry: () => Promise<void> }]
        | undefined;
      if (nextFailure) {
        failedSaveOperationRef.current = nextFailure[0];
        retrySaveRef.current = nextFailure[1].retry;
        setSaveError(nextFailure[1].message);
        setSaveStatus("failed");
        return;
      }
      failedSaveOperationRef.current = null;
      retrySaveRef.current = null;
      setSaveError(null);
    }
    // An unrelated completion must never hide a still-actionable failure.
    if (failedSaveOperationRef.current !== null) {
      setSaveStatus("failed");
      return;
    }
    if (activeSaveOperationsRef.current.size > 0) {
      setSaveStatus("saving");
      return;
    }
    if (failedInDialog) {
      setSaveStatus("idle");
      return;
    }
    retrySaveRef.current = null;
    setSaveError(null);
    setSaveStatus("saved");
    setDataUpdatedAt(new Date().toISOString());
    if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
    saveStatusTimerRef.current = setTimeout(() => setSaveStatus("idle"), 1400);
  }, [clearScopedFinancialData]);

  const markSaveFailed = useCallback((error: unknown, retry: () => Promise<void>, operationId?: number) => {
    const intent = operationId === undefined ? undefined : saveIntentByOperationRef.current.get(operationId);
    if (intent && saveIntentTokensRef.current.get(intent.key) !== intent) {
      markSaveCompleted(operationId);
      return;
    }
    if (operationId !== undefined) saveIntentByOperationRef.current.delete(operationId);
    const operationGeneration = operationId === undefined
      ? saveLifecycleGenerationRef.current
      : saveGenerationByOperationRef.current.get(operationId);
    if (operationId !== undefined) saveGenerationByOperationRef.current.delete(operationId);
    if (operationGeneration !== saveLifecycleGenerationRef.current) {
      clearScopedFinancialData();
      return;
    }
    if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
    if (operationId !== undefined) activeSaveOperationsRef.current.delete(operationId);
    const retryParent = operationId === undefined
      ? undefined
      : retryParentByOperationRef.current.get(operationId);
    if (operationId !== undefined) retryParentByOperationRef.current.delete(operationId);
    const failureId = retryParent ?? operationId ?? ++saveOperationSequenceRef.current;
    const message = error instanceof Error ? error.message : "Your change could not be saved.";
    failedSaveOperationsRef.current.set(failureId, { message, retry, ...(intent ? { intent } : {}) });
    if (failedSaveOperationRef.current === null || failedSaveOperationRef.current === failureId) {
      failedSaveOperationRef.current = failureId;
      retrySaveRef.current = retry;
      setSaveError(message);
    }
    setSaveStatus("failed");
    void recordDiagnostic(user?.id, {
      eventType: "save_failure", operation: "amount_save", platform: diagnosticPlatform(),
      errorCode: diagnosticErrorCode(error),
    }).catch(() => undefined);
  }, [clearScopedFinancialData, markSaveCompleted, user]);

  const reconcileCategorySaveFailures = useCallback((completed: CategorySaveIntent, savedCategories: readonly string[]) => {
    let removed = false;
    for (const [failureId, failure] of failedSaveOperationsRef.current) {
      if (!failure.intent || !categoryFailureIsResolved(failure.intent, completed, savedCategories)) continue;
      failedSaveOperationsRef.current.delete(failureId);
      if (failure.intent.key !== completed.key && saveIntentTokensRef.current.get(failure.intent.key) === failure.intent) saveIntentTokensRef.current.delete(failure.intent.key);
      removed = true;
    }
    if (!removed) return;
    const next = failedSaveOperationsRef.current.entries().next().value;
    failedSaveOperationRef.current = next?.[0] ?? null;
    retrySaveRef.current = next?.[1].retry ?? null;
    setSaveError(next?.[1].message ?? null);
    if (next) setSaveStatus("failed");
  }, []);

  const runTrackedFinancialMutation = useCallback(<T,>(
    operation: () => Promise<T>,
    retry: (() => Promise<unknown>) | "dialog",
    intent?: CategorySaveIntent,
  ) => {
    if (intent) saveIntentTokensRef.current.set(intent.key, intent);
    let operationId: number | undefined;
    const operationScope: FinancialMutationScope = {
      userId: userScopeIdRef.current,
      householdId: householdScopeRef.current?.householdId ?? null,
      generation: saveLifecycleGenerationRef.current,
    };
    const currentScope = (): FinancialMutationScope => ({
      userId: userScopeIdRef.current,
      householdId: householdScopeRef.current?.householdId ?? null,
      generation: saveLifecycleGenerationRef.current,
    });
    const guardedOperation = async () => {
      assertFinancialMutationScope(operationScope, currentScope());
      try {
        return await operation();
      } finally {
        try {
          assertFinancialMutationScope(operationScope, currentScope());
        } catch {
          // A sign-out invalidates in-flight writes. Some operations optimistically
          // update state after the network response, so clear any stale household
          // values that could otherwise land after the auth scope was removed.
          clearScopedFinancialData();
        }
      }
    };
    const guardedRetry = async () => {
      assertFinancialMutationScope(operationScope, currentScope());
      if (intent && saveIntentTokensRef.current.get(intent.key) !== intent) return;
      if (retry !== "dialog") await retry();
    };
    // Payment dialogs own their retry. Keeping a second Retry action after
    // "Keep partial" could close the payment without asking again.
    return runRecoverableFinancialMutation(guardedOperation, guardedRetry, {
      onStarted: () => { operationId = markSaveStarted(intent, retry === "dialog"); },
      onCompleted: () => markSaveCompleted(operationId),
      onFailed: (error, nextRetry) => retry === "dialog"
        ? markSaveCompleted(operationId, true)
        : markSaveFailed(error, nextRetry, operationId),
    });
  }, [clearScopedFinancialData, markSaveCompleted, markSaveFailed, markSaveStarted]);

  const retryLastSave = useCallback(async () => {
    await runSingleFlight(retrySavePromiseRef, async () => {
      const retry = retrySaveRef.current;
      const failureId = failedSaveOperationRef.current;
      if (!retry || failureId === null) return;
      retryingSaveFailureRef.current = failureId;
      try {
        await retry();
      } catch {
        // The retried mutation refreshes the failure banner and keeps the latest retry callback.
      } finally {
        if (retryingSaveFailureRef.current === failureId) retryingSaveFailureRef.current = null;
      }
    });
  }, []);

  const clearSaveError = useCallback(() => {
    failedSaveOperationRef.current = null;
    failedSaveOperationsRef.current.clear();
    retryingSaveFailureRef.current = null;
    retrySaveRef.current = null;
    setSaveError(null);
    setSaveStatus(activeSaveOperationsRef.current.size > 0 ? "saving" : "idle");
  }, []);

  useLayoutEffect(() => {
    if (financialDataUserIdRef.current === userId) return;
    const priorUserId = financialDataUserIdRef.current;
    if (priorUserId) void clearBudgetPlanCachesForUser(priorUserId);
    financialDataUserIdRef.current = userId;
    householdNicknameVersionRef.current += 1;
    householdNicknameIntentsRef.current = [];
    householdResolutionRequestRef.current += 1;
    loadRequestRef.current += 1;
    bankRefreshRequestRef.current += 1;
    backgroundRefreshPendingRef.current = false;
    approvalReloadAfter.current = null;
    scopeTransitionPendingRef.current = null;
    userTransitionPendingRef.current = Boolean(priorUserId && userId);
    resetSaveLifecycle();
    clearScopedFinancialData();
    setHouseholds([]);
    setHouseholdMembers([]);
    setHouseholdActivity([]);
    replaceActiveHouseholdScope(null);
    queryClient.removeQueries({ queryKey: ["budget-core"] });
    loaded.current = false;
    setLoadError(null);
    setLoading(Boolean(userId));
  }, [clearScopedFinancialData, queryClient, replaceActiveHouseholdScope, resetSaveLifecycle, userId]);

  const retryBudgetLoad = useCallback(() => {
    setLoadError(null);
    void queryClient.invalidateQueries({ queryKey: ["budget-core"] });
    setLoadRetryNonce(value => value + 1);
  }, [queryClient]);

  const refreshPlanInBackground = useCallback(() => {
    if (!userId || demoMode || loadError || !loaded.current || backgroundRefreshPendingRef.current) return;
    const online = knownNetworkStatus() === true;
    if (!shouldRefreshPlanOnResume({
      lastRefreshAt: lastPlanRefreshAtRef.current,
      online,
      staleAfterMs: Platform.OS === "web" ? PWA_RESUME_STALE_MS : undefined,
    })) return;
    backgroundRefreshPendingRef.current = true;
    void queryClient.invalidateQueries({ queryKey: ["budget-core", userId] });
    setLoadRetryNonce(value => value + 1);
  }, [demoMode, loadError, queryClient, userId]);

  const refreshHouseholds = useCallback(async () => {
    if (!userId || demoMode) return;
    const priorHouseholdId = householdScopeRef.current?.householdId ?? null;
    const requestId = ++loadRequestRef.current;
    bankRefreshRequestRef.current += 1;
    const next = await resolveHouseholds(userId).finally(() => {
      // A list-only refresh can supersede the approval read without switching plans.
      if ((approvalReloadAfter.current !== null || backgroundRefreshPendingRef.current) && requestId === loadRequestRef.current
        && priorHouseholdId === householdScopeRef.current?.householdId && userId === userScopeIdRef.current) {
        backgroundRefreshPendingRef.current = loaded.current;
        setLoadRetryNonce(value => value + 1);
      }
    });
    if (priorHouseholdId === (next?.householdId ?? null) || !next) return;
    await queryClient.cancelQueries({ queryKey: ["budget-core", userId] });
    queryClient.removeQueries({ queryKey: ["budget-core", userId] });
    const coreReady = waitForScopeCoreLoad(next.householdId);
    setLoadRetryNonce(value => value + 1);
    await coreReady;
  }, [userId, demoMode, queryClient, resolveHouseholds, waitForScopeCoreLoad]);

  const refreshHouseholdNicknames = useCallback(async () => {
    const uid = user?.id, generation = financialScopeGenerationRef.current;
    if (!uid || demoMode) return;
    const readVersion = ++householdNicknameVersionRef.current;
    const ids = householdsRef.current.map(row => row.householdId);
    const isCurrent = () => userScopeIdRef.current === uid && financialDataUserIdRef.current === uid && financialScopeGenerationRef.current === generation;
    let nicknames: Map<string, string>, failure: string | null = null;
    try { nicknames = await loadHouseholdNicknames(uid, ids); }
    catch { nicknames = new Map(); failure = "Your household nicknames could not be loaded. Try again."; }
    if (!isCurrent()) throw new Error("The household changed. Reopen the nickname editor.");
    const rows = householdsRef.current.map(row => ({ ...row,
      nickname: failure ? undefined : nicknames.get(row.householdId) ?? null,
      nicknameReady: !failure, nicknameError: failure,
    }));
    const next = mergeHouseholdNicknameRead(rows, uid, readVersion, householdNicknameIntentsRef.current, householdsRef.current);
    householdNicknameIntentsRef.current = acknowledgeHouseholdNicknameRead(next, uid, readVersion, householdNicknameIntentsRef.current);
    householdsRef.current = next;
    const selected = next.find(row => row.householdId === householdScopeRef.current?.householdId);
    if (selected) householdScopeRef.current = selected;
    setHouseholds(current => isCurrent() ? next : current);
    if (failure && next.some(row => !row.nicknameReady)) throw new Error(failure);
  }, [demoMode, user]);

  const saveActiveHouseholdNickname = useCallback(async (nickname: string | null, expectedNickname: string | null) => {
    const uid = user?.id, scope = householdScopeRef.current, generation = financialScopeGenerationRef.current;
    if (!uid || demoMode || !scope || activeHousehold?.householdId !== scope.householdId
      || userScopeIdRef.current !== uid || financialDataUserIdRef.current !== uid
      || !["owner", "manager", "editor", "viewer"].includes(scope.role)) {
      throw new Error("Choose your current household to save a nickname.");
    }
    if (startupCoreReadyScopeKeyRef.current !== `${uid}:${scope.householdId}` || !scope.nicknameReady) {
      throw new Error("Reload your household nicknames before making changes.");
    }
    const canonical = nickname === null ? null : normalizeHouseholdName(nickname);
    if (canonical === expectedNickname) return;
    const key = `${uid}:${scope.householdId}`;
    if (householdNicknameInFlightRef.current.has(key)) throw new Error("Your nickname is already saving.");
    householdNicknameInFlightRef.current.add(key);
    try {
      const saved = await saveHouseholdNicknameRecord(uid, scope.householdId, canonical, expectedNickname);
      if (financialScopeGenerationRef.current !== generation || userScopeIdRef.current !== uid
        || financialDataUserIdRef.current !== uid || householdScopeRef.current?.householdId !== scope.householdId
        || !householdsRef.current.some(row => row.householdId === scope.householdId)) {
        throw new Error("The household changed. Reload nicknames to see your saved name.");
      }
      const version = ++householdNicknameVersionRef.current;
      householdNicknameIntentsRef.current = householdNicknameIntentsRef.current
        .filter(row => row.userId !== uid || row.householdId !== scope.householdId)
        .concat({ userId: uid, householdId: scope.householdId, nickname: saved.nickname, version });
      const apply = (rows: HouseholdMembership[]) => rows.map(row => row.householdId === scope.householdId
        ? { ...row, nickname: saved.nickname, nicknameReady: true, nicknameError: null } : row);
      householdsRef.current = apply(householdsRef.current);
      householdScopeRef.current = { ...householdScopeRef.current, nickname: saved.nickname, nicknameReady: true, nicknameError: null };
      setHouseholds(current => userScopeIdRef.current === uid ? apply(current) : current);
    } finally { householdNicknameInFlightRef.current.delete(key); }
  }, [activeHousehold?.householdId, demoMode, user]);

  const renameActiveHousehold = useCallback(async (name: string, expectedName: string) => {
    const uid = user?.id;
    const scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current;
    if (!uid || demoMode) throw new Error("Sign in to rename a household.");
    if (!scope || activeHousehold?.householdId !== scope.householdId
      || userScopeIdRef.current !== uid || financialDataUserIdRef.current !== uid) {
      throw new Error("The household changed. Reopen the name editor.");
    }
    if (!canManageHouseholdMembers(scope.role)) throw new Error("Only household owners or managers can rename this household.");
    if (startupCoreReadyScopeKeyRef.current !== `${uid}:${scope.householdId}`) {
      throw new Error("Wait for your household to finish loading.");
    }
    const normalized = normalizeHouseholdName(name);
    if (normalized === expectedName) return;
    const key = `${uid}:${scope.householdId}`;
    if (householdRenameInFlightRef.current.has(key)) throw new Error("This household name is already saving.");
    householdRenameInFlightRef.current.add(key);
    try {
      const saved = await renameHouseholdRecord(scope.householdId, normalized, expectedName);
      if (generation !== financialScopeGenerationRef.current || userScopeIdRef.current !== uid
        || financialDataUserIdRef.current !== uid || householdScopeRef.current?.householdId !== scope.householdId
        || !canManageHouseholdMembers(householdScopeRef.current?.role)) {
        throw new Error("The household or your access changed. Refresh households to see its current name.");
      }
      const version = ++householdNameVersionRef.current;
      householdNameIntentsRef.current = householdNameIntentsRef.current
        .filter(row => row.userId !== uid || row.householdId !== scope.householdId)
        .concat({ userId: uid, householdId: saved.householdId, name: saved.name, version });
      const applyName = (rows: HouseholdMembership[]) => rows.map(row => row.householdId === saved.householdId
        ? { ...row, name: saved.name } : row);
      householdsRef.current = applyName(householdsRef.current);
      householdScopeRef.current = { ...householdScopeRef.current, name: saved.name };
      setHouseholds(current => userScopeIdRef.current === uid ? applyName(current) : current);
    } finally {
      householdRenameInFlightRef.current.delete(key);
    }
  }, [activeHousehold?.householdId, demoMode, user]);

  const refreshHouseholdsForPrivacy = useCallback(async () => {
    if (!userId || demoMode) return;
    const priorScope = householdScopeRef.current;
    if (!priorScope) {
      clearScopedFinancialData();
      queryClient.removeQueries({ queryKey: ["budget-core", userId] });
      const next = await withLoadTimeout(resolveHouseholds(userId), 8000, "Restore household access");
      if (next) {
        const coreReady = waitForScopeCoreLoad(next.householdId);
        setLoadRetryNonce(value => value + 1);
        await coreReady;
      }
      return;
    }
    // A personal household cannot revoke its sole owner's membership. Avoid a
    // redundant foreground network round trip so returning to the app is
    // immediate; the normal background plan refresh still checks live data.
    if (ownsLegacyPersonalRows(priorScope)) return;
    const stillAuthorized = await withLoadTimeout(
      verifyCurrentHouseholdMembership(userId, priorScope.householdId),
      8000,
      "Verify household access",
    );
    if (!stillAuthorized) {
      loadRequestRef.current += 1;
      bankRefreshRequestRef.current += 1;
      resetSaveLifecycle();
      clearScopedFinancialData();
      queryClient.removeQueries({ queryKey: ["budget-core", userId] });
      const next = await withLoadTimeout(resolveHouseholds(userId), 8000, "Restore household access");
      if (next) {
        const coreReady = waitForScopeCoreLoad(next.householdId);
        setLoadRetryNonce(value => value + 1);
        await coreReady;
      } else {
        loaded.current = false;
        setLoading(false);
      }
      return;
    }
    // The membership row is the only security decision needed on a quick
    // resume. The ordinary stale-plan refresh updates household metadata and
    // financial data without blocking the already-rendered screen.
  }, [clearScopedFinancialData, demoMode, queryClient, resetSaveLifecycle, resolveHouseholds, userId, waitForScopeCoreLoad]);

  const refreshHouseholdActivity = useCallback(async () => {
    const requestId = ++householdActivityRequestRef.current;
    if (!activeHousehold) {
      setHouseholdActivity([]);
      return;
    }
    const activity = await loadHouseholdActivity(activeHousehold.householdId, 12);
    if (!scopedRequestIsCurrent({
      requestId,
      currentRequestId: householdActivityRequestRef.current,
      householdId: activeHousehold.householdId,
      currentHouseholdId: householdScopeRef.current?.householdId,
    })) return;
    setHouseholdActivity(activity);
  }, [activeHousehold]);

  useEffect(() => {
    if (loading || !user || demoMode || !activeHousehold || activeHousehold.role === "viewer") return;
    const detectedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    if (detectedTimeZone === "UTC") return;
    void (async () => {
      const { data } = await supabase
        .from("household_settings")
        .select("time_zone")
        .eq("household_id", activeHousehold.householdId)
        .maybeSingle();
      if (data?.time_zone !== "UTC") return;
      const update = await supabase
        .from("household_settings")
        .update({ time_zone: detectedTimeZone, updated_at: new Date().toISOString() })
        .eq("household_id", activeHousehold.householdId);
      if (!update.error && householdScopeRef.current?.householdId === activeHousehold.householdId) {
        setHouseholdTimeZone(detectedTimeZone);
      }
    })();
  }, [loading, user, demoMode, activeHousehold?.householdId, activeHousehold?.role]);

  const switchHousehold = useCallback(async (householdId: string) => {
    if (!user || demoMode) return;
    if (activeSaveOperationsRef.current.size > 0) {
      throw new Error("Wait for your current change to finish saving before switching households.");
    }
    const next = households.find(household => household.householdId === householdId);
    if (!next) return;
    // Invalidate both load channels before clearing or awaiting cancellation so
    // an old household response cannot repopulate state during the switch.
    householdResolutionRequestRef.current += 1;
    loadRequestRef.current += 1;
    bankRefreshRequestRef.current += 1;
    setLoading(true);
    setLoadError(null);
    clearScopedFinancialData();
    await queryClient.cancelQueries({ queryKey: ["budget-core", user.id] });
    queryClient.removeQueries({ queryKey: ["budget-core", user.id] });
    replaceActiveHouseholdScope(next);
    await saveActiveHouseholdId(user.id, next.householdId);
    await refreshHouseholdDetails(next);
    setLoadRetryNonce(value => value + 1);
  }, [user, demoMode, households, clearScopedFinancialData, queryClient, refreshHouseholdDetails, replaceActiveHouseholdScope]);

  const createHouseholdInvite = useCallback(async (role: HouseholdInviteRole = "editor") => {
    if (!activeHousehold) throw new Error("Choose a household first.");
    if (!canManageHouseholdMembers(activeHousehold.role)) throw new Error("Only household owners or managers can invite people.");
    return createHouseholdInviteCode(activeHousehold.householdId, role);
  }, [activeHousehold]);

  const acceptHouseholdInvite = useCallback(async (code: string) => {
    if (!user) throw new Error("Sign in before joining a household.");
    if (activeSaveOperationsRef.current.size > 0) {
      throw new Error("Wait for your current change to finish saving before joining another household.");
    }
    const householdId = await acceptHouseholdInviteCode(code);
    resetSaveLifecycle();
    clearScopedFinancialData();
    replaceActiveHouseholdScope(null);
    await queryClient.cancelQueries({ queryKey: ["budget-core", user.id] });
    queryClient.removeQueries({ queryKey: ["budget-core", user.id] });
    await saveActiveHouseholdId(user.id, householdId);
    await resolveHouseholds(user.id);
    setLoadRetryNonce(value => value + 1);
  }, [user, clearScopedFinancialData, queryClient, replaceActiveHouseholdScope, resetSaveLifecycle, resolveHouseholds]);

  const updateHouseholdMemberRole = useCallback(async (memberUserId: string, role: HouseholdInviteRole) => {
    if (!activeHousehold) throw new Error("Choose a household first.");
    if (!canManageHouseholdMembers(activeHousehold.role)) throw new Error("Only household owners or managers can update member access.");
    await updateHouseholdMemberRoleRecord(activeHousehold.householdId, memberUserId, role);
    await refreshHouseholdDetails(activeHousehold);
  }, [activeHousehold, refreshHouseholdDetails]);

  const removeHouseholdMember = useCallback(async (memberUserId: string) => {
    if (!activeHousehold) throw new Error("Choose a household first.");
    if (!canManageHouseholdMembers(activeHousehold.role)) throw new Error("Only household owners or managers can remove members.");
    await removeHouseholdMemberRecord(activeHousehold.householdId, memberUserId);
    await refreshHouseholdDetails(activeHousehold);
  }, [activeHousehold, refreshHouseholdDetails]);

  const leaveActiveHousehold = useCallback(async () => {
    if (!user || !activeHousehold) throw new Error("Choose a household first.");
    if (activeHousehold.role === "owner") throw new Error("Transfer household ownership before leaving.");
    if (activeSaveOperationsRef.current.size > 0) {
      throw new Error("Wait for your current change to finish saving before leaving this household.");
    }
    const householdId = activeHousehold.householdId;
    resetSaveLifecycle();
    await leaveHouseholdRecord(householdId);
    clearScopedFinancialData();
    replaceActiveHouseholdScope(null);
    await queryClient.cancelQueries({ queryKey: ["budget-core", user.id] });
    queryClient.removeQueries({ queryKey: ["budget-core", user.id] });
    const next = await resolveHouseholds(user.id);
    if (next) await saveActiveHouseholdId(user.id, next.householdId);
    setLoadRetryNonce(value => value + 1);
  }, [user, activeHousehold, clearScopedFinancialData, queryClient, replaceActiveHouseholdScope, resetSaveLifecycle, resolveHouseholds]);

  // ── Load from Supabase when user changes ────────────────────────────────────
  useEffect(() => {
    const requestId = ++loadRequestRef.current;
    bankRefreshRequestRef.current += 1;
    if (demoMode) {
      setLoadError(null);
      const demo = createDemoBudgetData();
      const demoHousehold: HouseholdMembership = {
        householdId: "local",
        budgetId: "local",
        name: "Harbor Household",
        isPersonal: true,
        role: "owner",
      };
      setHouseholds([demoHousehold]);
      replaceActiveHouseholdScope(demoHousehold);
      setBills(demo.bills);
      setOverrides(demo.overrides);
      overridesRef.current = demo.overrides;
      setBillDateMoves(demo.billDateMoves);
      billDateMovesRef.current = demo.billDateMoves;
      setTransactions(demo.transactions);
      setDeletedTransactions([]);
      setPendingBankTransactions([]);
      setIncomes(demo.incomes);
      setGoals(demo.goals);
      setExtraPayments(demo.extraPayments.filter(isValidExtraPaymentPlan));
      setCategories(demo.categories);
      setAccounts(demo.accounts);
      setConnectedBankAccounts([]);
      setDailyCheckingCloses([]);
      setHouseholdTimeZone("UTC");
      setTransactionAccountIdentities([]);
      transactionAccountIdentitiesRef.current = [];
      setDecisions(demo.decisions);
      setPlannedAccountTransfers([]); setPlannedTransferOccurrences([]);
      setSettings({
        ...demo.settings,
        paymentMethod: canonicalDebtPaymentMethod(demo.settings.paymentMethod),
      });
      setDataUpdatedAt(new Date().toISOString());
      loaded.current = true;
      setLoading(false);
      return;
    }
    if (!userId) {
      setLoadError(null);
      setBills([]); setOverrides([]); setBillDateMoves([]); setTransactions([]); setDeletedTransactions([]); setPendingBankTransactions([]); setIncomes([]);
      setGoals([]); setExtraPayments([]); setCategories(DEFAULT_CATEGORIES); setAccounts([]); setConnectedBankAccounts([]); setDailyCheckingCloses([]); setHouseholdTimeZone("UTC"); setTransactionAccountIdentities([]); setDecisions([]); setPlannedAccountTransfers([]); setPlannedTransferOccurrences([]); setPlannedTransfersReadyScope(null); plannedDataScopeRef.current = null; setSettings(DEFAULT_SETTINGS);
      setDailyCheckingCloseLoad({ scopeKey: null, status: "loading" });
      setHouseholdDetailsReadyScopeKey(null);
      setCategoriesReadyScopeKey(null);
      updateStartupCoreReadyScopeKey(null);
      transactionAccountIdentitiesRef.current = [];
      setHouseholds([]); setHouseholdMembers([]); setHouseholdActivity([]); replaceActiveHouseholdScope(null);
      billDateMovesRef.current = [];
      setDataUpdatedAt(null);
      loaded.current = false;
      setLoading(false);
      return;
    }
    let backgroundRefresh = backgroundRefreshPendingRef.current && loaded.current;
    if (!backgroundRefresh) {
      backgroundRefreshPendingRef.current = false;
      loaded.current = false;
      setLoading(true);
    }
    setLoadError(null);
    (async () => {
      const loadStarted = Date.now();
      let loadSucceeded = false;
      let resolvedScopeId: string | null = null;
      let blockingScopeTransition = false;
      const blockingUserTransition = userTransitionPendingRef.current;
      try {
        const uid = userId;
        const cachedPlanRequest = readStoredActiveHouseholdId(uid).then(storedHouseholdId => (
          storedHouseholdId
            ? readBudgetPlanCache(uid, storedHouseholdId)
            : null
        ));
        const scopeRequest = withLoadTimeout(
          resolveHouseholds(uid, false),
          8000,
          "Load households",
        ).then(
          value => ({ ok: true as const, value }),
          error => ({ ok: false as const, error }),
        );
        const cachedPlan = await cachedPlanRequest;
        let cacheHydrated = false;
        if (
          requestId === loadRequestRef.current
          && cachedPlan
          && budgetPlanCacheCanHydrateBeforeMembership(cachedPlan)
        ) {
          cacheHydrated = hydrateBudgetPlanCache(cachedPlan);
          if (cacheHydrated) backgroundRefresh = true;
        }
        const resolvedScope = await scopeRequest;
        if (!resolvedScope.ok) throw resolvedScope.error;
        const scope = resolvedScope.value;
        if (requestId !== loadRequestRef.current) return;
        if (
          !cacheHydrated
          && cachedPlan
          && scope
          && cachedPlan.household.householdId === scope.householdId
        ) {
          cacheHydrated = hydrateBudgetPlanCache(
            cachedPlan,
            scope,
            householdsRef.current,
          );
          if (cacheHydrated) backgroundRefresh = true;
        }
        resolvedScopeId = scope?.householdId ?? null;
        blockingScopeTransition = Boolean(
          resolvedScopeId
          && scopeTransitionPendingRef.current === resolvedScopeId,
        );
        refreshDailyCheckingCloses(scope, () => (
          requestId === loadRequestRef.current
          && scope?.householdId === householdScopeRef.current?.householdId
        ));
        // Version the positional result cache when its shape changes. This
        // prevents an in-memory pre-update array from shifting Decisions into
        // the removed daily-close slot during a web hot reload.
        const accountNameReadVersion = ++accountNameVersionRef.current;
        const coreQueryKey = ["budget-core", uid, scope?.householdId ?? "personal", scope?.budgetId ?? "default", "core-v6-planned-account-transfers"] as const;
        if (autoApprovalInFlight.current.has(financialScopeGenerationRef.current)) return;
        const afterApproval = approvalReloadAfter.current !== null;
        if (afterApproval) {
          // Invalidating alone can join an older fetch which began before the write.
          await queryClient.cancelQueries({ queryKey: coreQueryKey });
          if (requestId !== loadRequestRef.current) return;
        }
        let fetchedLivePlan = false;
        const coreLoad = await withLoadTimeout(
          queryClient.fetchQuery({
            queryKey: coreQueryKey,
            staleTime: afterApproval ? 0 : 15_000,
            gcTime: 5 * 60_000,
            queryFn: async () => {
              const [results, storedBillDateMoves, billSavings] = await Promise.all([
                Promise.all([
                  applyHouseholdSelect(supabase.from("bills").select("*"), uid),
                  applyHouseholdSelect(supabase.from("monthly_overrides").select("*"), uid),
                  loadAllTransactions(uid),
                  applyHouseholdSelect(
                    supabase.from("plaid_transactions")
                      .select("plaid_transaction_id,transaction_date,amount,name,merchant_name,category,plaid_account_id")
                      .eq("pending", true)
                      .is("removed_at", null)
                      .order("transaction_date", { ascending: false })
                      .limit(100),
                    uid,
                  ),
                  applyHouseholdSelect(
                    supabase.from("pending_plan_matches")
                      .select("*")
                      .in("status", ["active", "ready_review"]),
                    uid,
                  ),
                  applyHouseholdSelect(supabase.from("incomes").select("*"), uid),
                  applyHouseholdSelect(supabase.from("goals").select("*"), uid),
                  applyHouseholdSelect(supabase.from("extra_payments").select("*"), uid),
                  loadScopedSettings(uid, scope),
                  applyHouseholdSelect(supabase.from("accounts").select("*"), uid).order("created_at"),
                  supabase.rpc("get_household_forecast_accounts", { p_household_id: scope?.householdId }),
                  applyHouseholdSelect(supabase.from("decisions").select("*"), uid).order("created_at", { ascending: false }),
                  supabase.rpc("get_planned_account_transfer_data", { p_household_id: scope?.householdId, p_budget_id: scope?.budgetId }),
                ]),
                loadBillDateMoves(uid, scope),
                // Savings notices are optional. A failed read cannot authorize a
                // rollover and must not prevent the rest of the plan loading.
                scope?.householdId && scope.budgetId
                  ? withLoadTimeout(supabase.rpc("get_auto_bill_savings", {
                      p_household_id: scope.householdId, p_budget_id: scope.budgetId,
                    }), 5000, "Load bill savings").then(result =>
                      !result.error && Array.isArray(result.data) ? result.data as AutoBillSaving[] : null,
                      () => null)
                  : null,
              ]);
              fetchedLivePlan = true;
              return { results, storedBillDateMoves, billSavings };
            },
          }),
          12000,
          "Load budget data",
        );
        if (autoApprovalInFlight.current.has(financialScopeGenerationRef.current)) return;
        const { results, storedBillDateMoves } = coreLoad;
        if (requestId !== loadRequestRef.current || uid !== userScopeIdRef.current || scope?.householdId !== householdScopeRef.current?.householdId || scope?.budgetId !== householdScopeRef.current?.budgetId) return;
        if (results[12]?.error) setPlannedTransfersError(`Load planned transfers: ${results[12].error.message}`);
        const failed = results.find(result => result.error);
        if (failed?.error) throw new Error(`Load budget data: ${failed.error.message}`);
        const [
          { data: bData },
          { data: oData },
          { data: tData },
          { data: pendingData },
          { data: pendingPlanData },
          { data: iData },
          { data: gData },
          { data: epData },
          { data: sData },
          { data: aData },
          { data: connectedAccountData },
          { data: dData },
          { data: plannedTransferData },
        ] = results;

        if (requestId !== loadRequestRef.current) return;
        let verifiedPlannedTransfers: ReturnType<typeof normalizePlannedTransferData>;
        try { verifiedPlannedTransfers = normalizePlannedTransferData(plannedTransferData, scope!.householdId, scope!.budgetId!); }
        catch (error) { setPlannedTransfersError(error instanceof Error ? error.message : "Planned transfers could not be loaded."); throw error; }
        publishPlannedTransferData(verifiedPlannedTransfers, `${uid}:${scope!.householdId}:${scope!.budgetId}`);

        const queryUpdatedAt = queryClient.getQueryState(coreQueryKey)?.dataUpdatedAt;
        const freshnessAttempt = {
          beforeRevision: dashboardDataRevisionRef.current,
          requestId,
          updatedAt: new Date(queryUpdatedAt || Date.now()).toISOString(),
        };
        pendingAuthoritativeFreshnessRef.current = freshnessAttempt;
        if (authoritativeFreshnessTimerRef.current) {
          clearTimeout(authoritativeFreshnessTimerRef.current);
        }
        authoritativeFreshnessTimerRef.current = setTimeout(() => {
          if (pendingAuthoritativeFreshnessRef.current === freshnessAttempt) {
            // Identical cache -> live content keeps the cached freshness stamp
            // and causes no post-cover provider render.
            pendingAuthoritativeFreshnessRef.current = null;
          }
          authoritativeFreshnessTimerRef.current = null;
        }, 250);

        setBills(reorderDebtPriorities((bData ?? []).map(normalizeBillRow)));
        setOverrides((oData ?? []).map(normalizeMonthlyOverrideRow));
        setBillDateMoves(storedBillDateMoves);
        billDateMovesRef.current = storedBillDateMoves;
        const loadedTimeZone = String(sData?.time_zone || "UTC");
        const rawConnectedAccounts = mergeAccountNameRead(normalizeConnectedBankRows(connectedAccountData ?? []),"bank",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
        accountNameIntentsRef.current = acknowledgeAccountNameRead(normalizeConnectedBankRows(connectedAccountData ?? []),"bank",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
        const transactionCollections = accountAwareTransactionCollections(tData ?? [], rawConnectedAccounts);
        setTransactions(transactionCollections.active);
        setDeletedTransactions(transactionCollections.deleted);
        // Even a lost RPC response can be a committed match. Publish only
        // confirmed, scoped rows from the next authoritative plan read.
        if (fetchedLivePlan && awaitingApprovalRead.current.size && scope?.householdId && scope.budgetId) {
          const confirmed = confirmedApprovalIds(awaitingApprovalRead.current, transactionCollections.active,
            { userId: uid, householdId: scope.householdId, budgetId: scope.budgetId });
          awaitingApprovalRead.current.clear();
          if (confirmed.length) setNewAutoApprovalIds(previous => [...new Set([...previous, ...confirmed])]);
        }
        setTransactionAccountIdentities(rawConnectedAccounts);
        transactionAccountIdentitiesRef.current = rawConnectedAccounts;
        const canonicalBankAccounts = canonicalConnectedAccounts(rawConnectedAccounts);
        setConnectedBankAccounts(canonicalBankAccounts);
        const pendingRows = depositoryPendingBankRows(normalizePendingBankRows(pendingData ?? []), rawConnectedAccounts);
        setPendingBankTransactions(pendingPlaidActivityWithBalanceHolds(
          pendingRows.included,
          rawConnectedAccounts,
          localDateInTimeZone(new Date(), loadedTimeZone),
        ));
        if (transactionCollections.unknownPlaid.length > 0 || pendingRows.unknownCount > 0) {
          void recordDiagnostic(userId, {
            eventType: "unhandled_error", operation: "app_error", platform: diagnosticPlatform(),
            errorCode: "unknown_plaid_account",
          }).catch(() => undefined);
        }
        if (scope?.householdId && scope.budgetId && coreLoad.billSavings) {
          setSavingsRead({
            scope: `${uid}:${scope.householdId}:${scope.budgetId}`,
            request: fetchedLivePlan ? requestId : -1,
            rows: coreLoad.billSavings.filter(row => row.household_id === scope.householdId
              && row.budget_id === scope.budgetId && row.amount > 0 && Number.isFinite(row.amount)),
          });
        }
        setPendingPlanMatches(fetchedLivePlan
          ? livePendingMatches(pendingPlanData ?? [], uid, scope, attemptedAutoMatches.current)
          : (pendingPlanData ?? []).map(normalizePendingPlanMatchRow));
        setIncomes((iData ?? []).map((i: any) => ({
          ...i,
          amount:         Number(i.amount),
          amount_history: i.amount_history ?? [],
        })));
        setGoals((gData ?? []).map((g: any) => ({
          ...g,
          target_amount:  Number(g.target_amount),
          current_amount: Number(g.current_amount),
          goal_type: g.goal_type ?? (Number(g.current_amount) < 0 ? "planned_expense" : "savings"),
        })));
        setExtraPayments((epData ?? []).map((ep: any) => ({
          ...ep,
          amount:      Number(ep.amount),
          allocations: ep.allocations ?? [],
          payment_date: ep.payment_date ?? undefined,
          sources: ep.sources ?? [{ type: "manual", amount: Number(ep.amount) }],
        })).filter(isValidExtraPaymentPlan));
        const loadedAccounts = (aData ?? []).filter((a: any) => a.account_type !== "credit_card").map((a: any) => ({
          ...a,
          current_balance: Number(a.current_balance),
          last_reconciled_at: a.last_reconciled_at ?? undefined,
          is_active: a.is_active !== false,
        }));
        const namedLoadedAccounts = mergeAccountNameRead<Account>(loadedAccounts,"manual",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
        accountNameIntentsRef.current = acknowledgeAccountNameRead(loadedAccounts,"manual",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
        accountsRef.current = namedLoadedAccounts;
        authoritativeAccountsByIdRef.current = new Map(
          namedLoadedAccounts.map((account: Account) => [account.id, account]),
        );
        setAccounts(namedLoadedAccounts);
        setDecisions((dData ?? []).map((d: any) => ({ ...d, calendar_date: d.calendar_date ?? undefined, applied_change: d.applied_change ?? undefined })));
        if (sData) {
          setHouseholdTimeZone(loadedTimeZone);
          const nextStartingBalance = Number(sData.starting_balance);
          const nextStartingBalanceDate = sData.starting_balance_date ?? undefined;
          const nextSettings: Settings = {
            ...normalizePlanningTools(sData),
            paymentMethod:        canonicalDebtPaymentMethod(sData.payment_method),
            starting_balance:     nextStartingBalance,
            starting_balance_date: nextStartingBalanceDate,
            calendar_start_date: sData.calendar_start_date ?? (nextStartingBalanceDate ? `${nextStartingBalanceDate.slice(0, 7)}-01` : undefined),
            safety_floor:         Number(sData.safety_floor ?? 200),
            forecast_horizon_months: Math.min(24, Math.max(1, Number(sData.forecast_horizon_months ?? 6))),
            onboarding_completed: Boolean(sData.onboarding_completed),
          };
          settingsRef.current = nextSettings;
          if (scope?.householdId) {
            authoritativeSettingsByScopeRef.current.set(`${uid}:${scope.householdId}`, nextSettings);
          }
          setSettings(nextSettings);
        }
        updateStartupCoreReadyScopeKey(
          scope?.householdId ? `${uid}:${scope.householdId}` : null,
        );
        setLoadError(null);
        loadSucceeded = true;
        if (blockingUserTransition) userTransitionPendingRef.current = false;
        if (resolvedScopeId) {
          if (scopeTransitionPendingRef.current === resolvedScopeId) {
            scopeTransitionPendingRef.current = null;
          }
          settleScopeCoreLoad(resolvedScopeId);
        }

        // Household members/activity and custom category labels do not affect
        // the financial core. Start them after the loading barrier can release
        // so their requests and JSON work cannot delay the first real screen.
        postCoreSecondaryCancelRef.current?.();
        postCoreSecondaryCancelRef.current = scheduleBudgetBackgroundWork(() => {
          postCoreSecondaryCancelRef.current = null;
          if (
            requestId !== loadRequestRef.current
            || scope?.householdId !== householdScopeRef.current?.householdId
          ) return;
          void refreshHouseholdDetails(scope).catch(error => {
            console.warn("Household details refresh skipped", error);
          });
          void Promise.resolve(
            applyHouseholdSelect(supabase.from("categories").select("name"), uid),
          ).then(categoryResult => {
            if (
              requestId !== loadRequestRef.current
              || scope?.householdId !== householdScopeRef.current?.householdId
            ) return;
            if (categoryResult.error) {
              console.warn("Custom categories skipped", categoryResult.error.message);
              return;
            }
            const cats = (categoryResult.data ?? []).map((category: any) => category.name as string);
            const commitCategories = () => {
              setCategories(fallbackCategoryList(cats));
              setCategoriesReadyScopeKey(scope?.householdId ? `${uid}:${scope.householdId}` : null);
            };
            if (Platform.OS === "web") React.startTransition(commitCategories);
            else commitCategories();
          }).catch(error => {
            if (
              requestId === loadRequestRef.current
              && scope?.householdId === householdScopeRef.current?.householdId
            ) console.warn("Custom categories skipped", error);
          });
        }, 300);

        // Scheduled debt maintenance is important but is not required to render
        // the saved plan. Give the first screen time to paint, then refetch the
        // large ledger only when the RPC reports a real persisted change.
        if (scope?.role !== "viewer") {
          postCoreDebtCancelRef.current?.();
          postCoreDebtCancelRef.current = scheduleBudgetBackgroundWork(() => {
            postCoreDebtCancelRef.current = null;
            if (
              requestId !== loadRequestRef.current
              || scope?.householdId !== householdScopeRef.current?.householdId
            ) return;
            void (async () => {
              const synced = await supabase.rpc("sync_due_debt_transactions", {
                p_as_of_date: localDateInTimeZone(new Date(), loadedTimeZone),
                p_household_id: scope?.householdId ?? null,
              });
              const requestIsCurrent = () => (
                requestId === loadRequestRef.current
                && scope?.householdId === householdScopeRef.current?.householdId
              );
              if (!requestIsCurrent()) return;

              const refreshPlan = debtSyncRefreshPlan(synced.error ? undefined : synced.data);
              const refreshAllDebtRows = async () => {
                const [billRows, transactionRows] = await Promise.all([
                  applyHouseholdSelect(supabase.from("bills").select("*"), uid),
                  loadAllTransactions(uid),
                ]);
                if (billRows.error || transactionRows.error || !requestIsCurrent()) {
                  if (billRows.error || transactionRows.error) {
                    console.warn(
                      "Scheduled debt full refresh skipped",
                      billRows.error?.message ?? transactionRows.error?.message,
                    );
                  }
                  return;
                }
                const refreshedCollections = accountAwareTransactionCollections(
                  transactionRows.data ?? [],
                  transactionAccountIdentitiesRef.current,
                );
                const commitDebtRows = () => {
                  setBills(reorderDebtPriorities((billRows.data ?? []).map(normalizeBillRow)));
                  setTransactions(refreshedCollections.active);
                  setDeletedTransactions(refreshedCollections.deleted);
                };
                if (Platform.OS === "web") React.startTransition(commitDebtRows);
                else commitDebtRows();
              };

              if (synced.error) {
                console.warn("Scheduled debt sync result unavailable", synced.error.message);
                await refreshAllDebtRows();
                return;
              }
              if (refreshPlan.mode === "none") return;
              if (refreshPlan.mode === "full") {
                await refreshAllDebtRows();
                return;
              }

              const emptyRows = Promise.resolve({ data: [] as any[], error: null });
              const [billRows, transactionRows] = await Promise.all([
                refreshPlan.billIds.length > 0
                  ? applyHouseholdSelect(supabase.from("bills").select("*"), uid)
                    .in("id", refreshPlan.billIds)
                  : emptyRows,
                refreshPlan.transactionIds.length > 0
                  ? applyHouseholdSelect(supabase.from("transactions").select("*"), uid)
                    .in("id", refreshPlan.transactionIds)
                  : emptyRows,
              ]);
              const exactRowsLoaded = (
                !billRows.error
                && !transactionRows.error
                && rowsExactlyMatchRequestedIds(billRows.data ?? [], refreshPlan.billIds)
                && rowsExactlyMatchRequestedIds(transactionRows.data ?? [], refreshPlan.transactionIds)
              );
              if (!requestIsCurrent()) return;
              if (!exactRowsLoaded) {
                await refreshAllDebtRows();
                return;
              }

              const refreshedBills = (billRows.data ?? []).map(normalizeBillRow);
              const refreshedCollections = accountAwareTransactionCollections(
                transactionRows.data ?? [],
                transactionAccountIdentitiesRef.current,
              );
              const commitDebtRows = () => {
                setBills(current => reorderDebtPriorities(
                  replaceRowsById(current, refreshPlan.billIds, refreshedBills),
                ));
                setTransactions(current => replaceRowsById(
                  current,
                  refreshPlan.transactionIds,
                  refreshedCollections.active,
                ).sort((left, right) => right.date.localeCompare(left.date)));
                setDeletedTransactions(current => replaceRowsById(
                  current,
                  refreshPlan.transactionIds,
                  refreshedCollections.deleted,
                ).sort((left, right) => String(right.deleted_at ?? "").localeCompare(String(left.deleted_at ?? ""))));
              };
              if (Platform.OS === "web") React.startTransition(commitDebtRows);
              else commitDebtRows();
            })().catch(error => console.warn("Scheduled debt sync skipped", error));
          }, 900);
        }
      } catch (error) {
        console.warn("Budget load failed or timed out", error);
        const loadFailure = error instanceof Error
          ? error
          : new Error("FlowLedger could not load your plan.");
        if (requestId === loadRequestRef.current) {
          if (resolvedScopeId) settleScopeCoreLoad(resolvedScopeId, loadFailure);
          if (shouldShowBudgetLoadError({
            backgroundRefresh,
            blockingScopeTransition,
            blockingUserTransition,
            usableCoreReady: Boolean(
              userId
              && householdScopeRef.current?.householdId
              && startupCoreReadyScopeKeyRef.current
                === `${userId}:${householdScopeRef.current.householdId}`
            ),
          })) {
            setLoadError(loadFailure.message);
          }
        }
      } finally {
        if (requestId === loadRequestRef.current) {
          if (backgroundRefresh) backgroundRefreshPendingRef.current = false;
          if (approvalReloadAfter.current !== null && requestId > approvalReloadAfter.current) {
            approvalReloadAfter.current = null;
            // A failed read cannot establish what the server applied. Leave
            // the last known rows reviewable, without another automatic write.
            if (!loadSucceeded) {
              setPendingPlanMatches(rows => rows.map(normalizePendingPlanMatchRow));
            }
          }
          if (loadSucceeded) {
            loaded.current = true;
            lastPlanRefreshAtRef.current = Date.now();
          }
          if (shouldReleaseBudgetLoading({
            backgroundRefresh,
            blockingScopeTransition,
            blockingUserTransition,
            loadSucceeded,
          })) {
            // A changed household cannot reveal its label over the previous
            // plan. Keep the loading/privacy barrier on a failed transition;
            // retryBudgetLoad will settle it only after the new core commits.
            setLoading(false);
          }
        }
        void recordDiagnostic(userId, {
          eventType: "performance", operation: "data_load", platform: diagnosticPlatform(),
          durationMs: Date.now() - loadStarted,
        }).catch(() => undefined);
      }
    })();
  }, [userId, demoMode, loadRetryNonce, resolveHouseholds, hydrateBudgetPlanCache, publishPlannedTransferData, applyHouseholdSelect, loadAllTransactions, refreshDailyCheckingCloses, refreshHouseholdDetails, loadScopedSettings, queryClient, replaceActiveHouseholdScope, settleScopeCoreLoad, updateStartupCoreReadyScopeKey]);

  const refreshPlanAfterReconnect = useCallback(() => {
    if (!userId || demoMode || loadError || !loaded.current || backgroundRefreshPendingRef.current) return;
    backgroundRefreshPendingRef.current = true;
    void queryClient.invalidateQueries({ queryKey: ["budget-core", userId] });
    setLoadRetryNonce(value => value + 1);
  }, [demoMode, loadError, queryClient, userId]);

  const loadBankData = useCallback(async () => {
    if (!user || demoMode) return;
    const requestId = ++bankRefreshRequestRef.current;
    const requestGeneration = financialScopeGenerationRef.current;
    const accountNameReadVersion = ++accountNameVersionRef.current;
    const uid = user.id;
    if (uid !== userScopeIdRef.current) return;
    const scope = householdScopeRef.current;
    refreshDailyCheckingCloses(scope, () => (
      requestId === bankRefreshRequestRef.current
      && scope?.householdId === householdScopeRef.current?.householdId
    ));
    const [billResult, transactionResult, pendingResult, pendingPlanResult, accountResult, connectedAccountResult, settingsResult, forecastPreferencesResult, plannedTransferResult] = await Promise.all([
      applyHouseholdSelect(supabase.from("bills").select("*"), uid),
      loadAllTransactions(uid),
      applyHouseholdSelect(
        supabase.from("plaid_transactions")
          .select("plaid_transaction_id,transaction_date,amount,name,merchant_name,category,plaid_account_id")
          .eq("pending", true)
          .is("removed_at", null)
          .order("transaction_date", { ascending: false })
          .limit(100),
        uid,
      ),
      applyHouseholdSelect(
        supabase.from("pending_plan_matches")
          .select("*")
          .in("status", ["active", "ready_review"]),
        uid,
      ),
      applyHouseholdSelect(supabase.from("accounts").select("*"), uid).order("created_at"),
      supabase.rpc("get_household_forecast_accounts", { p_household_id: scope?.householdId }),
      loadScopedSettings(uid, scope),
      supabase.from("account_forecast_preferences").select("household_id,account_ref,savings_apy,safety_floor,updated_at").eq("household_id", scope?.householdId),
      supabase.rpc("get_planned_account_transfer_data", { p_household_id: scope?.householdId, p_budget_id: scope?.budgetId }),
    ]);
    if (
      requestId !== bankRefreshRequestRef.current
      || requestGeneration !== financialScopeGenerationRef.current
      || uid !== userScopeIdRef.current
      || scope?.householdId !== householdScopeRef.current?.householdId
      || scope?.budgetId !== householdScopeRef.current?.budgetId
    ) return;
    // A bank-only read lacks overrides, moved dates and bucket balances.
    // Don't publish a transient approval card or replace a full plan in flight.
    if (autoApprovalInFlight.current.has(requestGeneration) || approvalReloadAfter.current !== null) return;
    if (!pendingPlanResult.error && canEditHouseholdPlan(scope?.role)
      && livePendingMatches(pendingPlanResult.data ?? [], uid, scope, attemptedAutoMatches.current)
        .some(link => link.auto_approval_ready)) {
      refreshPlanAfterReconnect();
      return;
    }
    if (plannedTransferResult.error) setPlannedTransfersError(`Load planned transfers: ${plannedTransferResult.error.message}`);
    else if (scope?.householdId && scope.budgetId) {
      try { publishPlannedTransferData(normalizePlannedTransferData(plannedTransferResult.data,scope.householdId,scope.budgetId),`${uid}:${scope.householdId}:${scope.budgetId}`); }
      catch (error) { setPlannedTransfersError(error instanceof Error ? error.message : "Planned transfers could not be loaded."); }
    }
    if (forecastPreferencesResult.error) setAccountForecastError(`Load account forecast settings: ${forecastPreferencesResult.error.message}`);
    else if (scope?.householdId && scope.budgetId) {
      const next = (forecastPreferencesResult.data ?? []).map(normalizeAccountForecastPreference).filter((row): row is AccountForecastPreference => row !== null && row.household_id === scope.householdId);
      setAccountForecastPreferences(previous => next.map(row => {
        const existing = previous.find(item => item.account_ref === row.account_ref);
        return existing && existing.updated_at > row.updated_at ? existing : row;
      }));
      setAccountForecastPreferenceScope(`${uid}:${scope.householdId}:${scope.budgetId}`);
      setAccountForecastError(null);
    }
    if (!billResult.error) {
      setBills(reorderDebtPriorities((billResult.data ?? []).map(normalizeBillRow)));
    }
    if (!pendingPlanResult.error) {
      setPendingPlanMatches((pendingPlanResult.data ?? []).map(normalizePendingPlanMatchRow));
    }
    if (!accountResult.error) {
      const nextAccounts = (accountResult.data ?? []).filter((a: any) => a.account_type !== "credit_card").map((a: any) => ({
        ...a,
        current_balance: Number(a.current_balance),
        last_reconciled_at: a.last_reconciled_at ?? undefined,
        is_active: a.is_active !== false,
      }));
      const namedAccounts = mergeAccountNameRead<Account>(nextAccounts,"manual",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
      accountNameIntentsRef.current = acknowledgeAccountNameRead(nextAccounts,"manual",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
      accountsRef.current = namedAccounts;
      authoritativeAccountsByIdRef.current = new Map(
        namedAccounts.map((account: Account) => [account.id, account]),
      );
      setAccounts(namedAccounts);
    }
    const rawConnectedAccounts = !connectedAccountResult.error
      ? mergeAccountNameRead(normalizeConnectedBankRows(connectedAccountResult.data ?? []),"bank",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current)
      : transactionAccountIdentitiesRef.current;
    if (!transactionResult.error) {
      const transactionCollections = accountAwareTransactionCollections(transactionResult.data ?? [], rawConnectedAccounts);
      setTransactions(transactionCollections.active);
      setDeletedTransactions(transactionCollections.deleted);
      if (transactionCollections.unknownPlaid.length > 0) {
        void recordDiagnostic(user.id, {
          eventType: "unhandled_error", operation: "app_error", platform: diagnosticPlatform(),
          errorCode: "unknown_plaid_account",
        }).catch(() => undefined);
      }
    }
    if (!connectedAccountResult.error) {
      accountNameIntentsRef.current = acknowledgeAccountNameRead(normalizeConnectedBankRows(connectedAccountResult.data ?? []),"bank",`${uid}:${scope?.householdId}:${scope?.budgetId}`,accountNameReadVersion,accountNameIntentsRef.current);
      setTransactionAccountIdentities(rawConnectedAccounts);
      transactionAccountIdentitiesRef.current = rawConnectedAccounts;
      const canonicalBankAccounts = canonicalConnectedAccounts(rawConnectedAccounts);
      setConnectedBankAccounts(canonicalBankAccounts);
      if (!pendingResult.error) {
        const pendingRows = depositoryPendingBankRows(normalizePendingBankRows(pendingResult.data ?? []), rawConnectedAccounts);
        const refreshTimeZone = !settingsResult.error && settingsResult.data
          ? String(settingsResult.data.time_zone || "UTC")
          : householdTimeZone;
        setPendingBankTransactions(pendingPlaidActivityWithBalanceHolds(
          pendingRows.included,
          rawConnectedAccounts,
          localDateInTimeZone(new Date(), refreshTimeZone),
        ));
        if (pendingRows.unknownCount > 0) {
          void recordDiagnostic(user.id, {
            eventType: "unhandled_error", operation: "app_error", platform: diagnosticPlatform(),
            errorCode: "unknown_plaid_account",
          }).catch(() => undefined);
        }
      }
    }
    if (!settingsResult.error && settingsResult.data) {
      const sData = settingsResult.data;
      setHouseholdTimeZone(String(sData.time_zone || "UTC"));
      const nextStartingBalance = Number(sData.starting_balance);
      const nextStartingBalanceDate = sData.starting_balance_date ?? undefined;
      const serverSettings: Settings = {
        ...normalizePlanningTools(sData),
        paymentMethod:        canonicalDebtPaymentMethod(sData.payment_method),
        starting_balance:     nextStartingBalance,
        starting_balance_date: nextStartingBalanceDate,
        calendar_start_date: sData.calendar_start_date ?? (nextStartingBalanceDate ? `${nextStartingBalanceDate.slice(0, 7)}-01` : undefined),
        safety_floor:         Number(sData.safety_floor ?? 200),
        forecast_horizon_months: Math.min(24, Math.max(1, Number(sData.forecast_horizon_months ?? 6))),
        onboarding_completed: Boolean(sData.onboarding_completed),
      };
      const scopeKey = scope?.householdId ? `${uid}:${scope.householdId}` : null;
      if (scopeKey) authoritativeSettingsByScopeRef.current.set(scopeKey, serverSettings);
      const currentTokens = scopeKey ? settingsFieldTokensRef.current.get(scopeKey) : undefined;
      const mergedSettings = { ...settingsRef.current };
      normalizedSettingsFields(Object.keys(serverSettings)).forEach(field => {
        if (!currentTokens?.has(field)) {
          (mergedSettings as unknown as Record<string, unknown>)[field] = serverSettings[field];
        }
      });
      settingsRef.current = mergedSettings;
      setSettings(mergedSettings);
    }
    const bankDataResults = [billResult, transactionResult, pendingResult, pendingPlanResult, accountResult, connectedAccountResult, settingsResult, plannedTransferResult];
    if (bankDataResults.every(result => !result.error)) {
      setDataUpdatedAt(new Date().toISOString());
    }
  }, [user, demoMode, applyHouseholdSelect, householdTimeZone, loadAllTransactions, loadScopedSettings, publishPlannedTransferData, refreshPlanAfterReconnect]);

  const refreshBankData = useCallback(async (options?: { savedOnly?: boolean }) => {
    if (!user || demoMode || Platform.OS !== "web" || !loaded.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (options?.savedOnly) {
      await loadBankData();
      return;
    }
    if (plaidSyncPromiseRef.current) return plaidSyncPromiseRef.current;

    const now = Date.now();
    const fiveMinutes = 5 * 60 * 1000;
    if (now - lastPlaidSyncAtRef.current < fiveMinutes) {
      await loadBankData();
      return;
    }
    lastPlaidSyncAtRef.current = now;
    const requestUserId = user.id;

    const request = (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (
          !accessToken
          || data.session?.user.id !== requestUserId
          || requestUserId !== userScopeIdRef.current
        ) return;
        const scope = householdScopeRef.current ?? await resolveHouseholds(requestUserId);
        if (requestUserId !== userScopeIdRef.current) return;
        const householdId = scope?.householdId;
        const response = await apiFetch("/api/plaid/sync", {
          method: "POST",
          credentials: "include",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(householdId ? { "X-FlowLedger-Household-Id": householdId } : {}),
          },
        });
        // Basic households and users without a connection have nothing to sync.
        // Other failures are logged, while the last saved bank data still loads.
        if (!response.ok && ![403, 404].includes(response.status)) {
          console.warn("Automatic Plaid sync skipped", response.status);
        }
      } catch (error) {
        console.warn("Automatic Plaid sync skipped", error);
      } finally {
        if (requestUserId === userScopeIdRef.current) await loadBankData();
      }
    })();
    plaidSyncPromiseRef.current = request;
    try {
      await request;
    } finally {
      plaidSyncPromiseRef.current = null;
    }
  }, [user, demoMode, loadBankData, resolveHouseholds]);

  useEffect(() => {
    if (!userId || demoMode || loading || !loaded.current) return;
    if (Platform.OS !== "web" || typeof document === "undefined" || typeof window === "undefined") {
      let resumeTimer: ReturnType<typeof setTimeout> | null = null;
      let wasOffline = knownNetworkStatus() === false;
      const unsubscribeNetwork = subscribeNetworkStatus(status => {
        if (status === false) {
          wasOffline = true;
          return;
        }
        if (status === true && wasOffline) {
          wasOffline = false;
          if (resumeTimer) clearTimeout(resumeTimer);
          resumeTimer = setTimeout(refreshPlanAfterReconnect, 250);
        }
      });
      const subscription = AppState.addEventListener("change", state => {
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = null;
        if (state === "active") {
          // Let the cached screen become interactive before starting a stale
          // plan refresh. The refresh never replaces the visible page with a
          // loading state.
          resumeTimer = setTimeout(refreshPlanInBackground, 750);
        }
      });
      return () => {
        if (resumeTimer) clearTimeout(resumeTimer);
        unsubscribeNetwork();
        subscription.remove();
      };
    }

    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    const runResumeRefresh = () => {
      if (document.visibilityState === "hidden") return;
      refreshPlanInBackground();
    };
    const scheduleResumeRefresh = () => {
      if (document.visibilityState === "hidden") return;
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(runResumeRefresh, 750);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") scheduleResumeRefresh();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", scheduleResumeRefresh);
    window.addEventListener("online", scheduleResumeRefresh);
    return () => {
      if (resumeTimer) clearTimeout(resumeTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", scheduleResumeRefresh);
      window.removeEventListener("online", scheduleResumeRefresh);
    };
  }, [userId, demoMode, loading, refreshPlanAfterReconnect, refreshPlanInBackground]);

  const createMonthlyOverrideWriteIntent = useCallback((
    billId: string,
    month: number,
    year: number,
    patch: MonthlyOverridePatch,
    preferredId?: string,
  ): MonthlyOverrideWriteIntent => {
    if (!user) throw new Error("Sign in to update a monthly bill");
    const key = `${billId}:${year}-${month}`;
    const token = genId();
    let fieldTokens = monthlyOverrideFieldTokensRef.current.get(key);
    if (!fieldTokens) {
      fieldTokens = new Map<string, string>();
      monthlyOverrideFieldTokensRef.current.set(key, fieldTokens);
    }
    Object.keys(patch).forEach(field => fieldTokens?.set(field, token));

    const existing = overridesRef.current.find(override =>
      override.bill_id === billId && override.month === month && override.year === year
    );
    let stableId = existing?.id ?? monthlyOverrideStableIdsRef.current.get(key) ?? preferredId;
    if (!stableId) stableId = genId();
    monthlyOverrideStableIdsRef.current.set(key, stableId);
    const scope = householdScopeRef.current;
    return {
      key,
      token,
      stableId,
      billId,
      month,
      year,
      patch,
      userId: user.id,
      householdId: scope?.householdId,
      budgetId: scope?.budgetId,
    };
  }, [user]);

  const persistMonthlyOverrideWriteIntent = useCallback((intent: MonthlyOverrideWriteIntent): Promise<void> =>
    enqueueMutationByKey(monthlyOverrideWriteQueuesRef.current, intent.key, async () => {
      const fieldTokens = monthlyOverrideFieldTokensRef.current.get(intent.key) ?? new Map<string, string>();
      const effectivePatch = activeVersionedPatch(intent.patch, intent.token, fieldTokens) as MonthlyOverridePatch;
      const fields = Object.keys(effectivePatch);
      if (fields.length === 0) return;

      const findOccurrence = () => overridesRef.current.find(override =>
        override.bill_id === intent.billId
          && override.month === intent.month
          && override.year === intent.year
      );
      const existing = findOccurrence();
      const updated: MonthlyOverride = existing
        ? { ...existing, ...effectivePatch }
        : {
            id: intent.stableId,
            bill_id: intent.billId,
            month: intent.month,
            year: intent.year,
            paid_amount: 0,
            ...effectivePatch,
          };
      let appliedFieldTokens = monthlyOverrideAppliedFieldTokensRef.current.get(intent.key);
      if (!appliedFieldTokens) {
        appliedFieldTokens = new Map<string, string>();
        monthlyOverrideAppliedFieldTokensRef.current.set(intent.key, appliedFieldTokens);
      }
      const previousAppliedTokens = new Map(appliedFieldTokens);
      fields.forEach(field => appliedFieldTokens?.set(field, intent.token));
      monthlyOverrideStableIdsRef.current.set(intent.key, updated.id);
      const optimistic = existing
        ? overridesRef.current.map(override => override.id === existing.id ? updated : override)
        : [...overridesRef.current, updated];
      overridesRef.current = optimistic;
      setOverrides(optimistic);
      if (demoMode) return;

      try {
        const dbPatch = monthlyOverridePatchDbPayload(effectivePatch);
        let savedResult = existing
          ? await supabase.from("monthly_overrides")
              .update(dbPatch)
              .eq("id", existing.id)
              .select("*")
              .single()
          : await supabase.from("monthly_overrides")
              .upsert({
                id: intent.stableId,
                user_id: intent.userId,
                bill_id: intent.billId,
                month: intent.month,
                year: intent.year,
                ...dbPatch,
                ...(intent.householdId
                  ? { household_id: intent.householdId, budget_id: intent.budgetId ?? null }
                  : {}),
              }, { onConflict: "id" })
              .select("*")
              .single();

        if (!existing && savedResult.error?.code === "23505") {
          let occurrenceQuery = supabase.from("monthly_overrides")
            .select("*")
            .eq("bill_id", intent.billId)
            .eq("month", intent.month)
            .eq("year", intent.year);
          occurrenceQuery = intent.householdId
            ? occurrenceQuery.eq("household_id", intent.householdId)
            : occurrenceQuery.eq("user_id", intent.userId);
          const authoritative = await occurrenceQuery.order("id").limit(1).maybeSingle();
          if (authoritative.error) throw new Error(`Find monthly bill after concurrent create: ${authoritative.error.message}`);
          if (!authoritative.data) throw new Error("The monthly bill changed while it was saving. Refresh and try again.");
          savedResult = await supabase.from("monthly_overrides")
            .update(dbPatch)
            .eq("id", authoritative.data.id)
            .select("*")
            .single();
        }
        if (savedResult.error || !savedResult.data) {
          throw new Error(`${existing ? "Update" : "Create"} monthly bill: ${savedResult.error?.message ?? "no row was saved"}`);
        }

        const saved = normalizeMonthlyOverrideRow(savedResult.data);
        const current = findOccurrence();
        const merged: MonthlyOverride = current
          ? { ...current, id: saved.id, bill_id: saved.bill_id, month: saved.month, year: saved.year }
          : saved;
        if (current) {
          for (const field of [
            "custom_amount",
            "planned_debt_amount",
            "required_debt_amount",
            "custom_due_day",
            "paid_amount",
            "actual_amount",
            "paid_date",
          ] as const) {
            const stillOwnedByIntent = fields.includes(field) && appliedFieldTokens.get(field) === intent.token;
            const unchangedSinceOptimistic = Object.is(current[field], updated[field]);
            if (stillOwnedByIntent || unchangedSinceOptimistic) merged[field] = saved[field] as never;
          }
        }
        monthlyOverrideStableIdsRef.current.set(intent.key, saved.id);
        const authoritativeOverrides = current
          ? overridesRef.current.map(override =>
              override.bill_id === intent.billId && override.month === intent.month && override.year === intent.year
                ? merged
                : override
            )
          : [...overridesRef.current, merged];
        overridesRef.current = authoritativeOverrides;
        setOverrides(authoritativeOverrides);
      } catch (error) {
        const current = findOccurrence();
        if (current?.id === updated.id) {
          const rolledBack = rollbackVersionedPatch(
            current,
            existing,
            updated,
            fields,
            intent.token,
            appliedFieldTokens,
          ) as MonthlyOverride;
          const changed = fields.some(field =>
            !Object.is(current[field as keyof MonthlyOverride], rolledBack[field as keyof MonthlyOverride])
          );
          if (changed) {
            const isBlankNewOverride = !existing
              && (rolledBack.paid_amount ?? 0) <= 0.005
              && rolledBack.custom_amount === undefined
              && rolledBack.planned_debt_amount === undefined
              && rolledBack.required_debt_amount === undefined
              && rolledBack.custom_due_day === undefined
              && rolledBack.actual_amount === undefined
              && rolledBack.paid_date === undefined;
            const next = isBlankNewOverride
              ? overridesRef.current.filter(override => override.id !== updated.id)
              : overridesRef.current.map(override => override.id === updated.id ? rolledBack : override);
            overridesRef.current = next;
            setOverrides(next);
          }
          fields.forEach(field => {
            if (appliedFieldTokens?.get(field) !== intent.token) return;
            const previousToken = previousAppliedTokens.get(field);
            if (previousToken) appliedFieldTokens?.set(field, previousToken);
            else appliedFieldTokens?.delete(field);
          });
        }
        throw error;
      }
    }), [demoMode]);

  // ─── Bills ────────────────────────────────────────────────────────────────────

  const addBill = useCallback(async (bill: Omit<Bill, "id" | "created_at">) => {
    if (!user) throw new Error("Sign in to add a bill");
    assertCanEditHousehold("add a bill");
    assertYearlyBillSchedule(bill);
    const nb: Bill = { ...bill, id: genId(), created_at: new Date().toISOString() };
    if (demoMode) {
      setBills(prev => reorderDebtPriorities([...prev, nb]));
      return nb.id;
    }
    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      // The client id is deliberately stable across retries. Upsert makes a
      // lost successful response safe to retry without creating a second bill.
      await ensureSaved(
        supabase.from("bills").upsert(scopedPayload({ ...nb, user_id: user.id }), { onConflict: "id" }),
        "Add bill",
      );
      setBills(prev => reorderDebtPriorities([...prev.filter(item => item.id !== nb.id), nb]));
      const hasRollover = nb.is_debt && nb.include_in_snowball !== false && (
        nb.balance <= 0.009 ||
        bills.some(existing =>
          existing.is_debt && existing.include_in_snowball !== false &&
          (existing.balance <= 0.009 || Number(existing.snowball_minimum_boost ?? 0) > 0.009)
        )
      );
      if (hasRollover) await recalculateAndRefreshDebtMinimums();
      return nb.id;
    }, persist);
    return persist();
  }, [user, bills, demoMode, scopedPayload, assertCanEditHousehold, recalculateAndRefreshDebtMinimums, runTrackedFinancialMutation]);

  const updateBill = useCallback(async (
    bill: Bill,
    requestedEditableFields: readonly BillEditableField[],
    baseline?: BillEditableBaseline,
  ) => {
    if (!user) return;
    assertCanEditHousehold("update a bill");
    const invokingScope = {
      userId: user.id,
      householdId: activeHousehold?.householdId ?? null,
      budgetId: activeHousehold?.budgetId ?? null,
      generation: financialScopeGenerationRef.current,
    };
    const scopeIsCurrent = () => invokingScope.userId === userScopeIdRef.current
      && invokingScope.userId === financialDataUserIdRef.current
      && invokingScope.householdId === (householdScopeRef.current?.householdId ?? null)
      && invokingScope.budgetId === (householdScopeRef.current?.budgetId ?? null)
      && invokingScope.generation === financialScopeGenerationRef.current;
    const assertBillEditScope = () => {
      if (!scopeIsCurrent()) throw new Error("This household changed. Reopen the debt or bill and try again.");
    };
    assertBillEditScope();
    const existing = bills.find(b => b.id === bill.id);
    if (!existing) return;
    const editableFields = normalizedBillEditableFields(requestedEditableFields);
    if (editableFields.length === 0) return;
    const submittedPatch = billEditablePatch(bill, editableFields) as Partial<Bill>;
    const reviewedBill: Bill = { ...existing, ...submittedPatch, last_reviewed_at: new Date().toISOString() };
    assertYearlyBillSchedule(reviewedBill);
    const editToken = genId();
    let billFieldTokens = billEditFieldTokensRef.current.get(bill.id);
    if (!billFieldTokens) {
      billFieldTokens = new Map<BillEditableField, string>();
      billEditFieldTokensRef.current.set(bill.id, billFieldTokens);
    }
    editableFields.forEach(field => billFieldTokens?.set(field, editToken));
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear  = now.getFullYear();
    let retryOverrideIds = billOverrideRetryIdsRef.current.get(bill.id);
    if (!retryOverrideIds) {
      retryOverrideIds = new Map<string, string>();
      billOverrideRetryIdsRef.current.set(bill.id, retryOverrideIds);
    }
    const overrideIntents: MonthlyOverrideWriteIntent[] = [];
    if (existing.amount !== reviewedBill.amount || existing.due_day !== reviewedBill.due_day) {
      const currentOverrides = overridesRef.current.filter(o => o.bill_id === bill.id);
      const overridesByMonth = new Map(currentOverrides.map(o => [`${o.year}-${o.month}`, o]));
      const monthsToPreserve = pastActiveMonthsForBill(existing, curMonth, curYear);

      currentOverrides.forEach(o => {
        const isStrictlyPast = o.year < curYear || (o.year === curYear && o.month < curMonth);
        if (isStrictlyPast) {
          const patch: MonthlyOverridePatch = {};
          if (existing.amount !== reviewedBill.amount && o.custom_amount === undefined) patch.custom_amount = existing.amount;
          if (existing.due_day !== reviewedBill.due_day && o.custom_due_day === undefined) patch.custom_due_day = existing.due_day;
          if (Object.keys(patch).length > 0) {
            overrideIntents.push(createMonthlyOverrideWriteIntent(bill.id, o.month, o.year, patch, o.id));
          }
        } else if (
          ((existing.amount !== reviewedBill.amount && o.custom_amount !== undefined) ||
           (existing.due_day !== reviewedBill.due_day && o.custom_due_day !== undefined))
        ) {
          const resetPatch: MonthlyOverridePatch = {
            ...(existing.amount !== reviewedBill.amount ? { custom_amount: undefined } : {}),
            ...(existing.due_day !== reviewedBill.due_day ? { custom_due_day: undefined } : {}),
          };
          overrideIntents.push(createMonthlyOverrideWriteIntent(bill.id, o.month, o.year, resetPatch, o.id));
        }
      });

      monthsToPreserve.forEach(({ year, month }) => {
        const key = `${year}-${month}`;
        if (overridesByMonth.has(key)) return;
        let stableId = retryOverrideIds?.get(key);
        if (!stableId) {
          stableId = genId();
          retryOverrideIds?.set(key, stableId);
        }
        const patch: MonthlyOverridePatch = {
          ...(existing.amount !== reviewedBill.amount ? { custom_amount: existing.amount } : {}),
          ...(existing.due_day !== reviewedBill.due_day ? { custom_due_day: existing.due_day } : {}),
        };
        overrideIntents.push(createMonthlyOverrideWriteIntent(bill.id, month, year, patch, stableId));
      });
    }

    setBills(prev => reorderDebtPriorities(prev.map(item => item.id === bill.id
      ? { ...item, ...submittedPatch, last_reviewed_at: reviewedBill.last_reviewed_at }
      : item)));
    if (demoMode) {
      await Promise.all(overrideIntents.map(persistMonthlyOverrideWriteIntent));
      return;
    }

    const persist: () => Promise<void> = () => runTrackedFinancialMutation(
      () => enqueueMutationByKey(billWriteQueuesRef.current, bill.id, () =>
        enqueueMutationByKeys(
          monthlyOverrideWriteQueuesRef.current,
          overrideIntents.map(intent => intent.key),
          async () => {
        const currentBillFieldTokens = billEditFieldTokensRef.current.get(bill.id)
          ?? new Map<BillEditableField, string>();
        const activeEditableFields = editableFields.filter(field =>
          currentBillFieldTokens.get(field) === editToken
        );
        try {
          assertBillEditScope();
          assertCanEditHousehold("update a bill");
          if (activeEditableFields.length === 0) return;
          const expectedBillPatch = billEditableDbPatch(
            { ...existing, ...(baseline ?? {}) },
            activeEditableFields,
          );
          const persistedBillPatch = billEditableDbPatch(reviewedBill, activeEditableFields);
          const activeOverrideIntents = overrideIntents.map(intent => {
            const fieldTokens = monthlyOverrideFieldTokensRef.current.get(intent.key) ?? new Map<string, string>();
            const patch = activeVersionedPatch(intent.patch, intent.token, fieldTokens) as MonthlyOverridePatch;
            return {
              intent,
              patch,
              snapshot: overridesRef.current.find(override =>
                override.bill_id === intent.billId
                  && override.month === intent.month
                  && override.year === intent.year
              ),
            };
          }).filter(entry => Object.keys(entry.patch).length > 0);
          const savedResult = await supabase.rpc("update_bill_with_override_intents", {
            p_bill_id: bill.id,
            p_expected: expectedBillPatch,
            p_patch: persistedBillPatch,
            p_overrides: activeOverrideIntents.map(({ intent, patch, snapshot }) => ({
              id: intent.stableId,
              month: intent.month,
              year: intent.year,
              patch: monthlyOverridePatchDbPayload(patch),
              expected: monthlyOverridePatchDbPayload(Object.fromEntries(
                Object.keys(patch).map(field => [
                  field,
                  snapshot?.[field as keyof MonthlyOverride],
                ]),
              )),
            })),
          });
          if (savedResult.error || !savedResult.data) {
            throw new Error(`Update bill: ${savedResult.error?.message ?? "no row was saved"}`);
          }
          assertBillEditScope();
          const response = savedResult.data as {
            bill?: unknown;
            overrides?: unknown[];
            debt_minimums?: Array<{ id?: unknown; snowball_minimum_boost?: unknown }>;
          };
          if (!response.bill) throw new Error("Update bill: the saved bill was not returned");
          const savedBill = normalizeBillRow(response.bill);
          const savedOverrides = (Array.isArray(response.overrides) ? response.overrides : [])
            .map(normalizeMonthlyOverrideRow);
          if (savedOverrides.length > 0) {
            let nextOverrides = overridesRef.current;
            savedOverrides.forEach(saved => {
              const entry = activeOverrideIntents.find(({ intent }) =>
                intent.billId === saved.bill_id
                  && intent.month === saved.month
                  && intent.year === saved.year
              );
              const current = nextOverrides.find(override =>
                override.bill_id === saved.bill_id
                  && override.month === saved.month
                  && override.year === saved.year
              );
              let merged = current ? { ...current, id: saved.id } : saved;
              if (current && entry) {
                const fieldTokens = monthlyOverrideFieldTokensRef.current.get(entry.intent.key) ?? new Map<string, string>();
                for (const field of [
                  "custom_amount",
                  "planned_debt_amount",
                  "required_debt_amount",
                  "custom_due_day",
                  "paid_amount",
                  "actual_amount",
                  "paid_date",
                ] as const) {
                  const ownsField = Object.prototype.hasOwnProperty.call(entry.patch, field)
                    && fieldTokens.get(field) === entry.intent.token;
                  const unchangedDuringRequest = Object.is(current[field], entry.snapshot?.[field]);
                  if (ownsField || unchangedDuringRequest) {
                    (merged as unknown as Record<string, unknown>)[field] = saved[field];
                  }
                }
              }
              monthlyOverrideStableIdsRef.current.set(
                `${saved.bill_id}:${saved.year}-${saved.month}`,
                saved.id,
              );
              nextOverrides = current
                ? nextOverrides.map(override =>
                    override.bill_id === saved.bill_id
                      && override.month === saved.month
                      && override.year === saved.year
                      ? merged
                      : override
                  )
                : [...nextOverrides, merged];
            });
            overridesRef.current = nextOverrides;
            setOverrides(nextOverrides);
          }
          const minimumBoosts = new Map(
            (Array.isArray(response.debt_minimums) ? response.debt_minimums : [])
              .filter(row => typeof row.id === "string")
              .map(row => [String(row.id), Number(row.snowball_minimum_boost ?? 0)]),
          );
          const stillOwnedFields = activeEditableFields.filter(field =>
            currentBillFieldTokens.get(field) === editToken
          );
          const savedPatch = billEditablePatch(savedBill, stillOwnedFields) as Partial<Bill>;
          setBills(prev => reorderDebtPriorities(prev.map(item => {
            const withMinimum = minimumBoosts.has(item.id)
              ? { ...item, snowball_minimum_boost: minimumBoosts.get(item.id) }
              : item;
            return item.id === bill.id && stillOwnedFields.length > 0
              ? { ...withMinimum, ...savedPatch, last_reviewed_at: savedBill.last_reviewed_at }
              : withMinimum;
          })));
          stillOwnedFields.forEach(field => {
            if (currentBillFieldTokens.get(field) === editToken) currentBillFieldTokens.delete(field);
          });
          if (stillOwnedFields.length === activeEditableFields.length) {
            billOverrideRetryIdsRef.current.delete(bill.id);
          }
        } catch (error) {
          if (!scopeIsCurrent()) throw error;
          setBills(prev => reorderDebtPriorities(prev.map(item => {
            if (item.id !== existing.id) return item;
            const rollbackPatch: Partial<Bill> = {};
            activeEditableFields.forEach(field => {
              if (currentBillFieldTokens.get(field) === editToken
                  && billEditableValuesEqual(field, item[field], reviewedBill[field])) {
                (rollbackPatch as Record<string, unknown>)[field] = existing[field];
              }
            });
            if (Object.is(item.last_reviewed_at, reviewedBill.last_reviewed_at)) {
              rollbackPatch.last_reviewed_at = existing.last_reviewed_at;
            }
            return { ...item, ...rollbackPatch };
          })));
          throw error;
        }
          }
        ),
      ),
      persist,
    );
    await persist();
  }, [
    user,
    bills,
    demoMode,
    assertCanEditHousehold,
    createMonthlyOverrideWriteIntent,
    persistMonthlyOverrideWriteIntent,
    runTrackedFinancialMutation,
    activeHousehold?.householdId,
    activeHousehold?.budgetId,
  ]);

  const debtPaymentPauseBill = useCallback((billId: string): Bill => {
    if (!user) throw new Error("Sign in to change debt payments.");
    assertCanEditHousehold("change debt payments");
    if (user.id !== userScopeIdRef.current || user.id !== financialDataUserIdRef.current
      || (activeHousehold?.householdId ?? null) !== (householdScopeRef.current?.householdId ?? null)
      || (activeHousehold?.budgetId ?? null) !== (householdScopeRef.current?.budgetId ?? null)) {
      throw new Error("This household changed. Reopen the debt and try again.");
    }
    if (!demoMode && activeHousehold?.householdId
      && startupCoreReadyScopeKeyRef.current !== `${user.id}:${activeHousehold.householdId}`) {
      throw new Error("Wait for this household's plan to finish loading, then try again.");
    }
    const bill = bills.find(item => item.id === billId);
    if (!bill?.is_debt) throw new Error("This debt could not be found in the current household. Refresh and try again.");
    const rowScope = bill as Bill & { household_id?: string | null; budget_id?: string | null };
    if (rowScope.household_id != null && rowScope.household_id !== activeHousehold?.householdId
      || rowScope.budget_id != null && rowScope.budget_id !== activeHousehold?.budgetId) {
      throw new Error("This debt belongs to another household or budget. Reopen the debt and try again.");
    }
    return bill;
  }, [user, bills, demoMode, assertCanEditHousehold, activeHousehold?.householdId, activeHousehold?.budgetId]);

  const pauseDebtPayments = useCallback(async (
    billId: string,
    input: { startDate: string; resumeDate: string; redirectPayment: boolean },
  ) => {
    const bill = debtPaymentPauseBill(billId);
    const key = `${user?.id}:${activeHousehold?.householdId ?? "personal"}:${activeHousehold?.budgetId ?? ""}:${billId}`;
    if (debtPaymentPauseInFlightRef.current.has(key)) throw new Error("This debt payment change is already saving.");
    if (bill.balance <= 0) throw new Error("This debt is already paid off.");
    const today = safeLocalDateInTimeZone(new Date(), householdTimeZone);
    if (!isDebtPaymentPauseDate(input.startDate) || input.startDate < today) {
      throw new Error("Choose a pause start date today or later.");
    }
    if (input.redirectPayment && !settingsRef.current.debtPayoffEnabled) {
      throw new Error("Turn on Debt Payoff Plan before redirecting a paused payment.");
    }
    const previous = normalizeDebtPaymentPauses(bill.debt_payment_pauses);
    const next = addDebtPaymentPause(previous, {
      id: genId(), start_date: input.startDate, resume_date: input.resumeDate,
      redirect_payment: input.redirectPayment,
    });
    debtPaymentPauseInFlightRef.current.add(key);
    try {
      await updateBill({ ...bill, debt_payment_pauses: next }, ["debt_payment_pauses"], { debt_payment_pauses: previous });
    } finally {
      debtPaymentPauseInFlightRef.current.delete(key);
    }
  }, [debtPaymentPauseBill, householdTimeZone, user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, updateBill]);

  const resumeDebtPayments = useCallback(async (billId: string, pauseId: string) => {
    const bill = debtPaymentPauseBill(billId);
    const key = `${user?.id}:${activeHousehold?.householdId ?? "personal"}:${activeHousehold?.budgetId ?? ""}:${billId}`;
    if (debtPaymentPauseInFlightRef.current.has(key)) throw new Error("This debt payment change is already saving.");
    const previous = normalizeDebtPaymentPauses(bill.debt_payment_pauses);
    const pause = previous.find(item => item.id === pauseId);
    if (!pause) throw new Error("This debt payment pause could not be found. Refresh and try again.");
    const today = safeLocalDateInTimeZone(new Date(), householdTimeZone);
    if (pause.resume_date <= today) return;
    const next = today <= pause.start_date
      ? previous.filter(item => item.id !== pauseId)
      : resumeDebtPaymentPause(previous, pauseId, today);
    debtPaymentPauseInFlightRef.current.add(key);
    try {
      await updateBill({ ...bill, debt_payment_pauses: next }, ["debt_payment_pauses"], { debt_payment_pauses: previous });
    } finally {
      debtPaymentPauseInFlightRef.current.delete(key);
    }
  }, [debtPaymentPauseBill, householdTimeZone, user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, updateBill]);

  const editDebtPaymentPause = useCallback(async (
    billId: string,
    expectedPause: DebtPaymentPause,
    input: DebtPaymentPauseEditInput,
  ) => {
    const bill = debtPaymentPauseBill(billId);
    const key = `${user?.id}:${activeHousehold?.householdId ?? "personal"}:${activeHousehold?.budgetId ?? ""}:${billId}`;
    if (debtPaymentPauseInFlightRef.current.has(key)) throw new Error("This debt payment change is already saving.");
    if (!Number.isFinite(bill.balance) || bill.balance <= 0 || bill.end_date) {
      throw new Error("Payment pauses are available for open debts with a balance.");
    }
    const today = safeLocalDateInTimeZone(new Date(), householdTimeZone);
    const previous = normalizeDebtPaymentPauses(bill.debt_payment_pauses);
    const next = editDebtPaymentPauseHistory(previous, expectedPause, input, today, genId());
    if (input.redirectPayment && !expectedPause.redirect_payment && !settingsRef.current.debtPayoffEnabled) {
      throw new Error("Turn on Debt Payoff Plan before redirecting a paused payment.");
    }
    if (billEditableValuesEqual("debt_payment_pauses", previous, next)) return;
    debtPaymentPauseInFlightRef.current.add(key);
    try {
      await updateBill({ ...bill, debt_payment_pauses: next }, ["debt_payment_pauses"], { debt_payment_pauses: previous });
    } finally {
      debtPaymentPauseInFlightRef.current.delete(key);
    }
  }, [debtPaymentPauseBill, householdTimeZone, user?.id, activeHousehold?.householdId, activeHousehold?.budgetId, updateBill]);

  const stopFutureBill = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("stop a future bill");
    const deletedBill = bills.find(bill => bill.id === id);
    const shouldEndForwardOnly = !!deletedBill && (deletedBill.is_recurring || deletedBill.is_debt);
    const forwardEndDate = endOfCurrentMonthYMD();
    if (demoMode) {
      if (shouldEndForwardOnly) {
        setBills(prev => reorderDebtPriorities(prev.map(b => b.id === id ? { ...b, end_date: forwardEndDate } : b)));
      } else {
        setBills(prev => reorderDebtPriorities(prev.filter(b => b.id !== id)));
        setOverrides(prev => prev.filter(o => o.bill_id !== id));
      }
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      if (shouldEndForwardOnly && deletedBill) {
        const endedBill = { ...deletedBill, end_date: forwardEndDate };
        await ensureSaved(
          supabase.from("bills").update({ end_date: forwardEndDate, last_reviewed_at: new Date().toISOString() }).eq("id", id).select("id").single(),
          "Stop future bill"
        );
        setBills(prev => reorderDebtPriorities(prev.map(b => b.id === id ? endedBill : b)));
      } else {
        await deleteRowIdempotently("bills", id, "Delete bill");
        await ensureSaved(supabase.from("monthly_overrides").delete().eq("bill_id", id), "Delete bill overrides");
        setBills(prev => reorderDebtPriorities(prev.filter(b => b.id !== id)));
        setOverrides(prev => prev.filter(o => o.bill_id !== id));
      }
      if (deletedBill?.is_debt) await recalculateAndRefreshDebtMinimums();
    }, persist);
    await persist();
  }, [user, bills, demoMode, assertCanEditHousehold, deleteRowIdempotently, recalculateAndRefreshDebtMinimums, runTrackedFinancialMutation]);

  const deleteBill = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete a bill");
    const householdId = householdScopeRef.current?.householdId ?? null;
    const clearBillLinks = (transaction: Transaction): Transaction => {
      if (transaction.linked_bill_id !== id && transaction.debt_applied_bill_id !== id) return transaction;
      return {
        ...transaction,
        linked_bill_id: transaction.linked_bill_id === id ? undefined : transaction.linked_bill_id,
        debt_applied_bill_id: transaction.debt_applied_bill_id === id ? undefined : transaction.debt_applied_bill_id,
        debt_applied_amount: transaction.debt_applied_bill_id === id ? 0 : transaction.debt_applied_amount,
      };
    };
    const removeLocalBillData = () => {
      setBills(prev => reorderDebtPriorities(prev.filter(b => b.id !== id)));
      setOverrides(prev => prev.filter(o => o.bill_id !== id));
      const nextMoves = billDateMovesRef.current.filter(move => move.bill_id !== id);
      billDateMovesRef.current = nextMoves;
      setBillDateMoves(nextMoves);
      writeStoredBillDateMoves(user.id, nextMoves, householdScopeRef.current?.householdId);
      setTransactions(prev => prev.map(clearBillLinks));
    };

    if (demoMode) {
      removeLocalBillData();
      return;
    }

    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const rpcDelete = await supabase.rpc("delete_bill_completely", { p_bill_id: id, p_household_id: householdId });
      if (rpcDelete.error) throw new Error(`Delete bill: ${rpcDelete.error.message}`);
      if (!rpcDelete.error && rpcDelete.data !== true) {
        // A delete may have committed even when its response was interrupted.
        // Absence is therefore the authoritative idempotent success state.
        const remaining = await applyHouseholdSelect(supabase.from("bills").select("id"), user.id)
          .eq("id", id)
          .maybeSingle();
        if (remaining.error) throw new Error(`Verify bill deletion: ${remaining.error.message}`);
        if (remaining.data) throw new Error("Delete bill: this household role cannot delete it.");
      }

      removeLocalBillData();
    }, persist);
    await persist();
  }, [user, bills, demoMode, assertCanEditHousehold, applyHouseholdSelect, runTrackedFinancialMutation]);

  const deleteBillMistake = deleteBill;

  const getBillById = useCallback((id: string) => bills.find(b => b.id === id), [bills]);

  const accountForecastScopeKey = user?.id && activeHousehold?.householdId ? `${user.id}:${activeHousehold.householdId}:${activeHousehold.budgetId}` : null;
  useEffect(() => {
    let current = true;
    const visibilityVersion = forecastVisibilityStateRef.current.version + 1;
    forecastVisibilityStateRef.current = { scope: accountForecastScopeKey, version: visibilityVersion, refs: [], ready: false };
    setForecastVisibilityReadyScope(null);
    setForecastVisibilityError(null);
    setSelectedForecastAccountRef(null);
    setHiddenForecastAccountRefs([]);
    setAccountForecastPreferences([]);
    setAccountForecastPreferenceScope(null);
    setAccountForecastError(null);
    if (!accountForecastScopeKey || !activeHousehold?.householdId) return;
    const householdId = activeHousehold.householdId;
    void AsyncStorage.getItem(`flowledger:forecast-visibility:${accountForecastScopeKey}`).then(value => {
      if (!current || forecastVisibilityStateRef.current.scope !== accountForecastScopeKey || forecastVisibilityStateRef.current.version !== visibilityVersion) return;
      try {
        const parsed: unknown = value === null ? [] : JSON.parse(value);
        if (!Array.isArray(parsed)) throw new Error("Invalid display choices");
        const refs = parsed.map(parseForecastAccountRef).filter((ref): ref is ForecastAccountRef => ref !== null);
        forecastVisibilityStateRef.current = { scope: accountForecastScopeKey, version: visibilityVersion, refs, ready: true };
        setHiddenForecastAccountRefs(refs);
        setForecastVisibilityReadyScope(accountForecastScopeKey);
      } catch { setForecastVisibilityError("Your account display choices could not be loaded. Reload the app to try again."); }
    }).catch(() => {
      if (current) setForecastVisibilityError("Your account display choices could not be loaded. Reload the app to try again.");
    });
    if (demoMode) { setAccountForecastPreferenceScope(accountForecastScopeKey); return () => { current = false; }; }
    void supabase.from("account_forecast_preferences").select("household_id,account_ref,savings_apy,safety_floor,updated_at").eq("household_id", householdId).then(({ data, error }) => {
      if (!current) return;
      if (error) { setAccountForecastError(`Load account forecast settings: ${error.message}`); return; }
      setAccountForecastPreferences((data ?? []).map(normalizeAccountForecastPreference).filter((row): row is AccountForecastPreference => row !== null && row.household_id === householdId));
      setAccountForecastPreferenceScope(accountForecastScopeKey);
    });
    return () => { current = false; };
  }, [accountForecastScopeKey, demoMode]);
  const forecastAccounts = useMemo(() => buildForecastAccountCatalog({ accounts, bankAccounts: transactionAccountIdentities,
    preferences: accountForecastPreferenceScope === accountForecastScopeKey ? accountForecastPreferences : [],
    householdId: demoMode ? undefined : activeHousehold?.householdId, budgetId: activeHousehold?.budgetId, timeZone: householdTimeZone }),
    [accounts, transactionAccountIdentities, accountForecastPreferences, accountForecastPreferenceScope, accountForecastScopeKey, activeHousehold?.householdId, activeHousehold?.budgetId, householdTimeZone, demoMode]);
  const forecastVisibilityReady = Boolean(accountForecastScopeKey && forecastVisibilityReadyScope === accountForecastScopeKey);
  const hiddenForecastAccountRefs = useMemo(() => [...new Set(storedHiddenForecastAccountRefs.map(ref => resolveForecastAccountReference(ref, forecastAccounts) ?? ref))], [storedHiddenForecastAccountRefs, forecastAccounts]);
  const accountForecastReady = Boolean(accountForecastScopeKey && accountForecastPreferenceScope === accountForecastScopeKey && !loading && !loadError);
  const resolveTransactionAccountRef = useCallback((row: { source?: string; account_id?: string | null; plaid_account_id?: string | null; forecast_account_ref?: string | null }) => transactionForecastAccountRef(row, forecastAccounts), [forecastAccounts]);
  const setAccountForecastVisible = useCallback(async (ref: ForecastAccountRef, visible: boolean) => {
    if (!accountForecastScopeKey || !resolveForecastAccountReference(ref, forecastAccounts)) throw new Error("Choose an active household account.");
    const visibility = forecastVisibilityStateRef.current;
    if (visibility.scope !== accountForecastScopeKey || !visibility.ready) throw new Error("Account display settings are loading. Try again.");
    const canonical = resolveForecastAccountReference(ref, forecastAccounts)!;
    const aliases = forecastAccounts.find(account => account.ref === canonical)?.aliases ?? [canonical];
    const remaining = visibility.refs.filter(item => item !== canonical && !aliases.includes(item) && resolveForecastAccountReference(item, forecastAccounts) !== canonical);
    const next = visible ? remaining : [...remaining, canonical];
    forecastVisibilityStateRef.current = { scope: accountForecastScopeKey, version: visibility.version + 1, refs: next, ready: true };
    setHiddenForecastAccountRefs(next);
    if (!visible && resolveForecastAccountReference(selectedForecastAccountRef, forecastAccounts) === canonical) setSelectedForecastAccountRef(null);
    const write = () => AsyncStorage.setItem(`flowledger:forecast-visibility:${accountForecastScopeKey}`, JSON.stringify(next));
    const pending = forecastVisibilityWriteRef.current.catch(() => undefined).then(write);
    forecastVisibilityWriteRef.current = pending;
    await pending;
  }, [accountForecastScopeKey, forecastAccounts, hiddenForecastAccountRefs, selectedForecastAccountRef]);
  const saveAccountForecastPreference = useCallback(async (ref: ForecastAccountRef, patch: { savings_apy?: number | null; safety_floor?: number | null }, expectedUpdatedAt?: string | null) => {
    assertCanEditHousehold("update account forecast settings");
    const scope = householdScopeRef.current, generation = financialScopeGenerationRef.current;
    if (!scope?.householdId || !resolveForecastAccountReference(ref, forecastAccounts)) throw new Error("Choose an active household account.");
    let saved: AccountForecastPreference | null;
    if (demoMode) saved = normalizeAccountForecastPreference({ ...accountForecastPreferences.find(row => row.account_ref === ref), ...patch, account_ref: ref, household_id: scope.householdId, updated_at: new Date().toISOString() });
    else {
      const { data, error } = await supabase.rpc("set_account_forecast_preferences", { p_household_id: scope.householdId, p_account_ref: ref, p_expected_updated_at: expectedUpdatedAt ?? null, p_patch: patch });
      if (error) throw new Error(error.message);
      saved = normalizeAccountForecastPreference(data);
    }
    if (!saved || saved.household_id !== scope.householdId || saved.account_ref !== ref) throw new Error("The account forecast settings could not be verified.");
    if (generation !== financialScopeGenerationRef.current) throw new Error("The household changed. Reopen this account.");
    const aliases = forecastAccounts.find(row => row.ref === ref)?.aliases ?? [ref];
    setAccountForecastPreferences(previous => [...previous.filter(row => row.account_ref !== ref && !aliases.includes(row.account_ref)), saved!]);
  }, [forecastAccounts, accountForecastPreferences, demoMode, assertCanEditHousehold]);
  const setForecastAccountRouting = useCallback(async (entityType: ForecastRoutingEntity, entityId: string, patch: ForecastRoutingPatch, expected: ForecastRoutingPatch) => {
    assertCanEditHousehold("assign an account");
    const scope = householdScopeRef.current, generation = financialScopeGenerationRef.current;
    if (!scope?.householdId || !scope.budgetId) throw new Error("Choose a household first.");
    for (const [key, value] of Object.entries(patch)) if (key !== "account_id" && value !== null && !resolveForecastAccountReference(value, forecastAccounts)) throw new Error("Choose an active household account.");
    const collections = { bill: bills, income: incomes, goal: goals, decision: decisions, extra_payment: extraPayments, transaction: transactions };
    const existing = collections[entityType].find(row => row.id === entityId);
    if (!existing) throw new Error("This plan is no longer available. Refresh and try again.");
    let saved: any;
    if (demoMode) {
      for (const [key,value] of Object.entries(expected)) if (((existing as any)[key] ?? null) !== value) throw new Error("This account assignment changed. Refresh and try again.");
      saved = { ...existing, ...patch };
    } else {
      const result = await supabase.rpc("set_forecast_account_routing", { p_household_id: scope.householdId, p_budget_id: scope.budgetId, p_entity_type: entityType, p_entity_id: entityId, p_expected: expected, p_patch: patch });
      if (result.error) throw new Error(result.error.message);
      saved = result.data?.row;
    }
    if (!saved || saved.id !== entityId) throw new Error("The account assignment could not be verified.");
    if (generation !== financialScopeGenerationRef.current) throw new Error("The household changed. Reopen this plan.");
    const verified=verifiedRoutingMetadataPatch(patch,saved,forecastAccounts);
    const merge=<T extends {id:string}>(row:T)=>row.id===entityId?mergeRoutingMetadata(row,expected,verified):row;
    switch(entityType){case "bill":setBills(previous=>previous.map(merge));break;case "income":setIncomes(previous=>previous.map(merge));break;case "goal":setGoals(previous=>previous.map(merge));break;case "decision":setDecisions(previous=>previous.map(merge));break;case "extra_payment":setExtraPayments(previous=>previous.map(merge));break;case "transaction":setTransactions(previous=>previous.map(merge));break;}
    if(!demoMode)await refreshBankData({savedOnly:true});
  }, [refreshBankData,bills, incomes, goals, decisions, extraPayments, transactions, forecastAccounts, demoMode, assertCanEditHousehold]);

  const setForecastAccountRoutingBatch = useCallback(async (changes: ForecastRoutingChange[]) => {
    assertCanEditHousehold("assign plan accounts");
    const scope=householdScopeRef.current,generation=financialScopeGenerationRef.current,uid=user?.id;
    if(!uid||!scope?.householdId||!scope.budgetId)throw new Error("Choose a household first.");
    if(!changes.length||changes.length>100||new Set(changes.map(row=>`${row.entityType}:${row.entityId}`)).size!==changes.length)throw new Error("Choose between 1 and 100 different plans.");
    const collections={bill:bills,income:incomes,goal:goals,decision:decisions,extra_payment:extraPayments};
    for(const change of changes){
      if(!Object.hasOwn(collections,change.entityType)||!collections[change.entityType].some(row=>row.id===change.entityId))throw new Error("A selected plan is no longer available. Refresh and try again.");
      for(const value of Object.values(change.patch))if(value!==null&&!resolveForecastAccountReference(value,forecastAccounts))throw new Error("Choose an active household account.");
    }
    let results:{entity_type:ForecastRoutingChange["entityType"];row:any}[];
    if(demoMode)results=changes.map(change=>{const existing=collections[change.entityType].find(row=>row.id===change.entityId)!;for(const [key,value]of Object.entries(change.expected))if(((existing as any)[key]??null)!==value)throw new Error("A selected plan changed. Refresh and try again.");return {entity_type:change.entityType,row:{...existing,...change.patch}};});
    else { const response=await supabase.rpc("set_forecast_account_routing_batch",{p_household_id:scope.householdId,p_budget_id:scope.budgetId,p_changes:changes.map(change=>({entity_type:change.entityType,entity_id:change.entityId,patch:change.patch,expected:change.expected}))});if(response.error)throw new Error(response.error.message);results=response.data?.results; }
    if(!Array.isArray(results)||results.length!==changes.length||results.some(result=>!changes.some(change=>change.entityType===result.entity_type&&change.entityId===result.row?.id))||new Set(results.map(result=>`${result.entity_type}:${result.row?.id}`)).size!==changes.length)throw new Error("The account assignments could not be verified. Refresh before retrying.");
    if(generation!==financialScopeGenerationRef.current||uid!==userScopeIdRef.current)throw new Error("The household changed. Reopen plan accounts.");
    const verified=changes.map(change=>({change,patch:verifiedRoutingMetadataPatch(change.patch,results.find(result=>result.entity_type===change.entityType&&result.row.id===change.entityId)!.row,forecastAccounts)}));
    const merge=<T extends {id:string}>(type:ForecastRoutingChange["entityType"],row:T):T=>{const entry=verified.find(item=>item.change.entityType===type&&item.change.entityId===row.id);return entry?mergeRoutingMetadata(row,entry.change.expected,entry.patch):row;};
    setBills(previous=>previous.map(row=>merge("bill",row)));
    setIncomes(previous=>previous.map(row=>merge("income",row)));
    setGoals(previous=>previous.map(row=>merge("goal",row)));
    setDecisions(previous=>previous.map(row=>merge("decision",row)));
    setExtraPayments(previous=>previous.map(row=>merge("extra_payment",row)));
    if(!demoMode)await refreshBankData({savedOnly:true});
  },[refreshBankData,bills,incomes,goals,decisions,extraPayments,forecastAccounts,demoMode,user,assertCanEditHousehold]);

  const plannedTransferMutation = useCallback(async <T,>(id: string, action: (scope: HouseholdMembership, uid: string, current: () => boolean) => Promise<T>): Promise<T> => {
    assertCanEditHousehold("change planned transfers");
    const uid = userScopeIdRef.current, scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current;
    if (!uid || !scope?.budgetId || !plannedTransfersReady || plannedDataScopeRef.current !== `${uid}:${scope.householdId}:${scope.budgetId}` && !demoMode)
      throw new Error("Wait for this household's planned transfers to load.");
    const current = () => uid === userScopeIdRef.current && generation === financialScopeGenerationRef.current
      && scope.householdId === householdScopeRef.current?.householdId && scope.budgetId === householdScopeRef.current?.budgetId;
    return enqueueMutationByKey(plannedTransferQueuesRef.current, `${uid}:${scope.householdId}:${scope.budgetId}:${id}`, async () => {
      if (!current()) throw new Error("The household changed. Open the plan again.");
      const persist = async (): Promise<T> => runTrackedFinancialMutation(async () => {
        if (!current()) throw new Error("The household changed. Open the plan again.");
        const result = await action(scope, uid, current);
        if (!current()) throw new Error("The household changed. The saved plan belongs to the previous household.");
        return result;
      }, persist);
      return persist();
    });
  }, [assertCanEditHousehold, demoMode, plannedTransfersReady, runTrackedFinancialMutation]);

  const savePlannedAccountTransfer = useCallback(async (id: string, patch: PlannedTransferPatch, expectedRevision: number | null): Promise<PlannedAccountTransfer> =>
    plannedTransferMutation(id, async (scope, uid, current) => {
      let raw: unknown;
      if (demoMode) {
        const previous = plannedAccountTransfers.find(row => row.id === id);
        if ((previous?.revision ?? null) !== expectedRevision) throw new Error("This plan changed. Reopen it and try again.");
        const timestamp = new Date().toISOString();
        raw = { name: "", amount: 0, frequency: "monthly", status: "active", start_date: "", end_date: null, deleted_at: null,
          ...previous, ...patch, id, household_id: scope.householdId, budget_id: scope.budgetId, revision: (previous?.revision ?? 0) + 1,
          created_at: previous?.created_at ?? timestamp, updated_at: timestamp, created_by: uid };
      } else {
        const result = await supabase.rpc("save_planned_account_transfer", { p_household_id: scope.householdId, p_budget_id: scope.budgetId,
          p_transfer_id: id, p_expected_revision: expectedRevision, p_patch: patch });
        if (result.error) throw new Error(result.error.message);
        raw = result.data?.transfer;
      }
      const saved = normalizePlannedTransfer(raw);
      if (saved.id !== id || saved.household_id !== scope.householdId || saved.budget_id !== scope.budgetId || saved.revision <= (expectedRevision ?? 0)
        || Object.entries(patch).some(([key,value]) => {
          const actual = saved[key as keyof PlannedAccountTransfer];
          return key.endsWith("account_ref") ? !resolveForecastAccountReference(String(value),forecastAccounts) || resolveForecastAccountReference(String(actual),forecastAccounts) !== resolveForecastAccountReference(String(value),forecastAccounts) : actual !== value;
        })) throw new Error("The saved planned transfer could not be verified. Refresh before trying again.");
      if (!current()) throw new Error("The household changed. Reopen planned transfers.");
      setPlannedAccountTransfers(previous => mergePlannedTransferRows(previous,[saved]));
      return saved;
    }), [plannedTransferMutation, demoMode, plannedAccountTransfers, forecastAccounts]);

  const convertBillToPlannedTransfer = useCallback(async (source: Bill, patch: PlannedTransferPatch): Promise<PlannedAccountTransfer> =>
    plannedTransferMutation(`bill-conversion:${source.id}`, async (scope, uid, current) =>
      enqueueMutationByKey(billWriteQueuesRef.current, source.id, async () => {
        if (!current()) throw new Error("The household changed. Open the bill again.");
        if (demoMode) throw new Error("Sign in to change a bill into a transfer. You can still try planning transfers in demo.");
        const local = bills.find(row => row.id === source.id);
        const expected = billTransferExpected(source);
        const cutoff = typeof patch.start_date === "string" ? billTransferCutoff(patch.start_date) : null;
        const localExpected = local ? billTransferExpected(local) : null;
        if (!local || !localExpected || source.is_debt || source.end_date
          || source.is_recurring && source.frequency !== "monthly"
          || patch.frequency !== (source.is_recurring ? "monthly" : "once") || patch.status !== "active"
          || !patch.start_date || patch.start_date <= safeLocalDateInTimeZone(new Date(), householdTimeZone)
          || BILL_EDITABLE_FIELDS.some(field => field === "end_date"
            ? localExpected[field] !== expected[field] && localExpected[field] !== cutoff
            : !billEditableValuesEqual(field, localExpected[field], expected[field])))
          throw new Error("This bill changed or cannot be changed to a transfer. Reopen it and check its schedule.");
        const result = await supabase.rpc("convert_bill_to_planned_transfer", {
          p_household_id: scope.householdId, p_budget_id: scope.budgetId,
          p_bill_id: source.id, p_expected: expected, p_patch: patch,
        });
        if (result.error) throw new Error(result.error.message);
        const saved = verifyBillTransferConversion(result.data, source, patch, {
          householdId: scope.householdId, budgetId: scope.budgetId!, userId: uid,
        });
        if (!current()) throw new Error("The household changed. The saved transfer belongs to the previous household.");
        // Both confirmed sides publish in one React turn; neither is optimistic.
        setBills(previous => mergeConvertedBill(previous, source, saved.bill));
        setPlannedAccountTransfers(previous => mergePlannedTransferRows(previous, [saved.transfer]));
        return saved.transfer;
      })), [plannedTransferMutation, demoMode, bills, householdTimeZone]);

  const deletePlannedAccountTransfer = useCallback(async (id: string, expectedRevision: number): Promise<void> => {
    await plannedTransferMutation(id, async (scope, _uid, current) => {
      let raw: unknown;
      if (demoMode) {
        const previous = plannedAccountTransfers.find(row => row.id === id);
        if (!previous || previous.revision !== expectedRevision) throw new Error("This plan changed. Reopen it and try again.");
        raw = { ...previous, deleted_at: new Date().toISOString(), revision: previous.revision + 1, updated_at: new Date().toISOString() };
      } else {
        const result = await supabase.rpc("delete_planned_account_transfer", { p_household_id: scope.householdId, p_budget_id: scope.budgetId,
          p_transfer_id: id, p_expected_revision: expectedRevision });
        if (result.error) throw new Error(result.error.message);
        raw = result.data?.transfer;
      }
      const saved = normalizePlannedTransfer(raw);
      if (saved.id !== id || saved.household_id !== scope.householdId || saved.budget_id !== scope.budgetId || !saved.deleted_at || saved.revision <= expectedRevision)
        throw new Error("The stopped transfer could not be verified. Refresh before trying again.");
      if (!current()) throw new Error("The household changed. Reopen planned transfers.");
      setPlannedAccountTransfers(previous => mergePlannedTransferRows(previous,[saved]));
    });
  }, [plannedTransferMutation, demoMode, plannedAccountTransfers]);

  const savePlannedTransferOccurrence = useCallback(async (id: string, date: string, patch: PlannedTransferOccurrencePatch, expectedTemplateRevision: number, expectedRevision: number | null): Promise<PlannedTransferOccurrence> =>
    plannedTransferMutation(id, async (scope, _uid, current) => {
      let raw: unknown, templateRaw: unknown;
      if (demoMode) {
        const template = plannedAccountTransfers.find(row => row.id === id);
        const previous = plannedTransferOccurrences.find(row => row.transfer_id === id && row.occurrence_date === date);
        if (!template || template.revision !== expectedTemplateRevision || (previous?.revision ?? null) !== expectedRevision)
          throw new Error("This transfer changed. Reopen it and try again.");
        const activeMonth = template.status === "active" && !template.deleted_at && Boolean(plannedTransferScheduledDate(template,Number(date.slice(5,7))-1,Number(date.slice(0,4))));
        if (patch.use_current_plan && !activeMonth) throw new Error("This series has no active transfer that month. Skip the outstanding transfer explicitly instead.");
        const nextFrom = patch.from_reflected ?? previous?.from_reflected ?? false, nextTo = patch.to_reflected ?? previous?.to_reflected ?? false;
        if (previous && !previous.skipped && previous.from_reflected !== previous.to_reflected && !activeMonth && !(patch.skipped ?? previous.skipped) && !nextFrom && !nextTo)
          throw new Error("Skip the outstanding transfer explicitly before clearing its reflected side.");
        const snapshot = { scheduled_date_snapshot: patch.use_current_plan ? plannedTransferScheduledDate(template,Number(date.slice(5,7))-1,Number(date.slice(0,4)))! : date, amount_snapshot: template.amount, from_account_ref_snapshot: template.from_account_ref,
          to_account_ref_snapshot: template.to_account_ref, template_revision_snapshot: template.revision };
        const base = { id: genId(), transfer_id: id, household_id: scope.householdId, budget_id: scope.budgetId, occurrence_date: date,
          skipped: false, from_reflected: false, to_reflected: false, from_balance_as_of: null, to_balance_as_of: null,
          ...snapshot, created_at: new Date().toISOString(), ...previous };
        raw = { ...base, ...(patch.use_current_plan ? { ...snapshot, skipped:false,from_reflected:false,to_reflected:false,from_balance_as_of:null,to_balance_as_of:null } : {}),
          ...Object.fromEntries(Object.entries(patch).filter(([key]) => key !== "use_current_plan")), revision: (previous?.revision ?? 0)+1, updated_at:new Date().toISOString() };
        templateRaw = template;
      } else {
        const result = await supabase.rpc("save_planned_account_transfer_occurrence", { p_household_id: scope.householdId, p_budget_id: scope.budgetId,
          p_transfer_id:id,p_occurrence_date:date,p_expected_template_revision:expectedTemplateRevision,p_expected_revision:expectedRevision,p_patch:patch });
        if (result.error) throw new Error(result.error.message);
        raw = result.data?.occurrence; templateRaw = result.data?.transfer;
      }
      const saved = normalizePlannedTransferOccurrence(raw), template = normalizePlannedTransfer(templateRaw);
      if (saved.transfer_id !== id || saved.occurrence_date !== date || saved.household_id !== scope.householdId || saved.budget_id !== scope.budgetId
        || saved.revision <= (expectedRevision ?? 0) || template.id !== id || template.household_id !== scope.householdId || template.budget_id !== scope.budgetId
        || template.revision < expectedTemplateRevision || Object.entries(patch).some(([key,value]) => key !== "use_current_plan" && saved[key as keyof PlannedTransferOccurrence] !== value))
        throw new Error("The transfer adjustment could not be verified. Refresh before trying again.");
      if (!current()) throw new Error("The household changed. Reopen planned transfers.");
      setPlannedAccountTransfers(previous => mergePlannedTransferRows(previous,[template]));
      setPlannedTransferOccurrences(previous => mergePlannedTransferRows(previous,[saved]));
      return saved;
    }), [plannedTransferMutation,demoMode,plannedAccountTransfers,plannedTransferOccurrences]);

  // One shared read-only engine per financial revision; dated reads refresh lazily.
  const financialProjectionSnapshot = useMemo(() => ({
          settings,
          bills,
          overrides,
          billDateMoves,
          transactions,
          deletedTransactions,
          incomes,
          goals,
          extraPayments,
          decisions,
          accounts,
          connectedBankAccounts,
          transactionAccountIdentities,
          pendingBankTransactions,
          pendingPlanMatches,
          plannedAccountTransfers, plannedTransferOccurrences,
        }), [
      settings,
      bills,
      overrides,
      billDateMoves,
      transactions,
      deletedTransactions,
      incomes,
      goals,
      extraPayments,
      decisions,
      accounts,
      connectedBankAccounts,
      transactionAccountIdentities,
      pendingBankTransactions,
      pendingPlanMatches,
      plannedAccountTransfers, plannedTransferOccurrences,
      householdTimeZone,
    ]);
  const financialProjection = useMemo(
    () => createFinancialProjectionReader(financialProjectionSnapshot, { now: () => new Date(), timeZone: householdTimeZone }),
    [financialProjectionSnapshot, householdTimeZone],
  );
  const getAccountForecast = useCallback((ref: ForecastAccountRef, month: number, year: number): AccountForecastResult => {
    if (!plannedTransfersReady || plannedTransfersError) return { account: forecastAccounts.find(row=>row.ref===resolveForecastAccountReference(ref,forecastAccounts)) ?? null,
      days:[],unassigned:[],complete:false,unavailableReason:plannedTransfersError ?? "Loading this household's planned transfers…",estimatedInterest:0,lowestBalance:null,endingBalance:null };
    return buildAccountForecast({ ref, month, year, snapshot: financialProjectionSnapshot, accounts: forecastAccounts, getEvents: financialProjection.getUnanchoredCashEvents });
  }, [financialProjectionSnapshot, forecastAccounts, financialProjection,plannedTransfersReady,plannedTransfersError]);
  const getPlannedTransferIssues = useCallback((month: number, year: number, ref?: ForecastAccountRef | null) => {
    const canonical = ref ? resolveForecastAccountReference(ref,forecastAccounts) : null;
    return financialProjection.getPlannedTransferIssues(month,year).filter(issue => !ref || issue.accountRefs.some(raw => raw === ref || resolveForecastAccountReference(raw,forecastAccounts) === canonical));
  }, [financialProjection,forecastAccounts]);
  const getForecastPlanCoverage = useCallback((month: number, year: number, ref?: ForecastAccountRef | null): ForecastPlanCoverage => {
    const canonical = ref ? resolveForecastAccountReference(ref,forecastAccounts) : null;
    const account = canonical ? forecastAccounts.find(row=>row.ref===canonical) : undefined;
    const startDate = account?.asOfDate ?? localDateInTimeZone(new Date(),householdTimeZone);
    const endDate = `${year}-${String(month+1).padStart(2,"0")}-${String(new Date(Date.UTC(year,month+1,0)).getUTCDate()).padStart(2,"0")}`;
    return forecastPlanCoverageForRange({snapshot:financialProjectionSnapshot,accounts:forecastAccounts,startDate,endDate,getEvents:financialProjection.getUnanchoredCashEvents});
  }, [forecastAccounts,householdTimeZone,financialProjectionSnapshot,financialProjection]);
  const previewTransactionSafetyStop = useCallback((transaction: Omit<Transaction, "id"> | Transaction, existingId?: string) => {
    const existing = existingId ? transactions.find(item => item.id === existingId) : undefined;
    if (existing?.linked_plan_type === "goal" && goals.some(goal => goal.id === existing.linked_plan_id && goal.goal_type === "planned_expense")) {
      return previewBucketPurchase({ snapshot: financialProjectionSnapshot, bucketId: existing.linked_plan_id!, transaction: { ...transaction, id: existingId! }, now: new Date(), timeZone: householdTimeZone });
    }
    return previewCanonicalTransactionSafetyStop({ snapshot: financialProjectionSnapshot, transaction, existingId, now: new Date(), timeZone: householdTimeZone });
  }, [financialProjectionSnapshot, householdTimeZone, transactions, goals]);
  const previewBucketPurchaseSafetyStop = useCallback((bucketId: string, transaction: Omit<Transaction, "id"> | Transaction) =>
    previewBucketPurchase({ snapshot: financialProjectionSnapshot, bucketId, transaction, now: new Date(), timeZone: householdTimeZone }),
    [financialProjectionSnapshot, householdTimeZone]);
  const previewBucketBudgetSafetyStop = useCallback((goal: Goal) =>
    previewBucketBudget({ snapshot: financialProjectionSnapshot, goal, now: new Date(), timeZone: householdTimeZone }),
    [financialProjectionSnapshot, householdTimeZone]);
  const {
    getOverride,
    getAmount,
    getPaidAmount,
    getCustomDueDay,
    getBillOccurrencesInMonth,
    getBillOccurrenceAmount,
    getBillMonthlyTotal,
    getBillEffectiveMonthlyTotal,
    getMonthlyBills,
    getDebtMonthSettlements,
    getDebtSourceCommitment,
    getExtraPayment,
    getDebtPlanForMonth,
    getDebtPayoffMonths,
    getRemainingDebtPlanForMonth,
    getMonthlyIncome,
    getIncomeOccurrencesInMonth,
    getCashFlow,
    debtSourceCommitments,
  } = financialProjection;
  // Keep performance telemetry in the app, outside the shared pure engine.
  const getDailyBalances = useCallback(
    (month: number, year: number): DailyBalance[] => {
      const started = Date.now();
      const result = financialProjection.getDailyBalances(month, year);
      const durationMs = Date.now() - started;
      if (durationMs >= 50) {
        void recordDiagnostic(user?.id, {
          eventType: "performance",
          operation: "forecast",
          platform: diagnosticPlatform(),
          durationMs,
        }).catch(() => undefined);
      }
      return result;
    },
    [financialProjection, user?.id],
  );

  // ─── Overrides ────────────────────────────────────────────────────────────────

  const upsertOverride = useCallback(
    async (billId: string, month: number, year: number, patch: MonthlyOverridePatch, retry?: "dialog") => {
      if (!user) return;
      assertCanEditHousehold("update a monthly bill");
      const intent = createMonthlyOverrideWriteIntent(billId, month, year, patch);
      if (demoMode) {
        await persistMonthlyOverrideWriteIntent(intent);
        return;
      }
      const saveStarted = Date.now();
      const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
        await persistMonthlyOverrideWriteIntent(intent);
        void recordDiagnostic(intent.userId, {
          eventType: "performance", operation: "amount_save", platform: diagnosticPlatform(),
          durationMs: Date.now() - saveStarted,
        }).catch(() => undefined);
      }, retry ?? persist);
      await persist();
    },
    [
      user,
      demoMode,
      assertCanEditHousehold,
      createMonthlyOverrideWriteIntent,
      persistMonthlyOverrideWriteIntent,
      runTrackedFinancialMutation,
    ]
  );

  const setPaidAmount = useCallback(
    async (billId: string, month: number, year: number, amount: number, paidDate?: string) => {
      const prevPaid = overridesRef.current.find(o => o.bill_id === billId && o.month === month && o.year === year)?.paid_amount ?? 0;
      const cleanAmount = Math.max(0, amount);
      const patch = cleanAmount <= 0.005
        ? { paid_amount: 0, actual_amount: undefined, paid_date: undefined }
        : { paid_amount: cleanAmount, ...(paidDate ? { paid_date: paidDate, actual_amount: undefined } : {}) };
      const delta = cleanAmount - prevPaid;
      const bill = bills.find(b => b.id === billId);
      const nextBalance = bill?.is_debt ? Math.max(0, bill.balance - delta) : undefined;
      if (demoMode) {
        await upsertOverride(billId, month, year, patch);
        if (bill?.is_debt && nextBalance !== undefined && delta !== 0) {
          setBills(prev => reorderDebtPriorities(
            prev.map(b => b.id === billId ? { ...b, balance: nextBalance } : b)
          ));
        }
        return;
      }
      if (!user) return;
      if (bill?.is_debt && Math.abs(delta) > 0.005) {
        // The override and principal balance are two different rows. Until the
        // database exposes one transactional RPC for both, do not claim this
        // direct edit saved after only one of those writes. Review Center's
        // debt-payment workflow is already atomic and remains available.
        throw new Error(
          "Record or match this debt payment in Activity so the payment and debt balance save together. No change was applied.",
        );
      }
      await upsertOverride(billId, month, year, patch);
    },
    [upsertOverride, bills, user, demoMode]
  );

  const setCustomAmount = useCallback(
    async (billId: string, month: number, year: number, amount: number | undefined) =>
      upsertOverride(billId, month, year, { custom_amount: amount }),
    [upsertOverride]
  );

  const setCustomDueDay = useCallback(
    async (billId: string, month: number, year: number, day: number | undefined) => {
      const existing = overridesRef.current.find(o => o.bill_id === billId && o.month === month && o.year === year);
      const bill = bills.find(item => item.id === billId);
      const patch: Partial<Omit<MonthlyOverride, "id" | "bill_id" | "month" | "year">> = { custom_due_day: day };
      if (bill && (existing?.actual_amount !== undefined || (existing?.paid_amount ?? 0) > 0.005)) {
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const effectiveDay = Math.min(daysInMonth, day ?? bill.due_day);
        patch.paid_date = dateFromParts(year, month, effectiveDay);
      }
      await upsertOverride(billId, month, year, patch);
    },
    [upsertOverride, bills]
  );

  const setPlannedDebtAmount = useCallback(
    async (billId: string, month: number, year: number, amount: number | undefined) => {
      const bill = bills.find(item => item.id === billId);
      if (!bill?.is_debt) throw new Error("Only debt payments can have a Forecast amount.");
      const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
      const pendingFloor = debtSourceCommitments
        .filter(commitment => commitment.state === "pending"
          && commitment.sourceBillId === billId
          && commitment.date.startsWith(monthPrefix))
        .reduce((maximum, commitment) => Math.max(maximum, commitment.amount), 0);
      const validationError = amount === undefined ? undefined : plannedDebtAmountError(amount, pendingFloor);
      if (validationError) {
        throw new Error(validationError);
      }
      await upsertOverride(billId, month, year, {
        planned_debt_amount: amount === undefined ? undefined : roundMoney(amount),
      });
    },
    [bills, debtSourceCommitments, upsertOverride],
  );

  // ─── Bill scheduling helpers ──────────────────────────────────────────────────

  const getBillDateMoveForOccurrence = useCallback(
    (billId: string, fromDate: string): BillDateMove | undefined =>
      resolveBillDateMoves(billId, billDateMoves, bills.find(bill => bill.id === billId))
        .find(move => move.from_date === fromDate || move.to_date === fromDate),
    [billDateMoves, bills]
  );

  const getBillDateMovesForMonth = useCallback(
    (month: number, year: number): BillDateMove[] => {
      const key = monthKey(year, month);
      return billDateMoves.filter(move => move.from_date.startsWith(key) || move.to_date.startsWith(key));
    },
    [billDateMoves]
  );

  const saveBillOccurrenceException = useCallback(async (
    billId: string,
    fromDate: string,
    patch: Pick<BillDateMove, "to_date" | "custom_amount" | "is_skipped">,
  ) => {
    if (!user) return;
    assertCanEditHousehold("change a bill occurrence");
    const invokingUserId = user.id;
    const invokingScope = householdScopeRef.current ? { ...householdScopeRef.current } : null;
    const invokingHouseholdId = invokingScope?.householdId ?? null;
    const invokingScopeKey = `${invokingUserId}:${invokingHouseholdId ?? "personal"}`;
    const invokingLoadRequestId = loadRequestRef.current;
    const invocationIsCurrent = () => (
      financialDataUserIdRef.current === invokingUserId
      && loadRequestRef.current === invokingLoadRequestId
      && `${financialDataUserIdRef.current}:${householdScopeRef.current?.householdId ?? "personal"}` === invokingScopeKey
    );
    const requestedFrom = fromDate.slice(0, 10);
    const bill = bills.find(item => item.id === billId);
    const resolvedMove = resolveBillDateMoves(billId, billDateMovesRef.current, bill)
      .find(move => move.from_date === requestedFrom || move.to_date === requestedFrom);
    // Edit the terminal edge of an existing legacy chain in one scoped write.
    // Replacing its root would leave the intermediate row as a phantom payment.
    const cleanFrom = resolvedMove?.edit_from_date ?? requestedFrom;
    const cleanTo = patch.to_date.slice(0, 10);
    const previous = billDateMovesRef.current;
    const previousOverrides = overridesRef.current;
    const existing = billDateMovesRef.current.find(move => move.bill_id === billId && move.from_date === cleanFrom);
    const nextMove: BillDateMove = existing
      ? { ...existing, ...patch, to_date: cleanTo, move_reason: "manual" }
      : { id: genId(), bill_id: billId, from_date: cleanFrom, ...patch, to_date: cleanTo, move_reason: "manual", created_at: new Date().toISOString() };
    const next = existing
      ? billDateMovesRef.current.map(move => move.id === existing.id ? nextMove : move)
      : [...billDateMovesRef.current, nextMove];
    billDateMovesRef.current = next;
    setBillDateMoves(next);
    const nextOverrides = existing?.to_date === cleanTo
      ? overridesRef.current
      : moveSettledBillOverrideDate(
        overridesRef.current,
        billId,
        resolvedMove?.from_date ?? cleanFrom,
        existing?.to_date ?? cleanFrom,
        cleanTo,
      );
    overridesRef.current = nextOverrides;
    setOverrides(nextOverrides);
    writeStoredBillDateMoves(invokingUserId, next, invokingHouseholdId);
    if (demoMode) {
      markSaveCompleted();
      return;
    }
    const saveOperationId = markSaveStarted();
    try {
      const saved = await enqueueMutationByKey(
        billWriteQueuesRef.current,
        `occurrence:${billId}:${cleanFrom}`,
        () => upsertBillDateMoveRow(nextMove, invokingUserId, invokingScope),
      );
      if (saved.error) throw new Error(`Change bill occurrence: ${saved.error.message}`);
      if (!invocationIsCurrent()) return;
      const savedMove = normalizeBillDateMoveRow(saved.data);
      const finalMoves = billDateMovesRef.current.map(move => {
        if (move.bill_id !== savedMove.bill_id || move.from_date !== savedMove.from_date) return move;
        const stillCurrent = move.to_date === nextMove.to_date
          && Object.is(move.custom_amount, nextMove.custom_amount)
          && move.is_skipped === nextMove.is_skipped;
        return stillCurrent ? savedMove : move;
      });
      billDateMovesRef.current = finalMoves;
      setBillDateMoves(finalMoves);
      writeStoredBillDateMoves(invokingUserId, finalMoves, invokingHouseholdId);
      markSaveCompleted(saveOperationId);
    } catch (error) {
      if (!invocationIsCurrent()) return;
      const current = billDateMovesRef.current.find(move => move.bill_id === billId && move.from_date === cleanFrom);
      if (current?.to_date === cleanTo
          && Object.is(current.custom_amount, nextMove.custom_amount)
          && current.is_skipped === nextMove.is_skipped) {
        billDateMovesRef.current = previous;
        setBillDateMoves(previous);
        overridesRef.current = previousOverrides;
        setOverrides(previousOverrides);
        writeStoredBillDateMoves(invokingUserId, previous, invokingHouseholdId);
      }
      markSaveFailed(error, () => saveBillOccurrenceException(billId, fromDate, patch), saveOperationId);
      throw error;
    }
  }, [user, bills, demoMode, markSaveStarted, markSaveCompleted, markSaveFailed, assertCanEditHousehold]);

  const moveBillOccurrence = useCallback(
    async (billId: string, fromDate: string, toDate: string) => {
      const bill = bills.find(item => item.id === billId);
      if (!bill) throw new Error("Bill not found.");
      if (billOccurrenceMoveConflicts(bill, fromDate, toDate, billDateMovesRef.current)) {
        throw new Error("That date already has another payment in this series. Choose a different date.");
      }
      const existing = resolveBillDateMoves(billId, billDateMovesRef.current, bill)
        .find(move => move.from_date === fromDate.slice(0, 10) || move.to_date === fromDate.slice(0, 10));
      await saveBillOccurrenceException(billId, fromDate, {
        to_date: toDate,
        custom_amount: existing?.custom_amount,
        is_skipped: false,
      });
    },
    [bills, saveBillOccurrenceException],
  );

  const setBillOccurrenceAmount = useCallback(
    async (billId: string, occurrenceDate: string, amount: number | undefined) => {
      const cleanDate = occurrenceDate.slice(0, 10);
      const bill = bills.find(item => item.id === billId);
      const existing = resolveBillDateMoves(billId, billDateMovesRef.current, bill)
        .find(move => move.from_date === cleanDate || move.to_date === cleanDate);
      const originalDate = existing?.from_date ?? cleanDate;
      await saveBillOccurrenceException(billId, originalDate, {
        to_date: existing?.to_date ?? cleanDate,
        custom_amount: amount === undefined
          ? existing && existing.edit_from_date !== existing.from_date && existing.custom_amount !== undefined
            ? bill?.amount : undefined
          : Math.max(0, amount),
        is_skipped: false,
      });
    },
    [bills, saveBillOccurrenceException],
  );

  const skipBillOccurrence = useCallback(
    async (billId: string, occurrenceDate: string) => {
      const cleanDate = occurrenceDate.slice(0, 10);
      const existing = resolveBillDateMoves(billId, billDateMovesRef.current, bills.find(item => item.id === billId))
        .find(move => move.from_date === cleanDate || move.to_date === cleanDate);
      await saveBillOccurrenceException(billId, existing?.from_date ?? cleanDate, {
        to_date: existing?.to_date ?? cleanDate,
        custom_amount: existing?.custom_amount,
        is_skipped: true,
      });
    },
    [bills, saveBillOccurrenceException],
  );

  const endBillSeriesBeforeOccurrence = useCallback(async (billId: string, occurrenceDate: string) => {
    const bill = bills.find(item => item.id === billId);
    if (!bill) throw new Error("Bill not found.");
    const selectedDate = occurrenceDate.slice(0, 10);
    const existingException = resolveBillDateMoves(billId, billDateMovesRef.current, bill)
      .find(move => move.from_date === selectedDate || move.to_date === selectedDate);
    const cleanDate = existingException?.from_date ?? selectedDate;
    const endDate = billSeriesEndDateBefore(cleanDate);
    if (!endDate) throw new Error("Choose a valid occurrence date.");
    await updateBill({ ...bill, end_date: endDate }, ["end_date"], { end_date: bill.end_date });
  }, [bills, updateBill]);

  const removeBillOccurrenceMove = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("restore a bill date");
    const invokingUserId = user.id;
    const invokingHouseholdId = householdScopeRef.current?.householdId ?? null;
    const invokingLoadRequestId = loadRequestRef.current;
    const invocationIsCurrent = () => financialDataUserIdRef.current === invokingUserId
      && loadRequestRef.current === invokingLoadRequestId
      && (householdScopeRef.current?.householdId ?? null) === invokingHouseholdId;
    const previous = billDateMovesRef.current;
    const previousOverrides = overridesRef.current;
    const existing = previous.find(move => move.id === id);
    const resolvedMove = existing ? resolveBillDateMoves(existing.bill_id, previous, bills.find(bill => bill.id === existing.bill_id))
      .find(move => move.source_dates.includes(existing.from_date)) : undefined;
    const sourceDates = resolvedMove?.source_dates ?? (existing ? [existing.from_date] : []);
    const next = previous.filter(move => !existing || move.bill_id !== existing.bill_id || !sourceDates.includes(move.from_date));
    billDateMovesRef.current = next;
    setBillDateMoves(next);
    if (existing) {
      const nextOverrides = moveSettledBillOverrideDate(
        overridesRef.current,
        existing.bill_id,
        resolvedMove?.from_date ?? existing.from_date,
        resolvedMove?.to_date ?? existing.to_date,
        resolvedMove?.from_date ?? existing.from_date,
      );
      overridesRef.current = nextOverrides;
      setOverrides(nextOverrides);
    }
    writeStoredBillDateMoves(user.id, next, householdScopeRef.current?.householdId);
    if (demoMode || !existing) {
      markSaveCompleted();
      return;
    }
    const saveOperationId = markSaveStarted();
    try {
      // One scoped statement restores every edge of this one occurrence's
      // chain, never a sibling occurrence or another household's records.
      const removed = await enqueueMutationByKeys(billWriteQueuesRef.current,
        sourceDates.map(date => `occurrence:${existing.bill_id}:${date}`), async () => {
          let removeQuery = supabase.from("bill_date_moves").delete()
            .eq("bill_id", existing.bill_id).in("from_date", sourceDates);
          removeQuery = invokingHouseholdId
            ? removeQuery.eq("household_id", invokingHouseholdId)
            : removeQuery.eq("user_id", invokingUserId);
          return await removeQuery;
        });
      if (removed.error) throw new Error(`Restore bill date: ${removed.error.message}`);
      if (!invocationIsCurrent()) return;
      markSaveCompleted(saveOperationId);
    } catch (error) {
      if (!invocationIsCurrent()) throw error;
      billDateMovesRef.current = previous;
      setBillDateMoves(previous);
      overridesRef.current = previousOverrides;
      setOverrides(previousOverrides);
      writeStoredBillDateMoves(user.id, previous, householdScopeRef.current?.householdId);
      markSaveFailed(error, () => removeBillOccurrenceMove(id), saveOperationId);
      throw error;
    }
  }, [user, bills, demoMode, markSaveStarted, markSaveCompleted, markSaveFailed, assertCanEditHousehold]);

  // ─── Snowball / Avalanche ─────────────────────────────────────────────────────

  const runSnowball = useCallback(
    (month: number, year: number, extraAmount: number): SnowballAllocation[] => {
      if (!settings.debtPayoffEnabled) return [];
      const debts = bills.filter(b => b.is_debt && b.balance > 0 && isBillActiveForMonth(b, month, year)).map(b => ({
        id: b.id, name: b.name, balance: b.balance, minimum: getBillMonthlyTotal(b, month, year),
        apr: b.interest_rate, dueDay: b.due_day, included: b.include_in_snowball !== false,
      }));
      const target = orderDebts(debts.filter(d => d.included), settings.paymentMethod)[0];
      const today = new Date();
      const requestedDay = target?.dueDay ?? 1;
      const day = today.getFullYear() === year && today.getMonth() === month && requestedDay < today.getDate()
        ? today.getDate()
        : requestedDay;
      const paymentDate = `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(new Date(year, month + 1, 0).getDate(), day)).padStart(2, "0")}`;
      return allocateSnowballExtra(debts, extraAmount, settings.paymentMethod, paymentDate).allocations;
    },
    [bills, settings.paymentMethod, settings.debtPayoffEnabled, getBillMonthlyTotal]
  );

  const saveExtraPayment = useCallback(async (month: number, year: number, amount: number, allocations: SnowballAllocation[], paymentDate?: string, sources?: SnowballFundingSource[]) => {
    if (!isValidExtraPaymentPlan({ amount, allocations })) {
      throw new Error("Extra payment plans require a positive amount with matching debt allocations.");
    }
    if (!user) return;
    assertCanEditHousehold("save an extra debt payment");
    const existing = extraPayments.find(ep => ep.month === month && ep.year === year);
    const payloadSources = sources ?? (existing
      ? resizeSnowballFundingSources(existing.sources, amount) as SnowballFundingSource[]
      : [{ type: "manual" as const, amount }]);
    const availableDate = latestBucketRemainderAvailableDate(payloadSources);
    if (availableDate && (!paymentDate || paymentDate < availableDate)) {
      throw new Error(`This payment includes bucket money that is not available until ${availableDate}.`);
    }
    const payload = { amount, allocations, payment_date: paymentDate, sources: payloadSources };
    if (demoMode) {
      if (existing) {
        setExtraPayments(prev => prev.map(ep => ep.id === existing.id ? { ...ep, ...payload } : ep));
      } else {
        setExtraPayments(prev => [...prev, { id: genId(), month, year, ...payload }]);
      }
      return;
    }
    const next: ExtraPayment = existing ? { ...existing, ...payload } : { id: genId(), month, year, ...payload };
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("extra_payments").upsert(scopedPayload({ ...next, user_id: user.id }), { onConflict: "id" }),
        existing ? "Update extra payment" : "Add extra payment",
      );
      setExtraPayments(prev => upsertSnowballPlanById(prev, next));
    }, persist);
    await persist();
  }, [user, extraPayments, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  const deleteExtraPayment = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete an extra debt payment");
    const payment = extraPayments.find(item => item.id === id);
    if (hasBucketRemainderFunding(payment?.sources)) {
      throw new Error("Reopen the routed spending bucket before removing this Snowball payment.");
    }
    if (demoMode) {
      setExtraPayments(prev => prev.filter(ep => ep.id !== id));
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await deleteRowIdempotently("extra_payments", id, "Delete extra payment");
      setExtraPayments(prev => prev.filter(ep => ep.id !== id));
    }, persist);
    await persist();
  }, [user, extraPayments, demoMode, assertCanEditHousehold, deleteRowIdempotently, runTrackedFinancialMutation]);

  const applyDebtSnowballPayment = useCallback(async (
    preview: SnowballProjectionResult,
    sources?: SnowballFundingSource[],
    existingPaymentId?: string,
  ) => {
    if (!isValidExtraPaymentPlan({ amount: preview.selectedExtra, allocations: preview.allocations })) {
      throw new Error("Extra payment plans require a positive amount with matching debt allocations.");
    }
    if (!user) return;
    if (!settings.debtPayoffEnabled) throw new Error("Turn on Debt Payoff Plan before applying an automatic debt payment.");
    assertCanEditHousehold("apply a debt snowball payment");
    const [year, monthNumber] = preview.paymentDate.split("-").map(Number);
    const month = monthNumber - 1;
    const existing = existingPaymentId
      ? extraPayments.find(ep => ep.id === existingPaymentId)
      : extraPayments.find(ep => ep.month === month && ep.year === year);
    const paymentId = existing?.id ?? genId();
    const resizedSources = sources ?? (existing
      ? resizeSnowballFundingSources(existing.sources, preview.selectedExtra) as SnowballFundingSource[]
      : [{ type: "manual" as const, amount: preview.selectedExtra }]);
    const availableDate = latestBucketRemainderAvailableDate(resizedSources);
    if (availableDate && preview.paymentDate < availableDate) {
      throw new Error(`This payment includes bucket money that is not available until ${availableDate}.`);
    }
    const payloadSources = markSnowballSourcesPending(resizedSources);

    if (demoMode) {
      const nextPayment: ExtraPayment = {
        id: paymentId, month, year,
        amount: preview.selectedExtra, allocations: preview.allocations,
        payment_date: preview.paymentDate, sources: payloadSources,
      };
      setExtraPayments(prev => upsertSnowballPlanById(prev, nextPayment));
      return;
    }

    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const { data: savedPaymentId, error } = await supabase.rpc("apply_debt_snowball_payment", {
        // A retry sends the same payment id. The RPC locks and updates that row
        // (or the existing household/month row) instead of inserting twice.
        p_payment_id: paymentId,
        p_month: month,
        p_year: year,
        p_amount: preview.selectedExtra,
        p_payment_date: preview.paymentDate,
        p_allocations: preview.allocations,
        p_sources: payloadSources,
        p_household_id: householdScopeRef.current?.householdId ?? null,
        p_apply_now: false,
      });
      if (error) throw new Error(`Apply debt snowball: ${error.message}`);
      const rollover = await supabase.rpc("recalculate_debt_minimum_boosts", { p_household_id: householdScopeRef.current?.householdId ?? null });
      if (rollover.error) throw new Error(`Roll debt minimum: ${rollover.error.message}`);

      const [overrideResult, billsResult] = await Promise.all([
        applyHouseholdSelect(supabase.from("monthly_overrides").select("*"), user.id).eq("month", month).eq("year", year),
        applyHouseholdSelect(supabase.from("bills").select("*"), user.id),
      ]);
      if (overrideResult.error) throw new Error(`Refresh monthly bills: ${overrideResult.error.message}`);
      if (billsResult.error) throw new Error(`Refresh debts: ${billsResult.error.message}`);
      const refreshedOverrides = (overrideResult.data ?? []).map(normalizeMonthlyOverrideRow);

      setBills(reorderDebtPriorities((billsResult.data ?? []).map(normalizeBillRow)));
      setOverrides(prev => [...prev.filter(o => o.month !== month || o.year !== year), ...refreshedOverrides]);
      const nextPayment: ExtraPayment = {
        id: String(savedPaymentId ?? paymentId), month, year,
        amount: preview.selectedExtra, allocations: preview.allocations,
        payment_date: preview.paymentDate, sources: payloadSources,
      };
      setExtraPayments(prev => upsertSnowballPlanById(prev, nextPayment));
    }, persist);
    await persist();
  }, [user, extraPayments, demoMode, applyHouseholdSelect, assertCanEditHousehold, settings.debtPayoffEnabled, runTrackedFinancialMutation]);

  const removeDebtSnowballPayment = useCallback(async (month: number, year: number) => {
    const existing = extraPayments.find(ep => ep.month === month && ep.year === year);
    if (!existing || !user) return;
    assertCanEditHousehold("remove a debt snowball payment");
    if (hasBucketRemainderFunding(existing.sources)) {
      throw new Error("Reopen the routed spending bucket before removing this Snowball payment.");
    }
    if (demoMode) {
      setExtraPayments(prev => prev.filter(ep => ep.id !== existing.id));
      return;
    }
    if (hasPendingSnowballBalanceApply(existing)) {
      await deleteExtraPayment(existing.id);
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const { error } = await supabase.rpc("remove_debt_snowball_payment", { p_month: month, p_year: year, p_household_id: householdScopeRef.current?.householdId ?? null });
      if (error) throw new Error(`Remove debt snowball: ${error.message}`);
      const rollover = await supabase.rpc("recalculate_debt_minimum_boosts", { p_household_id: householdScopeRef.current?.householdId ?? null });
      if (rollover.error) throw new Error(`Restore debt minimum: ${rollover.error.message}`);
      const [overrideResult, billsResult] = await Promise.all([
        applyHouseholdSelect(supabase.from("monthly_overrides").select("*"), user.id).eq("month", month).eq("year", year),
        applyHouseholdSelect(supabase.from("bills").select("*"), user.id),
      ]);
      if (overrideResult.error) throw new Error(`Refresh monthly bills: ${overrideResult.error.message}`);
      if (billsResult.error) throw new Error(`Refresh debts: ${billsResult.error.message}`);
      const refreshedOverrides = (overrideResult.data ?? []).map(normalizeMonthlyOverrideRow);
      setBills(reorderDebtPriorities((billsResult.data ?? []).map(normalizeBillRow)));
      setOverrides(prev => [...prev.filter(o => o.month !== month || o.year !== year), ...refreshedOverrides]);
      setExtraPayments(prev => prev.filter(ep => ep.id !== existing.id));
    }, persist);
    await persist();
  }, [user, extraPayments, deleteExtraPayment, demoMode, applyHouseholdSelect, assertCanEditHousehold, runTrackedFinancialMutation]);

  const repairingAppliedSnowballPlans = useRef(new Set<string>());
  useEffect(() => {
    if (!user || demoMode) return;
    const appliedPlans = extraPayments.filter(payment =>
      !hasPendingSnowballBalanceApply(payment) &&
      payment.allocations.length > 0 &&
      !repairingAppliedSnowballPlans.current.has(payment.id)
    );
    appliedPlans.forEach(payment => {
      repairingAppliedSnowballPlans.current.add(payment.id);
      const preview: SnowballProjectionResult = {
        safeMaximum: payment.amount,
        selectedExtra: payment.amount,
        paymentDate: payment.payment_date ?? `${payment.year}-${String(payment.month + 1).padStart(2, "0")}-01`,
        allocations: payment.allocations.map(allocation => ({
          ...allocation,
          paymentDate: allocation.paymentDate
            ?? payment.payment_date
            ?? `${payment.year}-${String(payment.month + 1).padStart(2, "0")}-01`,
        })),
        months: [],
        payoffOrder: [],
        debtFreeDate: null,
        lowestSixMonthBalance: 0,
      };
      void applyDebtSnowballPayment(
        preview,
        payment.sources ?? [{ type: "manual", amount: payment.amount }],
        payment.id,
      )
        // applyDebtSnowballPayment already retains its stable-id retry closure.
        .catch(() => undefined)
        .finally(() => repairingAppliedSnowballPlans.current.delete(payment.id));
    });
  }, [user, extraPayments, applyDebtSnowballPayment, demoMode]);

  const finalizeBillPayment = useCallback(async (billId: string, month: number, year: number, actualAmount: number, paidDate: string, adjustPlannedAmount = false, retry?: "dialog") => {
    assertCanEditHousehold("finalize a bill payment");
    const bill = bills.find(b => b.id === billId);
    if (!bill) throw new Error("Bill not found");
    const budgeted = getBillMonthlyTotal(bill, month, year);
    const actual = Math.max(0, Number(actualAmount) || 0);
    const requiredDebtAmount = bill.is_debt
      ? (getDebtMonthSettlements(month, year).get(bill.id)?.configuredObligation
        ?? requiredDebtPlanTotal(bill, getBillOccurrencesInMonth(bill, month, year).length))
      : undefined;
    await upsertOverride(billId, month, year, {
      actual_amount: actual,
      paid_amount: actual,
      paid_date: paidDate,
      ...(adjustPlannedAmount && !bill.is_debt && bill.frequency !== "weekly" && bill.frequency !== "biweekly"
        && getBillOccurrencesInMonth(bill, month, year).length === 1
        ? { custom_amount: Math.abs(actual - bill.amount) < 0.005 ? undefined : actual } : {}),
      ...(requiredDebtAmount !== undefined ? { required_debt_amount: requiredDebtAmount } : {}),
    }, retry);
    return { budgeted, actual, surplus: Math.max(0, budgeted - actual) };
  }, [bills, getBillMonthlyTotal, getBillOccurrencesInMonth, getDebtMonthSettlements, upsertOverride, assertCanEditHousehold]);

  // ─── Transactions ─────────────────────────────────────────────────────────────

  const debtRefreshRequestRef = useRef(0);
  const recentChangeUndoLifecycleRef = useRef({ mounted: true, generation: 0 });
  useEffect(() => {
    recentChangeUndoLifecycleRef.current.mounted = true;
    return () => {
      recentChangeUndoLifecycleRef.current.mounted = false;
      recentChangeUndoLifecycleRef.current.generation += 1;
    };
  }, []);

  const refreshDebtRows = useCallback(async () => {
    if (!user || user.id !== userScopeIdRef.current) return;
    const uid = user.id, scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current, request = ++debtRefreshRequestRef.current;
    const current = () => uid === userScopeIdRef.current && generation === financialScopeGenerationRef.current
      && request === debtRefreshRequestRef.current && scope?.householdId === householdScopeRef.current?.householdId
      && scope?.budgetId === householdScopeRef.current?.budgetId;
    const [billRows, transactionRows] = await Promise.all([
      applyHouseholdSelect(supabase.from("bills").select("*"), uid, scope), loadAllTransactions(uid, scope),
    ]);
    if (!current()) return;
    if (billRows.error) throw new Error(`Refresh debts: ${billRows.error.message}`);
    if (transactionRows.error) throw new Error(`Refresh transactions: ${transactionRows.error.message}`);
    const nextBills = reorderDebtPriorities((billRows.data ?? []).map(normalizeBillRow));
    const collections = accountAwareTransactionCollections(transactionRows.data ?? [], transactionAccountIdentitiesRef.current);
    if (!current()) return;
    setBills(nextBills); setTransactions(collections.active); setDeletedTransactions(collections.deleted);
  }, [user, applyHouseholdSelect, loadAllTransactions]);

  const undoRecentChange = useCallback(async (changeId: string) => {
    if (!user || demoMode) throw new Error("Sign in to undo a saved change");
    assertCanEditHousehold("undo a recent change");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(changeId)) {
      throw new Error("Choose a saved change from Recent Changes");
    }
    const uid = user.id, scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current;
    const lifecycleGeneration = recentChangeUndoLifecycleRef.current.generation;
    if (!scope?.householdId || !scope.budgetId) throw new Error("Choose a household and budget first");
    const current = () => recentChangeUndoLifecycleRef.current.mounted
      && recentChangeUndoLifecycleRef.current.generation === lifecycleGeneration
      && userScopeIdRef.current === uid
      && financialScopeGenerationRef.current === generation
      && householdScopeRef.current?.householdId === scope.householdId
      && householdScopeRef.current?.budgetId === scope.budgetId;
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      if (!current()) throw new Error("Your household changed. Open Recent Changes again");
      // React auth refs can lag an SDK account change. Verify the dispatching
      // session, then bind this request to that token rather than global auth.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (!current()) throw new Error("Your household changed. Open Recent Changes again");
      const session = sessionData?.session;
      if (sessionError || !session || session.user.id !== uid || !session.access_token) {
        throw new Error("Your sign-in changed. Open Recent Changes again");
      }
      const { data, error } = await supabase.rpc("undo_recent_change", {
        p_change_id: changeId,
        p_expected_household_id: scope.householdId,
        p_expected_budget_id: scope.budgetId,
      }).setHeader("Authorization", `Bearer ${session.access_token}`);
      if (error) throw new Error(error.message);
      if (!data || data.changeId !== changeId || data.householdId !== scope.householdId
        || data.budgetId !== scope.budgetId || typeof data.undoneAt !== "string" || !Number.isFinite(Date.parse(data.undoneAt))
        || typeof data.inverseChangeId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.inverseChangeId)) {
        throw new Error("Undo could not be verified. Refresh Recent Changes before trying again");
      }
      if (!current()) return;
      // Every supported inverse affects these core collections only. Read the
      // authoritative rows before publishing success; never synthesize an old
      // client snapshot or repaint a household selected during the request.
      const [billRows, incomeRows, goalRows, transactionRows] = await Promise.all([
        applyHouseholdSelect(supabase.from("bills").select("*"), uid, scope),
        applyHouseholdSelect(supabase.from("incomes").select("*"), uid, scope),
        applyHouseholdSelect(supabase.from("goals").select("*"), uid, scope),
        loadAllTransactions(uid, scope),
      ]);
      if (!current()) return;
      for (const result of [billRows, incomeRows, goalRows, transactionRows]) {
        if (result.error) throw new Error(`Undo saved, but refreshing your plan failed: ${result.error.message}. Retry to refresh safely`);
      }
      const collections = accountAwareTransactionCollections(transactionRows.data ?? [], transactionAccountIdentitiesRef.current);
      setBills(reorderDebtPriorities((billRows.data ?? []).map(normalizeBillRow)));
      setIncomes((incomeRows.data ?? []).map((row: any) => ({ ...row, amount: Number(row.amount), amount_history: row.amount_history ?? [] })));
      setGoals((goalRows.data ?? []).map(normalizeGoalRow));
      setTransactions(collections.active);
      setDeletedTransactions(collections.deleted);
      void queryClient.invalidateQueries({ queryKey: ["budget-core", uid] });
    }, persist);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, applyHouseholdSelect, loadAllTransactions, queryClient]);

  const syncDebtTransactionsAndRefresh = useCallback(async () => {
    if (!user || demoMode || !canEditHousehold || user.id !== userScopeIdRef.current) return;
    const uid = user.id, scope = householdScopeRef.current, generation = financialScopeGenerationRef.current;
    const synced = await supabase.rpc("sync_due_debt_transactions", {
      p_as_of_date: localDateInTimeZone(new Date(), householdTimeZone), p_household_id: scope?.householdId ?? null,
    });
    if (uid !== userScopeIdRef.current || generation !== financialScopeGenerationRef.current) return;
    if (synced.error) throw new Error(`Sync debt payments: ${synced.error.message}`);
    await refreshDebtRows();
  }, [user, demoMode, canEditHousehold, householdTimeZone, refreshDebtRows]);

  useEffect(() => {
    if (!user || demoMode) return;
    let timer: ReturnType<typeof setTimeout> | undefined, disposed = false;
    const schedule = () => {
      if (disposed) return;
      const now = new Date();
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      timer = setTimeout(() => {
        if (disposed) return;
        void syncDebtTransactionsAndRefresh()
          .catch(error => console.warn("Scheduled debt sync skipped", error instanceof Error ? error.message : error))
          .finally(schedule);
      }, nextDay.getTime() - now.getTime());
    };
    schedule();
    return () => { disposed = true; if (timer) clearTimeout(timer); };
  }, [user, syncDebtTransactionsAndRefresh, demoMode]);

  const addTransaction = useCallback(async (tx: Omit<Transaction, "id">) => {
    if (!user) throw new Error("Sign in to add a transaction");
    assertCanEditHousehold("add a transaction");
    const nt: Transaction = { ...tx, id: genId() };
    if (demoMode) {
      setTransactions(prev => [...prev, nt]);
      return nt.id;
    }
    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("transactions").upsert(scopedPayload({ ...nt, user_id: user.id }), { onConflict: "id" }),
        "Add transaction",
      );
      setTransactions(prev => [...prev.filter(item => item.id !== nt.id), nt]);
      if (nt.linked_bill_id || nt.debt_applied_bill_id) await syncDebtTransactionsAndRefresh();
      return nt.id;
    }, persist);
    return persist();
  }, [user, accounts, syncDebtTransactionsAndRefresh, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  const updateTransaction = useCallback(async (tx: Transaction) => {
    if (!user) return;
    assertCanEditHousehold("update a transaction");
    const existing = transactions.find(item => item.id === tx.id);
    if (existing && (existing.source === "plaid" || existing.plaid_account_id)
      && ((tx.plaid_account_id ?? null) !== (existing.plaid_account_id ?? null) || (tx.forecast_account_ref ?? null) !== (existing.forecast_account_ref ?? null) || (tx.account_id ?? null) !== (existing.account_id ?? null)))
      throw new Error("The account of a bank transaction cannot be changed.");
    const purchaseBucket = goals.find(goal => goal.id === existing?.linked_plan_id && existing?.linked_plan_type === "goal" && goal.goal_type === "planned_expense");
    if (existing && purchaseBucket) {
      if (tx.linked_bill_id || tx.transfer_group_id || tx.amount >= 0) throw new Error("Remove this purchase from its bucket before changing its transaction type");
      if ((tx.account_id ?? null) !== (existing.account_id ?? null) || (tx.forecast_account_ref ?? null) !== (existing.forecast_account_ref ?? null))
        throw new Error("Remove this purchase from its bucket before changing its account.");
      const payload = { amount: tx.amount, date: tx.date, category: tx.category, note: tx.note, account_id: tx.account_id ?? null, forecast_account_ref: tx.forecast_account_ref ?? null };
      const delta = Math.abs(tx.amount) - bucketPurchaseAllocation(existing, purchaseBucket.id);
      if (delta > bucketAvailability(purchaseBucket, heldByBucket).available + 0.005) throw new Error("Adjust the bucket budget before increasing this purchase");
      if (demoMode) {
        setTransactions(previous => previous.map(item => item.id === tx.id ? bucketPurchaseTransaction(tx, purchaseBucket) : item));
        setGoals(previous => previous.map(goal => goal.id === purchaseBucket.id ? { ...goal, current_amount: roundMoney(goal.current_amount + delta) } : goal));
        return;
      }
      const scope = householdScopeRef.current;
      const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
        const result = await bucketPurchaseRpc("update_bucket_purchase", { p_transaction_id: tx.id, p_bucket_id: purchaseBucket.id, p_expected_amount: existing.amount, p_transaction: payload }, tx.id, purchaseBucket.id);
        if (userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId) {
          setTransactions(previous => previous.map(item => item.id === tx.id ? result.transaction : item));
          setGoals(previous => previous.map(goal => goal.id === result.goal.id ? result.goal : goal));
        }
      }, persist);
      await persist(); return;
    }
    assertUnallocatedEdit(existing, tx);
    const editedTransaction: Transaction = { ...tx, user_edited_at: new Date().toISOString() };
    const applyOptimisticEdit = () => {
      setTransactions(prev => prev.map(item => item.id === tx.id ? editedTransaction : item));
    };
    applyOptimisticEdit();
    if (demoMode) return;
    const editToken = genId();
    transactionEditTokensRef.current.set(tx.id, editToken);
    const persist: () => Promise<void> = () => enqueueMutationByKey(transactionWriteQueuesRef.current, tx.id, () => runTrackedFinancialMutation(async () => {
      if (transactionEditTokensRef.current.get(tx.id) !== editToken) return;
      applyOptimisticEdit();
      try {
        // "No debt" must serialize null for ordinary manual payments. Keep
        // confirmed/imported links intact when an editor omits that field.
        const linkedBillId = editedTransaction.linked_bill_id
          ?? ((existing?.source === "plaid" || existing?.import_hash || existing?.review_status === "matched") ? existing?.linked_bill_id : null);
        const persisted = await supabase.from("transactions")
          .update({ ...editedTransaction, linked_bill_id: linkedBillId ?? null })
          .eq("id", tx.id)
          .select("*")
          .single();
        if (persisted.error) throw new Error(`Update transaction: ${persisted.error.message}`);
        const savedTransaction = normalizeTransactionRow(persisted.data);
        const debtSyncRequired = Boolean(editedTransaction.linked_bill_id || existing?.linked_bill_id || existing?.debt_applied_bill_id);
        if (debtSyncRequired) await syncDebtTransactionsAndRefresh();
        if (transactionEditTokensRef.current.get(tx.id) === editToken) {
          // The sync refresh contains newer applied-debt metadata than this
          // pre-sync save response, including a completed "No debt" removal.
          if (!debtSyncRequired) setTransactions(prev => prev.map(item => item.id === tx.id ? savedTransaction : item));
          transactionEditTokensRef.current.delete(tx.id);
        }
      } catch (error) {
        if (existing) {
          setTransactions(prev => prev.map(item =>
            item.id === existing.id && item.user_edited_at === editedTransaction.user_edited_at ? existing : item
          ));
        }
        throw error;
      }
    }, persist));
    await persist();
  }, [user, heldByBucket, transactions, goals, syncDebtTransactionsAndRefresh, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const refreshBillMatchData = useCallback(async () => {
    if (!user || demoMode) return;
    const [transactionRows, overrideRows, goalRows, decisionRows] = await Promise.all([
      loadAllTransactions(user.id),
      applyHouseholdSelect(supabase.from("monthly_overrides").select("*"), user.id),
      applyHouseholdSelect(supabase.from("goals").select("*"), user.id),
      applyHouseholdSelect(supabase.from("decisions").select("*"), user.id),
    ]);
    if (transactionRows.error) throw new Error(`Refresh matched transaction: ${transactionRows.error.message}`);
    if (overrideRows.error) throw new Error(`Refresh matched bill: ${overrideRows.error.message}`);
    if (goalRows.error) throw new Error(`Refresh planned expense: ${goalRows.error.message}`);
    if (decisionRows.error) throw new Error(`Refresh calendar plan: ${decisionRows.error.message}`);
    const transactionCollections = accountAwareTransactionCollections(transactionRows.data ?? [], transactionAccountIdentitiesRef.current);
    setTransactions(transactionCollections.active);
    setDeletedTransactions(transactionCollections.deleted);
    const nextOverrides = (overrideRows.data ?? []).map(normalizeMonthlyOverrideRow);
    overridesRef.current = nextOverrides;
    setOverrides(nextOverrides);
    setGoals((goalRows.data ?? []).map((goal: any) => ({
      ...goal,
      target_amount: Number(goal.target_amount),
      current_amount: Number(goal.current_amount),
      goal_type: goal.goal_type ?? (Number(goal.current_amount) < 0 ? "planned_expense" : "savings"),
    })));
    setDecisions((decisionRows.data ?? []).map((decision: any) => ({
      ...decision,
      scenario: decision.scenario ?? {},
      result: decision.result ?? {},
    })));
  }, [user, demoMode, applyHouseholdSelect, loadAllTransactions]);

  const autoApprovalMounted = useRef(false);
  const autoMatchingTransactionIds = useMemo(() => matchingPostedIds(
    canEditHousehold && !demoMode && !loadError && !accountForecastError && !saveError ? pendingPlanMatches : [],
    userId ?? "",
  ), [canEditHousehold, demoMode, loadError, accountForecastError, saveError, pendingPlanMatches, userId]);
  useEffect(() => {
    autoApprovalMounted.current = true;
    return () => { autoApprovalMounted.current = false; };
  }, []);

  useEffect(() => {
    const householdId = activeHousehold?.householdId, budgetId = activeHousehold?.budgetId;
    if (!userId || !householdId || !budgetId || demoMode || !canEditHousehold
      || !startupCoreReady || !accountForecastReady || accountForecastError || !loaded.current
      || activeSaveOperationsRef.current.size || failedSaveOperationsRef.current.size
      || knownNetworkStatus() === false) return;
    const generation = financialScopeGenerationRef.current;
    const sameScope = () => autoApprovalMounted.current && generation === financialScopeGenerationRef.current
      && userId === userScopeIdRef.current && userId === financialDataUserIdRef.current
      && householdId === householdScopeRef.current?.householdId && budgetId === householdScopeRef.current?.budgetId
      && canEditHouseholdPlan(householdScopeRef.current.role);
    if (!sameScope() || autoApprovalInFlight.current.has(generation) || approvalReloadAfter.current !== null) return;
    if (!pendingPlanMatches.some(link => link.auto_approval_ready && !attemptedAutoMatches.current.has(link.id))) return;
    const work = autoPendingApprovals({
      attemptedIds: attemptedAutoMatches.current,
      userId, pendingPlanMatches, transactions, pendingBankTransactions, bills, goals, forecastAccounts,
      getMonthlyBills, getBillOccurrencesInMonth, getBillOccurrenceAmount, getOverride,
    });
    if (!work.length) return;
    const saveSequence = saveOperationSequenceRef.current;
    const loadRequest = loadRequestRef.current;
    const current = () => sameScope() && saveSequence === saveOperationSequenceRef.current
      && loadRequest === loadRequestRef.current && knownNetworkStatus() !== false;
    autoApprovalInFlight.current.add(generation);
    void submitPendingApprovals(work, { householdId, budgetId }, attemptedAutoMatches.current, current,
      params => {
        if (params.p_eligible === true && typeof params.p_posted_transaction_id === "string") {
          awaitingApprovalRead.current.add(params.p_posted_transaction_id);
        }
        return supabase.rpc("auto_approve_pending_match", params);
      })
      .catch(() => console.warn("Automatic matching could not finish. Check Activity for payments to review."))
      .finally(() => {
        autoApprovalInFlight.current.delete(generation);
        void queryClient.invalidateQueries({ queryKey: ["budget-core", userId, householdId, budgetId] });
        if (!sameScope()) return;
        // Invalidate stale bank reads and wait for a fresh balance before
        // considering the next purchase, including another in the same bucket.
        bankRefreshRequestRef.current += 1;
        approvalReloadAfter.current = ++loadRequestRef.current;
        backgroundRefreshPendingRef.current = loaded.current;
        setLoadRetryNonce(value => value + 1);
      });
  }, [userId, activeHousehold, demoMode, canEditHousehold, startupCoreReady, accountForecastReady,
    accountForecastError, saveStatus, pendingPlanMatches,
    transactions, pendingBankTransactions, bills, goals, forecastAccounts, getMonthlyBills,
    getBillOccurrencesInMonth, getBillOccurrenceAmount, getOverride, queryClient]);

  const demoBucketPurchaseRestores = useRef(new Map<string, Transaction>());
  const demoBucketReplacements = useRef(new Map<string, { manual: Transaction; bank: Transaction }>());
  // A posted debit can use its own reservation, but never another charge’s.
  const availableForBucketPurchase = useCallback((bucket: Goal, transaction: Transaction) => {
    const linked = pendingPlanMatches.find(match => match.target_type === "bucket" && match.target_id === bucket.id
      && match.status === "ready_review"
      && (match.posted_transaction_id ? match.posted_transaction_id === transaction.id : Boolean(match.posted_plaid_transaction_id))
      && (!match.posted_plaid_transaction_id || match.posted_plaid_transaction_id === transaction.plaid_transaction_id));
    const holds = linked
      ? bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions, linked.pending_plaid_transaction_id)
      : heldByBucket;
    return bucketAvailability(bucket, holds);
  }, [heldByBucket, pendingPlanMatches, pendingBankTransactions, transactions]);
  const addBucketPurchase = useCallback(async (input: BucketPurchaseIntent): Promise<string> => {
    if (!user) throw new Error("Sign in to add a purchase");
    assertCanEditHousehold("add a bucket purchase");
    const bucket = goals.find(goal => goal.id === input.bucketId && goal.goal_type === "planned_expense");
    const existing = transactions.find(transaction => transaction.id === input.transactionId);
    if (!bucket || bucket.closed_at || bucket.archived_at) throw new Error("Choose an open spending bucket");
    const transaction: Transaction | undefined = input.transaction
      ? { ...input.transaction, id: input.transactionId, source: "manual" } : existing;
    if (!transaction || transaction.amount >= 0 || !Number.isFinite(transaction.amount)) throw new Error("Choose a money-out transaction");
    const alreadyAdded = existing && bucketPurchaseAllocation(existing, bucket.id) > 0;
    if (!alreadyAdded && Math.abs(transaction.amount) > availableForBucketPurchase(bucket, transaction).available + 0.005) {
      throw new Error("This purchase exceeds the money left. Adjust the bucket budget first");
    }
    if (demoMode) {
      if (alreadyAdded) return existing.id;
      if (existing?.linked_plan_id || existing?.linked_bill_id || existing?.review_status === "matched") throw new Error("This transaction is already assigned");
      demoBucketPurchaseRestores.current.set(transaction.id, transaction);
      setTransactions(previous => [...previous.filter(item => item.id !== transaction.id), bucketPurchaseTransaction(transaction, bucket)]);
      setGoals(previous => previous.map(goal => goal.id === bucket.id ? { ...goal, current_amount: roundMoney(goal.current_amount + Math.abs(transaction.amount)) } : goal));
      return transaction.id;
    }
    const scope = householdScopeRef.current;
    const scopeIsCurrent = () => userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId;
    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      const result = await bucketPurchaseRpc("add_bucket_purchase", { p_bucket_id: bucket.id, p_transaction_id: transaction.id,
        p_expected_amount: Math.abs(transaction.amount), p_expected_date: transaction.date,
        p_new_transaction: input.transaction ? { ...input.transaction, account_id: input.transaction.account_id ?? null } : null }, transaction.id, bucket.id);
      if (scopeIsCurrent()) {
        setTransactions(previous => [...previous.filter(item => item.id !== result.transaction.id), result.transaction]);
        setGoals(previous => previous.map(goal => goal.id === result.goal.id ? result.goal : goal));
      }
      return result.transaction.id;
    }, persist);
    return persist();
  }, [user, availableForBucketPurchase, goals, transactions, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);
  const removeBucketPurchase = useCallback(async (transactionId: string) => {
    if (!user) throw new Error("Sign in to remove a purchase");
    assertCanEditHousehold("remove a bucket purchase");
    const transaction = transactions.find(item => item.id === transactionId);
    const bucket = goals.find(goal => goal.id === transaction?.linked_plan_id && goal.goal_type === "planned_expense");
    if (!transaction || !bucket || bucket.closed_at || bucket.archived_at) throw new Error("Reopen the bucket before removing a purchase");
    if (demoMode) {
      const replacement = demoBucketReplacements.current.get(transaction.id);
      if (replacement) {
        setTransactions(previous => [...previous.filter(item => item.id !== transaction.id && item.id !== replacement.manual.id), replacement.bank, replacement.manual]);
        const delta = bucketPurchaseAllocation(transaction, bucket.id) - bucketPurchaseAllocation(replacement.manual, bucket.id);
        setGoals(previous => previous.map(goal => goal.id === bucket.id ? { ...goal, current_amount: roundMoney(Math.max(0, goal.current_amount - delta)) } : goal));
        demoBucketReplacements.current.delete(transaction.id);
      } else {
        const prior = demoBucketPurchaseRestores.current.get(transaction.id);
        setTransactions(previous => previous.map(item => item.id === transaction.id ? prior ?? { ...item, linked_plan_id: undefined, linked_plan_type: undefined,
          review_status: item.source === "plaid" ? "needs_review" : "legacy_reviewed", review_resolution: undefined, review_allocations: [], matched_occurrence_date: undefined, match_reason: undefined } : item));
        setGoals(previous => previous.map(goal => goal.id === bucket.id ? { ...goal, current_amount: roundMoney(Math.max(0, goal.current_amount - bucketPurchaseAllocation(transaction, bucket.id))) } : goal));
      }
      return;
    }
    const scope = householdScopeRef.current;
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const result = await bucketPurchaseRpc("undo_bucket_purchase", { p_transaction_id: transaction.id, p_bucket_id: bucket.id }, transaction.id, bucket.id);
      if (userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId) {
        await refreshBillMatchData();
        setGoals(previous => previous.map(goal => goal.id === result.goal.id ? result.goal : goal));
      }
    }, persist);
    await persist();
  }, [user, goals, transactions, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, refreshBillMatchData]);

  const matchPendingTransactionToPlan = useCallback(async (
    pendingPlaidTransactionId: string,
    targetType: PendingPlanMatch["target_type"],
    targetId: string,
    occurrenceDate: string,
    plannedAmount: number,
  ) => {
    if (!user) throw new Error("Sign in to match a pending payment");
    assertCanEditHousehold("match a pending payment");
    const pending = pendingBankTransactions.find(item => item.plaid_transaction_id === pendingPlaidTransactionId);
    if (pending && isInferredPendingBankHold(pending)) {
      throw new Error("Your bank has not provided transaction details for this balance hold yet. Match the charge when it appears.");
    }
    const eligibleManualIds = pending && targetType === "manual"
      ? new Set(manualActivityMatchCandidates(transactions, pending.transaction_date, undefined, bills).map(item => item.billId))
      : undefined;
    const target = targetType === "bill"
      ? bills.find(item => item.id === targetId)
      : transactions.find(item => item.id === targetId && eligibleManualIds?.has(item.id));
    if (!pending || !target) throw new Error("Pending payment or matching Activity entry not found");
    if (pending.amount >= 0) throw new Error("Only pending money-out charges can be matched");
    if (targetType === "manual" && "date" in target && target.date.slice(0, 7) !== pending.transaction_date.slice(0, 7)) {
      throw new Error("The manual Activity entry must be in the same month as the pending charge");
    }

    const now = new Date().toISOString();
    const existing = pendingPlanMatches.find(item => item.pending_plaid_transaction_id === pendingPlaidTransactionId);
    if (existing?.target_type === "bucket" && existing.status === "active") throw new Error("Remove the bucket assignment before matching this charge elsewhere.");
    const optimistic: PendingPlanMatch = {
      id: existing?.id ?? genId(),
      pending_plaid_transaction_id: pendingPlaidTransactionId,
      pending_account_id: pending.plaid_account_id,
      target_type: targetType,
      target_id: target.id,
      target_name: "name" in target
        ? target.name
        : target.note?.trim() || target.category || "Manual Activity",
      occurrence_date: occurrenceDate,
      planned_amount: roundMoney(Math.max(0, plannedAmount)),
      pending_amount: roundMoney(Math.abs(pending.amount)),
      pending_transaction_date: pending.transaction_date,
      status: "active",
      created_at: existing?.created_at ?? now,
      updated_at: now,
    };

    if (demoMode) {
      setPendingPlanMatches(previous => [
        ...previous.filter(item => item.pending_plaid_transaction_id !== pendingPlaidTransactionId),
        optimistic,
      ]);
      return;
    }

    const payload = scopedPayload({
      user_id: user.id,
      pending_plaid_transaction_id: optimistic.pending_plaid_transaction_id,
      pending_account_id: optimistic.pending_account_id ?? null,
      target_type: optimistic.target_type,
      target_id: optimistic.target_id,
      target_name: optimistic.target_name,
      occurrence_date: optimistic.occurrence_date,
      planned_amount: optimistic.planned_amount,
      pending_amount: optimistic.pending_amount,
      pending_transaction_date: optimistic.pending_transaction_date,
      status: "active",
      posted_transaction_id: null,
      posted_plaid_transaction_id: null,
      posted_amount: null,
      created_by: user.id,
      updated_at: now,
    });
    if (!payload.household_id) throw new Error("Choose a household before matching this payment");

    const saveOperationId = markSaveStarted();
    try {
      const result = await supabase
        .from("pending_plan_matches")
        .upsert(payload, { onConflict: "household_id,pending_plaid_transaction_id" })
        .select("*")
        .single();
      if (result.error) throw new Error(`Match pending payment: ${result.error.message}`);
      const saved = normalizePendingPlanMatchRow(result.data);
      setPendingPlanMatches(previous => [
        ...previous.filter(item => item.pending_plaid_transaction_id !== pendingPlaidTransactionId),
        saved,
      ]);
      markSaveCompleted(saveOperationId);
    } catch (error) {
      markSaveFailed(error, () => matchPendingTransactionToPlan(
        pendingPlaidTransactionId,
        targetType,
        targetId,
        occurrenceDate,
        plannedAmount,
      ), saveOperationId);
      throw error;
    }
  }, [
    user,
    assertCanEditHousehold,
    pendingBankTransactions,
    bills,
    transactions,
    pendingPlanMatches,
    demoMode,
    scopedPayload,
    markSaveStarted,
    markSaveCompleted,
    markSaveFailed,
  ]);

  const matchPendingTransactionToBill = useCallback((
    pendingPlaidTransactionId: string,
    billId: string,
    occurrenceDate: string,
    plannedAmount: number,
  ) => matchPendingTransactionToPlan(
    pendingPlaidTransactionId,
    "bill",
    billId,
    occurrenceDate,
    plannedAmount,
  ), [matchPendingTransactionToPlan]);

  const matchPendingTransactionToManual = useCallback((
    pendingPlaidTransactionId: string,
    manualTransactionId: string,
  ) => {
    const pending = pendingBankTransactions.find(item => item.plaid_transaction_id === pendingPlaidTransactionId);
    const manual = transactions.find(item => item.id === manualTransactionId);
    if (!pending || !manual) return Promise.reject(new Error("Pending payment or manual Activity entry not found"));
    return matchPendingTransactionToPlan(
      pendingPlaidTransactionId,
      "manual",
      manualTransactionId,
      manual.date,
      Math.abs(manual.amount),
    );
  }, [matchPendingTransactionToPlan, pendingBankTransactions, transactions]);

  const createTransactionForPendingCharge = useCallback(async (
    pendingPlaidTransactionId: string,
    tx: Omit<Transaction, "id">,
  ): Promise<string> => {
    if (!user) throw new Error("Sign in to create a transaction");
    assertCanEditHousehold("create a transaction for this pending charge");
    const pending = pendingBankTransactions.find(
      item => item.plaid_transaction_id === pendingPlaidTransactionId,
    );
    if (pending && isInferredPendingBankHold(pending)) {
      throw new Error("Your bank has not provided transaction details for this balance hold yet. Create an entry from the charge when it appears.");
    }
    if (!pending || pending.amount >= 0) {
      throw new Error("This pending money-out charge is no longer available");
    }
    if (
      tx.amount >= 0
      || tx.transfer_group_id
      || tx.linked_bill_id
      || tx.linked_plan_id
    ) {
      throw new Error("Create a regular expense transaction for this pending charge");
    }
    if (tx.date.slice(0, 7) !== pending.transaction_date.slice(0, 7)) {
      throw new Error("The transaction date must stay in the same month as the pending charge");
    }

    const scope = householdScopeRef.current;
    if (!scope?.householdId || !scope.budgetId) {
      throw new Error("Choose a household before creating this transaction");
    }
    const transactionId = genId();
    const transaction: Transaction = {
      ...tx,
      id: transactionId,
      account_id: tx.account_id,
    };
    const now = new Date().toISOString();
    const optimisticMatch: PendingPlanMatch = {
      id: genId(),
      pending_plaid_transaction_id: pendingPlaidTransactionId,
      pending_account_id: pending.plaid_account_id,
      target_type: "manual",
      target_id: transactionId,
      target_name: transaction.note?.trim() || transaction.category || "Manual Activity",
      occurrence_date: transaction.date,
      planned_amount: roundMoney(Math.abs(transaction.amount)),
      pending_amount: roundMoney(Math.abs(pending.amount)),
      pending_transaction_date: pending.transaction_date,
      status: "active",
      created_at: now,
      updated_at: now,
    };

    if (demoMode) {
      setTransactions(previous => [...previous, transaction]);
      setPendingPlanMatches(previous => [
        ...previous.filter(item => item.pending_plaid_transaction_id !== pendingPlaidTransactionId),
        optimisticMatch,
      ]);
      return transactionId;
    }

    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      const result = await createPendingActivityTransactionAtomically({
        pendingPlaidTransactionId,
        transactionId,
        householdId: scope.householdId,
        budgetId: scope.budgetId!,
        amount: transaction.amount,
        date: transaction.date,
        category: transaction.category,
        note: transaction.note,
        accountId: transaction.account_id,
        forecastAccountRef: transaction.forecast_account_ref ?? undefined,
      });
      const savedTransaction = normalizeTransactionRow(result.transaction);
      const savedMatch = normalizePendingPlanMatchRow(result.pendingMatch);
      setTransactions(previous => [
        ...previous.filter(item => item.id !== savedTransaction.id),
        savedTransaction,
      ]);
      setPendingPlanMatches(previous => [
        ...previous.filter(item => item.pending_plaid_transaction_id !== pendingPlaidTransactionId),
        savedMatch,
      ]);
      return result.transactionId;
    }, persist);
    return persist();
  }, [
    assertCanEditHousehold,
    demoMode,
    pendingBankTransactions,
    runTrackedFinancialMutation,
    user,
  ]);

  const assignPendingBucket = useCallback(async (pendingId: string, bucketId: string | null, removeId?: string) => {
    if (!user) throw new Error("Sign in to assign a pending charge.");
    assertCanEditHousehold("assign a pending charge");
    const pending = pendingBankTransactions.find(item => item.plaid_transaction_id === pendingId);
    if (!pending || !Number.isFinite(pending.amount) || pending.amount >= -0.005 || isInferredPendingBankHold(pending)) {
      throw new Error("Choose a pending purchase with bank details. Refresh Activity if it has posted.");
    }
    const previous = pendingPlanMatches.find(item => item.pending_plaid_transaction_id === pendingId);
    const existing = previous?.status === "active" ? previous : undefined;
    if (previous?.status === "ready_review" || previous?.status === "completed") throw new Error("This purchase has posted. Check Activity.");
    if (existing && existing.target_type !== "bucket") throw new Error("Remove the current match before assigning a bucket.");
    if (bucketId == null && (!existing || existing.id !== removeId)) throw new Error("The assignment changed. Reopen this charge.");
    const bucket = goals.find(goal => goal.id === bucketId);
    if (bucketId != null && (!bucket || !isEligibleSpendingBucketMatch(bucket))) {
      throw new Error("Choose an open spending bucket with money left.");
    }
    const scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current;
    const current = () => financialScopeGenerationRef.current === generation && userScopeIdRef.current === user.id
      && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId;
    const publish = (saved: PendingPlanMatch) => {
      if (!current()) throw new Error("The household changed. Reopen Activity.");
      setPendingPlanMatches(rows => {
        const found = rows.find(item => item.pending_plaid_transaction_id === pendingId);
        if (found && (found.status === "completed" || found.status === "ready_review"
          || (found.updated_at && saved.updated_at && Date.parse(found.updated_at) > Date.parse(saved.updated_at)))) return rows;
        const keep = rows.filter(item => item.pending_plaid_transaction_id !== pendingId);
        return saved.status === "cancelled" ? keep : [...keep, saved];
      });
    };
    const amount = roundMoney(Math.abs(pending.amount));
    const funds = bucket && bucketAvailability(bucket, bucketHolds(pendingPlanMatches, pendingBankTransactions, transactions, pendingId));
    if (funds && funds.held > 0 && amount > funds.available + 0.005) {
      throw new Error("Other pending charges need this money. Choose another bucket or adjust the budget.");
    }
    if (demoMode) {
      const now = new Date().toISOString();
      if (!bucket && existing) publish({ ...existing, status: "cancelled", updated_at: now });
      if (bucket) publish({
        id: existing?.id ?? genId(), pending_plaid_transaction_id: pendingId, pending_account_id: pending.plaid_account_id,
        target_type: "bucket", target_id: bucket.id, target_name: bucket.name,
        occurrence_date: pending.transaction_date, planned_amount: funds!.available,
        pending_amount: amount, pending_transaction_date: pending.transaction_date, status: "active",
        created_at: existing?.created_at ?? now, updated_at: now,
      });
      return;
    }
    if (!scope || !pending.plaid_account_id || user.id !== userScopeIdRef.current
      || activeHousehold?.householdId !== scope.householdId || activeHousehold?.budgetId !== scope.budgetId) {
      throw new Error("Refresh Activity to load this account before assigning a bucket.");
    }
    const save = async () => {
      if (!current()) throw new Error("The household changed. Reopen Activity.");
      const { data, error } = await supabase.rpc("assign_pending_bucket", {
        p_pending_plaid_transaction_id: pendingId, p_bucket_id: bucketId,
        p_household_id: scope.householdId, p_budget_id: scope.budgetId,
        p_pending_amount: amount, p_pending_account_id: pending.plaid_account_id,
        p_pending_date: pending.transaction_date, p_expected_bucket_id: existing?.target_id ?? null,
      });
      if (error) throw new Error(error.message);
      if (!data || !data.id || data.household_id !== scope.householdId || (data.budget_id ?? null) !== scope.budgetId
        || data.pending_plaid_transaction_id !== pendingId || data.target_type !== "bucket"
        || data.target_id !== (bucketId ?? existing?.target_id) || data.status !== (bucketId ? "active" : "cancelled")) {
        throw new Error("Could not confirm this assignment. Refresh Activity before trying again.");
      }
      publish(normalizePendingPlanMatchRow(data));
    };
    const persist = (): Promise<void> => runTrackedFinancialMutation(save, persist);
    await persist();
  }, [user, activeHousehold, assertCanEditHousehold, demoMode, goals, pendingBankTransactions, pendingPlanMatches, transactions, runTrackedFinancialMutation]);

  const matchPendingTransactionToBucket = useCallback((pendingId: string, bucketId: string) =>
    assignPendingBucket(pendingId, bucketId), [assignPendingBucket]);


  const removePendingPlanMatch = useCallback(async (matchId: string) => {
    if (!user) throw new Error("Sign in to remove this pending match");
    assertCanEditHousehold("remove a pending match");
    const existing = pendingPlanMatches.find(item => item.id === matchId);
    if (!existing) return;
    if (existing.target_type === "bucket") return assignPendingBucket(existing.pending_plaid_transaction_id, null, matchId);

    if (demoMode) {
      setPendingPlanMatches(previous => previous.filter(item => item.id !== matchId));
      return;
    }

    const saveOperationId = markSaveStarted();
    try {
      const result = await supabase
        .from("pending_plan_matches")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", matchId);
      if (result.error) throw new Error(`Remove pending match: ${result.error.message}`);
      setPendingPlanMatches(previous => previous.filter(item => item.id !== matchId));
      markSaveCompleted(saveOperationId);
    } catch (error) {
      markSaveFailed(error, () => removePendingPlanMatch(matchId), saveOperationId);
      throw error;
    }
  }, [user, assertCanEditHousehold, pendingPlanMatches, assignPendingBucket, demoMode, markSaveStarted, markSaveCompleted, markSaveFailed]);

  const reconcileTransaction = useCallback(async (rawInput: ReconcileTransactionInput) => {
    if (!user) throw new Error("Sign in to review transactions");
    assertCanEditHousehold("review transactions");
    const transaction = transactions.find(item => item.id === rawInput.transactionId);
    if (!transaction) throw new Error("Transaction not found");
    const matchedIncome = rawInput.resolution === "income"
      ? incomes.find(income => income.id === rawInput.targetId)
      : undefined;
    const early = rawInput.earlyIncome;
    if (early && (!matchedIncome || rawInput.settlement !== "exact" || !rawInput.occurrenceDate
      || rawInput.plannedAmount !== transaction.amount || transaction.date !== early.bankDate
      || matchedIncome.name !== early.incomeName)) {
      throw new Error("The deposit or payday changed. Refresh Review and try again.");
    }
    const input = matchedIncome && !early
      ? {
          ...rawInput,
          occurrenceDate: resolveIncomeMatchOccurrenceDate(
            matchedIncome,
            transaction.date,
            rawInput.occurrenceDate,
          ),
        }
      : rawInput;

    const reviewBucket = input.resolution === "goal"
      ? goals.find(goal => goal.id === input.targetId && goal.goal_type === "planned_expense") : undefined;
    if (reviewBucket && transaction.review_status !== "matched") {
      const { held, available } = availableForBucketPurchase(reviewBucket, transaction);
      if (held > 0 && (Math.abs(transaction.amount) > available + 0.005 || input.settlement !== "partial")) {
        throw new Error("Other pending charges use this bucket. Keep it open and match only the available amount, or increase the budget first.");
      }
    }
    const bucketManual = input.resolution === "manual"
      ? transactions.find(item => item.id === input.targetId && isBucketLinkedManualPurchase(item)) : undefined;
    if (bucketManual) {
      const bucket = goals.find(goal => goal.id === bucketManual.linked_plan_id && goal.goal_type === "planned_expense");
      if (!bucket || bucket.closed_at || bucket.archived_at) throw new Error("Reopen the bucket before matching its purchase");
      const oldAllocation = bucketPurchaseAllocation(bucketManual, bucket.id);
      const amount = Math.abs(transaction.amount);
      if (amount > availableForBucketPurchase(bucket, transaction).available + oldAllocation + 0.005) {
        throw new Error("The posted amount exceeds the bucket budget. Adjust the budget first");
      }
      if (demoMode) {
        demoBucketReplacements.current.set(transaction.id, { manual: bucketManual, bank: transaction });
        setTransactions(previous => previous.filter(item => item.id !== bucketManual.id).map(item => item.id === transaction.id ? bucketPurchaseTransaction({ ...item, note: bucketManual.note || item.note, category: bucketManual.category }, bucket) : item));
        setGoals(previous => previous.map(goal => goal.id === bucket.id ? { ...goal, current_amount: roundMoney(goal.current_amount - oldAllocation + amount) } : goal));
        return;
      }
      const scope = householdScopeRef.current;
      const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
        await bucketPurchaseRpc("replace_bucket_purchase", { p_bank_id: transaction.id, p_manual_id: bucketManual.id,
          p_expected_manual_amount: Math.abs(bucketManual.amount), p_expected_bank_amount: Math.abs(transaction.amount), p_expected_bank_date: transaction.date }, transaction.id, bucket.id);
        if (userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId) {
          await refreshBillMatchData();
          setPendingPlanMatches(previous => previous.filter(match => match.posted_transaction_id !== input.transactionId));
        }
      }, persist);
      await persist(); return;
    }

    if (demoMode) {
      const replacement = early?.manualId ? transactions.find(row => row.id === early.manualId) : undefined;
      if (early?.manualId && (!replacement || replacement.date !== early.manualDate || replacement.amount !== transaction.amount)) {
        throw new Error("The manual income changed. Refresh Review and try again.");
      }
      const eligibleManualIds = input.resolution === "manual"
        ? new Set(manualActivityMatchCandidates(transactions, transaction.date, transaction.id, bills, true, pendingPlanMatches).map(item => item.billId))
        : undefined;
      const manualTarget = input.resolution === "manual"
        ? transactions.find(item => item.id === input.targetId && eligibleManualIds?.has(item.id))
        : undefined;
      const snowballPayment = input.resolution === "snowball"
        ? extraPayments.find(payment =>
          payment.payment_date === input.occurrenceDate
          && payment.allocations.some(allocation => allocation.billId === input.targetId))
        : undefined;
      const snowballDebt = input.resolution === "snowball"
        ? bills.find(bill => bill.id === input.targetId && bill.is_debt)
        : undefined;
      if (input.resolution === "snowball" && (!snowballPayment || !snowballDebt)) {
        throw new Error("Snowball payment not found");
      }
      if (input.resolution === "manual" && !manualTarget) {
        throw new Error("Manual calendar transaction not found");
      }
      if (manualTarget && (Math.abs(transaction.debt_applied_amount ?? 0) > 0 || transaction.debt_applied_bill_id)) {
        throw new Error("This bank transaction already has an applied debt payment. Refresh Review Center before matching");
      }
      const allocation: ReviewAllocation = {
        type: input.resolution === "bill" ? "bill"
          : input.resolution === "income" ? "income"
          : input.resolution === "goal" || input.resolution === "decision" || input.resolution === "manual" ? "planned_expense"
          : input.resolution === "snowball" ? "extra_principal"
          : input.resolution,
        targetId: input.targetId,
        source: input.resolution === "manual" ? "transaction" : undefined,
        ...(early ? { earlyIncome: true } : {}),
        name: input.resolution === "income" ? matchedIncome?.name
          : input.resolution === "snowball" ? snowballDebt?.name
          : input.resolution === "manual" ? manualTarget?.note || manualTarget?.category
          : undefined,
        category: input.resolution === "category" ? input.targetId : undefined,
        amount: Math.abs(transaction.amount),
        plannedAmount: input.plannedAmount,
        occurrenceDate: input.occurrenceDate,
        settlement: input.settlement ?? "regular",
      };
      const allocations = [allocation];
      if (reviewBucket) {
        if (bucketPurchaseAllocation(transaction, reviewBucket.id) > 0) return;
        const actual = Math.abs(transaction.amount);
        const applied = input.settlement === "split" ? Math.min(actual, input.plannedAmount ?? actual) : actual;
        allocation.amount = applied;
        allocation.source = "goal";
        if (actual > applied) allocations.push({ type: "category", category: input.extraCategory, amount: roundMoney(actual - applied) });
        demoBucketPurchaseRestores.current.set(transaction.id, transaction);
        setGoals(previous => previous.map(item => item.id === reviewBucket.id
          ? { ...item, current_amount: roundMoney(item.current_amount + applied) } : item));
      }
      if (replacement) demoManualMatchTargets.current.set(input.transactionId, replacement);
      if (manualTarget) {
        demoManualMatchTargets.current.set(input.transactionId, manualTarget);
        demoManualBankRestore.current.set(input.transactionId, {
          linked_bill_id: transaction.linked_bill_id,
          note: transaction.note,
          debt_applied_amount: transaction.debt_applied_amount,
          debt_applied_bill_id: transaction.debt_applied_bill_id,
          user_edited_at: transaction.user_edited_at,
        });
      }
      setTransactions(previous => previous
        .filter(item => item.id !== replacement?.id && (input.resolution !== "manual" || item.id !== input.targetId))
        .map(item => item.id === input.transactionId ? {
        ...item,
        category: input.resolution === "category" ? input.targetId ?? item.category
          : input.resolution === "transfer" ? "Transfer"
          : input.resolution === "income" ? "Income"
          : input.resolution === "manual" ? manualTarget?.category ?? item.category
          : item.category,
        note: input.resolution === "manual" && manualTarget?.note?.trim()
          ? manualTarget.note
          : item.note,
        debt_applied_amount: input.resolution === "manual"
          ? manualTarget?.debt_applied_amount
          : item.debt_applied_amount,
        debt_applied_bill_id: input.resolution === "manual"
          ? manualTarget?.debt_applied_bill_id
          : item.debt_applied_bill_id,
        linked_bill_id: input.resolution === "bill" ? input.targetId
          : input.resolution === "manual" ? manualTarget?.linked_bill_id : undefined,
        linked_income_id: input.resolution === "income" ? input.targetId : undefined,
        linked_plan_id: input.resolution === "goal" || input.resolution === "decision" ? input.targetId
          : input.resolution === "snowball" ? snowballPayment?.id
          : input.resolution === "manual" ? manualTarget?.id
          : undefined,
        linked_plan_type: input.resolution === "manual" ? "transaction"
          : input.resolution === "goal" || input.resolution === "decision" || input.resolution === "snowball" ? input.resolution
          : undefined,
        matched_occurrence_date: input.occurrenceDate,
        match_confidence: input.resolution === "category" || input.resolution === "transfer" ? undefined : 1,
        match_reason: input.resolution === "bill" ? "confirmed_bill_match"
          : input.resolution === "income" ? "confirmed_income_match"
          : input.resolution === "goal" || input.resolution === "decision" ? "confirmed_plan_match"
          : input.resolution === "snowball" ? "confirmed_snowball_match"
          : input.resolution === "manual" ? "confirmed_manual_match"
          : undefined,
        review_status: input.resolution === "category" ? "categorized" : input.resolution === "transfer" ? "transfer" : "matched",
        review_resolution: input.resolution,
        review_allocations: allocations,
        reviewed_at: new Date().toISOString(),
        user_edited_at: input.resolution === "manual" ? new Date().toISOString() : item.user_edited_at,
      } : item));
      if (input.resolution === "snowball" && snowballDebt) {
        setBills(previous => reorderDebtPriorities(previous.map(bill =>
          bill.id === snowballDebt.id
            ? { ...bill, balance: roundMoney(Math.max(0, bill.balance - Math.abs(transaction.amount))) }
            : bill)));
      }
      return;
    }

    const saveOperationId = markSaveStarted();
    try {
      const result = early
        ? await supabase.rpc("reconcile_early_income", {
          p_transaction_id: input.transactionId,
          p_income_id: input.targetId,
          p_occurrence_date: input.occurrenceDate,
          p_planned_amount: input.plannedAmount,
          p_bank_date: early.bankDate,
          p_income_name: early.incomeName,
          p_skipped: early.skipped,
          p_manual_id: early.manualId ?? null,
          p_manual_date: early.manualDate ?? null,
        })
        : input.resolution === "snowball"
        ? await supabase.rpc("reconcile_snowball_transaction", {
          p_transaction_id: input.transactionId,
          p_debt_id: input.targetId ?? null,
          p_occurrence_date: input.occurrenceDate ?? null,
          p_planned_amount: input.plannedAmount ?? null,
          p_settlement: input.settlement ?? null,
          p_extra_category: input.extraCategory ?? null,
        })
        : input.resolution === "manual"
        ? await supabase.rpc("reconcile_manual_transaction", {
          p_transaction_id: input.transactionId,
          p_manual_transaction_id: input.targetId ?? null,
          p_occurrence_date: input.occurrenceDate ?? null,
          p_planned_amount: input.plannedAmount ?? null,
          p_settlement: input.settlement ?? null,
        })
        : await supabase.rpc("reconcile_transaction", {
          p_transaction_id: input.transactionId,
          p_resolution: input.resolution,
          p_target_id: input.targetId ?? null,
          p_occurrence_date: input.occurrenceDate ?? null,
          p_planned_amount: input.plannedAmount ?? null,
          p_settlement: input.settlement ?? null,
          p_extra_category: input.extraCategory ?? null,
        });
      if (result.error) {
        let recovered = false;
        if (!early && isAlreadyReviewedError(result.error)) {
          // Snowball/manual RPCs can commit before a response is interrupted.
          // Verify the stored decision is exactly the requested decision; a
          // conflicting second review must still fail visibly.
          const stored = await applyHouseholdSelect(supabase.from("transactions").select("*"), user.id)
            .eq("id", input.transactionId)
            .maybeSingle();
          if (stored.error) throw new Error(`Verify reviewed transaction: ${stored.error.message}`);
          if (stored.data) {
            const savedTransaction = normalizeTransactionRow(stored.data);
            recovered = reconciledTransactionMatchesIntent(savedTransaction, input);
            if (recovered) {
              setTransactions(previous => previous.map(item => item.id === savedTransaction.id ? savedTransaction : item));
            }
          }
        }
        if (!recovered) throw new Error(`Review transaction: ${result.error.message}`);
      }
      await refreshBillMatchData();
      if (input.resolution === "snowball") {
        await refreshDebtRows();
      } else if (input.resolution === "bill" && bills.some(bill => bill.id === input.targetId && bill.is_debt)) {
        await syncDebtTransactionsAndRefresh();
      }
      setPendingPlanMatches(previous => previous.filter(match => match.posted_transaction_id !== input.transactionId));
      markSaveCompleted(saveOperationId);
    } catch (error) {
      markSaveFailed(error, () => reconcileTransaction(input), saveOperationId);
      throw error;
    }
  }, [user, availableForBucketPurchase, pendingPlanMatches, assertCanEditHousehold, transactions, incomes, goals, bills, extraPayments, demoMode, applyHouseholdSelect, refreshBillMatchData, refreshDebtRows, syncDebtTransactionsAndRefresh, markSaveStarted, markSaveCompleted, markSaveFailed, runTrackedFinancialMutation]);

  const createSpendingBucketForTransaction = useCallback(async (
    input: CreateSpendingBucketForTransactionInput,
  ): Promise<CreateSpendingBucketForTransactionResult> => {
    if (!user) throw new Error("Sign in to create a spending bucket");
    assertCanEditHousehold("create a spending bucket");
    const transaction = transactions.find(item => item.id === input.transactionId);
    if (!transaction
      || transaction.source !== "plaid"
      || transaction.pending
      || transaction.removed_at
      || transaction.deleted_at) {
      throw new Error("Posted bank transaction was not found.");
    }
    if (transaction.amount >= 0) throw new Error("Only money-out transactions can create a spending bucket.");
    const retryingMatchedGoal = transaction.review_status === "matched"
      && transaction.review_resolution === "goal"
      && transaction.linked_plan_type === "goal"
      && Boolean(transaction.linked_plan_id);
    if (transaction.review_status !== "needs_review" && !retryingMatchedGoal) {
      throw new Error("This transaction has already been reviewed.");
    }

    const valid = validateCreateSpendingBucketMatch({
      name: input.name,
      targetAmount: input.targetAmount,
      targetDate: input.targetDate,
      transactionAmount: transaction.amount,
    });
    if (demoMode && retryingMatchedGoal) {
      const existingGoal = goals.find(item => item.id === transaction.linked_plan_id);
      const existingAllocation = transaction.review_allocations?.find(allocation =>
        allocation.type === "planned_expense" && allocation.targetId === existingGoal?.id
      );
      if (existingGoal
        && existingGoal.goal_type === "planned_expense"
        && existingGoal.name.trim() === valid.name
        && Math.abs(existingGoal.target_amount - valid.targetAmount) < 0.005
        && existingGoal.target_date === valid.targetDate
        && existingAllocation
        && Math.abs(existingAllocation.amount - valid.transactionAmount) < 0.005
        && existingAllocation.settlement === valid.settlement) {
        return {
          goalId: existingGoal.id,
          settlement: valid.settlement,
          appliedAmount: valid.transactionAmount,
          remainingAmount: Math.max(0, existingGoal.target_amount - existingGoal.current_amount),
        };
      }
      throw new Error("This transaction has already been reviewed with different details.");
    }
    const goalId = genId();
    const now = new Date().toISOString();
    const goal: Goal = {
      id: goalId,
      name: valid.name,
      target_amount: valid.targetAmount,
      target_date: valid.targetDate,
      current_amount: valid.transactionAmount,
      created_at: now,
      goal_type: "planned_expense",
    };
    const allocation: ReviewAllocation = {
      type: "planned_expense",
      source: "goal",
      targetId: goalId,
      name: valid.name,
      amount: valid.transactionAmount,
      plannedAmount: valid.targetAmount,
      occurrenceDate: valid.targetDate,
      settlement: valid.settlement,
    };
    const matchedTransaction: Transaction = {
      ...transaction,
      linked_bill_id: undefined,
      linked_income_id: undefined,
      linked_plan_id: goalId,
      linked_plan_type: "goal",
      matched_occurrence_date: valid.targetDate,
      match_confidence: 1,
      match_reason: "confirmed_plan_match",
      review_status: "matched",
      review_resolution: "goal",
      review_allocations: [allocation],
      reviewed_at: now,
      reviewed_by: user.id,
    };
    const result: CreateSpendingBucketForTransactionResult = {
      goalId,
      settlement: valid.settlement,
      appliedAmount: valid.transactionAmount,
      remainingAmount: Math.max(0, valid.targetAmount - valid.transactionAmount),
    };

    if (demoMode) {
      // Both state changes are derived and validated before either is applied,
      // mirroring the all-or-nothing database RPC without an orphan bucket.
      setGoals(previous => [...previous, goal]);
      setTransactions(previous => previous.map(item => item.id === transaction.id ? matchedTransaction : item));
      setPendingPlanMatches(previous => previous.filter(match => match.posted_transaction_id !== transaction.id));
      return result;
    }

    const saveOperationId = markSaveStarted();
    try {
      const rpcResult = await supabase.rpc("create_spending_bucket_for_transaction", {
        p_transaction_id: transaction.id,
        p_goal_id: goalId,
        p_name: valid.name,
        p_target_amount: valid.targetAmount,
        p_target_date: valid.targetDate,
      });
      if (rpcResult.error) throw new Error(`Create spending bucket: ${rpcResult.error.message}`);
      const rpcPayload = rpcResult.data && typeof rpcResult.data === "object"
        ? rpcResult.data as { goal_id?: unknown; goal?: Record<string, unknown> }
        : undefined;
      const serverGoalId = typeof rpcPayload?.goal_id === "string" && rpcPayload.goal_id
        ? rpcPayload.goal_id
        : undefined;
      if (!serverGoalId) throw new Error("Create spending bucket: the saved bucket id was not returned");
      const returnedGoal = rpcPayload?.goal;
      const authoritativeGoal: Goal = returnedGoal ? {
        ...goal,
        ...returnedGoal,
        id: serverGoalId,
        name: String(returnedGoal.name ?? goal.name),
        target_amount: Number(returnedGoal.target_amount ?? goal.target_amount),
        target_date: String(returnedGoal.target_date ?? goal.target_date),
        current_amount: Number(returnedGoal.current_amount ?? goal.current_amount),
        created_at: String(returnedGoal.created_at ?? goal.created_at),
        goal_type: "planned_expense",
      } : { ...goal, id: serverGoalId };
      const authoritativeAllocation = { ...allocation, targetId: serverGoalId };
      const authoritativeMatchedTransaction = {
        ...matchedTransaction,
        linked_plan_id: serverGoalId,
        review_allocations: [authoritativeAllocation],
      };
      const authoritativeResult: CreateSpendingBucketForTransactionResult = {
        ...result,
        goalId: serverGoalId,
        remainingAmount: Math.max(0, authoritativeGoal.target_amount - authoritativeGoal.current_amount),
      };

      try {
        await refreshBillMatchData();
      } catch (refreshError) {
        // The atomic RPC has already committed. Keep the successful action
        // visible locally instead of inviting a duplicate retry.
        setGoals(previous => [
          ...previous.filter(item => item.id !== goalId && item.id !== serverGoalId),
          authoritativeGoal,
        ]);
        setTransactions(previous => previous.map(item => item.id === transaction.id ? authoritativeMatchedTransaction : item));
        console.warn("Spending bucket saved; plan refresh will retry", diagnosticErrorCode(refreshError));
        void recordDiagnostic(user.id, {
          eventType: "save_failure", operation: "reconciliation", platform: diagnosticPlatform(),
          errorCode: diagnosticErrorCode(refreshError),
        }).catch(() => undefined);
      }
      setPendingPlanMatches(previous => previous.filter(match => match.posted_transaction_id !== transaction.id));
      markSaveCompleted(saveOperationId);
      return authoritativeResult;
    } catch (error) {
      markSaveFailed(error, () => createSpendingBucketForTransaction(input).then(() => undefined), saveOperationId);
      throw error;
    }
  }, [user, assertCanEditHousehold, transactions, goals, demoMode, markSaveStarted, refreshBillMatchData, markSaveCompleted, markSaveFailed]);

  const undoTransactionReconciliation = useCallback(async (transactionId: string) => {
    if (!user) throw new Error("Sign in to undo this review");
    assertCanEditHousehold("undo a transaction review");
    if (autoBillSavings.some(row => row.transaction_id === transactionId && row.status === "routed")) {
      throw new Error("This payment has savings in Snowball. Make them available before undoing the match.");
    }
    const reviewedTransaction = transactions.find(item => item.id === transactionId);
    if (reviewedTransaction?.linked_plan_type === "goal" && goals.some(goal => goal.id === reviewedTransaction.linked_plan_id && goal.goal_type === "planned_expense")) {
      await removeBucketPurchase(transactionId); return;
    }
    const wasDebtMatch = Boolean(reviewedTransaction?.linked_bill_id && bills.some(bill => bill.id === reviewedTransaction.linked_bill_id && bill.is_debt));
    const wasSnowballMatch = reviewedTransaction?.review_resolution === "snowball";
    const wasManualMatch = reviewedTransaction?.review_resolution === "manual";
    if (demoMode) {
      if (wasSnowballMatch) {
        const restoredByDebt = new Map<string, number>();
        reviewedTransaction?.review_allocations?.forEach(allocation => {
          if (allocation.type !== "extra_principal" || !allocation.targetId) return;
          restoredByDebt.set(
            allocation.targetId,
            roundMoney((restoredByDebt.get(allocation.targetId) ?? 0) + Math.max(0, allocation.amount)),
          );
        });
        setBills(previous => reorderDebtPriorities(previous.map(bill => {
          const restored = restoredByDebt.get(bill.id);
          return restored ? { ...bill, balance: roundMoney(bill.balance + restored) } : bill;
        })));
      }
      const restoredManualTarget = demoManualMatchTargets.current.get(transactionId);
      const restoredBank = wasManualMatch ? demoManualBankRestore.current.get(transactionId) : undefined;
      setTransactions(previous => {
        const restored = restoredManualTarget && !previous.some(item => item.id === restoredManualTarget.id)
          ? [...previous, { ...restoredManualTarget, debt_applied_amount: reviewedTransaction?.debt_applied_amount, debt_applied_bill_id: reviewedTransaction?.debt_applied_bill_id }]
          : previous;
        return restored.map(item => item.id === transactionId ? {
        ...item,
        linked_bill_id: wasManualMatch ? restoredBank?.linked_bill_id : undefined,
        linked_income_id: undefined,
        linked_plan_id: undefined,
        linked_plan_type: undefined,
        matched_occurrence_date: undefined,
        match_confidence: undefined,
        match_reason: undefined,
        auto_matched: false,
        review_status: item.source === "plaid" ? "needs_review" : "legacy_reviewed",
        review_resolution: undefined,
        review_allocations: [],
        reviewed_at: undefined,
        note: restoredBank?.note ?? item.note,
        debt_applied_amount: wasManualMatch ? restoredBank?.debt_applied_amount : item.debt_applied_amount,
        debt_applied_bill_id: wasManualMatch ? restoredBank?.debt_applied_bill_id : item.debt_applied_bill_id,
        user_edited_at: wasManualMatch ? restoredBank?.user_edited_at : item.user_edited_at,
        } : item);
      });
      if (wasManualMatch || restoredManualTarget) {
        demoManualMatchTargets.current.delete(transactionId);
        demoManualBankRestore.current.delete(transactionId);
      }
      return;
    }
    const saveOperationId = markSaveStarted();
    try {
      const result = await supabase.rpc(
        wasManualMatch ? "undo_manual_transaction_reconciliation" : "undo_transaction_reconciliation",
        { p_transaction_id: transactionId },
      );
      if (result.error) throw new Error(`Undo review: ${result.error.message}`);
      await refreshBillMatchData();
      if (wasSnowballMatch) await refreshDebtRows();
      else if (wasDebtMatch) await syncDebtTransactionsAndRefresh();
      markSaveCompleted(saveOperationId);
    } catch (error) {
      markSaveFailed(error, () => undoTransactionReconciliation(transactionId), saveOperationId);
      throw error;
    }
  }, [user, assertCanEditHousehold, autoBillSavings, transactions, bills, goals, removeBucketPurchase, demoMode, refreshBillMatchData, refreshDebtRows, syncDebtTransactionsAndRefresh, markSaveStarted, markSaveCompleted, markSaveFailed]);

  const matchTransactionToBill = useCallback(async (transactionId: string, billId: string, occurrenceDate?: string, plannedAmount?: number) => {
    if (!user) throw new Error("Sign in to match a bill");
    assertCanEditHousehold("match a transaction to a bill");
    const transaction = transactions.find(item => item.id === transactionId);
    const bill = bills.find(item => item.id === billId);
    if (!transaction || !bill) throw new Error("Transaction or bill not found");
    if (transaction.amount >= 0) throw new Error("Only money-out transactions can be matched to bills");

    const actual = Math.abs(transaction.amount);
    const planned = plannedAmount ?? bill.amount;
    const matchedOccurrenceDate = occurrenceDate ?? transaction.date;
    const settlement = Math.abs(actual - planned) < 0.005
      ? "exact"
      : actual < planned
        ? "partial"
        : "full";
    // Matching is safe to retry after a slow response or a repeated tap. If
    // the same bill decision is already stored, do not send a second review
    // RPC that the database will correctly reject as a duplicate.
    if (reconciledTransactionMatchesIntent(transaction, {
      transactionId,
      resolution: "bill",
      targetId: billId,
      occurrenceDate: matchedOccurrenceDate,
      plannedAmount: planned,
      settlement,
    })) return;
    await reconcileTransaction({
      transactionId,
      resolution: "bill",
      targetId: billId,
      occurrenceDate: matchedOccurrenceDate,
      plannedAmount: planned,
      settlement,
    });
  }, [user, transactions, bills, reconcileTransaction, assertCanEditHousehold]);

  const closeMatchedBillPayment = useCallback(async (
    billId: string, occurrenceDate: string, expectedAmount: number, expectedPlanned: number, expectedTransactionId?: string,
  ) => {
    assertCanEditHousehold("close a matched bill");
    const bill = bills.find(item => item.id === billId);
    const tx = singlePartialBillMatch(transactions, billId, occurrenceDate);
    const allocation = tx?.review_allocations?.[0];
    const [year, monthNumber] = occurrenceDate.split("-").map(Number);
    const month = monthNumber - 1;
    if (!user || !bill || !tx || !allocation || (expectedTransactionId && tx.id !== expectedTransactionId)
      || allocation.amount !== expectedAmount || allocation.plannedAmount !== expectedPlanned) {
      throw new Error("This payment changed. Review the match in Activity before marking it paid.");
    }
    if (demoMode) {
      // A matched debt has already reduced principal. Only close its dated allocation.
      if (!bill.is_debt) await finalizeBillPayment(billId, month, year, expectedAmount, tx.date, true);
      setTransactions(previous => previous.map(item => item.id === tx.id
        ? { ...item, review_allocations: [{ ...allocation, settlement: "full" }] } : item));
      return;
    }
    const scope = householdScopeRef.current;
    const generation = financialScopeGenerationRef.current;
    const checkScope = () => {
      if (!scope?.budgetId || generation !== financialScopeGenerationRef.current || user.id !== userScopeIdRef.current
        || tx.household_id !== scope.householdId || tx.budget_id !== scope.budgetId) {
        throw new Error("Your household changed. Reopen the bill and try again.");
      }
    };
    // Serialize with both kinds of edits. The server validates the original
    // match and commits its settlement and the override in one transaction.
    const key = `${billId}:${year}-${month}`;
    await runTrackedFinancialMutation(() =>
      enqueueMutationByKey(transactionWriteQueuesRef.current, tx.id, () =>
        enqueueMutationByKey(monthlyOverrideWriteQueuesRef.current, key, async () => {
          checkScope();
          const { data, error } = await supabase.rpc("close_matched_bill_payment", {
            p_transaction_id: tx.id, p_bill_id: billId, p_occurrence_date: occurrenceDate,
            p_expected_amount: expectedAmount, p_expected_planned: expectedPlanned,
          });
          checkScope();
          if (error) throw new Error(error.message);
          const saved = data?.transaction;
          const row = data?.override;
          if (!saved || saved.id !== tx.id || saved.household_id !== scope?.householdId || saved.budget_id !== scope?.budgetId
            || saved.review_status !== "matched" || saved.review_resolution !== "bill"
            || saved.date !== tx.date || saved.review_allocations?.length !== 1
            || saved.review_allocations[0].type !== "bill" || Number(saved.review_allocations[0].amount) !== expectedAmount
            || Number(saved.review_allocations[0].plannedAmount) !== expectedPlanned
            || (saved.debt_applied_bill_id ?? null) !== (tx.debt_applied_bill_id ?? null)
            || Number(saved.debt_applied_amount ?? 0) !== (tx.debt_applied_amount ?? 0)
            || saved.review_allocations[0].settlement !== "full" || saved.review_allocations[0].targetId !== billId
            || saved.review_allocations[0].occurrenceDate !== occurrenceDate || Number(saved.amount) !== tx.amount
            || !row || row.bill_id !== billId || row.month !== month || row.year !== year
            || row.household_id !== scope?.householdId || row.budget_id !== scope?.budgetId) {
            throw new Error("Could not verify the saved payment. Refresh Activity before trying again.");
          }
          const updated = normalizeMonthlyOverrideRow(row);
          const next = overridesRef.current.filter(o => !(o.bill_id === billId && o.month === month && o.year === year));
          overridesRef.current = [...next, updated];
          monthlyOverrideStableIdsRef.current.set(key, updated.id);
          setOverrides(overridesRef.current);
          const updatedTx = normalizeTransactionRow(saved);
          setTransactions(previous => previous.map(item => item.id === tx.id ? updatedTx : item));
        })), "dialog");
  }, [assertCanEditHousehold, bills, demoMode, finalizeBillPayment, runTrackedFinancialMutation, transactions, user]);

  const unmatchTransactionFromBill = useCallback(async (transactionId: string) => {
    if (!user) throw new Error("Sign in to unmatch a bill");
    assertCanEditHousehold("unmatch a transaction from a bill");
    const transaction = transactions.find(item => item.id === transactionId);
    if (!transaction || !isConfirmedBillMatch(transaction)) throw new Error("This transaction is not matched to a bill");
    await undoTransactionReconciliation(transactionId);
  }, [user, transactions, bills, undoTransactionReconciliation, assertCanEditHousehold]);

  const mutateTransfer = useCallback(async (input: TransferMutation, action: "save" | "delete" | "restore" = "save") => {
    if (!user) throw new Error("Sign in to save a transfer");
    assertCanEditHousehold(`${action} a transfer`);
    const scope = householdScopeRef.current, generation = financialScopeGenerationRef.current;
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      let rows: Transaction[];
      if (demoMode) {
        rows = [{ id: input.fromId, amount: -input.amount, account_id: input.fromAccountId || undefined, forecast_account_ref: input.fromAccountRef, note: input.fromNote },
          { id: input.toId, amount: input.amount, account_id: input.toAccountId || undefined, forecast_account_ref: input.toAccountRef, note: input.toNote }].map(t => ({ ...t, date: input.date, category: "Transfer", source: "manual" as const, transfer_group_id: input.groupId, ...(action === "delete" ? { deleted_at: new Date().toISOString(), deleted_by: user.id } : {}) }));
      } else {
        const { data, error } = await supabase.rpc("mutate_transfer", { p_household_id: scope?.householdId, p_budget_id: scope?.budgetId,
          p_group_id: input.groupId, p_from_id: input.fromId, p_to_id: input.toId, p_expected: input.expected, p_payload: input, p_action: action });
        if (error) throw new Error(error.message);
        if (!Array.isArray(data?.transactions) || data.transactions.length !== 2) throw new Error("The transfer could not be verified. Refresh and try again.");
        rows = data.transactions.map(normalizeTransactionRow);
        if (!rows.some(t => t.id === input.fromId) || !rows.some(t => t.id === input.toId) || rows.some(t => t.transfer_group_id !== input.groupId) || rows[0].amount + rows[1].amount !== 0) throw new Error("The saved transfer pair could not be verified.");
      }
      if (user.id !== userScopeIdRef.current || generation !== financialScopeGenerationRef.current) return;
      const ids = new Set(rows.map(t => t.id));
      setTransactions(previous => [...previous.filter(t => !ids.has(t.id)), ...rows.filter(t => !t.deleted_at)]);
      setDeletedTransactions(previous => [...rows.filter(t => t.deleted_at), ...previous.filter(t => !ids.has(t.id))]);
    }, persist);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);
  const saveTransfer = useCallback((input: TransferMutation) => mutateTransfer(input), [mutateTransfer]);
  const transferInputForPair = (pair: Transaction[]): TransferMutation => {
    const from = pair.find(t => t.amount < 0), to = pair.find(t => t.amount > 0);
    if (pair.length !== 2 || !from || !to || (!from.account_id && !from.forecast_account_ref) || (!to.account_id && !to.forecast_account_ref) || !from.transfer_group_id) throw new Error("This transfer needs both sides. Refresh before continuing.");
    return { groupId: from.transfer_group_id, fromId: from.id, toId: to.id, amount: -from.amount, date: from.date,
      fromAccountId: from.account_id ?? "", toAccountId: to.account_id ?? "", fromAccountRef: parseForecastAccountRef(from.forecast_account_ref) ?? (from.account_id ? `manual:${from.account_id}` : undefined), toAccountRef: parseForecastAccountRef(to.forecast_account_ref) ?? (to.account_id ? `manual:${to.account_id}` : undefined), fromNote: from.note, toNote: to.note, expected: [transferExpected(from), transferExpected(to)] };
  };
  const deleteTransfer = useCallback(async (groupId: string) => {
    await mutateTransfer(transferInputForPair(transactions.filter(t => t.transfer_group_id === groupId)), "delete");
  }, [transactions, mutateTransfer]);

  const deleteTransaction = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete a transaction");
    const existing = transactions.find(transaction => transaction.id === id);
    const groupId = existing?.transfer_group_id;
    if (groupId) {
      await deleteTransfer(groupId);
      return;
    }
    const purchaseBucket = goals.find(goal => goal.id === existing?.linked_plan_id && existing?.linked_plan_type === "goal" && goal.goal_type === "planned_expense");
    if (existing && purchaseBucket) {
      if (purchaseBucket.closed_at || purchaseBucket.archived_at) throw new Error("Reopen the bucket before deleting its purchase");
      if (demoMode) {
        const replacement = demoBucketReplacements.current.get(existing.id);
        const allocation = bucketPurchaseAllocation(existing, purchaseBucket.id) - (replacement ? bucketPurchaseAllocation(replacement.manual, purchaseBucket.id) : 0);
        setGoals(previous => previous.map(goal => goal.id === purchaseBucket.id ? { ...goal, current_amount: roundMoney(Math.max(0, goal.current_amount - allocation)) } : goal));
        const prior = replacement?.bank ?? demoBucketPurchaseRestores.current.get(existing.id) ?? { ...existing, linked_plan_id: undefined, linked_plan_type: undefined, review_status: "legacy_reviewed" as const, review_resolution: undefined, review_allocations: [] };
        setTransactions(previous => [...previous.filter(item => item.id !== existing.id && item.id !== replacement?.manual.id), ...(replacement ? [replacement.manual] : [])]);
        demoBucketReplacements.current.delete(existing.id);
        setDeletedTransactions(previous => [{ ...prior, deleted_at: new Date().toISOString(), deleted_by: user.id }, ...previous.filter(item => item.id !== existing.id)]);
        return;
      }
      const scope = householdScopeRef.current;
      const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
        const result = await bucketPurchaseRpc("delete_bucket_purchase", { p_transaction_id: existing.id, p_bucket_id: purchaseBucket.id }, existing.id, purchaseBucket.id);
        if (userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId) {
          await refreshBillMatchData();
          setDeletedTransactions(previous => [result.transaction, ...previous.filter(item => item.id !== existing.id)]);
        }
      }, persist);
      await persist(); return;
    }
    const deletedAt = new Date().toISOString();
    if (demoMode) {
      if (existing) {
        const archived = { ...existing, deleted_at: deletedAt, deleted_by: user.id };
        setDeletedTransactions(prev => [archived, ...prev.filter(transaction => transaction.id !== id)]);
      }
      setTransactions(prev => prev.filter(t => t.id !== id));
      return;
    }
    const shouldUndoReview = Boolean(existing && (existing.review_status === "matched" || isConfirmedBillMatch(existing)));
    const wasManualMatch = existing?.review_resolution === "manual";
    const wasSnowballMatch = existing?.review_resolution === "snowball";
    const wasDebtMatch = Boolean(existing?.linked_bill_id && bills.some(bill => bill.id === existing.linked_bill_id && bill.is_debt));
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      if (shouldUndoReview) {
        const undoResult = await supabase.rpc(
          wasManualMatch ? "undo_manual_transaction_reconciliation" : "undo_transaction_reconciliation",
          { p_transaction_id: id },
        );
        if (undoResult.error) {
          const currentResult = await supabase.from("transactions").select("*").eq("id", id).maybeSingle();
          if (currentResult.error) throw new Error(`Verify transaction review: ${currentResult.error.message}`);
          const current = currentResult.data ? normalizeTransactionRow(currentResult.data) : undefined;
          if (!current || current.review_status === "matched" || isConfirmedBillMatch(current)) {
            throw new Error(`Undo review: ${undoResult.error.message}`);
          }
        }
      }
      const currentResult = await supabase.from("transactions").select("*").eq("id", id).maybeSingle();
      if (currentResult.error) throw new Error(`Verify transaction: ${currentResult.error.message}`);
      if (!currentResult.data) throw new Error("Transaction no longer exists.");
      const current = normalizeTransactionRow(currentResult.data);
      if (current.debt_applied_bill_id || Number(current.debt_applied_amount ?? 0) > 0.005) {
        throw new Error("Unmatch this debt payment before deleting it so the debt balance stays correct.");
      }
      const { data, error } = await supabase
        .from("transactions")
        .update({
          deleted_at: deletedAt,
          deleted_by: user.id,
        })
        .eq("id", id)
        .is("debt_applied_bill_id", null)
        .lte("debt_applied_amount", 0.005)
        .select("*")
        .single();
      if (error) throw new Error(`Delete transaction: ${error.message}`);
      const archived = normalizeTransactionRow(data);
      if (!archived.deleted_at) throw new Error("Delete transaction was not saved. Try again.");
      if (shouldUndoReview) {
        await refreshBillMatchData();
        if (wasSnowballMatch) await refreshDebtRows();
        else if (wasDebtMatch) await syncDebtTransactionsAndRefresh();
      }
      setTransactions(prev => prev.filter(t => t.id !== id));
      setDeletedTransactions(prev => [archived, ...prev.filter(transaction => transaction.id !== id)]);
    }, persist);
    await persist();
  }, [user, transactions, bills, goals, demoMode, deleteTransfer, assertCanEditHousehold, runTrackedFinancialMutation, refreshBillMatchData, refreshDebtRows, syncDebtTransactionsAndRefresh]);

  const restoreDeletedTransaction = useCallback(async (id: string) => {
    if (!user) throw new Error("Sign in to restore a transaction");
    assertCanEditHousehold("restore a deleted transaction");
    const archived = deletedTransactions.find(transaction => transaction.id === id);
    if (!archived) throw new Error("Deleted transaction not found");
    if (archived.transfer_group_id) {
      await mutateTransfer(transferInputForPair(deletedTransactions.filter(t => t.transfer_group_id === archived.transfer_group_id)), "restore");
      return;
    }
    const idsToRestore = archived.transfer_group_id
      ? deletedTransactions.filter(transaction => transaction.transfer_group_id === archived.transfer_group_id).map(transaction => transaction.id)
      : [id];
    const archivedItems = deletedTransactions.filter(transaction => idsToRestore.includes(transaction.id));
    if (archivedItems.some(transaction => transaction.debt_applied_bill_id || Number(transaction.debt_applied_amount ?? 0) > 0.005)) {
      throw new Error("This debt payment needs balance recovery before it can be restored.");
    }

    if (demoMode) {
      const restored = deletedTransactions
        .filter(transaction => idsToRestore.includes(transaction.id))
        .map(transaction => ({ ...transaction, deleted_at: undefined, deleted_by: undefined }));
      setDeletedTransactions(prev => prev.filter(transaction => !idsToRestore.includes(transaction.id)));
      setTransactions(prev => [...prev, ...restored.filter(isActiveTransaction)]);
      return;
    }

    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const authoritativeResult = await supabase
        .from("transactions")
        .select("*")
        .in("id", idsToRestore);
      if (authoritativeResult.error) throw new Error(`Verify transaction restore: ${authoritativeResult.error.message}`);
      const authoritative = (authoritativeResult.data ?? []).map(normalizeTransactionRow);
      const restoreState = classifyTransactionRestoreState(authoritative, idsToRestore);
      if (restoreState === "conflict") {
        throw new Error("Deleted transactions changed on another device. Refresh before restoring them.");
      }
      if (authoritative.some(transaction => transaction.debt_applied_bill_id
        || Number(transaction.debt_applied_amount ?? 0) > 0.005)) {
        throw new Error("This debt payment needs balance recovery before it can be restored.");
      }
      let restored = authoritative;
      if (restoreState === "needs_restore") {
        const query = supabase
          .from("transactions")
          .update({ deleted_at: null, deleted_by: null })
          .in("id", idsToRestore)
          .is("debt_applied_bill_id", null)
          .lte("debt_applied_amount", 0.005);
        const { data, error } = await query.select("*");
        if (error) throw new Error(`Restore transaction: ${error.message}`);
        restored = (data ?? []).map(normalizeTransactionRow);
        const restoredIds = new Set(restored.map(transaction => transaction.id));
        if (restored.length !== idsToRestore.length || idsToRestore.some(transactionId => !restoredIds.has(transactionId))) {
          throw new Error("Restore did not save every transaction. Try again.");
        }
      }
      if (restored.some(transaction => transaction.linked_bill_id)) await syncDebtTransactionsAndRefresh();
      setDeletedTransactions(prev => prev.filter(transaction => !idsToRestore.includes(transaction.id)));
      setTransactions(prev => [
        ...prev.filter(transaction => !idsToRestore.includes(transaction.id)),
        ...restored.filter(isActiveTransaction),
      ]);
    }, persist);
    await persist();
  }, [user, deletedTransactions, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, syncDebtTransactionsAndRefresh, mutateTransfer]);

  const transactionsByMonth = useMemo(
    () => indexRecordsByMonth(transactions),
    [transactions],
  );
  const getTransactionsForMonth = useCallback(
    (month: number, year: number) =>
      transactionsByMonth.get(
        `${year}-${String(month + 1).padStart(2, "0")}`,
      ) ?? [],
    [transactionsByMonth]
  );

  // ─── Income ───────────────────────────────────────────────────────────────────

  const addIncome = useCallback(async (item: Omit<IncomeItem, "id">) => {
    if (!user) throw new Error("Sign in to add income");
    assertCanEditHousehold("add income");
    const ni: IncomeItem = { ...item, id: genId() };
    if (demoMode) {
      setIncomes(prev => [...prev, ni]);
      return ni.id;
    }
    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("incomes").upsert(scopedPayload({ ...ni, amount_history: ni.amount_history ?? [], user_id: user.id }), { onConflict: "id" }),
        "Add income",
      );
      setIncomes(prev => [...prev.filter(income => income.id !== ni.id), ni]);
      return ni.id;
    }, persist);
    return persist();
  }, [user, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  const updateIncome = useCallback(async (item: IncomeItem) => {
    if (!user) return;
    assertCanEditHousehold("update income");
    const existing = incomes.find(income => income.id === item.id);
    const reviewedItem = { ...item, last_reviewed_at: new Date().toISOString() };
    setIncomes(prev => prev.map(i => i.id === item.id ? reviewedItem : i));
    if (demoMode) return;
    const saveOperationId = markSaveStarted();
    try {
    await ensureSaved(supabase.from("incomes").update({ ...reviewedItem, amount_history: item.amount_history ?? [] }).eq("id", item.id).select("id").single(), "Update income");
      markSaveCompleted(saveOperationId);
    } catch (error) {
      if (existing) setIncomes(prev => prev.map(income => income.id === existing.id && income === reviewedItem ? existing : income));
      markSaveFailed(error, () => updateIncome(item), saveOperationId);
      throw error;
    }
  }, [user, incomes, demoMode, markSaveStarted, markSaveCompleted, markSaveFailed, assertCanEditHousehold]);

  const deleteIncome = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete income");
    if (demoMode) {
      setIncomes(prev => prev.filter(i => i.id !== id));
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await deleteRowIdempotently("incomes", id, "Delete income");
      setIncomes(prev => prev.filter(i => i.id !== id));
    }, persist);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, deleteRowIdempotently, runTrackedFinancialMutation]);

  // ─── Goals ────────────────────────────────────────────────────────────────────

  const addGoal = useCallback(async (goal: Omit<Goal, "id" | "created_at">) => {
    if (!user) throw new Error("Sign in to add a goal");
    assertCanEditHousehold("add a goal");
    const ng: Goal = { ...goal, id: genId(), created_at: new Date().toISOString() };
    if (demoMode) {
      setGoals(prev => [...prev, ng]);
      return ng.id;
    }
    const persist: () => Promise<string> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("goals").upsert(scopedPayload({ ...ng, user_id: user.id }), { onConflict: "id" }),
        "Add goal",
      );
      setGoals(prev => [...prev.filter(item => item.id !== ng.id), ng]);
      return ng.id;
    }, persist);
    return persist();
  }, [user, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  const updateGoal = useCallback(async (goal: Goal) => {
    if (!user) return;
    assertCanEditHousehold("update a goal");
    const existing = goals.find(item => item.id === goal.id);
    if (existing?.goal_type === "planned_expense") {
      if (goal.goal_type !== "planned_expense") throw new Error("A spending bucket cannot be changed into a savings goal");
      if (goal.target_amount + 0.005 < existing.current_amount) throw new Error("The budget must cover the purchases already in this bucket");
      if (goal.target_amount < existing.target_amount && goal.target_amount + 0.005 < existing.current_amount + (heldByBucket.get(goal.id) ?? 0)) {
        throw new Error("Keep enough in this bucket for purchases and pending charges.");
      }
      if (demoMode) { setGoals(previous => previous.map(item => item.id === goal.id ? { ...goal, current_amount: item.current_amount } : item)); return; }
      const scope = householdScopeRef.current;
      const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
        const { data, error } = await supabase.rpc("update_bucket_budget_with_account", { p_bucket_id: goal.id, p_name: goal.name, p_target_amount: goal.target_amount,
          p_target_date: goal.target_date, p_expected: { name: existing.name, target_amount: existing.target_amount, target_date: existing.target_date,
            funding_account_ref: existing.funding_account_ref ?? null, deposit_account_ref: existing.deposit_account_ref ?? null },
          p_account_patch: { funding_account_ref: goal.funding_account_ref ?? null, deposit_account_ref: goal.deposit_account_ref ?? null } });
        if (error) throw new Error(error.message);
        if (!data?.goal || data.goal.id !== goal.id) throw new Error("The saved bucket budget could not be verified");
        if (userScopeIdRef.current === user.id && householdScopeRef.current?.householdId === scope?.householdId && householdScopeRef.current?.budgetId === scope?.budgetId)
          setGoals(previous => previous.map(item => item.id === goal.id ? normalizeGoalRow(data.goal) : item));
      }, persist);
      await persist(); return;
    }
    setGoals(prev => prev.map(g => g.id === goal.id ? goal : g));
    if (demoMode) return;
    const saveOperationId = markSaveStarted();
    try {
    await ensureSaved(supabase.from("goals").update({ ...goal }).eq("id", goal.id).select("id").single(), "Update goal");
      markSaveCompleted(saveOperationId);
    } catch (error) {
      if (existing) setGoals(prev => prev.map(item => item.id === existing.id && item === goal ? existing : item));
      markSaveFailed(error, () => updateGoal(goal), saveOperationId);
      throw error;
    }
  }, [user, heldByBucket, goals, demoMode, markSaveStarted, markSaveCompleted, markSaveFailed, assertCanEditHousehold, runTrackedFinancialMutation]);

  const refreshBucketRoutingData = useCallback(async () => {
    if (!user || demoMode) return;
    const [goalRows, paymentRows] = await Promise.all([
      applyHouseholdSelect(supabase.from("goals").select("*"), user.id),
      applyHouseholdSelect(supabase.from("extra_payments").select("*"), user.id),
    ]);
    if (goalRows.error) throw new Error(`Refresh spending buckets: ${goalRows.error.message}`);
    if (paymentRows.error) throw new Error(`Refresh Snowball funding: ${paymentRows.error.message}`);
    setGoals((goalRows.data ?? []).map(normalizeGoalRow));
    setExtraPayments((paymentRows.data ?? []).map(normalizeExtraPaymentRow).filter(isValidExtraPaymentPlan));
  }, [user, demoMode, applyHouseholdSelect]);

  const closeSpendingBucket = useCallback(async (id: string) => {
    if (!user) throw new Error("Sign in to close a spending bucket");
    assertCanEditHousehold("close a spending bucket");
    const goal = goals.find(item => item.id === id);
    if (!goal || goal.goal_type !== "planned_expense") throw new Error("Spending bucket not found");
    const summary = spendingBucketSummary(goal);
    const spent = summary.spent;
    const released = summary.closed ? summary.released : Math.max(0, summary.planned - summary.spent);
    if (goal.closed_at) return { spent, released };
    if (heldByBucket.has(id)) throw new Error("Review or unassign pending charges before closing this bucket.");
    const closedAt = new Date().toISOString();
    const closedGoal = { ...goal, closed_at: closedAt, closed_by: user.id };
    if (demoMode) {
      setGoals(prev => prev.map(item => item.id === id ? closedGoal : item));
      return { spent, released };
    }
    const persist: () => Promise<{ spent: number; released: number }> = () => runTrackedFinancialMutation(async () => {
      const { error } = await supabase.rpc("close_spending_bucket_keep_available", {
        p_bucket_id: id,
        p_expected_spent: spent,
        p_expected_remainder: released,
      });
      if (error) throw new Error(`Close spending bucket: ${error.message}`);
      try {
        await refreshBucketRoutingData();
      } catch {
        setGoals(prev => prev.map(item => item.id === id ? closedGoal : item));
      }
      return { spent, released };
    }, persist);
    return persist();
  }, [user, heldByBucket, goals, demoMode, assertCanEditHousehold, refreshBucketRoutingData, runTrackedFinancialMutation]);

  const closeSpendingBucketAndRouteRemainder = useCallback(async (input: CloseSpendingBucketRouteInput) => {
    if (!user) throw new Error("Sign in to route a spending bucket remainder");
    assertCanEditHousehold("route a spending bucket remainder");
    if (!settings.debtPayoffEnabled) throw new Error("Turn on Debt Payoff Plan before routing this remainder.");
    const goal = goals.find(item => item.id === input.bucketId);
    if (!goal || goal.goal_type !== "planned_expense") throw new Error("Spending bucket not found");
    if (heldByBucket.has(input.bucketId)) throw new Error("Review or unassign pending charges before routing money from this bucket.");
    const summary = spendingBucketSummary(goal);
    const expectedSpent = Math.round(input.expectedSpent * 100) / 100;
    const expectedRemainder = Math.round(input.expectedRemainder * 100) / 100;
    if (Math.abs(summary.spent - expectedSpent) >= 0.005 || Math.abs(summary.remaining - expectedRemainder) >= 0.005) {
      throw new Error("This spending bucket changed. Refresh and try again.");
    }
    if (expectedRemainder <= 0 || !isValidExtraPaymentPlan({ amount: input.preview.selectedExtra, allocations: input.preview.allocations })) {
      throw new Error("A positive bucket remainder and valid Snowball preview are required.");
    }
    const bucketSources = input.sources.filter(source => source.type === "bucket_remainder" && source.bucketId === input.bucketId);
    if (bucketSources.length !== 1 || Math.abs(bucketSources[0].amount - expectedRemainder) >= 0.005) {
      throw new Error("Snowball funding must include this bucket remainder exactly once.");
    }
    const [year, monthNumber] = input.preview.paymentDate.split("-").map(Number);
    const month = monthNumber - 1;
    const paymentId = input.existingPaymentId ?? genId();
    const payloadSources = markSnowballSourcesPending(input.sources);
    const closedAt = new Date().toISOString();
    const closedGoal = { ...goal, closed_at: closedAt, closed_by: user.id };

    if (demoMode) {
      if (extraPayments.some(payment => payment.sources?.some(source => source.type === "bucket_remainder" && source.bucketId === input.bucketId))) {
        throw new Error("This bucket remainder is already routed to Snowball.");
      }
      const nextPayment: ExtraPayment = {
        id: paymentId,
        month,
        year,
        amount: input.preview.selectedExtra,
        allocations: input.preview.allocations,
        payment_date: input.preview.paymentDate,
        sources: payloadSources,
      };
      setGoals(previous => previous.map(item => item.id === input.bucketId ? closedGoal : item));
      setExtraPayments(previous => upsertSnowballPlanById(previous, nextPayment));
      return { spent: expectedSpent, routed: expectedRemainder, paymentId };
    }

    const persist: () => Promise<CloseSpendingBucketRouteResult> = () => runTrackedFinancialMutation(async () => {
    const { data, error } = await supabase.rpc("close_spending_bucket_and_route_remainder", {
      p_bucket_id: input.bucketId,
      p_expected_spent: expectedSpent,
      p_expected_remainder: expectedRemainder,
      // Keep the proposed payment id stable across an interrupted retry.
      p_payment_id: paymentId,
      p_month: month,
      p_year: year,
      p_payment_date: input.preview.paymentDate,
      p_plan_amount: input.preview.selectedExtra,
      p_allocations: input.preview.allocations,
    });
    if (error) throw new Error(`Route spending bucket remainder: ${error.message}`);
    const rpcPayload = data && typeof data === "object"
      ? data as { payment_id?: unknown; payment?: Record<string, unknown> }
      : undefined;
    const serverPaymentId = typeof rpcPayload?.payment_id === "string" && rpcPayload.payment_id
      ? rpcPayload.payment_id
      : undefined;
    if (!serverPaymentId) throw new Error("Route spending bucket remainder: the saved Snowball payment id was not returned");
    const serverPayment = rpcPayload?.payment
      ? normalizeExtraPaymentRow({ ...rpcPayload.payment, id: serverPaymentId })
      : undefined;
    try {
      await refreshBucketRoutingData();
    } catch {
      setGoals(previous => previous.map(item => item.id === input.bucketId ? closedGoal : item));
      setExtraPayments(previous => upsertSnowballPlanById(previous, serverPayment ?? {
        id: serverPaymentId, month, year, amount: input.preview.selectedExtra,
        allocations: input.preview.allocations, payment_date: input.preview.paymentDate, sources: payloadSources,
      }));
    }
    return { spent: expectedSpent, routed: expectedRemainder, paymentId: serverPaymentId };
    }, persist);
    return persist();
  }, [user, heldByBucket, goals, settings.debtPayoffEnabled, demoMode, extraPayments, assertCanEditHousehold, refreshBucketRoutingData, runTrackedFinancialMutation]);

  const reopenSpendingBucket = useCallback(async (id: string, remainingAllocations?: SnowballAllocation[]) => {
    if (!user) throw new Error("Sign in to reopen a spending bucket");
    assertCanEditHousehold("reopen a spending bucket");
    const goal = goals.find(item => item.id === id);
    if (!goal || goal.goal_type !== "planned_expense") throw new Error("Spending bucket not found");
    const expectedRemainder = spendingBucketSummary(goal).released;
    const routedPayment = extraPayments.find(payment => payment.sources?.some(source => source.type === "bucket_remainder" && source.bucketId === id));
    const routedPaymentWasReconciled = routedPayment ? transactions.some(transaction =>
      transaction.review_status === "matched"
      && transaction.review_resolution === "snowball"
      && transaction.linked_plan_id === routedPayment.id
      && transaction.matched_occurrence_date === routedPayment.payment_date
      && (transaction.review_allocations ?? []).some(allocation => allocation.type === "extra_principal" && allocation.amount > 0.005)
    ) : false;
    if (routedPaymentWasReconciled) {
      throw new Error("This bucket remainder has already been paid through Snowball and cannot be reopened.");
    }
    const remainingSources = removeBucketRemainderFundingSource(routedPayment?.sources, id) as SnowballFundingSource[];
    const remainingAmount = Math.round(remainingSources.reduce((sum, source) => sum + Math.max(0, Number(source.amount) || 0), 0) * 100) / 100;
    if (routedPayment && remainingAmount > 0) {
      const allocationAmount = Math.round((remainingAllocations ?? []).reduce((sum, allocation) => sum + Math.max(0, Number(allocation.payment) || 0), 0) * 100) / 100;
      if (Math.abs(allocationAmount - remainingAmount) >= 0.005) {
        throw new Error("Updated Snowball allocations are required before reopening this bucket.");
      }
    }
    const reopenedGoal = { ...goal, closed_at: undefined, closed_by: undefined };
    if (demoMode) {
      setGoals(prev => prev.map(item => item.id === id ? reopenedGoal : item));
      if (routedPayment) {
        setExtraPayments(previous => remainingAmount <= 0
          ? previous.filter(payment => payment.id !== routedPayment.id)
          : previous.map(payment => payment.id === routedPayment.id ? {
            ...payment,
            amount: remainingAmount,
            allocations: remainingAllocations ?? [],
            sources: remainingSources,
          } : payment));
      }
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const { error } = await supabase.rpc("reopen_spending_bucket_and_unroute_remainder", {
        p_bucket_id: id,
        p_expected_remainder: expectedRemainder,
        p_allocations: remainingAmount > 0 ? remainingAllocations : null,
      });
      if (error) throw new Error(`Reopen spending bucket: ${error.message}`);
      try {
        await refreshBucketRoutingData();
      } catch {
        setGoals(prev => prev.map(item => item.id === id ? reopenedGoal : item));
        if (routedPayment) {
          setExtraPayments(previous => remainingAmount <= 0
            ? previous.filter(payment => payment.id !== routedPayment.id)
            : previous.map(payment => payment.id === routedPayment.id ? {
              ...payment, amount: remainingAmount, allocations: remainingAllocations ?? [], sources: remainingSources,
            } : payment));
        }
      }
    }, persist);
    await persist();
  }, [user, goals, extraPayments, transactions, demoMode, assertCanEditHousehold, refreshBucketRoutingData, runTrackedFinancialMutation]);

  const archiveSpendingBucket = useCallback(async (id: string) => {
    if (!user) throw new Error("Sign in to archive a spending bucket");
    assertCanEditHousehold("archive a spending bucket");
    const goal = goals.find(item => item.id === id);
    if (!goal || goal.goal_type !== "planned_expense") throw new Error("Spending bucket not found");
    if (!goal.closed_at) throw new Error("Close this spending bucket before archiving it");
    if (heldByBucket.has(id)) throw new Error("Review or unassign pending charges before archiving this bucket.");
    const archivedAt = new Date().toISOString();
    const archivedGoal = { ...goal, archived_at: archivedAt, archived_by: user.id };
    setGoals(previous => previous.map(item => item.id === id ? archivedGoal : item));
    if (demoMode) return;
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      try {
      await ensureSaved(
        supabase.from("goals").update({ archived_at: archivedAt, archived_by: user.id }).eq("id", id).select("id").single(),
        "Archive spending bucket",
      );
      } catch (error) {
        setGoals(previous => previous.map(item => item.id === id ? goal : item));
        throw error;
      }
    }, persist);
    await persist();
  }, [user, heldByBucket, goals, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const restoreArchivedSpendingBucket = useCallback(async (id: string) => {
    if (!user) throw new Error("Sign in to restore a spending bucket");
    assertCanEditHousehold("restore a spending bucket");
    const goal = goals.find(item => item.id === id);
    if (!goal || goal.goal_type !== "planned_expense") throw new Error("Spending bucket not found");
    const restoredGoal = { ...goal, archived_at: undefined, archived_by: undefined };
    setGoals(previous => previous.map(item => item.id === id ? restoredGoal : item));
    if (demoMode) return;
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      try {
      await ensureSaved(
        supabase.from("goals").update({ archived_at: null, archived_by: null }).eq("id", id).select("id").single(),
        "Restore spending bucket",
      );
      } catch (error) {
        setGoals(previous => previous.map(item => item.id === id ? goal : item));
        throw error;
      }
    }, persist);
    await persist();
  }, [user, goals, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const deleteGoal = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete a goal");
    if (heldByBucket.has(id)) throw new Error("Review or unassign pending charges before deleting this bucket.");
    if (demoMode) {
      setGoals(prev => prev.filter(g => g.id !== id));
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await deleteRowIdempotently("goals", id, "Delete goal");
      setGoals(prev => prev.filter(g => g.id !== id));
    }, persist);
    await persist();
  }, [user, heldByBucket, demoMode, assertCanEditHousehold, deleteRowIdempotently, runTrackedFinancialMutation]);

  // ─── Cash Flow ────────────────────────────────────────────────────────────────

  // ─── Daily Balances ───────────────────────────────────────────────────────────

  const getCalendarDailyBalances = useCallback((month: number, year: number): DailyBalance[] => {
    if (demoMode) return getDailyBalances(month, year);
    let householdLocalToday: string;
    try {
      householdLocalToday = localDateInTimeZone(new Date(), householdTimeZone);
    } catch {
      householdLocalToday = localDateInTimeZone(new Date(), "UTC");
    }
    const closeScopeKey = activeHousehold?.householdId && userId
      ? `${userId}:${activeHousehold.householdId}`
      : null;
    const closeScopeMatches = Boolean(
      closeScopeKey && dailyCheckingCloseLoad.scopeKey === closeScopeKey,
    );
    return overlayCompletedDailyCheckingCloses(
      getDailyBalances(month, year),
      month,
      year,
      closeScopeMatches ? dailyCheckingCloses : [],
      householdLocalToday,
      closeScopeMatches ? dailyCheckingCloseLoad.status : "loading",
    );
  }, [activeHousehold?.householdId, dailyCheckingCloseLoad, dailyCheckingCloses, demoMode, getDailyBalances, householdTimeZone, userId]);

  const forecastConfidence = useMemo(() => {
    const planningBills = bills.filter(bill => (bill.is_recurring || bill.is_debt) && isBillEligibleForUpcomingPlan(bill));
    const base = evaluateForecastConfidence(accounts.map(toAccountSnapshot), incomes.length > 0, planningBills.length > 0);
    const cutoff = Date.now() - 60 * 86_400_000;
    const staleRecurring = [...planningBills, ...incomes]
      .some(item => !item.last_reviewed_at || new Date(item.last_reviewed_at).getTime() < cutoff);
    if (!staleRecurring) return base;
    const reasons = [...base.reasons.filter(reason => reason !== "Accounts and recurring cash flow are current"), "Review recurring income and bills older than 60 days"];
    return { level: base.level === "high" ? "medium" : base.level, label: base.level === "high" ? "Medium" : base.label, reasons } as ForecastConfidence;
  }, [accounts, incomes, bills]);
  const checkGoalAffordability = useCallback(
    (goal: Goal, month: number, year: number): GoalAffordability => {
      // Use the same projected ledger as Forecast. Calendar-only actual-close
      // overlays are intentionally excluded because they do not project future
      // cash. The preview goal has not been saved yet, so apply it once here.
      const projectedSeries = getDailyBalances(month, year);
      const projectedBalance = projectedSeries.at(-1)?.balance ?? settings.starting_balance;
      const needed = getGoalRemainingAmount(goal);
      return goalAffordabilityFromProjectedBalance(projectedBalance, needed, settings.safety_floor);
    },
    [getDailyBalances, settings.safety_floor, settings.starting_balance],
  );

  const getPlanSimulationBaseline = useCallback((
    horizonMonths: PlanSimulationHorizon,
    startDate = localDateString(),
  ): PlanSimulationBaseline => buildCanonicalPlanSimulationBaseline({
    startDate,
    horizonMonths,
    getDailyBalances,
  }), [getDailyBalances]);

  const previewDebtSnowball = useCallback((month: number, year: number, requestedExtra?: number, additionalSafeCredit = 0, paymentDateOverride?: string, editingPaymentId?: string): SnowballProjectionResult => previewCanonicalDebtSnowball(
    financialProjectionSnapshot,
    { now: new Date(), timeZone: householdTimeZone },
    month, year, requestedExtra, additionalSafeCredit, paymentDateOverride, editingPaymentId,
  ), [financialProjectionSnapshot, householdTimeZone]);

  // Serialize with automatic matches. Each subsequent decision needs the new
  // balance, dated debt plan and remaining capacity from the committed write.
  const reloadAfterSavings = useCallback((generation: number) => {
    autoApprovalInFlight.current.delete(generation);
    if (!userId || !plannedTransferScopeKey) return;
    void queryClient.invalidateQueries({ queryKey: ["budget-core", userId] });
    if (!autoApprovalMounted.current || generation !== financialScopeGenerationRef.current
      || userScopeIdRef.current !== userId) return;
    bankRefreshRequestRef.current += 1;
    approvalReloadAfter.current = ++loadRequestRef.current;
    backgroundRefreshPendingRef.current = loaded.current;
    setLoadRetryNonce(value => value + 1);
  }, [userId, plannedTransferScopeKey, queryClient]);

  const retrySavingsAfter = useRef(new Map<string, number>());
  useEffect(() => {
    const householdId = activeHousehold?.householdId, budgetId = activeHousehold?.budgetId;
    const generation = financialScopeGenerationRef.current;
    if (!userId || !householdId || !budgetId || !canEditHousehold || demoMode || loadError || saveError
      || !startupCoreReady || !loaded.current || !accountForecastReady || accountForecastError
      || !plannedTransfersReady || plannedTransfersError || !savingsRead || savingsRead.request !== loadRequestRef.current
      || userId !== financialDataUserIdRef.current || householdId !== householdScopeRef.current?.householdId
      || budgetId !== householdScopeRef.current?.budgetId || !canEditHouseholdPlan(householdScopeRef.current.role)
      || autoApprovalInFlight.current.has(generation) || approvalReloadAfter.current !== null
      || activeSaveOperationsRef.current.size || failedSaveOperationsRef.current.size
      || knownNetworkStatus() === false) return;
    const saving = autoBillSavings.find(row => row.is_actor && row.status === "pending"
      && (retrySavingsAfter.current.get(row.transaction_id) ?? 0) <= Date.now());
    if (!saving) return;
    autoApprovalInFlight.current.add(generation);
    void (async () => {
      // Only pre-upgrade records can be pending here. Do not commit any of
      // that money to debt without a choice. New underpayments remain partial.
      const plan = availableBillSaving();
      const { data, error } = await supabase.rpc("plan_auto_bill_savings", {
        p_transaction_id: saving.transaction_id, p_household_id: householdId, p_budget_id: budgetId, ...plan,
      });
      if (error || !data || !["routed", "available", "released"].includes(data.status)) {
        throw new Error("Could not verify the bill savings decision.");
      }
    })().catch(() => {
      // A lost response may have committed. Read back before any further
      // decisions and do not spin on a conflicted payment.
      // Allow one immediate, fresh re-evaluation. Further attempts require
      // a subsequent live plan read after the network or conflict has settled.
      retrySavingsAfter.current.set(saving.transaction_id,
        retrySavingsAfter.current.has(saving.transaction_id) ? Date.now() + 60_000 : 0);
      console.warn("Automatic bill savings could not be verified. Refresh the plan to check its status.");
    }).finally(() => reloadAfterSavings(generation));
  }, [userId, activeHousehold, demoMode, canEditHousehold, startupCoreReady, loadError, saveError, saveStatus,
    accountForecastReady, accountForecastError, plannedTransfersReady, plannedTransfersError, savingsRead,
    autoBillSavings, reloadAfterSavings]);

  const canMakeBillSavingsAvailable = useCallback((transactionId: string) => {
    const saving = autoBillSavings.find(row => row.transaction_id === transactionId);
    return !!saving && !demoMode && canEditHousehold && startupCoreReady
      && canReleaseBillSaving(saving, extraPayments, transactions);
  }, [autoBillSavings, demoMode, canEditHousehold, startupCoreReady, extraPayments, transactions]);

  const makeBillSavingsAvailable = useCallback(async (transactionId: string) => {
    const householdId = activeHousehold?.householdId, budgetId = activeHousehold?.budgetId;
    const generation = financialScopeGenerationRef.current;
    if (!userId || !householdId || !budgetId || userId !== userScopeIdRef.current
      || householdId !== householdScopeRef.current?.householdId || budgetId !== householdScopeRef.current?.budgetId
      || !canMakeBillSavingsAvailable(transactionId)) throw new Error("This rollover is no longer available to change.");
    if (autoApprovalInFlight.current.has(generation) || approvalReloadAfter.current !== null
      || activeSaveOperationsRef.current.size) throw new Error("Your plan is updating. Try again in a moment.");
    if (knownNetworkStatus() === false) throw new Error("Reconnect to make these savings available.");
    autoApprovalInFlight.current.add(generation);
    try {
      const { data, error } = await supabase.rpc("release_auto_bill_savings", {
        p_transaction_id: transactionId, p_household_id: householdId, p_budget_id: budgetId,
      });
      if (error || data?.status !== "released") throw new Error("The payment may have changed or posted. Check Activity before trying again.");
    } finally {
      reloadAfterSavings(generation);
    }
  }, [userId, activeHousehold, canMakeBillSavingsAvailable, reloadAfterSavings]);

  const removeReviewSurplusFunding = useCallback(async (transactionId: string) => {
    if (extraPayments.some(payment => payment.sources?.some(source =>
      source.reviewTransactionId === transactionId && source.autoRollover))) {
      throw new Error("Use Make available to release this automatic rollover.");
    }
    const affectedPayments = extraPayments.filter(payment =>
      payment.sources?.some(source => source.reviewTransactionId === transactionId),
    );
    for (const payment of affectedPayments) {
      const sources = (payment.sources ?? [{ type: "manual" as const, amount: payment.amount }])
        .filter(source => source.reviewTransactionId !== transactionId);
      const remainingAmount = sources.reduce((sum, source) => sum + source.amount, 0);
      if (remainingAmount <= 0.005) {
        await removeDebtSnowballPayment(payment.month, payment.year);
        continue;
      }
      const preview = previewDebtSnowball(
        payment.month,
        payment.year,
        remainingAmount,
        0,
        payment.payment_date,
      );
      if (!preview.allocations.length || preview.selectedExtra + 0.005 < remainingAmount) {
        throw new Error("The linked payoff payment could not be safely recalculated.");
      }
      await applyDebtSnowballPayment(preview, sources);
    }
  }, [extraPayments, previewDebtSnowball, applyDebtSnowballPayment, removeDebtSnowballPayment]);

  // ─── Categories ───────────────────────────────────────────────────────────────

  const addCategory = useCallback(async (name: string) => {
    if (!user) return;
    assertCanEditHousehold("add a category");
    const trimmed = normalizeCategoryInput(name);
    assertCategoryName(trimmed);
    if (categories.some(category => categoryMatches(category, trimmed))) return;
    if (demoMode) {
      setCategories(prev => fallbackCategoryList([...prev, trimmed]));
      return;
    }
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before adding a category.");
    const intent = categorySaveIntent(user.id, scope.householdId, scope.budgetId, trimmed, "add");
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const result = await supabase.rpc("add_household_category", {
        p_household_id: scope.householdId,
        p_budget_id: scope.budgetId,
        p_name: trimmed,
      });
      if (result.error) throw new Error(`Add category: ${result.error.message}`);
      const saved = parseCategoryMutationResult(result.data, trimmed);
      if (userScopeIdRef.current !== user.id || householdScopeRef.current?.householdId !== scope.householdId || householdScopeRef.current?.budgetId !== scope.budgetId || saveIntentTokensRef.current.get(intent.key) !== intent) return;
      reconcileCategorySaveFailures(intent, saved.categories);
      setCategories(saved.categories);
    }, persist, intent);
    await persist();
  }, [user, categories, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, reconcileCategorySaveFailures]);

  const updateCategory = useCallback(async (oldName: string, newName: string) => {
    if (!user) return;
    assertCanEditHousehold("update a category");
    assertCategoryEditable(oldName);
    const trimmed = normalizeCategoryInput(newName);
    assertCategoryName(trimmed);
    if (categoryMatches(trimmed, oldName)) return;
    const canonicalExisting = categories.find(category => !categoryMatches(category, oldName) && categoryMatches(category, trimmed));
    const targetName = canonicalExisting ?? trimmed;
    if (demoMode) {
      setCategories(prev => fallbackCategoryList(prev.map(c => categoryMatches(c, oldName) ? targetName : c)));
      setBills(prev => prev.map(b => categoryMatches(b.category, oldName) ? { ...b, category: targetName } : b));
      setTransactions(prev => prev.map(t => remapTransactionCategory(t, oldName, targetName)));
      setDeletedTransactions(prev => prev.map(t => remapTransactionCategory(t, oldName, targetName)));
      remapCategoryBudgetCaches({ userId: user.id, householdId: householdScopeRef.current?.householdId, budgetId: householdScopeRef.current?.budgetId }, oldName, targetName);
      return;
    }
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before renaming a category.");
    const intent = categorySaveIntent(user.id, scope.householdId, scope.budgetId, oldName, "rename");
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const result = await supabase.rpc("rename_household_category", {
        p_household_id: scope.householdId,
        p_budget_id: scope.budgetId,
        p_old_name: oldName,
        p_new_name: targetName,
      });
      if (result.error) throw new Error(`Rename category: ${result.error.message}`);
      const saved = parseCategoryMutationResult(result.data, targetName);
      if (userScopeIdRef.current !== user.id || householdScopeRef.current?.householdId !== scope.householdId || householdScopeRef.current?.budgetId !== scope.budgetId || saveIntentTokensRef.current.get(intent.key) !== intent) return;
      reconcileCategorySaveFailures(intent, saved.categories);
      setCategories(saved.categories);
      setBills(prev => prev.map(b => categoryMatches(b.category, oldName) ? { ...b, category: saved.categoryName } : b));
      setTransactions(prev => prev.map(t => remapTransactionCategory(t, oldName, saved.categoryName)));
      setDeletedTransactions(prev => prev.map(t => remapTransactionCategory(t, oldName, saved.categoryName)));
      remapCategoryBudgetCaches({ userId: user.id, householdId: scope.householdId, budgetId: scope.budgetId }, oldName, saved.categoryName);
    }, persist, intent);
    await persist();
  }, [user, categories, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, reconcileCategorySaveFailures]);

  const deleteCategory = useCallback(async (name: string) => {
    if (!user) return;
    assertCanEditHousehold("delete a category");
    const cleanName = normalizeCategoryInput(name);
    assertCategoryEditable(cleanName);
    if (!cleanName) return;
    if (demoMode) {
      setCategories(prev => fallbackCategoryList(prev.filter(c => !categoryMatches(c, cleanName))));
      setBills(prev => prev.map(b => categoryMatches(b.category, cleanName) ? { ...b, category: "Other" } : b));
      setTransactions(prev => prev.map(t => remapTransactionCategory(t, cleanName, "Other")));
      setDeletedTransactions(prev => prev.map(t => remapTransactionCategory(t, cleanName, "Other")));
      remapCategoryBudgetCaches({ userId: user.id, householdId: householdScopeRef.current?.householdId, budgetId: householdScopeRef.current?.budgetId }, cleanName, "Other");
      return;
    }
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before deleting a category.");
    const intent = categorySaveIntent(user.id, scope.householdId, scope.budgetId, cleanName, "delete");
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      const result = await supabase.rpc("delete_household_category", {
        p_household_id: scope.householdId,
        p_budget_id: scope.budgetId,
        p_name: cleanName,
      });
      if (result.error) throw new Error(`Delete category: ${result.error.message}`);
      const saved = parseCategoryMutationResult(result.data, "Other");
      if (userScopeIdRef.current !== user.id || householdScopeRef.current?.householdId !== scope.householdId || householdScopeRef.current?.budgetId !== scope.budgetId || saveIntentTokensRef.current.get(intent.key) !== intent) return;
      reconcileCategorySaveFailures(intent, saved.categories);
      setCategories(saved.categories);
      setBills(prev => prev.map(b => categoryMatches(b.category, cleanName) ? { ...b, category: saved.categoryName } : b));
      setTransactions(prev => prev.map(t => remapTransactionCategory(t, cleanName, saved.categoryName)));
      setDeletedTransactions(prev => prev.map(t => remapTransactionCategory(t, cleanName, saved.categoryName)));
      remapCategoryBudgetCaches({ userId: user.id, householdId: scope.householdId, budgetId: scope.budgetId }, cleanName, saved.categoryName);
    }, persist, intent);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation, reconcileCategorySaveFailures]);

  // ─── Settings ─────────────────────────────────────────────────────────────────

  const updateSettings = useCallback(async (s: Partial<Settings>) => {
    if (!user) return;
    assertCanEditHousehold("update household settings");
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before updating settings.");
    const scopeKey = `${user.id}:${scope.householdId}`;
    const authoritativeAtIntent = authoritativeSettingsByScopeRef.current.get(scopeKey)
      ?? settingsRef.current;
    if (!authoritativeSettingsByScopeRef.current.has(scopeKey)) {
      authoritativeSettingsByScopeRef.current.set(scopeKey, authoritativeAtIntent);
    }
    const patch: SettingsPatch = {
      ...s,
      ...(Object.prototype.hasOwnProperty.call(s, "paymentMethod")
        ? { paymentMethod: canonicalDebtPaymentMethod(s.paymentMethod) }
        : {}),
    };
    const fields = normalizedSettingsFields(Object.keys(patch));
    if (fields.length === 0) return;
    const token = genId();
    let fieldTokens = settingsFieldTokensRef.current.get(scopeKey);
    if (!fieldTokens) {
      fieldTokens = new Map<SettingsField, string>();
      settingsFieldTokensRef.current.set(scopeKey, fieldTokens);
    }
    fields.forEach(field => fieldTokens?.set(field, token));
    const previous = settingsRef.current;
    const optimistic = { ...previous, ...patch } as Settings;
    settingsRef.current = optimistic;
    setSettings(optimistic);
    if (demoMode) return;
    const saveStarted = Date.now();
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(
      () => enqueueMutationByKey(settingsWriteQueuesRef.current, scopeKey, async () => {
        const currentTokens = settingsFieldTokensRef.current.get(scopeKey) ?? new Map<SettingsField, string>();
        const effectivePatch = activeVersionedPatch(patch, token, currentTokens) as SettingsPatch;
        const effectiveFields = normalizedSettingsFields(Object.keys(effectivePatch));
        if (effectiveFields.length === 0) return;
        const expectedSettings = authoritativeSettingsByScopeRef.current.get(scopeKey)
          ?? authoritativeAtIntent;
        try {
          const result = await supabase.rpc("update_household_settings_patch", {
            p_household_id: scope.householdId,
            p_budget_id: scope.budgetId,
            p_expected: settingsDbPatch(expectedSettings, effectiveFields),
            p_patch: settingsDbPatch(effectivePatch, effectiveFields),
          });
          if (result.error || !result.data) {
            throw new Error(`Update household settings: ${result.error?.message ?? "no row was saved"}`);
          }
          const response = result.data as {
            settings?: unknown;
            debt_minimums?: Array<{ id?: unknown; snowball_minimum_boost?: unknown }>;
          };
          if (!response.settings) throw new Error("Update household settings: no settings were returned");
          const saved = normalizeSettingsRow(response.settings, expectedSettings);
          authoritativeSettingsByScopeRef.current.set(scopeKey, saved);
          const current = settingsRef.current;
          const merged = { ...current };
          effectiveFields.forEach(field => {
            if (currentTokens.get(field) === token) {
              if (Object.is(current[field], optimistic[field])) {
                (merged as unknown as Record<string, unknown>)[field] = saved[field];
              }
              currentTokens.delete(field);
            }
          });
          settingsRef.current = merged;
          setSettings(merged);
          const minimumBoosts = new Map(
            (Array.isArray(response.debt_minimums) ? response.debt_minimums : [])
              .filter(row => typeof row.id === "string")
              .map(row => [String(row.id), Number(row.snowball_minimum_boost ?? 0)]),
          );
          if (minimumBoosts.size > 0) {
            setBills(currentBills => reorderDebtPriorities(currentBills.map(bill =>
              minimumBoosts.has(bill.id)
                ? { ...bill, snowball_minimum_boost: minimumBoosts.get(bill.id) }
                : bill
            )));
          }
          void recordDiagnostic(user.id, {
            eventType: "performance", operation: "settings_save", platform: diagnosticPlatform(),
            durationMs: Date.now() - saveStarted,
          }).catch(() => undefined);
        } catch (error) {
          const rolledBack = rollbackVersionedPatch(
            settingsRef.current,
            expectedSettings,
            optimistic,
            effectiveFields,
            token,
            currentTokens,
          ) as Settings;
          settingsRef.current = rolledBack;
          setSettings(rolledBack);
          throw error;
        }
      }),
      persist,
    );
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const addAccount = useCallback(async (input: Omit<Account, "id" | "created_at" | "last_reconciled_at">) => {
    if (!user) return;
    assertCanEditHousehold("add an account");
    const now = new Date().toISOString();
    const account: Account = { ...input, id: genId(), created_at: now, last_reconciled_at: now };
    const openingBalanceId = genId();
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before adding an account.");
    const scopeKey = `${user.id}:${scope.householdId}`;
    const authoritativeAtIntent = authoritativeSettingsByScopeRef.current.get(scopeKey)
      ?? settingsRef.current;
    if (!authoritativeSettingsByScopeRef.current.has(scopeKey)) {
      authoritativeSettingsByScopeRef.current.set(scopeKey, authoritativeAtIntent);
    }
    const nextAccounts = [...accountsRef.current.filter(item => item.id !== account.id), account];
    const updatesOperatingAnchor = accountUpdatesOperatingAnchor(toAccountSnapshot(account));
    const accountAnchor = updatesOperatingAnchor
      ? operatingAccountAnchor(nextAccounts.map(toAccountSnapshot))
      : null;
    if (updatesOperatingAnchor && !accountAnchor) {
      throw new Error(
        "Use the same balance date for every active checking and cash account before adding this account.",
      );
    }
    const anchorPatch: SettingsPatch = accountAnchor ? {
      starting_balance: accountAnchor.balance,
      starting_balance_date: accountAnchor.date,
      calendar_start_date: settingsRef.current.calendar_start_date ?? `${accountAnchor.date.slice(0, 7)}-01`,
    } : {};
    const anchorFields = normalizedSettingsFields(Object.keys(anchorPatch));
    const anchorToken = genId();
    let anchorTokens = settingsFieldTokensRef.current.get(scopeKey);
    if (!anchorTokens) {
      anchorTokens = new Map<SettingsField, string>();
      settingsFieldTokensRef.current.set(scopeKey, anchorTokens);
    }
    anchorFields.forEach(field => anchorTokens?.set(field, anchorToken));
    const previousSettings = settingsRef.current;
    const optimisticSettings = { ...previousSettings, ...anchorPatch } as Settings;
    settingsRef.current = optimisticSettings;
    setSettings(optimisticSettings);
    if (demoMode) {
      accountsRef.current = nextAccounts;
      setAccounts(nextAccounts);
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(
      () => enqueueMutationByKey(settingsWriteQueuesRef.current, scopeKey, async () => {
        const expectedSettings = authoritativeSettingsByScopeRef.current.get(scopeKey)
          ?? authoritativeAtIntent;
        try {
          const result = await supabase.rpc("add_manual_account_with_anchor", {
            p_household_id: scope.householdId,
            p_budget_id: scope.budgetId,
            p_account: account,
            p_balance_id: openingBalanceId,
          });
          if (result.error || !result.data) {
            throw new Error(`Add account: ${result.error?.message ?? "no account was saved"}`);
          }
          const response = result.data as { account?: unknown; settings?: unknown };
          if (!response.account) throw new Error("Add account: the saved account was not returned");
          const savedAccount = normalizeAccountRow(response.account);
          const savedSettings = response.settings
            ? normalizeSettingsRow(response.settings, expectedSettings)
            : expectedSettings;
          authoritativeSettingsByScopeRef.current.set(scopeKey, savedSettings);
          authoritativeAccountsByIdRef.current.set(savedAccount.id, savedAccount);
          const next = [...accountsRef.current.filter(item => item.id !== savedAccount.id), savedAccount];
          accountsRef.current = next;
          setAccounts(next);
          const currentSettings = settingsRef.current;
          const mergedSettings = { ...currentSettings };
          anchorFields.forEach(field => {
            if (anchorTokens?.get(field) === anchorToken) {
              if (Object.is(currentSettings[field], optimisticSettings[field])) {
                (mergedSettings as unknown as Record<string, unknown>)[field] = savedSettings[field];
              }
              anchorTokens?.delete(field);
            }
          });
          settingsRef.current = mergedSettings;
          setSettings(mergedSettings);
        } catch (error) {
          const currentTokens = anchorTokens ?? new Map<SettingsField, string>();
          const rolledBack = rollbackVersionedPatch(
            settingsRef.current,
            expectedSettings,
            optimisticSettings,
            anchorFields,
            anchorToken,
            currentTokens,
          ) as Settings;
          settingsRef.current = rolledBack;
          setSettings(rolledBack);
          throw error;
        }
      }),
      persist,
    );
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const saveManualAccountChange = useCallback(async (
    intendedAccount: Account,
    recordBalance: boolean,
    diagnosticOperation: "account_save" | "reconciliation",
  ) => {
    if (!user) return;
    assertCanEditHousehold("update an account");
    const previousAccount = accountsRef.current.find(item => item.id === intendedAccount.id);
    if (!previousAccount) throw new Error("Account not found. Refresh and try again.");
    const scope = householdScopeRef.current;
    if (!scope) throw new Error("Choose a household before updating an account.");
    const budgetId = scope.budgetId;
    if (!budgetId) throw new Error("The active household budget is unavailable. Refresh and try again.");
    const scopeKey = `${user.id}:${scope.householdId}`;
    const authoritativeAccountAtIntent = authoritativeAccountsByIdRef.current.get(intendedAccount.id)
      ?? previousAccount;
    if (!authoritativeAccountsByIdRef.current.has(intendedAccount.id)) {
      authoritativeAccountsByIdRef.current.set(intendedAccount.id, authoritativeAccountAtIntent);
    }
    const authoritativeSettingsAtIntent = authoritativeSettingsByScopeRef.current.get(scopeKey)
      ?? settingsRef.current;
    if (!authoritativeSettingsByScopeRef.current.has(scopeKey)) {
      authoritativeSettingsByScopeRef.current.set(scopeKey, authoritativeSettingsAtIntent);
    }

    const nextAccounts = accountsRef.current.map(item => (
      item.id === intendedAccount.id ? intendedAccount : item
    ));
    const previousOperating = accountUpdatesOperatingAnchor(toAccountSnapshot(previousAccount));
    const intendedOperating = accountUpdatesOperatingAnchor(toAccountSnapshot(intendedAccount));
    const touchesOperatingAnchor = previousOperating || intendedOperating;
    const coherentAnchor = touchesOperatingAnchor
      ? operatingAccountAnchor(nextAccounts.map(toAccountSnapshot))
      : null;
    // Mixed observations are honest account history, but not a new aggregate
    // observation. Keep Forecast on the last coherent settings anchor until
    // every active operating account later aligns to one date.
    const anchorPatch: SettingsPatch = coherentAnchor ? {
      starting_balance: coherentAnchor.balance,
      starting_balance_date: coherentAnchor.date,
      calendar_start_date: settingsRef.current.calendar_start_date
        ?? `${coherentAnchor.date.slice(0, 7)}-01`,
    } : {};
    const anchorFields = normalizedSettingsFields(Object.keys(anchorPatch));
    const previousSettings = settingsRef.current;
    const optimisticSettings = { ...previousSettings, ...anchorPatch } as Settings;
    accountsRef.current = nextAccounts;
    setAccounts(nextAccounts);
    settingsRef.current = optimisticSettings;
    setSettings(optimisticSettings);
    if (demoMode) return;

    const mutationId = genId();
    const balanceHistoryId = genId();
    const editToken = genId();
    const anchorToken = genId();
    accountEditTokensRef.current.set(intendedAccount.id, editToken);
    let anchorTokens = settingsFieldTokensRef.current.get(scopeKey);
    if (!anchorTokens) {
      anchorTokens = new Map<SettingsField, string>();
      settingsFieldTokensRef.current.set(scopeKey, anchorTokens);
    }
    anchorFields.forEach(field => anchorTokens?.set(field, anchorToken));

    const persist: () => Promise<void> = () => runTrackedFinancialMutation(
      () => enqueueMutationByKey(settingsWriteQueuesRef.current, scopeKey, () => (
        enqueueMutationByKey(accountWriteQueuesRef.current, intendedAccount.id, async () => {
          if (accountEditTokensRef.current.get(intendedAccount.id) !== editToken) return;
          const expectedAccount = authoritativeAccountsByIdRef.current.get(intendedAccount.id)
            ?? authoritativeAccountAtIntent;
          const expectedSettings = authoritativeSettingsByScopeRef.current.get(scopeKey)
            ?? authoritativeSettingsAtIntent;
          try {
            const result = await updateManualAccountWithAnchorAtomically({
              householdId: scope.householdId,
              budgetId,
              expectedAccount,
              account: intendedAccount,
              mutationId,
              balanceId: balanceHistoryId,
              recordBalance,
            });
            const savedAccount = normalizeAccountRow(result.account);
            const savedSettings = normalizeSettingsRow(result.settings, expectedSettings);
            authoritativeAccountsByIdRef.current.set(savedAccount.id, savedAccount);
            authoritativeSettingsByScopeRef.current.set(scopeKey, savedSettings);

            if (accountEditTokensRef.current.get(savedAccount.id) === editToken) {
              const committedAccounts = accountsRef.current.map(item => (
                item.id === savedAccount.id ? savedAccount : item
              ));
              accountsRef.current = committedAccounts;
              setAccounts(committedAccounts);
              accountEditTokensRef.current.delete(savedAccount.id);
            }
            const currentSettings = settingsRef.current;
            const mergedSettings = { ...currentSettings };
            anchorFields.forEach(field => {
              if (anchorTokens?.get(field) === anchorToken) {
                if (Object.is(currentSettings[field], optimisticSettings[field])) {
                  (mergedSettings as unknown as Record<string, unknown>)[field] = savedSettings[field];
                }
                anchorTokens?.delete(field);
              }
            });
            settingsRef.current = mergedSettings;
            setSettings(mergedSettings);
            void recordDiagnostic(user.id, {
              eventType: "performance",
              operation: diagnosticOperation,
              platform: diagnosticPlatform(),
            }).catch(() => undefined);
          } catch (error) {
            if (accountEditTokensRef.current.get(intendedAccount.id) === editToken) {
              const rollbackAccount = authoritativeAccountsByIdRef.current.get(intendedAccount.id)
                ?? previousAccount;
              const rolledBackAccounts = accountsRef.current.map(item => (
                item.id === rollbackAccount.id ? rollbackAccount : item
              ));
              accountsRef.current = rolledBackAccounts;
              setAccounts(rolledBackAccounts);
            }
            const rolledBackSettings = rollbackVersionedPatch(
              settingsRef.current,
              expectedSettings,
              optimisticSettings,
              anchorFields,
              anchorToken,
              anchorTokens ?? new Map<SettingsField, string>(),
            ) as Settings;
            settingsRef.current = rolledBackSettings;
            setSettings(rolledBackSettings);
            void recordDiagnostic(user.id, {
              eventType: "save_failure",
              operation: diagnosticOperation,
              platform: diagnosticPlatform(),
              errorCode: diagnosticErrorCode(error),
            }).catch(() => undefined);
            throw error;
          }
        })
      )),
      persist,
    );
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const updateAccount = useCallback(async (account: Account) => {
    if (!user) return;
    const previous = accountsRef.current.find(item => item.id === account.id);
    if (!previous) throw new Error("Account not found. Refresh and try again.");
    const balanceChanged = (
      Math.abs(Number(previous.current_balance) - Number(account.current_balance)) >= 0.005
      || previous.balance_as_of !== account.balance_as_of
    );
    const intendedAccount = balanceChanged
      ? { ...account, last_reconciled_at: new Date().toISOString() }
      : account;
    await saveManualAccountChange(intendedAccount, balanceChanged, "account_save");
  }, [saveManualAccountChange, user]);

  const renameForecastAccount = useCallback(async (ref: ForecastAccountRef,name:string|null,expectedName:string) => {
    if(!user)throw new Error("Sign in to rename an account.");
    assertCanEditHousehold("rename an account");
    const scope=householdScopeRef.current,generation=financialScopeGenerationRef.current,uid=user.id;
    const canonical=resolveForecastAccountReference(ref,forecastAccounts),account=forecastAccounts.find(row=>row.ref===canonical);
    if(!scope?.householdId||!scope.budgetId||!account)throw new Error("Choose an active household account.");
    const normalized=normalizeAccountDisplayName(name);
    if(account.source==="manual"&&normalized===null)throw new Error("Enter an account name.");
    const nameScopeKey=`${uid}:${scope.householdId}:${scope.budgetId}`;
    const persistent=account.bankAccountId?transactionAccountIdentitiesRef.current.find(row=>row.id===account.bankAccountId)?.persistent_account_id?.trim():undefined;
    const queueKeys=[account.ref,...account.aliases,...(account.manualAccountId?[`manual:${account.manualAccountId}`]:[]),...(persistent?[`persistent:${persistent}`]:[])].map(alias=>`${nameScopeKey}:${alias}`);
    await enqueueMutationByKeys(accountRenameQueuesRef.current,queueKeys,async()=>{
      assertCanEditHousehold("rename an account");
      if(generation!==financialScopeGenerationRef.current||uid!==userScopeIdRef.current)throw new Error("The household changed. Reopen this account.");
      let data:any, verificationVersion:number;
      if(demoMode){
        const latestCatalog=buildForecastAccountCatalog({accounts:accountsRef.current,bankAccounts:transactionAccountIdentitiesRef.current,timeZone:householdTimeZone});
        const latest=latestCatalog.find(row=>row.ref===resolveForecastAccountReference(canonical,latestCatalog));
        const alreadyDesired=latest?.source==="bank" ? (transactionAccountIdentitiesRef.current.find(row=>row.id===latest.bankAccountId)?.display_name??null)===normalized : latest?.name===normalized;
        if(!latest||latest.name!==expectedName&&!alreadyDesired)throw new Error("This account name changed. Refresh and try again.");
        verificationVersion=++accountNameVersionRef.current;
        data={account_ref:latest.ref,accounts:latest.source==="manual"?[{id:latest.manualAccountId,name:normalized}]:[],bank_accounts:transactionAccountIdentitiesRef.current.map(row=>latest.aliases.includes(`bank:${row.id}`)?{...row,display_name:normalized??undefined}:row)};
      } else {
        const response=await supabase.rpc("rename_forecast_account",{p_household_id:scope.householdId,p_budget_id:scope.budgetId,p_account_ref:canonical,p_expected_name:expectedName,p_name:normalized});
        if(response.error)throw new Error(response.error.message);
        if(generation!==financialScopeGenerationRef.current||uid!==userScopeIdRef.current)throw new Error("The household changed. Reopen this account.");
        data=response.data;
        const manualIds=Array.isArray(data?.accounts)?data.accounts.map((row:any)=>row.id).filter((id:unknown):id is string=>typeof id==="string"):[];
        if(manualIds.length>1)throw new Error("The saved account name could not be verified.");
        verificationVersion=++accountNameVersionRef.current;
        const [bankCheck,manualCheck]=await Promise.all([
          supabase.rpc("get_household_forecast_accounts",{p_household_id:scope.householdId}),
          manualIds.length?supabase.from("accounts").select("id,name").eq("household_id",scope.householdId).in("id",manualIds):Promise.resolve({data:[],error:null}),
        ]);
        if(bankCheck.error||manualCheck.error)throw new Error("The account name was saved, but could not be refreshed. Reload the account before retrying.");
        data={...data,bank_accounts:bankCheck.data,accounts:manualCheck.data};
      }
      const bankRows=Array.isArray(data?.bank_accounts)?data.bank_accounts:[],manualRows=Array.isArray(data?.accounts)?data.accounts:[];
      const savedRef=parseForecastAccountRef(data?.account_ref);
      const renamedCatalog=buildForecastAccountCatalog({accounts,bankAccounts:normalizeConnectedBankRows(bankRows),householdId:demoMode?undefined:scope.householdId,budgetId:scope.budgetId,timeZone:householdTimeZone});
      const resolvedSaved=resolveForecastAccountReference(savedRef,renamedCatalog);
      const saved=renamedCatalog.find(row=>row.ref===resolvedSaved)??renamedCatalog.find(row=>row.source==="manual"&&row.manualAccountId===account.manualAccountId);
      const explicitFallback=saved?.source==="manual"&&Boolean(account.manualAccountId)&&saved.manualAccountId===account.manualAccountId&&bankRows.some((row:any)=>account.aliases.includes(`bank:${row.id}`)&&(row.account_id===saved.manualAccountId||row.flowledger_account_id===saved.manualAccountId));
      if(!saved||!(saved.ref===canonical||saved.aliases.includes(canonical!)||explicitFallback))throw new Error("The saved account name could not be verified.");
      const allowedManual=new Set([...account.aliases,...saved.aliases].filter(alias=>alias.startsWith("manual:")).map(alias=>alias.slice(7)));
      if(account.manualAccountId)allowedManual.add(account.manualAccountId);
      const explicitBankRows=bankRows.filter((row:any)=>{
        const links=[row.account_id,row.flowledger_account_id].filter(Boolean);
        return links.length>0&&links.every((id:string)=>allowedManual.has(id))&&(demoMode||row.household_id===scope.householdId)&&row.account_type==="depository"&&row.account_subtype===account.type;
      });
      const physicalClaims=new Set(explicitBankRows.map((row:any)=>row.persistent_account_id?`persistent:${row.persistent_account_id}`:`row:${row.id}`));
      if(physicalClaims.size>1)throw new Error("This account's bank links need review before renaming.");
      const aliasIds=new Set([...account.aliases,...saved.aliases].filter(alias=>alias.startsWith("bank:")).map(alias=>alias.slice(5)));
      explicitBankRows.forEach((row:any)=>aliasIds.add(row.id));
      const changedBanks=bankRows.filter((row:any)=>aliasIds.has(row.id));
      const changedManual=manualRows.filter((row:any)=>allowedManual.has(row.id));
      if(saved.source==="bank"&&!changedBanks.length||saved.source==="manual"&&!changedManual.length
        ||[...allowedManual].some(id=>!changedManual.some((row:any)=>row.id===id)))throw new Error("The saved account name could not be verified.");
      const canonicalOverride=saved.bankAccountId?(bankRows.find((row:any)=>row.id===saved.bankAccountId)?.display_name??null):null;
      const manualEffective=changedManual.find((row:any)=>row.id===saved.manualAccountId)?.name;
      const inconsistentNames=saved.source==="bank"
        ? changedBanks.some((row:any)=>(row.display_name??null)!==canonicalOverride)||changedManual.some((row:any)=>row.name!==saved.name)
        : changedBanks.some((row:any)=>row.display_name!=null&&row.display_name!==manualEffective);
      if(inconsistentNames)throw new Error("Account names changed while being refreshed. Reload this account and try again.");
      if(generation!==financialScopeGenerationRef.current||uid!==userScopeIdRef.current)throw new Error("The household changed. Reopen this account.");
      const nameScope=`${uid}:${scope.householdId}:${scope.budgetId}`;
      accountNameIntentsRef.current=acknowledgeAccountNameRead(normalizeConnectedBankRows(changedBanks),"bank",nameScope,verificationVersion,accountNameIntentsRef.current);
      accountNameIntentsRef.current=acknowledgeAccountNameRead(changedManual,"manual",nameScope,verificationVersion,accountNameIntentsRef.current);
      const keys=new Set([...changedBanks.map((row:any)=>`bank:${row.id}`),...changedManual.map((row:any)=>`manual:${row.id}`)]);
      const intents=accountNameIntentsRef.current.filter(intent=>intent.scope===nameScope&&keys.has(`${intent.kind}:${intent.id}`));
      const effectiveName=normalized??saved.name;
      const nameChanged=intents.some(intent=>intent.kind==="bank"?intent.name!==normalized:intent.name!==effectiveName);
      const mergeBanks=(rows:ConnectedBankAccount[])=>mergeAccountNameRead(rows,"bank",nameScope,0,intents);
      setTransactionAccountIdentities(previous=>{const next=mergeBanks(previous);transactionAccountIdentitiesRef.current=next;return next;});
      setConnectedBankAccounts(previous=>mergeBanks(previous));
      setAccounts(previous=>{const next=mergeAccountNameRead(previous,"manual",nameScope,0,intents);accountsRef.current=next;for(const row of next)authoritativeAccountsByIdRef.current.set(row.id,row);return next;});
      queryClient.removeQueries({queryKey:["budget-core",uid,scope.householdId,scope.budgetId]});
      if(nameChanged)throw new Error("This account name changed again. The latest saved name is shown; review it before retrying.");
    });
  },[user,forecastAccounts,accounts,transactionAccountIdentities,demoMode,householdTimeZone,assertCanEditHousehold,queryClient]);

  const updateConnectedBankAccountDisplayName = useCallback(async (accountId:string,displayName:string|null) => {
    const account=forecastAccounts.find(row=>row.source==="bank"&&(row.bankAccountId===accountId||row.aliases.includes(`bank:${accountId}`)));
    if(!account)throw new Error("Bank account not found. Refresh and try again.");
    await renameForecastAccount(account.ref,displayName,account.name);
  },[forecastAccounts,renameForecastAccount]);

  const reconcileAccount = useCallback(async (accountId: string, balance: number, asOfDate: string) => {
    if (!user) return;
    const account = accountsRef.current.find(item => item.id === accountId);
    if (!account) throw new Error("Account not found. Refresh and try again.");
    await saveManualAccountChange({
      ...account,
      current_balance: balance,
      balance_as_of: asOfDate,
      last_reconciled_at: new Date().toISOString(),
    }, true, "reconciliation");
  }, [saveManualAccountChange, user]);

  const archiveAccount = useCallback(async (accountId: string) => {
    const account = accounts.find(item => item.id === accountId);
    if (!account) return;
    await updateAccount({ ...account, is_active: false });
  }, [accounts, updateAccount]);

  const importStatementTransactions = useCallback(async (accountId: string, rows: ImportedTransactionRow[]) => {
    if (!user || !rows.length) return { imported: 0, duplicates: 0 };
    assertCanEditHousehold("import transactions");
    if (demoMode) {
      const existing = new Set(transactions.map(transaction => transaction.import_hash).filter(Boolean));
      const seen = new Set<string>();
      const fresh = rows.filter(row => !existing.has(row.importHash) && !seen.has(row.importHash) && !!seen.add(row.importHash));
      const records = fresh.map(row => ({
        id: genId(), account_id: accountId, import_hash: row.importHash,
        date: row.date, amount: row.amount, category: "Other", note: row.description, source: "statement",
      }));
      setTransactions(previous => [...previous, ...records]);
      return { imported: fresh.length, duplicates: rows.length - fresh.length };
    }
    let prepared: { fresh: ImportedTransactionRow[]; records: Record<string, unknown>[] } | null = null;
    const persist: () => Promise<{ imported: number; duplicates: number }> = () => runTrackedFinancialMutation(async () => {
      if (!prepared) {
        const hashes = rows.map(row => row.importHash);
        const existingResult = await applyHouseholdSelect(supabase.from("transactions").select("import_hash"), user.id).in("import_hash", hashes);
        if (existingResult.error) throw new Error(`Check statement duplicates: ${existingResult.error.message}`);
        const existing = new Set((existingResult.data ?? []).map((row: any) => row.import_hash));
        const seen = new Set<string>();
        const fresh = rows.filter(row => !existing.has(row.importHash) && !seen.has(row.importHash) && !!seen.add(row.importHash));
        prepared = {
          fresh,
          records: fresh.map(row => ({
            ...scopedPayload({ id: genId(), user_id: user.id, account_id: accountId, import_hash: row.importHash }),
            date: row.date, amount: row.amount, category: "Other", note: row.description, source: "statement",
          })),
        };
      }
      if (prepared.records.length) {
        await ensureSaved(supabase.from("transactions").upsert(prepared.records, { onConflict: "id" }), "Import statement");
        const savedRecords = prepared.records.map(({ user_id: _userId, ...record }) => record as unknown as Transaction);
        const savedIds = new Set(savedRecords.map(record => record.id));
        setTransactions(previous => [...previous.filter(record => !savedIds.has(record.id)), ...savedRecords]);
      }
      void recordDiagnostic(user.id, { eventType: "performance", operation: "statement_import", platform: diagnosticPlatform() }).catch(() => undefined);
      return { imported: prepared.fresh.length, duplicates: rows.length - prepared.fresh.length };
    }, persist);
    return persist();
  }, [user, demoMode, transactions, scopedPayload, applyHouseholdSelect, assertCanEditHousehold, runTrackedFinancialMutation]);

  const saveDecision = useCallback(async (scenario: DecisionScenario, result: DecisionResult, status: DecisionRecord["status"] = "saved") => {
    if (!user) throw new Error("Sign in to save a decision");
    assertCanEditHousehold("save a decision");
    const decision: DecisionRecord = { id: genId(), name: scenario.name, decision_type: scenario.type, scenario, result, status, funding_account_ref: scenario.funding_account_ref, deposit_account_ref: scenario.deposit_account_ref, calendar_date: status === "calendar" || status === "planned" ? scenario.date : undefined, next_due_date: status === "planned" ? scenario.date : undefined, created_at: new Date().toISOString() };
    if (demoMode) {
      setDecisions(previous => [decision, ...previous]);
      return decision;
    }
    const persist: () => Promise<DecisionRecord> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("decisions").upsert(scopedPayload({ id: decision.id, user_id: user.id, created_at: decision.created_at, ...decisionDbPayload(decision) }), { onConflict: "id" }),
        "Save decision",
      );
      setDecisions(previous => [decision, ...previous.filter(item => item.id !== decision.id)]);
      return decision;
    }, persist);
    return persist();
  }, [user, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  const updateDecision = useCallback(async (decision: DecisionRecord) => {
    if (!user) return;
    assertCanEditHousehold("update a decision");
    if (demoMode) {
      setDecisions(previous => previous.map(item => item.id === decision.id ? decision : item));
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(supabase.from("decisions").update({ ...decisionDbPayload(decision), updated_at: new Date().toISOString() }).eq("id", decision.id).select("id").single(), "Update decision");
      setDecisions(previous => previous.map(item => item.id === decision.id ? decision : item));
    }, persist);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, runTrackedFinancialMutation]);

  const deleteDecision = useCallback(async (id: string) => {
    if (!user) return;
    assertCanEditHousehold("delete a decision");
    if (demoMode) { setDecisions(previous => previous.filter(item => item.id !== id)); return; }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await deleteRowIdempotently("decisions", id, "Delete decision");
      setDecisions(previous => previous.filter(item => item.id !== id));
    }, persist);
    await persist();
  }, [user, demoMode, assertCanEditHousehold, deleteRowIdempotently, runTrackedFinancialMutation]);

  const importBills = useCallback(async (imported: Omit<Bill, "id" | "created_at">[]) => {
    if (!user) return;
    assertCanEditHousehold("import bills");
    imported.forEach(assertYearlyBillSchedule);
    const newBills = imported.map(b => ({
      ...b,
      frequency:   (["monthly", "quarterly", "yearly", "biweekly", "weekly"].includes(String(b.frequency)) ? b.frequency : "monthly") as "monthly" | "quarterly" | "yearly" | "biweekly" | "weekly",
      day_of_week: b.day_of_week ?? 0,
      next_payment_date: b.next_payment_date ?? undefined,
      id:          genId(),
      created_at:  new Date().toISOString(),
    }));
    if (demoMode) {
      setBills(prev => reorderDebtPriorities([...prev, ...newBills]));
      return;
    }
    const persist: () => Promise<void> = () => runTrackedFinancialMutation(async () => {
      await ensureSaved(
        supabase.from("bills").upsert(newBills.map(b => scopedPayload({ ...b, user_id: user.id })), { onConflict: "id" }),
        "Import bills",
      );
      const importedIds = new Set(newBills.map(bill => bill.id));
      setBills(prev => reorderDebtPriorities([...prev.filter(bill => !importedIds.has(bill.id)), ...newBills]));
    }, persist);
    await persist();
  }, [user, demoMode, scopedPayload, assertCanEditHousehold, runTrackedFinancialMutation]);

  // ─── Provider value ───────────────────────────────────────────────────────────

  const dashboardDataRevision = `${secondaryDataScopeKey ?? "none"}:${[
    billsRevision,
    overridesRevision,
    billDateMovesRevision,
    transactionsRevision,
    deletedTransactionsRevision,
    pendingBankTransactionsRevision,
    pendingPlanMatchesRevision,
    incomesRevision,
    goalsRevision,
    extraPaymentsRevision,
    categoriesRevision,
    accountsRevision,
    connectedBankAccountsRevision,
    householdTimeZoneRevision,
    transactionAccountIdentitiesRevision,
    decisionsRevision,
    plannedTransfersRevision, plannedOccurrencesRevision,
    settingsRevision,
  ].join(".")}`;
  useLayoutEffect(() => {
    dashboardDataRevisionRef.current = dashboardDataRevision;
    const pendingFreshness = pendingAuthoritativeFreshnessRef.current;
    if (
      pendingFreshness
      && pendingFreshness.requestId === loadRequestRef.current
      && pendingFreshness.beforeRevision !== dashboardDataRevision
    ) {
      pendingAuthoritativeFreshnessRef.current = null;
      if (authoritativeFreshnessTimerRef.current) {
        clearTimeout(authoritativeFreshnessTimerRef.current);
        authoritativeFreshnessTimerRef.current = null;
      }
      setDataUpdatedAt(current => authoritativeFreshnessTimestamp({
        currentTimestamp: current,
        revisionBeforeRefresh: pendingFreshness.beforeRevision,
        revisionAfterRefresh: dashboardDataRevision,
        authoritativeTimestamp: pendingFreshness.updatedAt,
      }));
    }
  }, [dashboardDataRevision]);
  const budgetContextValue: BudgetContextType = {
      autoMatchingTransactionIds, newAutoApprovalIds, acknowledgeAutoApprovals,
      autoBillSavings, canMakeBillSavingsAvailable, makeBillSavingsAvailable,
      bills, overrides, billDateMoves, transactions, deletedTransactions, pendingBankTransactions, pendingPlanMatches, incomes, goals, extraPayments, categories, settings, accounts, connectedBankAccounts, transactionAccountIdentities, householdTimeZone, decisions,
      plannedAccountTransfers, plannedTransferOccurrences, plannedTransfersReady, plannedTransfersError, savePlannedAccountTransfer, convertBillToPlannedTransfer, deletePlannedAccountTransfer, savePlannedTransferOccurrence, getPlannedTransferIssues,
      forecastAccounts, accountForecastPreferences, accountForecastReady, accountForecastError, selectedForecastAccountRef, setSelectedForecastAccountRef,
      renameForecastAccount, getForecastPlanCoverage, setForecastAccountRoutingBatch,
      hiddenForecastAccountRefs, forecastVisibilityReady, forecastVisibilityError, setAccountForecastVisible, getAccountForecast, saveAccountForecastPreference, setForecastAccountRouting, resolveTransactionAccountRef,
      households, householdMembers, householdActivity, householdDetailsReady, categoriesReady, activeHousehold, householdRole, canEditHousehold,
      refreshHouseholds, renameActiveHousehold, saveActiveHouseholdNickname, refreshHouseholdNicknames, refreshHouseholdsForPrivacy, refreshHouseholdActivity, switchHousehold, createHouseholdInvite, acceptHouseholdInvite,
      updateHouseholdMemberRole, removeHouseholdMember, leaveActiveHousehold,
      forecastConfidence, loading, startupCoreReady, loadError, dataUpdatedAt, retryBudgetLoad, refreshBankData, demoMode,
      saveStatus, saveError, retryLastSave, clearSaveError,
      dashboardFilter, setDashboardFilter,
      addBill, updateBill, pauseDebtPayments, resumeDebtPayments, editDebtPaymentPause, stopFutureBill, deleteBill, deleteBillMistake, getBillById,
      getOverride, getAmount, getPaidAmount, setPaidAmount, closeMatchedBillPayment, setCustomAmount, setPlannedDebtAmount, getCustomDueDay, setCustomDueDay,
      setBillOccurrenceAmount, skipBillOccurrence, endBillSeriesBeforeOccurrence,
      moveBillOccurrence, removeBillOccurrenceMove, getBillDateMoveForOccurrence, getBillDateMovesForMonth,
      getMonthlyBills, getBillOccurrencesInMonth, getBillOccurrenceAmount, getBillMonthlyTotal, getBillEffectiveMonthlyTotal, getDebtMonthSettlements, getDebtSourceCommitment, getDebtPlanForMonth, getDebtPayoffMonths, getRemainingDebtPlanForMonth,
      runSnowball, previewDebtSnowball, applyDebtSnowballPayment, saveExtraPayment, getExtraPayment, deleteExtraPayment, removeDebtSnowballPayment, finalizeBillPayment,
      addBucketPurchase, removeBucketPurchase, previewBucketPurchaseSafetyStop, previewBucketBudgetSafetyStop,
      addTransaction, updateTransaction, deleteTransaction, restoreDeletedTransaction, undoRecentChange, saveTransfer, deleteTransfer, matchTransactionToBill, unmatchTransactionFromBill, matchPendingTransactionToBill, matchPendingTransactionToManual, matchPendingTransactionToBucket, createTransactionForPendingCharge, removePendingPlanMatch, reconcileTransaction, createSpendingBucketForTransaction, undoTransactionReconciliation, removeReviewSurplusFunding, getTransactionsForMonth,
      addIncome, updateIncome, deleteIncome, getMonthlyIncome, getIncomeOccurrencesInMonth,
      addGoal, updateGoal, closeSpendingBucket, closeSpendingBucketAndRouteRemainder, reopenSpendingBucket, archiveSpendingBucket, restoreArchivedSpendingBucket, deleteGoal, checkGoalAffordability,
      getCashFlow, getDailyBalances, previewTransactionSafetyStop, getCalendarDailyBalances, getPlanSimulationBaseline,
      addCategory, updateCategory, deleteCategory,
      updateSettings, importBills,
      addAccount, updateAccount, updateConnectedBankAccountDisplayName, reconcileAccount, archiveAccount, importStatementTransactions,
      saveDecision, updateDecision, deleteDecision,
      selectedYear, setSelectedYear,
  };

  return (
    <BudgetContext.Provider value={budgetContextValue}>
      <DashboardFinancialSnapshotController
        budget={budgetContextValue}
        dataRevision={dashboardDataRevision}
        userId={userId}
      >
        {children}
      </DashboardFinancialSnapshotController>
    </BudgetContext.Provider>
  );
}

function DashboardFinancialSnapshotController({
  budget,
  children,
  dataRevision,
  userId,
}: {
  budget: BudgetContextType;
  children: React.ReactNode;
  dataRevision: string;
  userId: string | null;
}) {
  const {
    accounts,
    activeHousehold,
    bills,
    categories,
    connectedBankAccounts,
    extraPayments,
    autoMatchingTransactionIds,
    forecastConfidence,
    getBillMonthlyTotal,
    getBillOccurrencesInMonth,
    getCashFlow,
    getDailyBalances,
    getDebtMonthSettlements,
    getMonthlyBills,
    getMonthlyIncome,
    getPaidAmount,
    getDebtSourceCommitment,
    getRemainingDebtPlanForMonth,
    getTransactionsForMonth,
    goals,
    householdTimeZone,
    incomes,
    pendingBankTransactions,
    pendingPlanMatches,
    settings,
    startupCoreReady,
    transactions,
  } = budget;
  const [computedSnapshot, setComputedSnapshot] =
    useState<DashboardFinancialSnapshotState | null>(null);
  const [buildFailure, setBuildFailure] = useState<{
    attempt: number;
    message: string;
    targetKey: string;
  } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [mountedDashboardContentKeys, setMountedDashboardContentKeys] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  const [householdDateEpoch, setHouseholdDateEpoch] = useState(0);
  const retryDelayRef = useRef(2000);
  const cancelBuildRef = useRef<(() => void) | null>(null);
  const segments = useSegments();
  // Expo Router omits the index segment for the Dashboard route.
  const dashboardRouteDemanded = segments[0] === "(tabs)"
    && segments.length === 1;
  const dashboardSnapshotDemanded = dashboardRouteDemanded;
  useLayoutEffect(() => {
    if (!dashboardRouteDemanded) cancelBuildRef.current?.();
  }, [dashboardRouteDemanded]);
  useEffect(() => {
    let active = true;
    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnight = () => {
      if (!active) return;
      const delay = millisecondsUntilHouseholdDateChanges(
        new Date(),
        householdTimeZone,
      );
      midnightTimer = setTimeout(() => {
        if (!active) return;
        setHouseholdDateEpoch(current => current + 1);
        scheduleMidnight();
      }, delay + 25);
    };
    const refreshVisibleDate = () => {
      if (active) setHouseholdDateEpoch(current => current + 1);
    };
    const appStateSubscription = AppState.addEventListener("change", state => {
      if (state === "active") refreshVisibleDate();
    });
    const unsubscribeWebResume = Platform.OS === "web"
      && typeof document !== "undefined"
      && typeof window !== "undefined"
      ? subscribeHouseholdDateResumeEvents({
          documentTarget: document,
          windowTarget: window,
          onRefresh: refreshVisibleDate,
        })
      : null;
    scheduleMidnight();
    return () => {
      active = false;
      if (midnightTimer) clearTimeout(midnightTimer);
      appStateSubscription.remove();
      unsubscribeWebResume?.();
    };
  }, [householdTimeZone]);
  const asOfDate = useMemo(
    () => safeLocalDateInTimeZone(new Date(), householdTimeZone),
    [householdDateEpoch, householdTimeZone],
  );
  const [asOfYear, asOfMonthNumber, asOfDay] = asOfDate.split("-").map(Number);
  const asOfMonth = asOfMonthNumber - 1;
  const secondaryScopeKey = userId && activeHousehold?.householdId
    ? `${userId}:${activeHousehold.householdId}`
    : null;
  const budgetScopeRevision = activeHousehold?.budgetId ?? "";
  const categoryBudgetScope = useMemo<CategoryBudgetScope>(() => ({
    userId,
    householdId: activeHousehold?.householdId,
    budgetId: activeHousehold?.budgetId,
  }), [activeHousehold?.budgetId, activeHousehold?.householdId, userId]);
  const categoryBudgetKey = secondaryScopeKey
    ? `${secondaryScopeKey}:${budgetScopeRevision.length}:${budgetScopeRevision}:${asOfYear}-${asOfMonth}`
    : null;
  const cachedCategoryBudgets = useMemo(
    () => categoryBudgetKey
      ? readCategoryBudgetCache(asOfMonth, asOfYear, categoryBudgetScope)
      : {},
    [asOfMonth, asOfYear, categoryBudgetKey, categoryBudgetScope],
  );
  const cachedCategoryBudgetsExact = Boolean(
    categoryBudgetKey
    && hasCategoryBudgetCache(asOfMonth, asOfYear, categoryBudgetScope)
  );
  const [loadedCategoryBudgets, setLoadedCategoryBudgets] = useState<{
    error: string | null;
    exact: boolean;
    key: string | null;
    value: Record<string, number>;
  }>({ error: null, exact: false, key: null, value: {} });
  const categoryBudgets = loadedCategoryBudgets.key === categoryBudgetKey
    ? loadedCategoryBudgets.value
    : cachedCategoryBudgets;
  const categoryBudgetsExact = loadedCategoryBudgets.key === categoryBudgetKey
    ? loadedCategoryBudgets.exact
    : cachedCategoryBudgetsExact;
  const categoryBudgetsError = loadedCategoryBudgets.key === categoryBudgetKey
    ? loadedCategoryBudgets.error
    : null;

  useEffect(() => {
    if (!categoryBudgetKey) {
      setLoadedCategoryBudgets({ error: null, exact: false, key: null, value: {} });
      return;
    }
    let cancelled = false;
    let remoteTimer: ReturnType<typeof setTimeout> | null = null;
    const readExactCache = () => {
      if (cancelled) return;
      setLoadedCategoryBudgets({
        error: null,
        exact: hasCategoryBudgetCache(asOfMonth, asOfYear, categoryBudgetScope),
        key: categoryBudgetKey,
        value: readCategoryBudgetCache(asOfMonth, asOfYear, categoryBudgetScope),
      });
    };
    readExactCache();
    const unsubscribe = subscribeCategoryBudgets(readExactCache);

    if (startupCoreReady && userId && dashboardSnapshotDemanded) {
      const remoteDelay = hasCategoryBudgetCache(
        asOfMonth,
        asOfYear,
        categoryBudgetScope,
      ) ? 3000 : 0;
      remoteTimer = setTimeout(() => {
        void loadCategoryBudgetsExact(
          categoryBudgetScope,
          asOfMonth,
          asOfYear,
        ).then(result => {
          if (!cancelled) {
            setLoadedCategoryBudgets({
              error: result.exact ? null : result.error,
              exact: result.exact,
              key: categoryBudgetKey,
              value: result.value,
            });
          }
        }).catch(error => {
          if (!cancelled) {
            setLoadedCategoryBudgets({
              error: error instanceof Error
                ? error.message
                : "Category plan unavailable.",
              exact: false,
              key: categoryBudgetKey,
              value: readCategoryBudgetCache(
                asOfMonth,
                asOfYear,
                categoryBudgetScope,
              ),
            });
          }
        });
      }, remoteDelay);
    }

    return () => {
      cancelled = true;
      if (remoteTimer) clearTimeout(remoteTimer);
      unsubscribe();
    };
  }, [
    asOfMonth,
    asOfYear,
    categoryBudgetKey,
    categoryBudgetScope,
    dashboardSnapshotDemanded,
    retryNonce,
    startupCoreReady,
    userId,
  ]);

  const categoryBudgetRevision = useMemo(
    () => JSON.stringify(
      Object.entries(categoryBudgets)
        .sort(([left], [right]) => left.localeCompare(right)),
    ),
    [categoryBudgets],
  );
  const identity = useMemo<DashboardFinancialSnapshotIdentity | null>(
    () => userId && activeHousehold?.householdId
      ? {
          userId,
          householdId: activeHousehold.householdId,
          budgetId: activeHousehold.budgetId ?? null,
          dataRevision,
          planInputRevision: `${budgetScopeRevision.length}:${budgetScopeRevision}:${asOfYear}:${asOfDate}:${categoryBudgetRevision}`,
        }
      : null,
    [
      activeHousehold?.budgetId,
      activeHousehold?.householdId,
      asOfDate,
      budgetScopeRevision,
      categoryBudgetRevision,
      dataRevision,
      asOfYear,
      userId,
    ],
  );
  const snapshotKey = identity ? dashboardFinancialSnapshotKey(identity) : null;
  const dashboardFinancialSnapshot = useMemo(
    () => selectDashboardFinancialSnapshotForRender({
      identity,
      startupCoreReady,
      computed: computedSnapshot,
    }),
    [computedSnapshot, identity, snapshotKey, startupCoreReady],
  );

  useEffect(() => {
    retryDelayRef.current = 2000;
    setBuildFailure(current => (
      current?.targetKey === snapshotKey ? current : null
    ));
  }, [snapshotKey]);

  useEffect(() => {
    if (!buildFailure || buildFailure.targetKey !== snapshotKey) return;
    const delay = retryDelayRef.current;
    retryDelayRef.current = Math.min(delay * 2, 60_000);
    const retryTimer = setTimeout(() => {
      setComputedSnapshot(current => (
        current?.status === "error" && current.key === buildFailure.targetKey
          ? null
          : current
      ));
      setRetryNonce(current => current + 1);
    }, delay);
    return () => clearTimeout(retryTimer);
  }, [buildFailure, snapshotKey]);

  useEffect(() => {
    cancelBuildRef.current?.();
    cancelBuildRef.current = null;
    if (
      !identity
      || !snapshotKey
      || !startupCoreReady
      || !dashboardSnapshotDemanded
    ) return;
    if (!categoryBudgetsExact) {
      if (categoryBudgetsError && computedSnapshot?.key !== snapshotKey) {
        const message = "Category plan is not ready. Check your connection and retry.";
        setComputedSnapshot(current => dashboardSnapshotAfterBuildError(
          current,
          identity,
          message,
        ));
        setBuildFailure(current => ({
          attempt: current?.targetKey === snapshotKey
            ? current.attempt + 1
            : 1,
          message,
          targetKey: snapshotKey,
        }));
      }
      return;
    }
    if (computedSnapshot?.key === snapshotKey) return;

    const nextMonth = (asOfMonth + 1) % 12;
    const nextMonthYear = asOfYear + Math.floor((asOfMonth + 1) / 12);
    const lastForecastOffset = dashboardDecisionForecastMonthLimit(
      settings.forecast_horizon_months,
    ) - 1;
    const finalForecastMonth = (asOfMonth + lastForecastOffset) % 12;
    const finalForecastMonthYear = asOfYear
      + Math.floor((asOfMonth + lastForecastOffset) / 12);
    let preparedCashFlow: CashFlow | undefined;
    let preparedCurrentMonthBalances: DailyBalance[] | undefined;
    let preparedReviewCenterCount: number | undefined;
    let preparedPostedIncome: number | undefined;
    let preparedRecentActivity: ReturnType<
      typeof selectRecentDashboardActivity
    > | undefined;
    const connectedBankAnchor = connectedCheckingObservedAnchor(
      connectedBankAccounts,
      householdTimeZone,
    );
    const observedAnchor = connectedBankAnchor
      ?? operatingAccountAnchor(accounts.map(toAccountSnapshot));
    const projectionMonths = financialProjectionPreparationMonths({
      asOfDate,
      startingBalanceDate: settings.starting_balance_date,
      observedAnchorDate: observedAnchor?.date,
      targetMonth: finalForecastMonth,
      targetYear: finalForecastMonthYear,
    });
    const stages: Array<() => void> = [
      () => {
        preparedCashFlow = getCashFlow(asOfMonth, asOfYear);
      },
      ...projectionMonths.map(({ month, year }) => () => {
        const balances = getDailyBalances(month, year);
        if (month === asOfMonth && year === asOfYear) {
          preparedCurrentMonthBalances = balances;
        }
      }),
      () => { getRemainingDebtPlanForMonth(asOfMonth, asOfYear); },
      () => { getRemainingDebtPlanForMonth(nextMonth, nextMonthYear); },
      () => {
        preparedReviewCenterCount = countReviewQueue(transactions, asOfDate, undefined, autoMatchingTransactionIds);
      },
      () => {
        preparedPostedIncome = sumPostedDashboardIncome(
          getTransactionsForMonth(asOfMonth, asOfYear),
          connectedBankAccounts,
        );
      },
      () => {
        preparedRecentActivity = selectRecentDashboardActivity(
          getTransactionsForMonth(asOfMonth, asOfYear),
        );
      },
      () => {
        const ready = buildDashboardFinancialSnapshot(identity, {
          now: new Date(asOfYear, asOfMonth, asOfDay, 12),
          selectedYear: asOfYear,
          settings,
          forecastConfidence,
          accounts,
          connectedBankAccounts,
          pendingBankTransactions,
          pendingPlanMatches,
          categories,
          categoryBudgets,
          goals,
          incomes,
          getMonthlyBills,
          getMonthlyIncome,
          getTransactionsForMonth,
          getDailyBalances,
          getBillMonthlyTotal,
          getPaidAmount,
          getBillOccurrencesInMonth,
          getDebtMonthSettlements,
          allBills: bills,
          allTransactions: transactions,
          extraPayments,
          preparedCashFlow,
          preparedCurrentMonthBalances,
          reviewCenterCount: preparedReviewCenterCount ?? 0,
          postedIncome: preparedPostedIncome ?? 0,
          recentActivity: preparedRecentActivity,
          getCashFlow,
          getDebtSourceCommitment,
          getRemainingDebtPlanForMonth,
        });
        retryDelayRef.current = 2000;
        setBuildFailure(null);
        setComputedSnapshot(ready);
      },
    ];
    const cancel = startCancellableStageQueue({
      stages,
      schedule: (work, delay) => setTimeout(work, delay),
      cancelScheduled: handle => clearTimeout(handle),
      shouldYield: () => {
        const scheduling = typeof navigator !== "undefined"
          ? (navigator as Navigator & {
              scheduling?: { isInputPending?: () => boolean };
            }).scheduling
          : undefined;
        return scheduling?.isInputPending?.() ?? false;
      },
      onError: error => {
        const message = error instanceof Error
          ? error.message
          : "Dashboard data is not ready.";
        setComputedSnapshot(current => dashboardSnapshotAfterBuildError(
          current,
          identity,
          message,
        ));
        setBuildFailure(current => ({
          attempt: current?.targetKey === snapshotKey
            ? current.attempt + 1
            : 1,
          message,
          targetKey: snapshotKey,
        }));
      },
    });
    cancelBuildRef.current = cancel;
    // Let the O(1) Dashboard shell paint and accept a rapid second-tab touch
    // before beginning any financial projection work.
    return cancel;
  }, [
    accounts,
    asOfDate,
    asOfDay,
    asOfMonth,
    asOfYear,
    bills,
    categories,
    categoryBudgets,
    categoryBudgetsError,
    categoryBudgetsExact,
    computedSnapshot?.key,
    connectedBankAccounts,
    extraPayments,
    autoMatchingTransactionIds,
    dashboardSnapshotDemanded,
    forecastConfidence,
    getBillMonthlyTotal,
    getBillOccurrencesInMonth,
    getCashFlow,
    getDailyBalances,
    getDebtMonthSettlements,
    getMonthlyBills,
    getMonthlyIncome,
    getPaidAmount,
    getDebtSourceCommitment,
    getRemainingDebtPlanForMonth,
    getTransactionsForMonth,
    goals,
    identity,
    incomes,
    pendingBankTransactions,
    pendingPlanMatches,
    retryNonce,
    settings,
    snapshotKey,
    startupCoreReady,
    transactions,
  ]);

  const retryDashboardFinancialSnapshot = useCallback(() => {
    retryDelayRef.current = 2000;
    setBuildFailure(null);
    setComputedSnapshot(current => current?.status === "error" ? null : current);
    setRetryNonce(current => current + 1);
  }, []);
  const acknowledgeDashboardSnapshotContentMounted = useCallback(
    (contentKey: string) => {
      setMountedDashboardContentKeys(current => {
        const next = new Map(current);
        next.set(contentKey, (next.get(contentKey) ?? 0) + 1);
        return next;
      });
      let released = false;
      return () => {
        if (released) return;
        released = true;
        setMountedDashboardContentKeys(current => {
          const next = new Map(current);
          const remaining = (next.get(contentKey) ?? 1) - 1;
          if (remaining > 0) next.set(contentKey, remaining);
          else next.delete(contentKey);
          return next;
        });
      };
    },
    [],
  );
  const dashboardSnapshotContentMountedForKey = Boolean(
    snapshotKey && (mountedDashboardContentKeys.get(snapshotKey) ?? 0) > 0,
  );
  const exactSnapshotReady = computedSnapshot?.key === snapshotKey
    && computedSnapshot.status === "ready";
  const exactSnapshotError = computedSnapshot?.key === snapshotKey
    && computedSnapshot.status === "error";
  const dashboardSnapshotStartupSettled = !dashboardSnapshotDemanded
    || (
      (exactSnapshotReady || exactSnapshotError)
      && dashboardSnapshotContentMountedForKey
    );
  const contextValue = useMemo(() => ({
    dashboardFinancialSnapshot,
    dashboardSnapshotTargetKey: snapshotKey,
    dashboardSnapshotDemanded,
    dashboardSnapshotContentMountedForKey,
    dashboardSnapshotStartupSettled,
    acknowledgeDashboardSnapshotContentMounted,
    retryDashboardFinancialSnapshot,
  }), [
    dashboardFinancialSnapshot,
    snapshotKey,
    dashboardSnapshotDemanded,
    dashboardSnapshotContentMountedForKey,
    dashboardSnapshotStartupSettled,
    acknowledgeDashboardSnapshotContentMounted,
    retryDashboardFinancialSnapshot,
  ]);

  return (
    <DashboardFinancialSnapshotContextProvider value={contextValue}>
      {children}
    </DashboardFinancialSnapshotContextProvider>
  );
}

export function useBudget() {
  const ctx = useContext(BudgetContext);
  if (!ctx) throw new Error("useBudget must be used within BudgetProvider");
  return ctx;
}
