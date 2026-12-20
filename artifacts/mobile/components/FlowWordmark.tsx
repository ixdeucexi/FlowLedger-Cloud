import React from "react";
import { Image } from "react-native";
import { AppText } from "@/components/AppText";
import { PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";

/** Use the original v1.0 mobile dashboard mark and transparent sign-in / desktop artwork. */
export function FlowWordmark({
  iconOnly = false,
  compact = false,
  dashboard = false,
}: {
  iconOnly?: boolean;
  compact?: boolean;
  dashboard?: boolean;
}) {
  const c = useColors();
  const size = compact ? 26 : dashboard ? 36 : 32;
  const imageSize = dashboard ? size : size - 4;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: compact ? 4 : 7,
        flexShrink: 0,
      }}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.3,
          backgroundColor: "#050816",
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Image
          source={dashboard
            ? require("../assets/brand/flowledger-dashboard-logo.jpg")
            : require("../assets/images/startup_f_transparent.png")}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
          accessible={false}
          style={{ width: imageSize, height: imageSize }}
        />
      </View>
      {!iconOnly && (
        <AppText
          numberOfLines={1}
          style={{
            color: c.foreground,
            fontSize: compact ? 16 : 21,
            letterSpacing: -1,
            fontWeight: "700",
          }}
        >
          FlowLedger
        </AppText>
      )}
    </View>
  );
}
