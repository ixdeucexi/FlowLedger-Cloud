import Feather from "@expo/vector-icons/Feather";
import React, { memo, useState } from "react";
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from "react-native";

import { useApprovedMerchantArtwork, useTransactionLogoRef } from "@/context/MerchantLogoContext";
import { cleanMerchantLabel } from "@/lib/transactionMerchant";
import { categoryArtwork, merchantForLabel, type BadgeKind, type MerchantId } from "@/lib/merchantArtwork";

// Metro resolves these at build time. Customer data never enters a URL.
// Each inset keeps the original mark legible inside a circle.
type Brand = { source: ImageSourcePropType; scale: number; background?: string };
const artwork: Record<Exclude<MerchantId, "uber">, Brand> = {
  aaa: { source: require("../assets/merchants/aaa.png"), scale: 0.83 },
  adobe: { source: require("../assets/merchants/adobe.png"), scale: 1 },
  adp: { source: require("../assets/merchants/adp.png"), scale: 0.78 },
  aetna: { source: require("../assets/merchants/aetna.png"), scale: 1 },
  aflac: { source: require("../assets/merchants/aflac.png"), scale: 1 },
  allstate: { source: require("../assets/merchants/allstate.png"), scale: 1 },
  amazon: { source: require("../assets/merchants/amazon.png"), scale: 1 },
  amex: { source: require("../assets/merchants/amex.png"), scale: 0.8, background: "#006fcf" },
  amfam: { source: require("../assets/merchants/amfam.png"), scale: 0.9 },
  amica: { source: require("../assets/merchants/amica.png"), scale: 0.85 },
  apple: { source: require("../assets/merchants/apple.png"), scale: 1 },
  applemusic: { source: require("../assets/merchants/applemusic.png"), scale: 1 },
  autoowners: { source: require("../assets/merchants/autoowners.png"), scale: 1 },
  bankofamerica: { source: require("../assets/merchants/bankofamerica.png"), scale: 0.7 },
  bcbs: { source: require("../assets/merchants/bcbs.png"), scale: 0.78 },
  capitalone: { source: require("../assets/merchants/capitalone.png"), scale: 0.62 },
  cashapp: { source: require("../assets/merchants/cashapp.png"), scale: 1 },
  chase: { source: require("../assets/merchants/chase.png"), scale: 0.7 },
  chatgpt: { source: require("../assets/merchants/chatgpt.png"), scale: 0.95 },
  cigna: { source: require("../assets/merchants/cigna.png"), scale: 1 },
  costco: { source: require("../assets/merchants/costco.png"), scale: 0.68 },
  deltadental: { source: require("../assets/merchants/deltadental.png"), scale: 1 },
  discover: { source: require("../assets/merchants/discover.png"), scale: 0.78 },
  disneyplus: { source: require("../assets/merchants/disneyplus.png"), scale: 1 },
  erie: { source: require("../assets/merchants/erie.png"), scale: 0.8 },
  farmers: { source: require("../assets/merchants/farmers.png"), scale: 1 },
  geico: { source: require("../assets/merchants/geico.png"), scale: 1 },
  general: { source: require("../assets/merchants/general.png"), scale: 1 },
  globe: { source: require("../assets/merchants/globe.png"), scale: 1 },
  google: { source: require("../assets/merchants/google.png"), scale: 0.62 },
  guardian: { source: require("../assets/merchants/guardian.png"), scale: 1 },
  hartford: { source: require("../assets/merchants/hartford.png"), scale: 0.89 },
  hulu: { source: require("../assets/merchants/hulu.png"), scale: 1 },
  humana: { source: require("../assets/merchants/humana.png"), scale: 0.92, background: "#78be20" },
  kaiser: { source: require("../assets/merchants/kaiser.png"), scale: 0.9 },
  lemonade: { source: require("../assets/merchants/lemonade.png"), scale: 1 },
  libertymutual: { source: require("../assets/merchants/libertymutual.png"), scale: 1 },
  massmutual: { source: require("../assets/merchants/massmutual.png"), scale: 1 },
  metlife: { source: require("../assets/merchants/metlife.png"), scale: 1 },
  mutualomaha: { source: require("../assets/merchants/mutualomaha.png"), scale: 1 },
  nationalgeneral: { source: require("../assets/merchants/nationalgeneral.png"), scale: 0.9, background: "#313287" },
  nationwide: { source: require("../assets/merchants/nationwide.png"), scale: 1 },
  netflix: { source: require("../assets/merchants/netflix.png"), scale: 0.61, background: "#13151a" },
  newyorklife: { source: require("../assets/merchants/newyorklife.png"), scale: 0.92, background: "#0368ff" },
  northwestern: { source: require("../assets/merchants/northwestern.png"), scale: 1 },
  paypal: { source: require("../assets/merchants/paypal.png"), scale: 0.85 },
  peacock: { source: require("../assets/merchants/peacock.png"), scale: 1 },
  primevideo: { source: require("../assets/merchants/primevideo.png"), scale: 1 },
  progressive: { source: require("../assets/merchants/progressive.png"), scale: 1 },
  shell: { source: require("../assets/merchants/shell.png"), scale: 0.71 },
  spotify: { source: require("../assets/merchants/spotify.png"), scale: 1 },
  starbucks: { source: require("../assets/merchants/starbucks.png"), scale: 1 },
  statefarm: { source: require("../assets/merchants/statefarm.png"), scale: 0.78 },
  target: { source: require("../assets/merchants/target.png"), scale: 0.75 },
  tesla: { source: require("../assets/merchants/tesla.png"), scale: 0.66 },
  tmobile: { source: require("../assets/merchants/tmobile.png"), scale: 0.65 },
  travelers: { source: require("../assets/merchants/travelers.png"), scale: 1 },
  ubereats: { source: require("../assets/merchants/ubereats.png"), scale: 1 },
  uhc: { source: require("../assets/merchants/uhc.png"), scale: 1 },
  usaa: { source: require("../assets/merchants/usaa.png"), scale: 1 },
  venmo: { source: require("../assets/merchants/venmo.png"), scale: 0.62, background: "#e6f5ff" },
  walmart: { source: require("../assets/merchants/walmart.png"), scale: 0.72, background: "#0359b6" },
  wellsfargo: { source: require("../assets/merchants/wellsfargo.png"), scale: 0.85, background: "#d71e28" },
  wholefoods: { source: require("../assets/merchants/wholefoods.png"), scale: 0.68 },
  ymca: { source: require("../assets/merchants/ymca.png"), scale: 0.8 },
  youtube: { source: require("../assets/merchants/youtube.png"), scale: 0.72 },
};

