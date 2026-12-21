import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { accountForecastLabel } from "@/components/AccountForecastPicker";
import { PlannedTransferManager } from "@/components/PlannedTransferManager";
import {
  PrivacyPressable as Pressable,
  PrivacyText as Text,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useAuth } from "@/context/AuthContext";
import { useBudget } from "@/context/BudgetContext";
import { FloLauncher } from "@/components/FloLauncher";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { dateOnlyToLocalDate } from "@/lib/dateLabels";
import { useColors } from "@/hooks/useColors";

export default function TransfersScreen() {
  const c = useColors();
  const isDesktop = useDesktopExperience();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { activeHousehold, accountForecastReady, forecastAccounts } = useBudget();
  const accounts = isDesktop && accountForecastReady && activeHousehold
    ? forecastAccounts.filter(account => account.active && !account.unavailableReason)
    : [];
  const scope = `${user?.id ?? "demo"}:${activeHousehold?.householdId ?? "none"}:${activeHousehold?.budgetId ?? "none"}`;
  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: c.background }]}
      contentContainerStyle={isDesktop ? styles.desktopContent : [styles.scrollContent, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 112 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={isDesktop ? styles.workspace : styles.content}>
        <View style={isDesktop ? styles.plans : { gap: 16 }}>
          <View style={styles.toolbar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/bills")}
              style={({ pressed }) => [styles.back, isDesktop && { minHeight: 24 }, { opacity: pressed ? 0.72 : 1 }]}
            >
              <Feather name="chevron-left" size={20} color={c.primary} />
              <Text style={[styles.backText, { color: c.primary }]}>Back</Text>
            </Pressable>
            {!isDesktop && <FloLauncher desktop={false} inline />}
          </View>
          <PlannedTransferManager key={scope} title="Transfers" presentation="page" />
        </View>
        {isDesktop && (
          <View style={[styles.rail, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text accessibilityRole="header" style={[styles.railTitle, { color: c.foreground }]}>Your accounts</Text>
            <Text style={[styles.hint, { color: c.mutedForeground }]}>
              {!accountForecastReady || !activeHousehold ? "Loading accounts…" : accounts.length < 2
                ? "You need two available accounts to plan a transfer."
                : "Check your recorded balances before planning a transfer."}
            </Text>
            {accounts.map(account => (
              <View key={account.ref} style={[styles.account, { borderColor: c.border }]}>
                <View style={[styles.icon, { backgroundColor: c.primary + "15" }]}>
                  <Feather name={account.type === "savings" ? "target" : account.type === "cash" ? "dollar-sign" : "credit-card"} size={16} color={c.primary} />
                </View>
                <View style={styles.accountCopy}>
                  <Text style={[styles.accountName, { color: c.foreground }]}>{accountForecastLabel(account)}</Text>
                  <Text style={[styles.hint, { color: c.mutedForeground }]}>
                    {account.asOfDate
                      ? "As of " + (dateOnlyToLocalDate(account.asOfDate)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) ?? account.asOfDate)
                      : account.type === "savings" ? "Savings" : account.type === "cash" ? "Cash" : "Checking"}
                  </Text>
                </View>
                {account.currentBalance === null
                  ? <Text style={[styles.hint, { color: c.mutedForeground }]}>Unavailable</Text>
                  : <Text sensitive style={[styles.amount, { color: account.currentBalance < 0 ? c.destructive : c.foreground }]}>
                      {account.currentBalance.toLocaleString("en-US", { style: "currency", currency: "USD" })}
                    </Text>}
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/(tabs)/accounts")}
              style={({ pressed }) => [styles.openAccounts, { backgroundColor: c.primary + "12", opacity: pressed ? 0.75 : 1 }]}
            >
              <Text style={[styles.accountName, { color: c.primary }]}>View accounts</Text>
              <Feather name="arrow-right" size={16} color={c.primary} />
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  desktopContent: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 40 },
  workspace: { width: "100%", maxWidth: 1752, alignSelf: "center", flexDirection: "row", alignItems: "flex-start", gap: 18 },
  plans: { flex: 1, minWidth: 0, gap: 12 },
  rail: { width: "32%", minWidth: 278, maxWidth: 420, borderWidth: 1, borderRadius: 16, padding: 18, gap: 10, marginTop: 36 },
  railTitle: { fontSize: 18, letterSpacing: -0.35, fontFamily: "Inter_700Bold" },
  hint: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_500Medium" },
  account: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingTop: 14, paddingBottom: 4, borderTopWidth: 1 },
  accountCopy: { flex: 1, minWidth: 100, gap: 2 },
  accountName: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" },
  amount: { fontSize: 14, fontVariant: ["tabular-nums"], fontFamily: "Inter_700Bold", marginLeft: "auto" },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  openAccounts: { marginTop: 4, paddingHorizontal: 12, minHeight: 40, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  screen: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 20 },
  content: { width: "100%", maxWidth: 840, alignSelf: "center", gap: 16 },
  toolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  back: { minHeight: 44, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 3 },
  backText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
