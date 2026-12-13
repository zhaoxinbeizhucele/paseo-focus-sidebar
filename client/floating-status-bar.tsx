import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { StatusIndicator, USE_NATIVE_DRIVER } from "./indicators";
import { messages } from "./translations";
import { sidebarPalette, withAlpha } from "./utils";

const TIMING = { useNativeDriver: USE_NATIVE_DRIVER, isInteraction: false };

type Appearance = {
  theme: PluginTheme;
  compact: boolean;
  reducedMotion: boolean;
};

function StatusPill({ theme, compact, reducedMotion, visible, label, count, tone, badgeAlpha,
  icon, onPress, pulseSeq = 0 }: Appearance & {
  visible: boolean;
  label: string;
  count: number;
  tone: string;
  badgeAlpha: number;
  icon: ReactNode;
  onPress: () => void;
  pulseSeq?: number;
}) {
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);
  const [mounted, setMounted] = useState(visible);
  const [hovered, setHovered] = useState(false);
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const lastPulse = useRef(pulseSeq);

  useEffect(() => {
    if (reducedMotion) {
      progress.setValue(visible ? 1 : 0);
      setMounted(visible);
      return;
    }
    if (visible) setMounted(true);
    const animation = Animated.timing(progress, { ...TIMING, toValue: visible ? 1 : 0, duration: 160 });
    animation.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => animation.stop();
  }, [visible, reducedMotion, progress]);

  useEffect(() => {
    const changed = lastPulse.current !== pulseSeq;
    lastPulse.current = pulseSeq;
    pulse.setValue(0);
    if (!changed || !pulseSeq || !visible || reducedMotion) return;
    const animation = Animated.sequence([
      Animated.timing(pulse, { ...TIMING, toValue: 1, duration: 160 }),
      Animated.timing(pulse, { ...TIMING, toValue: 0, duration: 440 }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [pulseSeq, visible, reducedMotion, pulse]);

  if (!visible && (!mounted || reducedMotion)) return null;
  return (
    <Animated.View pointerEvents={visible ? "auto" : "none"} style={{
      opacity: reducedMotion ? 1 : progress,
      transform: reducedMotion ? [] : [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
        { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) },
      ],
    }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label + " " + count}
        onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", gap: 5, height: compact ? 32 : 28,
          borderRadius: 999, paddingHorizontal: 10, borderWidth: 1,
          borderColor: withAlpha(tone, isLight ? 0.30 : 0.42) ?? tone,
          backgroundColor: hovered || pressed ? (isLight ? colors.surface1 : colors.surface2)
            : withAlpha(cardBg, isLight ? 0.94 : 0.92) ?? cardBg,
          shadowColor: "#000", shadowOpacity: isLight ? 0.12 : 0.35, shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 }, elevation: 4,
        })}>
        {pulseSeq > 0 && !reducedMotion && (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {
            borderRadius: 999, backgroundColor: withAlpha(tone, 0.2) ?? tone, opacity: pulse,
          }]} />
        )}
        {icon}
        <Text style={{ color: tone, fontSize: 11.5, fontWeight: "600" }}>{label}</Text>
        <View style={{ borderRadius: 999, paddingHorizontal: 5, paddingVertical: 1,
          backgroundColor: withAlpha(tone, badgeAlpha) ?? cardBg }}>
          <Text style={{ color: tone, fontSize: 10, fontWeight: "600" }}>{count}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function FloatingStatusBar({ showInbox, inboxCount, inboxUrgent, inboxPulseSeq, onJumpInbox,
  showLive, liveCount, onJumpLive, ...appearance }: Appearance & {
  showInbox: boolean;
  inboxCount: number;
  inboxUrgent: boolean;
  inboxPulseSeq: number;
  onJumpInbox: () => void;
  showLive: boolean;
  liveCount: number;
  onJumpLive: () => void;
}) {
  const { t } = useTranslation(messages);
  const { colors } = appearance.theme;
  const { isLight } = sidebarPalette(colors);
  const inboxTone = inboxUrgent ? colors.statusWarning : colors.accent;
  const runningColor = isLight ? "#3B82F6" : "#60A5FA";
  const inboxVisible = showInbox && inboxCount > 0;
  const liveVisible = showLive && liveCount > 0;
  return (
    <View pointerEvents={inboxVisible || liveVisible ? "box-none" : "none"} style={{
      position: "absolute", top: 0, left: 0, right: 0, zIndex: 20, paddingTop: 8, paddingHorizontal: 10,
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    }}>
      <StatusPill {...appearance} visible={inboxVisible} label={t("inbox")} count={inboxCount}
        tone={inboxTone} badgeAlpha={isLight ? 0.14 : 0.22} pulseSeq={inboxPulseSeq} onPress={onJumpInbox}
        icon={<Icon name="Inbox" size={12} color={inboxTone} />} />
      <StatusPill {...appearance} visible={liveVisible} label={t("live")} count={liveCount}
        tone={runningColor} badgeAlpha={isLight ? 0.13 : 0.2} onPress={onJumpLive}
        icon={<StatusIndicator status="running" size={12} colors={colors} reducedMotion={appearance.reducedMotion} />} />
    </View>
  );
}