const palette = {
  green: ["#d8f5eb", "#007669"],
  blue: ["#e3eeff", "#245ca5"],
  gold: ["#fff0d6", "#a05a00"],
  violet: ["#eee9ff", "#6b52aa"],
  rose: ["#ffe5ee", "#ab345c"],
  sage: ["#e4f2df", "#377134"],
} as const;

type Props = {
  name?: string | null;
  transaction?: boolean;
  logoRef?: string | null;
  category?: string | null;
  kind?: BadgeKind;
  size?: number;
  fallbackIcon?: React.ComponentProps<typeof Feather>["name"];
  fallbackColor?: string;
  fallbackBackground?: string;
};

export const MerchantBadge = memo(function MerchantBadge({
  name, logoRef, category, transaction = false, kind = "expense", size = 40, fallbackIcon = "shopping-bag",
  fallbackColor, fallbackBackground,
}: Props) {
  const [failed, setFailed] = useState<MerchantId>();
  const [failedShared, setFailedShared] = useState<string>();
  const merchant = kind !== "transfer" && kind !== "goal";
  // Resolve each displayed row against the current library. Never copy a
  // logo or a normalized description into the underlying transaction.
  const original = merchant ? name : undefined;
  const label = transaction && original ? cleanMerchantLabel(original) : original;
  const savedRef = useTransactionLogoRef(transaction && !logoRef ? label : undefined);
  const ref = merchant ? logoRef ?? savedRef : null;
  const key = ref?.startsWith("builtin:") ? ref.slice(8) : "";
  const selected = key === "uber" || Object.prototype.hasOwnProperty.call(artwork, key)
    ? key as MerchantId : undefined;
  const approved = useApprovedMerchantArtwork(selected ? undefined : label, ref, selected ? undefined : original);
  const shared = approved?.id !== failedShared ? approved : undefined;
  const id = selected ?? merchantForLabel(label) ?? (original !== label ? merchantForLabel(original) : undefined);
  const brand: Brand | undefined = shared ?? (id && id !== "uber" && id !== failed ? artwork[id] : undefined);
  const badge = brand || id === "uber" ? undefined : categoryArtwork(name, category, kind);
  const [surface, ink] = palette[badge?.[1] ?? "blue"];
  const backgroundColor = brand ? brand.background ?? "#ffffff"
    : id === "uber" ? "#111315"
    : badge ? surface : fallbackBackground ?? surface;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      pointerEvents="none"
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor }]}
    >
      {brand ? (
        <Image
          key={shared?.id ?? id}
          accessible={false}
          source={brand.source}
          style={{ width: size * brand.scale, height: size * brand.scale }}
          resizeMode="contain"
          onError={() => shared ? setFailedShared(shared.id) : setFailed(id)}
        />
      ) : id === "uber" ? (
        <Text allowFontScaling={false} style={[styles.uber, { fontSize: size * 0.32 }]}>Uber</Text>
      ) : (
        <Feather name={badge?.[0] ?? fallbackIcon} size={Math.round(size * .51)} color={badge ? ink : fallbackColor ?? ink} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 },
  uber: { color: "white", fontFamily: "Inter_600SemiBold", letterSpacing: -0.6 },
});
