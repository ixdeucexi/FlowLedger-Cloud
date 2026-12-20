import Feather from "@expo/vector-icons/Feather";
import * as AppleAuthentication from "expo-apple-authentication";
import { LinearGradient } from "expo-linear-gradient";
import { useGlobalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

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
              <Image
                accessible={false}
                source={require("@/assets/images/lake.webp")}
                style={styles.lake}
                resizeMode="cover"
              />
              <LinearGradient
                colors={["rgba(0,38,52,0)", "rgba(0,38,52,0.82)"]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <Text style={[styles.tagline, desktop && styles.desktopTagline]}>Your money, clearly.</Text>
            </View>

            <View style={[styles.form, desktop && styles.desktopForm]}>
              <View style={styles.brand}>
                <FlowWordmark iconOnly />
                <Text accessibilityRole="header" style={[styles.appName, { color: colors.foreground }]}>FlowLedger Algo</Text>
              </View>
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
  desktopCard: { flexDirection: "row", maxWidth: 960, borderRadius: 26 },
  hero: { minHeight: 138, padding: 20, justifyContent: "flex-end", overflow: "hidden", backgroundColor: "#063a42" },
  desktopHero: { width: "48%", padding: 34 },
  lake: { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%" },
  tagline: { fontSize: 24, lineHeight: 31, letterSpacing: -0.7, fontFamily: "Inter_700Bold", color: "#ffffff" },
  desktopTagline: { fontSize: 42, lineHeight: 48, letterSpacing: -1.6, maxWidth: 310 },
  form: { padding: 20, paddingVertical: 24 },
  desktopForm: { flex: 1, padding: 44, paddingVertical: 48, justifyContent: "center" },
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
