import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "@/components/AppText";
import { matchesMerchantSearch } from "@/lib/merchantArtwork";
import { OnlineLogoSearch } from "@/components/OnlineLogoSearch";
import { MerchantBadge } from "@/components/MerchantBadge";
import {
  PrivacyPressable as Pressable,
  PrivacyTextInput as TextInput,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useAuth } from "@/context/AuthContext";
import { useMembership } from "@/context/MembershipContext";
import { useMerchantLogos } from "@/context/MerchantLogoContext";
import { useBackDismiss } from "@/hooks/useBackDismiss";
import { useColors } from "@/hooks/useColors";
import { DESKTOP_MODAL_OVERLAY, DESKTOP_MODAL_WIDE } from "@/lib/desktopModal";
import {
  changeMerchantLogo, listMerchantLogos, submitMerchantLogo, type MerchantLogo,
} from "@/lib/merchantLogoApi";
import { BUILT_IN_MERCHANT_NAMES, merchantLogoKey } from "@/lib/merchantLogoKey";
import { pickMerchantLogo } from "@/lib/merchantLogoPicker";

type Props = { visible: boolean; onClose: () => void; initialReview?: boolean };
type Page = "catalog" | "mine" | "queue" | "submit";
type Action = Parameters<typeof changeMerchantLogo>[1];
type Choice = { action: Action; logo: MerchantLogo };
const pages = { catalog: "Library", mine: "My submissions", queue: "Review", submit: "Submit logo" };
const statusText = {
  pending: "Pending review", approved: "Approved", rejected: "Rejected", removed: "Removed", withdrawn: "Withdrawn",
};
const actions = {
  approve: { label: "Approve", confirm: "Confirm approval", question: "Share this logo with everyone who has a matching bill?", done: "Logo approved." },
  reject: { label: "Reject", confirm: "Confirm rejection", question: "Reject this submission and delete the image?", done: "Submission rejected." },
  remove: { label: "Remove", confirm: "Confirm removal", question: "Remove this shared logo from everyone’s bills? Their bills will stay unchanged.", done: "Shared logo removed." },
  withdraw: { label: "Withdraw", confirm: "Confirm withdrawal", question: "Withdraw this submission and delete the image?", done: "Submission withdrawn." },
};

