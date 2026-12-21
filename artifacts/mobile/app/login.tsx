import Feather from "@expo/vector-icons/Feather";
import * as AppleAuthentication from "expo-apple-authentication";
import { FlowBackdrop } from "@/components/FlowBackdrop";
import { useGlobalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";

import { FlowWordmark } from "@/components/FlowWordmark";
import { PremiumBackdrop } from "@/components/PremiumBackdrop";
import { useAuth } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import { useDesktopExperience } from "@/hooks/useDesktopExperience";
import { clearStoredSetupStep } from "@/lib/setupProgress";
import { accountTipRoute } from "@/lib/accountTips";
import { clearAccountTipReturnIntent, saveAccountTipReturnIntent } from "@/lib/accountTipReturnIntent";

function GoogleMark() {
  return (
    <View style={styles.googleMark}>
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <Path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <Path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
        <Path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
      </Svg>
    </View>
  );
}

function WebsiteIntro() {
  const forecast = "M2 61H48Q57 61 62 67L94 106Q100 113 110 113H153Q161 113 167 117L180 125Q186 129 196 129H236Q244 129 248 121L278 28Q281 19 290 19H336Q345 19 352 23L372 36Q379 40 388 40H438";
  return (
    <View style={styles.websiteIntro}>
      <View style={styles.websiteBrand}>
        <FlowWordmark iconOnly />
        <Text style={styles.wordmark}>FlowLedger</Text>
      </View>
      <View style={styles.introCopy}>
        <Text accessibilityRole="header" style={styles.desktopTagline}>See your balance{"\n"}before payday.</Text>
        <Text style={styles.introBody}>Put your bills, paychecks and savings goals on one calendar. See what’s safe to spend today and how a purchase changes the weeks ahead.</Text>
      </View>
      <View style={styles.example} accessible accessibilityLabel="Example balance forecast showing a rent payment followed by payday">
        <View style={styles.chartHeading}>
          <Text style={styles.chartTitle}>Balance forecast</Text>
          <Text style={styles.chartCaption}>Example</Text>
        </View>
        <View style={styles.chart}>
          <Svg width="100%" height="100%" viewBox="0 0 440 158" preserveAspectRatio="none" accessible={false}>
            <Defs>
              <LinearGradient id="exampleFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#57facd" stopOpacity={0.41} />
                <Stop offset="1" stopColor="#57facd" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d="M0 29H440M0 79H440M0 129H440" stroke="#d1fff1" strokeOpacity={0.18} strokeDasharray="4 6" />
            <Path d={forecast + "V158H2Z"} fill="url(#exampleFill)" />
            <Path d={forecast} stroke="#67f2cf" strokeWidth={3} fill="none" strokeLinecap="round" />
            <Circle cx={109} cy={113} r={6} fill="#ffdb80" stroke="#083d41" strokeWidth={3} />
            <Circle cx={292} cy={19} r={6} fill="#88ffe0" stroke="#083d41" strokeWidth={3} />
          </Svg>
          <Text style={[styles.chartTag, styles.rent]}>Rent</Text>
          <Text style={[styles.chartTag, styles.payday]}>Payday</Text>
        </View>
        <View style={styles.chartHeading}>
          {["Today", "In 7 days", "In 14 days"].map(day => <Text key={day} style={styles.chartCaption}>{day}</Text>)}
        </View>
      </View>
    </View>
  );
}

export default function LoginScreen() {
  const { signIn, signUp, signInWithGoogle, signInWithApple, requestPasswordReset } = useAuth();
  const router = useRouter();
  const searchParams = useGlobalSearchParams<{ accountTip?: string | string[] }>();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const desktop = useDesktopExperience();
  const errorColor = colors.isDark ? "#fca5a5" : "#a12632";
  const noticeColor = colors.isDark ? "#a7f3d0" : "#00634f";
  const appleAuthEnabled = process.env.EXPO_PUBLIC_APPLE_AUTH_ENABLED === "true";
  const socialAuthEnabled = Platform.OS !== "ios" || appleAuthEnabled;

  const [mode,     setMode]     = useState<"signin" | "signup">("signin");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [confirm,  setConfirm]  = useState("");
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const oauthError = params.get("error_description") || params.get("error") || hashParams.get("error_description") || hashParams.get("error");
    if (!oauthError) return;
    clearAccountTipReturnIntent();
    setError("Sign-in could not finish. Please try again.");
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);

  const handleSubmit = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim() || !password.trim()) {
      setError("Please enter your email and password.");
      return;
    }
    if (mode === "signup" && password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setLoading(true);
    const err = mode === "signin"
      ? await signIn(email.trim(), password)
      : await signUp(email.trim(), password);
    setLoading(false);
    if (err) {
      setError(err);
    } else {
      clearStoredSetupStep();
      if (Platform.OS === "web" && typeof window !== "undefined") {
        try {
          if (mode === "signup") window.localStorage.setItem("flowledger_show_setup_after_login", "true");
          else window.localStorage.removeItem("flowledger_show_setup_after_login");
        } catch {}
      }
      const destination = mode === "signup" ? "/setup" : accountTipRoute(searchParams.accountTip) ?? "/(tabs)";
      router.replace(destination as any);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    saveAccountTipReturnIntent(searchParams.accountTip);
    const err = await signInWithGoogle();
    setLoading(false);
    if (err) {
      clearAccountTipReturnIntent();
      setError(err);
    }
  };

  const handleApple = async () => {
    if (loading) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    const err = await signInWithApple();
    setLoading(false);
    if (err) setError(err);
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    const err = await requestPasswordReset(email);
    setLoading(false);
    if (err) setError(err);
    else setNotice("Password reset sent. Open the email on this device to choose a new password.");
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <PremiumBackdrop variant="green" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={[styles.container, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[
            styles.card,
            desktop && styles.desktopCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}>
            <View style={[styles.hero, desktop && styles.desktopHero]}>
              <FlowBackdrop />
              {desktop ? <WebsiteIntro /> : <Text style={styles.tagline}>Forecast your balance day&nbsp;by&nbsp;day.</Text>}
            </View>

            <View style={[styles.form, desktop && styles.desktopForm]}>
              {desktop ? (
                <Text accessibilityRole="header" style={[styles.formHeading, { color: colors.foreground }]}>
                  {mode === "signin" ? "Welcome back" : "Create your account"}
                </Text>
              ) : (
                <View style={styles.brand}>
                  <FlowWordmark iconOnly />
                  <Text accessibilityRole="header" style={[styles.appName, { color: colors.foreground }]}>FlowLedger Algo</Text>
                </View>
              )}
              {/* Tab switcher */}
              <View style={[styles.tabs, { backgroundColor: colors.background, borderColor: colors.border }]}>
                {(["signin", "signup"] as const).map(m => (
                  <Pressable
                    key={m}
                    accessibilityRole="tab"
                    accessibilityLabel={m === "signin" ? "Sign in" : "Create account"}
                    accessibilityState={{ selected: mode === m }}
                    style={[styles.tab, mode === m && { backgroundColor: colors.card, borderColor: colors.border }]}
                    onPress={() => { setMode(m); setError(null); }}
                  >
                    <Text style={[styles.tabText, { color: colors.mutedForeground }, mode === m && { color: colors.primary, fontFamily: "Inter_700Bold" }]}>
                      {m === "signin" ? "Sign In" : "Create Account"}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {/* Email */}
              <View style={styles.fieldWrap}>
                <Text style={[styles.label, { color: colors.foreground }]}>Email</Text>
                <View style={[styles.inputRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Feather name="mail" size={16} color={colors.mutedForeground} style={styles.inputIcon} />
                  <TextInput
                    accessibilityLabel="Email"
                    style={[styles.input, { color: colors.foreground }]}
                    value={email}
                    onChangeText={setEmail}
                    placeholder="you@example.com"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                  />
                </View>
              </View>

              {/* Password */}
              <View style={styles.fieldWrap}>
                <View style={styles.passwordHeading}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Password</Text>
                  {mode === "signin" ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Reset password"
                      disabled={loading}
                      onPress={handleForgotPassword}
                      style={styles.forgotPassword}
                    >
                      <Text style={[styles.forgotPasswordText, { color: colors.primary }]}>Forgot password?</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View style={[styles.inputRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Feather name="lock" size={16} color={colors.mutedForeground} style={styles.inputIcon} />
                  <TextInput
                    accessibilityLabel="Password"
                    style={[styles.input, { flex: 1, color: colors.foreground }]}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="••••••••"
                    placeholderTextColor={colors.mutedForeground}
                    secureTextEntry={!showPass}
                    autoCapitalize="none"
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    textContentType={mode === "signin" ? "password" : "newPassword"}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPass ? "Hide password" : "Show password"}
                    onPress={() => setShowPass(v => !v)}
                    style={styles.eyeBtn}
                  >
                    <Feather name={showPass ? "eye-off" : "eye"} size={16} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              </View>

              {/* Confirm password (signup only) */}
              {mode === "signup" && (
                <View style={styles.fieldWrap}>
                  <Text style={[styles.label, { color: colors.foreground }]}>Confirm Password</Text>
                  <View style={[styles.inputRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Feather name="lock" size={16} color={colors.mutedForeground} style={styles.inputIcon} />
                    <TextInput
                      accessibilityLabel="Confirm password"
                      style={[styles.input, { flex: 1, color: colors.foreground }]}
                      value={confirm}
                      onChangeText={setConfirm}
                      placeholder="••••••••"
                      placeholderTextColor={colors.mutedForeground}
                      secureTextEntry={!showPass}
                      autoCapitalize="none"
                      autoComplete="new-password"
                      textContentType="newPassword"
                    />
                  </View>
                </View>
              )}

              {/* Error */}
              {error && (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="assertive"
                  style={styles.errorBox}
                >
                  <Feather name="alert-circle" size={14} color={errorColor} />
                  <Text style={[styles.errorText, { color: errorColor }]}>{error}</Text>
                </View>
              )}
              {notice ? (
                <View accessibilityLiveRegion="polite" style={styles.noticeBox}>
                  <Feather name="check-circle" size={14} color={noticeColor} />
                  <Text style={[styles.noticeText, { color: noticeColor }]}>{notice}</Text>
                </View>
              ) : null}

              {/* Submit */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mode === "signin" ? "Sign in" : "Create account"}
                accessibilityState={{ disabled: loading, busy: loading }}
                style={({ pressed }) => [styles.btn, { backgroundColor: colors.primary, opacity: pressed || loading ? 0.85 : 1 }]}
                onPress={handleSubmit}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color={colors.primaryForeground} />
                  : <Text style={[styles.btnText, { color: colors.primaryForeground }]}>{mode === "signin" ? "Sign In" : "Create Account"}</Text>
                }
              </Pressable>

              {socialAuthEnabled ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Google"
                  accessibilityState={{ disabled: loading, busy: loading }}
                  style={({ pressed }) => [styles.googleBtn, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed || loading ? 0.85 : 1 }]}
                  onPress={handleGoogle}
                  disabled={loading}
                >
                  <GoogleMark />
                  <Text style={[styles.googleBtnText, { color: colors.foreground }]}>Continue with Google</Text>
                </Pressable>
              ) : null}

              {Platform.OS === "ios" && appleAuthEnabled ? (
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                  buttonStyle={colors.isDark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                  cornerRadius={12}
                  style={styles.appleButton}
                  onPress={() => void handleApple()}
                />
              ) : null}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, width: "100%", minHeight: "100%", paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  card: {
    width: "100%", maxWidth: 444, borderRadius: 22, overflow: "hidden", borderWidth: 1,
    shadowColor: "#153336", shadowOpacity: 0.06, shadowRadius: 22, shadowOffset: { width: 0, height: 8 },
  },
  desktopCard: { flexDirection: "row", maxWidth: 1216, borderRadius: 24 },
  hero: { minHeight: 138, padding: 20, justifyContent: "flex-end", overflow: "hidden", backgroundColor: "#063a42" },
  desktopHero: { width: "55%", paddingHorizontal: "4.5%", paddingVertical: 40, justifyContent: "center" },
  websiteIntro: { width: "100%", flexGrow: 1, justifyContent: "space-between", gap: 36 },
  websiteBrand: { flexDirection: "row", gap: 9, alignItems: "center" },
  wordmark: { fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -0.9, color: "#fff" },
  introCopy: { gap: 18 },
  introBody: { maxWidth: 435, fontSize: 17, lineHeight: 26, fontFamily: "Inter_400Regular", color: "#e1fbf4" },
  example: { padding: 20, backgroundColor: "rgba(4, 34, 45, 0.47)", borderRadius: 17, borderWidth: 1, borderColor: "rgba(197, 255, 240, 0.26)" },
  chartHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  chartTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  chartCaption: { fontSize: 12, fontFamily: "Inter_500Medium", color: "#b4dcd7" },
  chart: { height: 143, marginTop: 6 },
  chartTag: { position: "absolute", fontFamily: "Inter_700Bold", fontSize: 12, lineHeight: 16, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 7 },
  rent: { left: "24.8%", marginLeft: -22, bottom: 56, backgroundColor: "#ffdf92", color: "#342615" },
  payday: { left: "66.4%", marginLeft: -30, top: 32, backgroundColor: "#abffe6", color: "#073937" },
  formHeading: { fontSize: 27, fontFamily: "Inter_700Bold", letterSpacing: -0.9, marginBottom: 24 },
  tagline: { fontSize: 24, lineHeight: 31, letterSpacing: -0.7, fontFamily: "Inter_700Bold", color: "#ffffff" },
  desktopTagline: { fontSize: 49, lineHeight: 55, letterSpacing: -1.9, fontFamily: "Inter_700Bold", color: "#fff" },
  form: { padding: 20, paddingVertical: 24 },
  desktopForm: { flex: 1, paddingHorizontal: "5%", paddingVertical: 40, justifyContent: "center" },
  brand: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", marginBottom: 22 },
  appName: { fontSize: 21, letterSpacing: -0.7, fontFamily: "Inter_700Bold", flexShrink: 1 },
  tabs: { flexDirection: "row", borderRadius: 14, padding: 3, marginBottom: 22, borderWidth: 1 },
  tab: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "transparent" },
  tabText: { fontSize: 14, fontFamily: "Inter_500Medium", textAlign: "center" },
  fieldWrap: { marginBottom: 16, gap: 7 },
  passwordHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" },
  forgotPassword: { minHeight: 44, marginTop: -10, marginBottom: -5, justifyContent: "center", paddingHorizontal: 2 },
  forgotPasswordText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  noticeBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 12, borderWidth: 1, borderColor: "rgba(52,211,153,0.35)", backgroundColor: "rgba(16,185,129,0.10)", padding: 12, marginBottom: 14 },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  inputRow: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, paddingHorizontal: 12 },
  inputIcon: { marginRight: 9 },
  input: { minWidth: 0, flex: 1, minHeight: 48, fontSize: 16, fontFamily: "Inter_400Regular" },
  eyeBtn: { minWidth: 44, minHeight: 44, marginRight: -10, justifyContent: "center", alignItems: "center" },
  errorBox: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(239,68,68,0.10)", borderRadius: 12, padding: 12, marginBottom: 14 },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  btn: { minHeight: 50, borderRadius: 12, paddingVertical: 14, alignItems: "center", justifyContent: "center", marginTop: 4 },
  btnText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  googleBtn: { minHeight: 50, marginTop: 12, borderRadius: 12, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, borderWidth: 1 },
  appleButton: { width: "100%", height: 50, marginTop: 12 },
  googleMark: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  googleBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
});
