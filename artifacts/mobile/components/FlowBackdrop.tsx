import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

/** Decorative, non-interactive background shared by sign-in and both account faces. */
export function FlowBackdrop({ highContrast = false }: { highContrast?: boolean }) {
  return (
    <LinearGradient
      colors={highContrast ? ["#032531", "#044447"] : ["#052f3d", "#035456", "#067563"]}
      start={{ x: 0, y: 1 }}
      end={{ x: 1, y: 0 }}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      {!highContrast && (
        <Svg
          width="100%" height="100%" viewBox="0 0 500 240"
          preserveAspectRatio="none" accessible={false}
        >
          <Path d="M200 240C373 214 350 53 500 24V0H481C335 40 367 182 200 240" fill="#9af7d9" fillOpacity={0.055} />
          <Path d="M300 240C395 213 390 85 500 58V109C415 119 414 223 300 240" fill="#9af7d9" fillOpacity={0.07} />
          <Path d="M380 240C457 224 445 157 500 145V194C460 199 471 229 380 240" fill="#9af7d9" fillOpacity={0.09} />
        </Svg>
      )}
    </LinearGradient>
  );
}
