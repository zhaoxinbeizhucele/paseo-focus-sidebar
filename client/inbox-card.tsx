import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import type { FocusSettings } from "../shared/settings";
import { USE_NATIVE_DRIVER } from "./indicators";
import { messages } from "./translations";
import { sidebarPalette, withAlpha } from "./utils";

const BORDER_WIDTH = 1.5;
const RADIUS = 10;
const SWEEP_WIDTH = 96;
const TIMING = { useNativeDriver: USE_NATIVE_DRIVER, isInteraction: false };
const ORBIT_SPOKES = [1, 0.88, 0.76, 0.65, 0.54, 0.44, 0.35, 0.27, 0.2, 0.14, 0.09, 0.06]
  .map((opacity, index) => ({ angle: index * -3, opacity }));
const SWEEP_LAYERS = [
  { width: 16, opacity: 0.2 },
  { width: 22, opacity: 0.55 },
  { width: 20, opacity: 0.95 },
  { width: 22, opacity: 0.55 },
  { width: 16, opacity: 0.2 },
];

type CardSize = { width: number; height: number };

const ORBIT_STEPS = 48;
const ORBIT_INPUT_RANGE = Array.from({ length: ORBIT_STEPS + 1 }, (_, index) => index / ORBIT_STEPS);

function rectangleOrbitAngles(width: number, height: number): number[] {
  const perimeter = 2 * (width + height);
  let previous = -Infinity;
  const angles = ORBIT_INPUT_RANGE.slice(0, -1).map((progress) => {
    const distance = progress * perimeter;
    let x: number;
    let y: number;
    if (distance < width) {
      x = distance;
      y = 0;
    } else if (distance < width + height) {
      x = width;
      y = distance - width;
    } else if (distance < 2 * width + height) {
      x = 2 * width + height - distance;
      y = height;
    } else {
      x = 0;
      y = perimeter - distance;
    }
    let angle = Math.atan2(y - height / 2, x - width / 2) * (180 / Math.PI);
    if (angle < previous) angle += 360;
    previous = angle;
    return angle;
  });
  return [...angles, angles[0] + 360];
}

function OrbitBeam({ width, height, tone }: CardSize & { tone: string }) {
  const progress = useRef(new Animated.Value(0)).current;
  const outputRange = useMemo(() => rectangleOrbitAngles(width, height).map((angle) => `${angle}deg`),
    [width, height]);
  const duration = Math.max(3800, Math.round(2 * (width + height) * 6.5));
  useEffect(() => {
    progress.setValue(0);
    const orbit = Animated.loop(Animated.timing(progress, {
      ...TIMING, toValue: 1, duration, easing: Easing.linear,
    }));
    orbit.start();
    return () => orbit.stop();
  }, [progress, duration]);

  const diagonal = Math.ceil(Math.hypot(width, height)) + 8;
  const radius = diagonal / 2;
  // Allow overlap between adjacent spokes without letting a spoke reach the opposite edge.
  const spokeHeight = Math.min(Math.floor(Math.min(width, height) * 0.4),
    Math.max(14, Math.ceil(radius * (3.5 * Math.PI / 180)) + 2));
  return (
    <Animated.View pointerEvents="none" style={{
      position: "absolute", zIndex: 0, width: diagonal, height: diagonal,
      left: (width - diagonal) / 2, top: (height - diagonal) / 2,
      transform: [{ rotate: progress.interpolate({ inputRange: ORBIT_INPUT_RANGE, outputRange }) }],
    }}>
      {ORBIT_SPOKES.map(({ angle, opacity }) => (
        <View key={angle} style={[StyleSheet.absoluteFillObject, { transform: [{ rotate: `${angle}deg` }] }]}>
          <View style={{ position: "absolute", left: radius, top: radius - spokeHeight / 2,
            width: radius, height: spokeHeight, opacity, backgroundColor: tone }} />
        </View>
      ))}
    </Animated.View>
  );
}

