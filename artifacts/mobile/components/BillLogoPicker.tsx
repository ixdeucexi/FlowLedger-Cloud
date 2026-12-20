import Feather from "@expo/vector-icons/Feather";
import React, { useMemo, useState } from "react";
import { FlatList, StyleSheet } from "react-native";
import { AppText } from "@/components/AppText";
import { OnlineLogoSearch } from "@/components/OnlineLogoSearch";
import { MerchantBadge } from "@/components/MerchantBadge";
import {
  PrivacyPressable as Pressable,
  PrivacyTextInput as TextInput,
  PrivacyView as View,
} from "@/components/privacy/PrivacyPrimitives";
import { useMerchantLogos } from "@/context/MerchantLogoContext";
import { useColors } from "@/hooks/useColors";
import { matchesMerchantSearch, merchantForLabel } from "@/lib/merchantArtwork";
import { BUILT_IN_MERCHANT_NAMES } from "@/lib/merchantLogoKey";

type Props = {
  name: string;
  category: string;
  isDebt: boolean;
  value: string | null;
  disabled: boolean;
};
type Option = { ref: string | null; name: string };
const automatic: Option = { ref: null, name: "Automatic" };
const bundled = BUILT_IN_MERCHANT_NAMES.flatMap((name) => {
  const id = merchantForLabel(name);
  return id ? [{ ref: `builtin:${id}`, name }] : [];
});

function useOptions() {
  const { logos, onlineLogos } = useMerchantLogos();
  return useMemo(() => [
    ...bundled,
    ...(onlineLogos ?? []).map((logo) => ({ ref: `online:${logo.id}`, name: logo.name })),
    ...logos.filter((logo) => logo.status === "approved" && logo.image)
      .map((logo) => ({ ref: `shared:${logo.id}`, name: logo.name })),
  ].sort((a, b) => a.name.localeCompare(b.name)), [logos, onlineLogos]);
}

export function BillLogoButton({ name, category, isDebt, value, disabled, onPress }: Props & { onPress: () => void }) {
  const c = useColors();
  const options = useOptions();
  const choice = value ? options.find((option) => option.ref === value)?.name
    ?? (value.startsWith("online:") ? "Online logo" : undefined) : automatic.name;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel="Change logo" accessibilityHint={choice ?? "Selected logo unavailable"}
      disabled={disabled} accessibilityState={{ disabled }} onPress={onPress}
      style={({ pressed }) => [s.item, s.trigger, { borderColor: c.border, backgroundColor: c.card, opacity: disabled || pressed ? .65 : 1 }]}
    >
      <MerchantBadge name={name} logoRef={value} category={category} kind={isDebt ? "debt" : "bill"} size={36} />
      <View style={s.copy}>
        <AppText style={[s.name, { color: c.foreground }]}>Change logo</AppText>
        <AppText style={[s.caption, { color: c.mutedForeground }]}>{choice ?? "Logo unavailable · using automatic"}</AppText>
      </View>
      <Feather name="chevron-right" size={18} color={c.mutedForeground} />
    </Pressable>
  );
}

export function BillLogoPicker({ name, category, isDebt, value, disabled, onChange }: Props & { onChange: (value: string | null) => void }) {
  const c = useColors();
  const [search, setSearch] = useState("");
  const options = useOptions();
  const results: Option[] = search.trim()
    ? [automatic, ...options].filter((item) => matchesMerchantSearch(item.name, search))
    : [automatic, ...options];
  const { error, loading } = useMerchantLogos();

  return (
    <View style={s.picker}>
      <AppText style={[s.caption, { color: c.mutedForeground }]}>
        Choose a logo, then save your {isDebt ? "debt" : "bill"}. Automatic uses the name and category.
      </AppText>
      <View style={[s.search, { borderColor: c.border, backgroundColor: c.card }]}>
        <Feather name="search" size={17} color={c.mutedForeground} />
        <TextInput
          accessibilityLabel="Search logos" style={[s.input, { color: c.foreground }]}
          placeholder="Search logos" placeholderTextColor={c.mutedForeground}
          value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false}
        />
        {search.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear logo search" onPress={() => setSearch("")} style={s.clear}>
            <Feather name="x" size={18} color={c.foreground} />
          </Pressable>
        )}
      </View>
      <OnlineLogoSearch query={search} disabled={disabled} kind={isDebt ? "debt" : "bill"} onChoose={onChange}>
        {error && <AppText style={[s.caption, { color: c.mutedForeground }]}>{error} Built-in logos are still available.</AppText>}
        <FlatList
          key={search.trim()} data={results} keyExtractor={(item) => item.ref ?? "automatic"}
          keyboardShouldPersistTaps="handled" style={s.list}
          ListEmptyComponent={<AppText style={[s.caption, { color: c.mutedForeground }]}>
            {loading ? "Loading shared logos…" : "No matching logos in your library. Try another name."}
          </AppText>}
          renderItem={({ item }) => {
            const selected = value === item.ref;
            const origin = item.ref?.startsWith("shared:") ? "Community" : item.ref?.startsWith("online:") ? "Online" : null;
            const description = origin === "Community" ? `${item.name}, shared logo` : origin ? `${item.name}, online logo` : item.name;
            return (
              <Pressable
                accessibilityRole="button" accessibilityLabel={`Use ${description}`}
                accessibilityState={{ selected, disabled }} disabled={disabled} onPress={() => onChange(item.ref)}
                style={({ pressed }) => [s.item, { backgroundColor: selected || pressed ? c.secondary : "transparent" }]}
              >
                <MerchantBadge name={item.ref ? item.name : name} logoRef={item.ref} category={category} kind={isDebt ? "debt" : "bill"} size={36} />
                <View style={s.copy}>
                  <AppText style={[s.name, { color: c.foreground }]}>{item.name}</AppText>
                  {origin && <AppText style={[s.caption, { color: c.mutedForeground }]}>{origin}</AppText>}
                </View>
                {selected && <Feather name="check-circle" color={c.primary} size={19} />}
              </Pressable>
            );
          }}
        />
      </OnlineLogoSearch>
    </View>
  );
}

const s = StyleSheet.create({
  trigger: { marginTop: 10, borderWidth: 1 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, padding: 10, minHeight: 56 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 14, fontWeight: "600" },
  caption: { fontSize: 12, lineHeight: 17 },
  picker: { flex: 1, minHeight: 0, gap: 10 },
  search: { minHeight: 46, borderWidth: 1, borderRadius: 12, paddingLeft: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 10 },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  list: { flex: 1, minHeight: 0 },
});
