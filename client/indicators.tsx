import type { PluginTheme, WorkspaceIndicator } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, LayoutAnimation, Platform, View } from "react-native";
import { isLightSurface, withAlpha } from "./utils";

export const USE_NATIVE_DRIVER = Platform.OS !== "web";

export type VisibleIndicator = Exclude<WorkspaceIndicator, "done"> | "waiting";
export type IndicatorStatus = WorkspaceIndicator | "waiting";

const VISIBLE_INDICATORS: ReadonlySet<string> = new Set([
  "running", "waiting", "needs_input", "attention", "failed",
]);

export function isLiveIndicator(status: string): boolean {
  return status === "running" || status === "waiting";
}

export function hasStatusIndicator(status: string): status is VisibleIndicator {
  return VISIBLE_INDICATORS.has(status);
}

export function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      pending = false;
      setReducedMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (pending) setReducedMotion(enabled);
    });
    return () => {
      pending = false;
      subscription?.remove();
    };
  }, []);
  return reducedMotion;
}

export function animateLayout(reducedMotion: boolean) {
  if (!reducedMotion && Platform.OS !== "web" && typeof LayoutAnimation?.configureNext === "function") {
    LayoutAnimation.configureNext({
      duration: 180,
      update: { type: "easeInEaseOut" },
    });
  }
}

export function StatusIndicator({ status, size, colors, reducedMotion }: {
  status: IndicatorStatus;
  size: 12 | 14;
  colors: PluginTheme["colors"];
  reducedMotion: boolean;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    progress.setValue(0);
    if (reducedMotion || (status !== "running" && status !== "waiting" && status !== "needs_input")) return;
    if (status === "waiting") {
      const breath = {
        duration: 800,
        easing: Easing.inOut(Easing.sin),
        isInteraction: false,
        useNativeDriver: USE_NATIVE_DRIVER,
      };
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(progress, { ...breath, toValue: 1 }),
        Animated.timing(progress, { ...breath, toValue: 0 }),
      ]));
      loop.start();
      return () => loop.stop();
    }
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: status === "running" ? 1000 : 2000,
      easing: status === "needs_input" ? Easing.out(Easing.quad) : Easing.linear,
      isInteraction: false,
      useNativeDriver: USE_NATIVE_DRIVER,
    }));
    loop.start();
    return () => loop.stop();
  }, [progress, reducedMotion, status]);

  const runningColor = isLightSurface(colors.surface0) ? "#3B82F6" : "#60A5FA";
  const trackColor = withAlpha(runningColor, isLightSurface(colors.surface0) ? 0.25 : 0.28) ?? runningColor;
  const ringSize = size;
  const coreSize = size === 12 ? 5 : 6;
  const innerSize = size === 12 ? 9 : 10;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {status === "running" && (
        <>
          <View style={{
            position: "absolute", width: ringSize, height: ringSize, borderRadius: ringSize / 2,
            borderWidth: 1.5, borderColor: trackColor,
          }} />
          <Animated.View style={{
            position: "absolute", width: ringSize, height: ringSize, borderRadius: ringSize / 2,
            borderWidth: 1.5, borderColor: "transparent", borderTopColor: runningColor,
            transform: [{ rotate: reducedMotion ? "45deg" : progress.interpolate({
              inputRange: [0, 1], outputRange: ["0deg", "360deg"],
            }) }],
          }} />
          <View style={{
            width: coreSize, height: coreSize, borderRadius: coreSize / 2, backgroundColor: runningColor,
          }} />
        </>
      )}
      {status === "waiting" && (
        <>
          <View style={{
            position: "absolute", width: ringSize, height: ringSize, borderRadius: ringSize / 2,
            borderWidth: 1.5, borderColor: trackColor,
          }} />
          <Animated.View style={{
            width: innerSize, height: innerSize, borderRadius: innerSize / 2,
            borderWidth: 1.75, borderColor: runningColor,
            opacity: reducedMotion ? 0.75 : progress.interpolate({
              inputRange: [0, 1], outputRange: [0.2, 1],
            }),
            transform: reducedMotion ? [] : [{ scale: progress.interpolate({
              inputRange: [0, 1], outputRange: [0.65, 1.05],
            }) }],
          }} />
        </>
      )}
      {status === "needs_input" && !reducedMotion && (
        <Animated.View style={{
          position: "absolute", width: size / 2, height: size / 2, borderRadius: size / 4,
          borderWidth: 1, borderColor: colors.statusWarning,
          transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2] }) }],
          opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }),
        }} />
      )}
      {(status === "needs_input" || status === "attention") && (
        <View style={{
          width: 6, height: 6, borderRadius: 3,
          backgroundColor: status === "attention" ? colors.statusSuccess : colors.statusWarning,
        }} />
      )}
      {status === "failed" && (
        <View style={{
          width: size === 12 ? 11 : 13, height: size === 12 ? 11 : 13, borderRadius: 7,
          borderWidth: 1, borderColor: colors.statusDanger, alignItems: "center", justifyContent: "center",
        }}>
          <Icon name="X" size={9} color={colors.statusDanger} />
        </View>
      )}
    </View>
  );
}

export function AnimatedChevron({ expanded, color, reducedMotion }: {
  expanded: boolean;
  color: string;
  reducedMotion: boolean;
}) {
  const rotation = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  useEffect(() => {
    if (reducedMotion) {
      rotation.setValue(expanded ? 1 : 0);
      return;
    }
    const animation = Animated.timing(rotation, {
      toValue: expanded ? 1 : 0, duration: 180, easing: Easing.inOut(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [expanded, reducedMotion, rotation]);

  return (
    <Animated.View style={{ transform: [{ rotate: reducedMotion ? (expanded ? "90deg" : "0deg")
      : rotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] }) }] }}>
      <Icon name="ChevronRight" size={11} color={color} />
    </Animated.View>
  );
}
