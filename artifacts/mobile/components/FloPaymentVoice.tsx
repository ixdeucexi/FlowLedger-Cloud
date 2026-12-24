import Feather from "@expo/vector-icons/Feather";
import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet } from "react-native";
import { PrivacyPressable as Pressable, PrivacyText as Text } from "./privacy/PrivacyPrimitives";

/** Load the same short recording for everyone, only on request. Playback has
 * no access to account data and never blocks the choices in the dialog. */
export function FloPaymentVoice() {
  const player = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState<"idle" | "playing" | "error">("idle");
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const stopWhenHidden = () => {
      if (document.hidden && player.current) {
        player.current.pause();
        player.current = null;
        setStatus("idle");
      }
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      player.current?.pause();
      player.current = null;
    };
  }, []);

  if (Platform.OS !== "web" || typeof Audio === "undefined") return null;
  const toggle = () => {
    if (player.current) {
      player.current.pause();
      player.current = null;
      setStatus("idle");
      return;
    }
    const clip = new Audio("/audio/flo-payment.mp3");
    player.current = clip;
    const finish = (next: "idle" | "error") => {
      if (player.current !== clip) return;
      if (next === "error") clip.pause();
      player.current = null;
      setStatus(next);
    };
    clip.onended = () => finish("idle");
    clip.onerror = () => finish("error");
    setStatus("playing");
    void clip.play().catch(() => finish("error"));
  };
  const playing = status === "playing";
  const label = playing ? "Stop Flo" : status === "error" ? "Retry audio" : "Hear Flo";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={toggle}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}>
      <Feather name={playing ? "square" : "volume-2"} size={16} color="#ffffff" />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 44, maxWidth: "45%", paddingHorizontal: 8, paddingVertical: 5, borderRadius: 16, gap: 5,
    flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(2, 22, 35, 0.4)",
    borderWidth: 1, borderColor: "rgba(183, 247, 238, 0.32)" },
  text: { flexShrink: 1, color: "#fff", fontSize: 13, lineHeight: 17, fontFamily: "Inter_600SemiBold" },
});
