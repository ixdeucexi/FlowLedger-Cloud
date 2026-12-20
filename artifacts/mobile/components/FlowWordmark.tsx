import React from "react";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/AppText";
import { PrivacyView as View } from "@/components/privacy/PrivacyPrimitives";
import { useColors } from "@/hooks/useColors";

/** Keep the same scalable mark on the phone header, sign-in and desktop sidebar. */
export function FlowWordmark({
  iconOnly = false,
  compact = false,
}: {
  iconOnly?: boolean;
  compact?: boolean;
}) {
  const c = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: compact ? 4 : 7,
        flexShrink: 0,
      }}
    >
      <Svg
        width={compact ? 26 : 32}
        height={compact ? 26 : 32}
        viewBox="0 0 40 40"
        accessible={false}
      >
        <Path
          d="M3 16C3 7 9 3 17 3h21l-3 6c-1 2-3 3-6 3H17c-7 0-10 1-14 5Z"
          fill={c.isDark ? "#78e5d4" : "#06766c"}
        />
        <Path
          d="M3 25c0-6 6-10 14-10h13l-3 6c-1 2-3 3-6 3h-4c-7 0-10 1-14 5Z"
          fill="#25af98"
        />
        <Path
          d="M3 34c0-4 5-7 11-7h3l-3 6c-2 4-5 5-11 5Z"
          fill={c.isDark ? "#cff9ed" : "#064f51"}
        />
      </Svg>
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