function TopShimmer({ width, tone }: { width: number; tone: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const breathing = Animated.loop(Animated.timing(pulse, {
      ...TIMING, toValue: 1, duration: 2800, easing: Easing.linear,
    }));
    const sweep = Animated.loop(Animated.timing(progress, {
      ...TIMING, toValue: 1, duration: 3200, easing: Easing.linear,
    }));
    breathing.start();
    sweep.start();
    return () => {
      breathing.stop();
      sweep.stop();
    };
  }, [pulse, progress]);

  const borderOpacity = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.28, 0.78, 0.28] });
  const translateX = progress.interpolate({
    inputRange: [0, 0.45, 1],
    outputRange: [-SWEEP_WIDTH, width + 32, width + 32],
  });
  const sweepOpacity = progress.interpolate({
    inputRange: [0, 0.08, 0.38, 0.46, 1],
    outputRange: [0, 1, 1, 0, 0],
  });

  return (
    <>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, {
        zIndex: 2, borderRadius: RADIUS, borderWidth: BORDER_WIDTH, borderColor: tone, opacity: borderOpacity,
      }]} />
      <View pointerEvents="none" style={{ position: "absolute", zIndex: 2, top: 0, left: 0, right: 0,
        height: 2, overflow: "hidden" }}>
        <Animated.View style={{ width: SWEEP_WIDTH, height: 2, flexDirection: "row",
          opacity: sweepOpacity, transform: [{ translateX }] }}>
          {SWEEP_LAYERS.map(({ width, opacity }, index) => (
            <View key={index} style={{ width, height: 2, opacity, backgroundColor: tone }} />
          ))}
        </Animated.View>
      </View>
    </>
  );
}

const LIVE_BORDER_WIDTH = 1;
const LIVE_SWEEP_LAYERS = Array.from({ length: 32 }, (_, index) => ({
  width: 3,
  opacity: Math.pow(Math.sin(Math.PI * (index + 0.5) / 32), 2) * 0.85,
}));
const LIVE_SWEEP_WIDTH = LIVE_SWEEP_LAYERS.reduce((total, layer) => total + layer.width, 0);

function LiveSweep({ width, tone }: { width: number; tone: string }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const sweep = Animated.loop(Animated.timing(progress, {
      ...TIMING, toValue: 1, duration: 3800, easing: Easing.linear,
    }));
    sweep.start();
    return () => sweep.stop();
  }, [progress]);

  const translateX = progress.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [-LIVE_SWEEP_WIDTH, width, width],
  });
  const sweepOpacity = progress.interpolate({
    inputRange: [0, 0.08, 0.47, 0.55, 1],
    outputRange: [0, 1, 1, 0, 0],
  });

  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0,
      height: RADIUS, zIndex: 0, overflow: "hidden" }}>
      <Animated.View style={{ width: LIVE_SWEEP_WIDTH, height: RADIUS, flexDirection: "row",
        opacity: sweepOpacity, transform: [{ translateX }] }}>
        {LIVE_SWEEP_LAYERS.map(({ width, opacity }, index) => (
          <View key={index} style={{ width, height: RADIUS, opacity, backgroundColor: tone }} />
        ))}
      </Animated.View>
    </View>
  );
}

export function LiveCard({ count, theme, compact, reducedMotion, children }: {
  count: number;
  theme: PluginTheme;
  compact: boolean;
  reducedMotion: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);
  const runningColor = isLight ? "#3B82F6" : "#60A5FA";
  const [width, setWidth] = useState(0);

  return (
    <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)} style={{
      marginTop: 12, padding: LIVE_BORDER_WIDTH, borderRadius: RADIUS, overflow: "hidden",
      backgroundColor: withAlpha(runningColor, isLight ? 0.28 : 0.32) ?? colors.border,
    }}>
      {!reducedMotion && width > 0 && <LiveSweep width={width} tone={runningColor} />}
      <View style={{
        zIndex: 1, borderRadius: RADIUS - LIVE_BORDER_WIDTH, overflow: "hidden",
        backgroundColor: cardBg, paddingBottom: 4,
      }}>
        <View style={{ minHeight: compact ? 30 : 25, flexDirection: "row", alignItems: "center", gap: 6,
          paddingHorizontal: 12, paddingTop: 7, paddingBottom: 3 }}>
          <View style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center" }}>
            <Icon name="Activity" size={12} color={runningColor} />
          </View>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 5 }}>
            <Text accessibilityRole="header" numberOfLines={1}
              style={{ flexShrink: 1, color: colors.foregroundMuted, fontWeight: "600", fontSize: 11.5 }}>{t("live")}</Text>
            <Text style={{ fontSize: 10, color: colors.foregroundMuted, opacity: 0.75 }}>{count}</Text>
          </View>
        </View>
        {children}
      </View>
    </View>
  );
}

