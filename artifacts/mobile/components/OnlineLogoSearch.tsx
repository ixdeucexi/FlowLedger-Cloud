import Feather from "@expo/vector-icons/Feather";
import React, { useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Keyboard, Linking, ScrollView, StyleSheet } from "react-native";
import { AppText as Text } from "@/components/AppText";
import { PrivacyPressable as Pressable, PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useAuth } from "@/context/AuthContext";
import { useColors } from "@/hooks/useColors";
import { apiUrl } from "@/lib/api";
import { merchantLogoKey } from "@/lib/merchantLogoKey";
import { saveOnlineLogo, searchOnlineLogos, submitMerchantLogo, type OnlineLogo } from "@/lib/merchantLogoApi";

type Props = {
  query: string;
  disabled: boolean;
  children: React.ReactNode;
} & (
  | { kind: "bill" | "debt"; onChoose: (ref: string) => void; onSent?: never }
  | { kind: "library"; onSent: () => void; onChoose?: never }
);

function Action({ label, icon, onPress, disabled, primary }: {
  label: string; icon: React.ComponentProps<typeof Feather>["name"]; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  const c = useColors();
  const color = primary ? c.primaryForeground : c.secondaryForeground;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
      disabled={disabled} onPress={onPress} style={({ pressed }) => [s.action, { backgroundColor: primary ? c.primary : c.secondary,
        opacity: disabled ? .6 : pressed ? .8 : 1 }]}>
      <Feather name={icon} size={16} color={color} />
      <Text style={[s.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

// The query always starts blank in the parent. No billing fields are inputs to this component.
export function OnlineLogoSearch(props: Props) {
  const { user, demoMode, loading } = useAuth();
  if (!user || loading || demoMode || user.is_anonymous) return <>{props.children}</>;
  return <Search key={JSON.stringify([user.id, props.query, props.kind])} userId={user.id} {...props} />;
}

function Search({ userId, query, disabled, children, kind, onChoose, onSent }: Props & { userId: string }) {
  const c = useColors();
  const [results, setResults] = useState<OnlineLogo[] | null>(null);
  const [selected, setSelected] = useState<OnlineLogo | null>(null);
  const [busy, setBusy] = useState<"search" | "save" | "share" | null>(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const live = useRef(true);
  const locked = useRef(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      request.current?.abort();
    };
  }, []);
  const valid = !!merchantLogoKey(query);
  const inactive = disabled || !!busy;
  const perform = async (action: "search" | "save" | "share") => {
    if (disabled || !live.current || locked.current || !valid) return;
    locked.current = true;
    setError("");
    setBusy(action);
    try {
      if (action === "search") {
        Keyboard.dismiss();
        const controller = new AbortController();
        request.current = controller;
        const found = await searchOnlineLogos(userId, query.trim(), controller.signal);
        if (live.current) setResults(found);
      } else if (action === "save" && onChoose && selected) {
        const ref = await saveOnlineLogo(userId, selected);
        if (live.current) onChoose(ref);
      } else if (action === "share" && selected && !sent.includes(selected.id)) {
        await submitMerchantLogo(userId, selected.name, selected.image);
        if (live.current) {
          setSent(old => [...old, selected.id]);
          onSent?.();
        }
      }
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : "Couldn’t load this logo. Please try again.");
    } finally {
      locked.current = false;
      if (live.current) setBusy(null);
    }
  };

  const caption = [s.small, { color: c.mutedForeground }];
  const message = error ? <Text accessibilityRole="alert" style={[s.small, { color: c.destructive }]}>{error}</Text> : null;
  if (!results) return (
    <>
      <View style={s.stack}>
        <View style={s.line}>
          <Action label={busy ? "Searching…" : "Search online"} icon="globe" disabled={inactive || !valid} onPress={() => void perform("search")} />
          {busy ? <ActivityIndicator accessibilityLabel="Finding online logos" color={c.primary} /> :
            <Text style={[caption, s.fill]}>{valid ? "Only the search text is sent. Bill details stay private."
              : query.trim() ? "Use a business name only, 2–60 characters." : "Enter a business name above."}</Text>}
        </View>
        {message}
      </View>
      {children}
    </>
  );

  const content = (
    <View style={s.stack}>
      <View style={[s.line, { justifyContent: "space-between", flexWrap: "wrap" }]}>
        <Action label={selected ? "All results" : "Library results"} icon="arrow-left" disabled={inactive}
          onPress={() => { setError(""); if (selected) setSelected(null); else setResults(null); }} />
        <Text accessibilityLiveRegion="polite" style={caption}>{results.length === 1 ? "1 online logo" : `${results.length} online logos`}</Text>
      </View>
      {results.length === 0 && (
        <Text style={caption}>No online logos found. Try a shorter business name or submit an image from the logo library.</Text>
      )}
      {selected ? (
        <View style={[s.box, s.stack, { borderColor: c.border, backgroundColor: c.card }]}>
          <View style={s.line}>
            <Image source={{ uri: selected.image }} resizeMode="contain" accessible={false} style={[s.image, s.preview]} />
            <View style={s.fill}>
              <Text style={[s.name, { color: c.foreground }]}>{selected.name}</Text>
              <Text style={caption}>{selected.source}</Text>
            </View>
          </View>
          {onChoose ? (
            <Action primary icon="check" label={busy === "save" ? "Saving…" : `Use on this ${kind}`}
              disabled={inactive} onPress={() => void perform("save")} />
          ) : null}
          {sent.includes(selected.id) ? (
            <Text accessibilityLiveRegion="polite" style={[s.small, { color: c.success }]}>Sent for review. Track it in My submissions.</Text>
          ) : <>
            <Text style={caption}>{onChoose ? "Sharing is optional. " : ""}Only submit logos you have permission to share. If approved, this name and logo will appear on matching bills for everyone.</Text>
            <Action primary={!onChoose} icon="send" label={busy === "share" ? "Sending…" : "Send for review"}
              disabled={inactive} onPress={() => void perform("share")} />
          </>}
        </View>
      ) : results.map(logo => (
        <Pressable key={logo.id} accessibilityRole="button" accessibilityLabel={`Preview ${logo.name} from ${logo.source}`}
          disabled={inactive} onPress={() => setSelected(logo)}
          style={({ pressed }) => [s.line, s.box, { borderColor: c.border, backgroundColor: pressed ? c.secondary : c.card }]}>
          <Image accessible={false} source={{ uri: logo.image }} resizeMode="contain" style={s.image} />
          <View style={s.fill}>
            <Text style={[s.name, { color: c.foreground }]}>{logo.name}</Text>
            <Text style={caption}>{logo.source}</Text>
          </View>
          <Feather name="chevron-right" size={18} color={c.mutedForeground} />
        </Pressable>
      ))}
      {message}
      <Pressable accessibilityRole="link" accessibilityLabel="Logo sources and licenses" style={s.sources}
        onPress={() => { void Linking.openURL(apiUrl("/licenses/online-logos.txt"))
          .catch(() => setError("Couldn’t open the logo licenses. Try again.")); }}>
        <Text style={[caption, { textDecorationLine: "underline" }]}>Logo sources and licenses</Text>
        <Feather name="external-link" size={13} color={c.mutedForeground} />
      </Pressable>
    </View>
  );
  return kind === "library" ? content : (
    <ScrollView key={selected?.id ?? "results"} keyboardShouldPersistTaps="handled" style={s.fill}>{content}</ScrollView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, minWidth: 0, minHeight: 0 },
  stack: { gap: 10 },
  sources: { justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, flexWrap: "wrap" },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  box: { borderWidth: 1, borderRadius: 16, padding: 12 },
  action: { minHeight: 44, justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 7, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 8, flexShrink: 1 },
  label: { fontSize: 14, fontWeight: "700", flexShrink: 1, textAlign: "center" },
  small: { fontSize: 12, lineHeight: 17 },
  name: { fontSize: 15, fontWeight: "700" },
  image: { width: 42, height: 42, borderRadius: 10, backgroundColor: "#fff" },
  preview: { width: 64, height: 64, borderRadius: 14 },
});