function ActionButton({ label, onPress, disabled, tone = "secondary", icon, hint }: {
  label: string; onPress: () => void; disabled?: boolean; tone?: "primary" | "secondary" | "danger";
  icon?: React.ComponentProps<typeof Feather>["name"]; hint?: string;
}) {
  const c = useColors();
  const ink = tone === "primary" ? c.primaryForeground : tone === "danger" ? c.destructive : c.secondaryForeground;
  const backgroundColor = tone === "primary" ? c.primary : tone === "danger" ? c.destructive + "16" : c.secondary;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={hint ?? label} onPress={onPress}
      disabled={disabled} accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.button, { backgroundColor, opacity: disabled ? .58 : pressed ? .78 : 1 }]}>
      {icon ? <Feather name={icon} size={16} color={ink} /> : null}
      <Text style={[s.buttonText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

function Message({ text, error = false }: { text: string; error?: boolean }) {
  const c = useColors();
  return (
    <Text accessibilityRole={error ? "alert" : undefined} accessibilityLiveRegion="polite"
      style={[s.caption, { color: error ? c.destructive : c.success }]}>
      {text}
    </Text>
  );
}

export function MerchantLogoLibrary({ visible, onClose, initialReview = false }: Props) {
  const { user, demoMode } = useAuth();
  const { isAdmin } = useMembership();
  if (!visible || !user) return null;
  const demo = demoMode || !!user.is_anonymous;
  // Remount on account or permission changes to discard private queues and drafts.
  return (
    <Library key={JSON.stringify([user.id, demo, isAdmin])} userId={user.id} demo={demo}
      admin={!demo && isAdmin} initialReview={initialReview} onClose={onClose} />
  );
}

function Library({ userId, demo, admin, initialReview, onClose }: {
  userId: string; demo: boolean; admin: boolean; initialReview: boolean; onClose: () => void;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 720;
  const { logos, loading, error, refresh } = useMerchantLogos();
  const [page, setPage] = useState<Page>(admin && initialReview ? "queue" : "catalog");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [actionError, setActionError] = useState("");
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const locked = useRef(false);
  const live = useRef(true);
  const scroll = useRef<ScrollView>(null);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const navigate = (next: Page, message = "") => {
    setPage(next);
    setSearch("");
    setNotice(message);
    setChoice(null);
    setActionError("");
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const dismiss = () => {
    if (choice) { setChoice(null); setActionError(""); }
    else if (page === "submit") navigate("catalog");
    else onClose();
  };
  useBackDismiss(true, dismiss, true, Boolean(choice || page === "submit"));
  const tabs: Page[] = demo ? ["catalog"] : admin ? ["catalog", "mine", "queue"] : ["catalog", "mine"];
  const heading = page === "submit" ? pages.submit : "Logo library";

  const rows = useMemo(() => {
    const community = logos.filter(row => row.status === "approved" && row.image);
    const keys = new Set(community.map(row => merchantLogoKey(row.name)));
    const builtIns = BUILT_IN_MERCHANT_NAMES.filter(name => !keys.has(merchantLogoKey(name)))
      .map(name => ({ name, logo: null }));
    const query = search.trim();
    return [
      ...community.map(logo => ({ name: logo.name, logo })),
      ...builtIns,
    ].filter(row => matchesMerchantSearch(row.name, query));
  }, [logos, search]);

  const confirm = async ({ action, logo }: Choice) => {
    if (demo || !live.current || locked.current || (action !== "withdraw" && !admin)) return;
    locked.current = true;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await changeMerchantLogo(userId, action, logo.id);
      // The shared catalog outlives this modal, including a close during a review.
      if (action === "approve" || action === "remove") void refresh();
      if (!live.current) return;
      setChoice(null);
      setNotice(actions[action].done);
      setRevision(current => current + 1);
      scroll.current?.scrollTo({ y: 0, animated: false });
    } catch (e) {
      if (live.current) setActionError(e instanceof Error ? e.message : "Couldn’t update the logo. Please try again.");
    } finally {
      locked.current = false;
      if (live.current) setBusy(false);
    }
  };

  function controls(logo: MerchantLogo, available: Action[]) {
    if (choice?.logo.id === logo.id) {
      const { action } = choice;
      return (
        <View style={s.stack}>
          <Text style={[s.caption, { color: c.foreground }]}>{actions[action].question}</Text>
          {actionError ? <Message text={actionError} error /> : null}
          <View style={s.buttons}>
            <ActionButton label="Cancel" disabled={busy} onPress={() => setChoice(null)} />
            <ActionButton label={busy ? "Saving…" : actions[action].confirm}
              tone={action === "approve" ? "primary" : "danger"} disabled={busy} onPress={() => void confirm(choice)} />
          </View>
        </View>
      );
    }
    return (
      <View style={s.buttons}>
        {available.map(action => (
          <ActionButton key={action} label={actions[action].label} hint={actions[action].label + " " + logo.name}
            disabled={busy} tone={action === "approve" ? "primary" : "danger"}
            onPress={() => { setChoice({ action, logo }); setActionError(""); setNotice(""); }} />
        ))}
      </View>
    );
  }

  return (
    <Modal visible transparent onRequestClose={dismiss} animationType={wide ? "fade" : "slide"}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={[s.overlay, wide && DESKTOP_MODAL_OVERLAY, { paddingTop: insets.top + 12 }]}>
        <View accessibilityViewIsModal style={[
          s.sheet, { backgroundColor: c.background, borderColor: c.border, paddingBottom: insets.bottom,
            height: Math.min(height - insets.top - 12, wide ? 780 : height * .94) },
          wide && DESKTOP_MODAL_WIDE,
        ]}>
          <View style={[s.header, { borderColor: c.border }]}>
            <View style={s.row}>
              {page === "submit" ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Back to logo library" style={s.square} onPress={dismiss}>
                  <Feather name="arrow-left" size={22} color={c.foreground} />
                </Pressable>
              ) : (
                <View style={[s.square, { backgroundColor: c.secondary }]}>
                  <Feather name="image" size={20} color={c.secondaryForeground} />
                </View>
              )}
              <Text accessibilityRole="header" style={[s.title, { color: c.foreground }]}>{heading}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close logo library" onPress={onClose} style={s.square}>
                <Feather name="x" color={c.mutedForeground} size={22} />
              </Pressable>
            </View>
            {page !== "submit" && tabs.length > 1 ? (
              <View style={[s.tabBar, { backgroundColor: c.muted }]}>
                {tabs.map(tab => (
                  <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: tab === page }}
                    onPress={() => navigate(tab)} disabled={busy} style={[s.tab, page === tab && { backgroundColor: c.card }]}>
                    <Text style={[s.tabText, { color: page === tab ? c.foreground : c.mutedForeground }]}>{pages[tab]}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
            {notice ? <Message text={notice} /> : null}
            {page === "catalog" ? (
              <>
                <Text style={[s.caption, { color: c.mutedForeground }]}>
                  Shared logos appear on bills with the same merchant name. Capitalization and punctuation can differ.
                </Text>
                {demo ? (
                  <Text style={[s.caption, {color: c.mutedForeground}]}>Sign in to submit a business logo.</Text>
                ) : (
                  <ActionButton icon="plus" label="Submit logo" tone="primary" onPress={() => navigate("submit")} disabled={busy} />
                )}
                <View style={[s.field, { borderColor: c.border, backgroundColor: c.card }]}>
                  <Feather name="search" size={18} color={c.mutedForeground} />
                  <TextInput accessibilityLabel="Search logos" placeholder="Search logos" placeholderTextColor={c.mutedForeground}
                    value={search} onChangeText={value => { setSearch(value); setChoice(null); }}
                    style={[s.input, { color: c.foreground }]} autoCapitalize="none" autoCorrect={false} />
                </View>
                <OnlineLogoSearch query={search} disabled={busy} kind="library"
                  onSent={() => navigate("mine", "Logo sent for review. Only you and the reviewer can see it until approval.")}>
                  {loading ? <ActivityIndicator accessibilityLabel="Updating logos" color={c.primary} /> : null}
                  {error && !demo ? (
                    <View style={s.stack}>
                      <Message text={error} error />
                      <ActionButton label="Retry" icon="refresh-cw" onPress={() => void refresh()} />
                    </View>
                  ) : null}
                  {!loading && !rows.length ? (
                    <Text style={[s.caption, { color: c.mutedForeground }]}>No logos match this search.</Text>
                  ) : null}
                  {rows.length > 0 ? (
                    <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }]}>
                      {rows.map(({ name, logo }, index) => (
                        <View key={logo?.id ?? name} style={[s.catalogRow, { borderTopColor: c.border, borderTopWidth: index ? 1 : 0 }]}>
                          <View style={s.row}>
                            <MerchantBadge name={name} size={40} />
                            <View style={s.fill}>
                              <Text style={[s.name, { color: c.foreground }]}>{name}</Text>
                              <Text style={[s.detail, { color: c.mutedForeground }]}>{logo ? "Community" : "Built in"}</Text>
                            </View>
                            {logo && admin && choice?.logo.id !== logo.id ? controls(logo, ["remove"]) : null}
                          </View>
                          {logo && admin && choice?.logo.id === logo.id ? controls(logo, ["remove"]) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}
                </OnlineLogoSearch>
              </>
            ) : page === "submit" && !demo ? (
              <SubmitForm userId={userId} onSent={() => navigate("mine", "Logo submitted for review. Only you and the reviewer can see it until approval.")} />
            ) : !demo && (page === "mine" || (page === "queue" && admin)) ? (
              <PrivateList key={page + revision} userId={userId} scope={page} controls={controls} />
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SubmitForm({ userId, onSent }: { userId: string; onSent: () => void }) {
  const c = useColors();
  const [name, setName] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const locked = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const valid = !!merchantLogoKey(name);
  const choose = async () => {
    if (reading || locked.current) return;
    setReading(true);
    setError("");
    try {
      const uri = await pickMerchantLogo();
      if (mounted.current && uri && !locked.current) setImage(uri);
    } catch (e) {
      if (mounted.current) {
        setImage(null);
        setError(e instanceof Error ? e.message : "Couldn’t open this image. Please choose another.");
      }
    } finally {
      if (mounted.current) setReading(false);
    }
  };
  const send = async () => {
    if (!mounted.current || locked.current || reading || !valid || !image) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await submitMerchantLogo(userId, name.trim(), image);
      if (mounted.current) onSent();
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "Couldn’t send this logo. Try again.");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <>
      <Text style={[s.caption, { color: c.mutedForeground }]}>
        Submit only a business logo you have permission to share. Keep out personal photos, receipts, bills and account numbers.
      </Text>
      <Text style={[s.name, { color: c.foreground }]}>Merchant name</Text>
      <TextInput accessibilityLabel="Merchant name" placeholder="Business name only" placeholderTextColor={c.mutedForeground}
        autoCorrect={false} autoCapitalize="words" editable={!busy} maxLength={60} value={name}
        onChangeText={value => { setName(value); setError(""); }}
        style={[s.field, s.nameInput, { backgroundColor: c.card, borderColor: c.border, color: c.foreground }]} />
      {name.trim() && !valid ? <Message text="Use 2–60 characters. Leave out contact details, links and long numbers." error /> : null}
      <View style={[s.card, s.upload, { backgroundColor: c.card, borderColor: c.border }]}>
        {image ? (
          <Image accessibilityLabel="Selected logo preview" source={{ uri: image }} resizeMode="contain" style={s.preview} />
        ) : (
          <Feather name="image" size={36} color={c.mutedForeground} />
        )}
        <ActionButton label={reading ? "Opening…" : image ? "Change image" : "Choose image"} icon="upload" disabled={busy || reading} onPress={() => void choose()} />
        <Text style={[s.detail, { color: c.mutedForeground }]}>JPG, PNG or WebP · Up to 2 MB</Text>
      </View>
      <Text style={[s.caption, { color: c.foreground }]}>
        By submitting, you agree to share this name and image with all FlowLedger users if approved. The logo will appear on matching bills.
      </Text>
      {error ? <Message text={error} error /> : null}
      <ActionButton label={busy ? "Sending…" : "Send for review"} icon="send" tone="primary"
        onPress={() => void send()} disabled={busy || reading || !valid || !image} />
    </>
  );
}

function PrivateList({ userId, scope, controls }: {
  userId: string;
  scope: "mine" | "queue";
  controls: (logo: MerchantLogo, available: Action[]) => React.ReactNode;
}) {
  const c = useColors();
  const review = scope === "queue";
  const [rows, setRows] = useState<MerchantLogo[]>([]);
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setError("");
    setLoading(true);
    listMerchantLogos(userId, scope, after, controller.signal)
      .then(page => {
        if (!current) return;
        setRows(existing => after ? [...existing, ...page.logos] : page.logos);
        setNext(page.next);
      })
      .catch(e => {
        if (current) setError(e instanceof Error ? e.message : "Couldn’t load this list. Try again.");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [userId, scope, after, retry]);

  return (
    <>
      <Text style={[s.caption, { color: c.mutedForeground }]}>
        {review
          ? "Approve only accurate business logos with no personal details. Approval shares the image and name with everyone."
          : "You can withdraw a logo while it’s waiting for review."}
      </Text>
      {rows.map(logo => (
        <View key={logo.id} style={[s.card, s.privateCard, { backgroundColor: c.card, borderColor: c.border }]}>
          <View style={s.row}>
            {logo.image ? (
              <Image accessible={false} source={{ uri: logo.image }} resizeMode="contain" style={[s.thumbnail, review && s.reviewImage]} />
            ) : null}
            <View style={s.fill}>
              <Text style={[s.name, { color: c.foreground }]}>{logo.name}</Text>
              <Text style={[s.detail, { color: c.mutedForeground }]}>{new Date(logo.createdAt).toLocaleDateString()}</Text>
              <Text style={[s.status, {color: logo.status === "approved" ? c.success : logo.status === "pending" ? c.warning : c.mutedForeground}]}>
                {statusText[logo.status]}
              </Text>
            </View>
          </View>
          {logo.status === "pending" ? controls(logo, review ? ["approve", "reject"] : ["withdraw"]) : null}
        </View>
      ))}
      {loading ? <ActivityIndicator accessibilityLabel="Loading submissions" color={c.primary} /> : error ? (
        <View style={s.stack}>
          <Message text={error} error />
          <ActionButton label="Retry" icon="refresh-cw" onPress={() => setRetry(count => count + 1)} />
        </View>
      ) : next ? (
        <ActionButton label="Load more" onPress={() => setAfter(next)} />
      ) : !rows.length ? (
        <View style={[s.card, s.upload, { backgroundColor: c.card, borderColor: c.border }]}>
          <Feather name={review ? "check-circle" : "image"} color={c.secondaryForeground} size={27} />
          <Text style={[s.name, { color: c.foreground }]}>{review ? "No logos waiting for review" : "No submissions yet"}</Text>
        </View>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(2, 8, 20, 0.66)", justifyContent: "flex-end" },
  sheet: { width: "100%", maxHeight: "100%", borderWidth: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" },
  header: { padding: 16, gap: 14, borderBottomWidth: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  square: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, minWidth: 0, fontSize: 21, fontWeight: "800", letterSpacing: -0.6 },
  name: { fontSize: 15, fontWeight: "700" },
  detail: { fontSize: 12, fontWeight: "500" },
  caption: { fontSize: 14, fontWeight: "500", lineHeight: 21 },
  status: { fontSize: 13, fontWeight: "700" },
  fill: { flex: 1, gap: 3, minWidth: 0 },
  tabBar: { flexDirection: "row", gap: 3, padding: 4, borderRadius: 15 },
  tab: { flexShrink: 1, flexGrow: 1, minWidth: 0, alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 12, paddingHorizontal: 6, paddingVertical: 6 },
  tabText: { fontWeight: "700", fontSize: 13, textAlign: "center" },
  body: { padding: 16, paddingBottom: 30, gap: 14 },
  stack: { gap: 10 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  button: { minHeight: 44, borderRadius: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 13, paddingVertical: 10, flexShrink: 1 },
  buttonText: { fontWeight: "700", fontSize: 14, flexShrink: 1, textAlign: "center" },
  field: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 14, gap: 8, paddingHorizontal: 13 },
  nameInput: { fontSize: 16, minHeight: 48, fontFamily: "Inter_500Medium" },
  input: { minWidth: 0, flex: 1, minHeight: 46, fontSize: 16, fontFamily: "Inter_500Medium" },
  card: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  catalogRow: { paddingVertical: 12, gap: 10 },
  privateCard: { paddingVertical: 14, gap: 14 },
  thumbnail: { height: 52, width: 52, borderRadius: 14, backgroundColor: "#ffffff" },
  reviewImage: { height: 88, width: 88 },
  preview: { height: 106, width: 106, borderRadius: 16, backgroundColor: "#ffffff" },
  upload: { paddingVertical: 20, alignItems: "center", gap: 14 },
});