export function InboxCard({
  styleMode, urgent, count, canMarkAllRead, markAllReadDisabled, onMarkAllRead,
  theme, compact, reducedMotion, children,
}: {
  styleMode: FocusSettings["inboxStyle"];
  urgent: boolean;
  count: number;
  canMarkAllRead: boolean;
  markAllReadDisabled: boolean;
  onMarkAllRead: () => void;
  theme: PluginTheme;
  compact: boolean;
  reducedMotion: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);
  const tone = urgent ? colors.statusWarning : colors.accent;
  const mode = reducedMotion ? "static" : styleMode;
  const isOrbit = mode === "orbit";
  const tint = isOrbit ? withAlpha(tone, isLight ? 0.025 : 0.045) : null;
  const [size, setSize] = useState<CardSize | null>(null);

  function onLayout({ nativeEvent: { layout: { width, height } } }: LayoutChangeEvent) {
    setSize((previous) => previous?.width === width && previous.height === height ? previous
      : width > 0 && height > 0 ? { width, height } : null);
  }

  return (
    <View onLayout={onLayout} style={{
      marginTop: 12, borderRadius: RADIUS, overflow: "hidden",
      padding: isOrbit ? BORDER_WIDTH : undefined,
      backgroundColor: isOrbit ? withAlpha(tone, isLight ? 0.22 : 0.28) ?? colors.border : cardBg,
      borderWidth: mode === "static" ? BORDER_WIDTH : undefined,
      borderColor: mode === "static" ? withAlpha(tone, isLight ? 0.58 : 0.65) ?? tone : undefined,
    }}>
      {isOrbit && size && <OrbitBeam {...size} tone={tone} />}
      <View style={{ zIndex: 1, borderRadius: isOrbit ? RADIUS - BORDER_WIDTH : undefined,
        overflow: isOrbit ? "hidden" : undefined, backgroundColor: cardBg, paddingBottom: 4 }}>
        {tint && <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: tint }]} />}
        <View style={{ minHeight: compact ? 38 : 34, flexDirection: "row", alignItems: "center", gap: 6,
          paddingHorizontal: 11, backgroundColor: withAlpha(tone, isLight ? 0.07 : 0.12) ?? colors.border }}>
          <View style={{ width: 14, height: 14, alignItems: "center", justifyContent: "center" }}>
            <Icon name="Inbox" size={12} color={tone} />
          </View>
          <Text accessibilityRole="header" numberOfLines={1}
            style={{ fontSize: 11.5, fontWeight: "600", color: tone, flexShrink: 1 }}>{t("inbox")}</Text>
          <View style={{ minWidth: 18, height: 17, paddingHorizontal: 5, borderRadius: 9,
            alignItems: "center", justifyContent: "center", backgroundColor: tone }}>
            <Text style={{ fontSize: 10, fontWeight: "600", color: colors.accentForeground }}>{count}</Text>
          </View>
          {canMarkAllRead && (
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: markAllReadDisabled }}
              disabled={markAllReadDisabled} onPress={onMarkAllRead}
              style={({ pressed }) => ({ marginLeft: "auto", minHeight: compact ? 34 : 26, justifyContent: "center",
                paddingHorizontal: 4, borderRadius: 4, opacity: markAllReadDisabled ? 0.55 : 1,
                backgroundColor: pressed ? withAlpha(tone, 0.12) ?? colors.border : undefined })}>
              <Text style={{ fontSize: 10.5, fontWeight: "600", color: tone }}>{t("markAllRead")}</Text>
            </Pressable>
          )}
        </View>
        {children}
      </View>
      {mode === "shimmer" && size && <TopShimmer width={size.width} tone={tone} />}
    </View>
  );
}
