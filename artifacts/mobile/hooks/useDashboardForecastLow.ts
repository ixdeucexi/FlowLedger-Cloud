import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { useDashboardFinancialSnapshotStatus } from "@/context/DashboardFinancialSnapshotContext";
import { useBudget } from "@/context/BudgetContext";
import { scanDashboardForecastLow, type DashboardForecastLow } from "@/lib/dashboardForecastLow";

export function useDashboardForecastLow(snapshotKey: string, todayIso: string): DashboardForecastLow {
  const {
    settings, startupCoreReady, loadError, saveError, plannedTransfersReady, plannedTransfersError,
    getDailyBalances, getPlannedTransferIssues,
  } = useBudget();
  const { forecast_horizon_months: horizonMonths, safety_floor: floor, starting_balance_date: startingBalanceDate } = settings;
  const { dashboardSnapshotTargetKey } = useDashboardFinancialSnapshotStatus();
  const error = Boolean(loadError || saveError || plannedTransfersError);
  const ready = dashboardSnapshotTargetKey === snapshotKey && startupCoreReady && plannedTransfersReady && !error;
  const request = useMemo(() => ({
    snapshotKey, ready, startDate: todayIso, startingBalanceDate, horizonMonths, floor, getDailyBalances, getPlannedTransferIssues,
  }), [snapshotKey, ready, todayIso, startingBalanceDate, horizonMonths, floor, getDailyBalances, getPlannedTransferIssues]);
  const [result, setResult] = useState<{ request: typeof request; value: DashboardForecastLow }>();

  useFocusEffect(useCallback(() => {
    if (!request.ready) return;
    const scan = scanDashboardForecastLow(request);
    let timer: ReturnType<typeof setTimeout>;
    function advance() {
      try {
        const step = scan.next();
        if (step.done) setResult({ request, value: step.value });
        else timer = setTimeout(advance, 0);
      } catch {
        setResult({ request, value: { status: "unavailable" } });
      }
    }
    // Keep rendering the dashboard independent of the full safety window.
    timer = setTimeout(advance, 0);
    return () => clearTimeout(timer);
  }, [request]));

  if (error) return { status: "unavailable" };
  // Never retain another household's or a previous plan's number during a refresh.
  return result?.request === request ? result.value : { status: "loading" };
}
