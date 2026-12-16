import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { usePaseo, useTranslation, useWorkspace, type AgentRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useRef, useState } from "react";
import { Alert, Animated, Modal as Overlay, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import type { FocusSettings } from "../shared/settings";
import { messages } from "./translations";
import { WorkspaceAgentTree, type SidebarSurface } from "./agent-tree";
import { FolderName, type HoverPathHandler } from "./controls";
import { AnimatedChevron, hasStatusIndicator, StatusIndicator, USE_NATIVE_DRIVER } from "./indicators";
import type { DuplicateProjectNames } from "./sidebar-data";
import { formatRelativeTime, sidebarPalette, workspaceActivityTime, workspaceInboxToken } from "./utils";

function selectWorkspace(workspace: PluginWorkspaceSnapshot) {
  return {
    id: workspace.id,
    kind: workspace.kind,
    archivingAt: workspace.archivingAt,
    directory: workspace.directory,
    projectRootPath: workspace.projectRootPath,
    title: workspace.title,
    name: workspace.name,
    projectDisplayName: workspace.projectDisplayName,
    branch: workspace.branch,
    pinnedAt: workspace.pinnedAt,
    indicator: workspace.indicator,
    indicatorLabel: workspace.indicatorLabel,
    statusEnteredAt: workspace.statusEnteredAt,
    lastPromptAt: workspace.lastPromptAt,
    createdAt: workspace.createdAt,
    hostId: workspace.hostId,
    labels: workspace.labels,
  };
}

async function confirmArchive(title: string, message: string, okLabel: string, cancelLabel: string) {
  if (Platform.OS !== "web") {
    return new Promise<boolean>((resolve) => {
      Alert.alert(title, message, [
        { text: cancelLabel, style: "cancel", onPress: () => resolve(false) },
        { text: okLabel, style: "destructive", onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
  }

  // Use the same Electron dialog as Paseo, or the browser's confirm on the web.
  const options = { title, okLabel, cancelLabel, kind: "warning" } as const;
  type Ask = (message: string, labels: typeof options) => Promise<boolean>;
  const host = globalThis as {
    paseoDesktop?: { dialog?: { ask?: Ask } };
    confirm?: (message: string) => boolean;
  };
  const ask = host.paseoDesktop?.dialog?.ask;
  if (ask) return ask(message, options);
  if (!host.confirm) throw new Error("Archive confirmation unavailable");
  return host.confirm(`${title}\n\n${message}`);
}

type ActionResult = boolean | void;

type WorkspaceRowProps = SidebarSurface & {
  onHoverPath?: HoverPathHandler;
  reference: WorkspaceRef;
  active: boolean;
  activeAgentKey?: AgentRef["key"];
  tree: boolean;
  inbox: boolean;
  expanded: boolean;
  reducedMotion: boolean;
  multiAgentTap: FocusSettings["multiAgentTap"];
  hostLabels: ReadonlyMap<string, string>;
  duplicateProjectNames: DuplicateProjectNames;
  primaryHostId: string | undefined;
  agentCount: number;
  getActionableAgent: (workspaceKey: string) => AgentRef | null;
  getRunningAgentCount: (workspaceKey: string) => number;
  now: number;
  canSave: boolean;
  menuOpen: boolean;
  onMenuChange: (key: string | null) => void;
  onToggleAgents: (workspaceKey: string, expanded: boolean) => void;
  onRead: (workspaceKey: string, token: string) => Promise<ActionResult>;
  onUnread: (workspaceKey: string) => Promise<ActionResult>;
};

export const WorkspaceRow = memo(function WorkspaceRow({
  reference, active, activeAgentKey, tree, inbox, expanded, reducedMotion, multiAgentTap,
  hostLabels, duplicateProjectNames, primaryHostId, agentCount, getRunningAgentCount, now, canSave,
  getActionableAgent, menuOpen, onMenuChange, onHoverPath,
  onToggleAgents, onRead, onUnread, theme, layout, navigation, dismiss,
}: WorkspaceRowProps) {
  const workspace = useWorkspace(reference, selectWorkspace);
  const paseo = usePaseo();
  const toast = useToast();
  const { t, locale } = useTranslation(messages);
  const [pending, setPending] = useState(false);
  const rowRef = useRef<View>(null);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, above: 0, alignRight: false });
  const [rowHovered, setRowHovered] = useState(false);
  const [hoveredAction, setHoveredAction] = useState<string | null>(null);
  const [chevronHovered, setChevronHovered] = useState(false);
  const hovered = rowHovered || hoveredAction !== null || chevronHovered;
  const [actionFocused, setActionFocused] = useState(false);
  const { colors } = theme;
  const { cardBg, rowHoverBg, activeBg } = sidebarPalette(colors);
  const { compact } = layout;

  const showActions = !compact && (menuOpen || hovered || actionFocused);
  const actionOpacity = useRef(new Animated.Value(showActions ? 1 : 0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const offset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (compact || reducedMotion) {
      actionOpacity.setValue(showActions ? 1 : 0);
      return;
    }
    const animation = Animated.timing(actionOpacity, {
      toValue: showActions ? 1 : 0, duration: 140, useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [actionOpacity, compact, reducedMotion, showActions]);
  if (!workspace) return null;
  const title = workspace.title || workspace.name;
  const unreadDone = inbox && workspace.indicator === "done";
  const rawIndicator: string = unreadDone ? "attention" : workspace.indicator;
  const indicator = hasStatusIndicator(rawIndicator) ? rawIndicator : null;
  const hasIndicator = indicator !== null;
  const hasTree = agentCount > 1;
  const expandOnRowPress = hasTree && multiAgentTap === "expand";
  const showChevronButton = hasTree && multiAgentTap === "open";
  const showTree = hasTree && expanded;
  const mayRead = inbox && workspace.indicator !== "needs_input";
  const detail = tree ? workspace.branch ?? workspace.name : workspace.projectDisplayName;
  const detailStyle = { flexShrink: 1, color: colors.foregroundMuted, fontSize: 11 };
  const rowPadding = compact ? 6 : 5;
  const relativeTime = formatRelativeTime(workspaceActivityTime(workspace), locale, now);
  const showHost = workspace.hostId !== primaryHostId || duplicateProjectNames.has(workspace.projectDisplayName);
  const hostLabel = showHost ? hostLabels.get(workspace.hostId) ?? workspace.hostId : null;
  const statusLabel = unreadDone ? t("unread") : workspace.indicatorLabel || t(indicator ?? "done");
  const timeOpacity = compact ? 1 : reducedMotion ? (showActions ? 0 : 1)
    : actionOpacity.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 0, 0] });
  const actionsFade = reducedMotion ? (showActions ? 1 : 0)
    : actionOpacity.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });

  function openWorkspace() {
    navigation.openWorkspace(reference);
    dismiss();
  }

  function pressExpandableRow() {
    const isActionableRow = indicator === "needs_input" || indicator === "failed" || indicator === "attention";
    if (expanded || !isActionableRow) return toggleAgents();
    onToggleAgents(reference.key, true);
    const target = getActionableAgent(reference.key);
    if (!target) return openWorkspace();
    navigation.openAgent(target);
    dismiss();
  }

  function toggleMenu() {
    if (menuOpen || compact) return onMenuChange(menuOpen ? null : reference.key);
    rowRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x: x + width - 6, y: y + height, above: y, alignRight: true });
      onMenuChange(reference.key);
    });
  }

  const contextProps = Platform.OS === "web" ? {
    onContextMenu(event: {
      preventDefault(): void;
      stopPropagation(): void;
      clientX: number;
      clientY: number;
    }) {
      event.preventDefault();
      event.stopPropagation();
      if (pending) return;
      const { clientX: x, clientY: y } = event;
      setAnchor({ x, y, above: y, alignRight: false });
      onMenuChange(reference.key);
    },
  } : {};

  function toggleAgents() {
    onToggleAgents(reference.key, !expanded);
  }

  function selectAction(action: () => void) {
    return () => {
      if (!compact) {
        setRowHovered(false);
        setActionFocused(false);
        setHoveredAction(null);
        setChevronHovered(false);
        onHoverPath?.(reference.key, null);
      }
      onMenuChange(null);
      action();
    };
  }

  async function perform(action: () => Promise<void>) {
    setPending(true);
    try {
      await action();
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setPending(false);
    }
  }

  function markRead() {
    if (!workspace || !mayRead || !canSave || pending) return;
    const token = workspace.indicator === "attention" || workspace.indicator === "failed"
      ? workspaceInboxToken(workspace) : "";
    setPending(true);
    onMenuChange(null);
    const save = () => void perform(async () => {
      try {
        await onRead(reference.key, token);
      } finally {
        opacity.setValue(1);
        offset.setValue(0);
      }
    });
    if (reducedMotion) {
      save();
    } else {
      const timing = { duration: 180, useNativeDriver: USE_NATIVE_DRIVER };
      Animated.parallel([
        Animated.timing(opacity, { ...timing, toValue: 0 }),
        Animated.timing(offset, { ...timing, toValue: -8 }),
      ]).start(save);
    }
  }
  const togglePin = () => void perform(async () => {
    await paseo.workspaces.ref(reference).setPinned(!workspace.pinnedAt);
  });
  const archive = () => void perform(async () => {
    const handle = paseo.workspaces.ref(reference);
    const reasons: string[] = [];
    if (workspace.kind === "worktree") {
      const current = await handle.refresh();
      if (!current || current.archivingAt) return;
      const { gitRuntime, diffStat } = current;
      if (gitRuntime?.isDirty == null) {
        reasons.push(t("archiveGitUnavailable"));
      } else if (gitRuntime.isDirty) {
        const changes = [];
        if (diffStat?.additions) changes.push(t("archiveAdded", { count: diffStat.additions }));
        if (diffStat?.deletions) changes.push(t("archiveDeleted", { count: diffStat.deletions }));
        reasons.push(changes.length ? t("archiveDirtyWithDiff", { diff: changes.join(", ") }) : t("archiveDirty"));
      }
      const ahead = gitRuntime?.aheadOfOrigin ?? 0;
      if (ahead > 0) reasons.push(t("archiveUnpushed", { count: ahead }));
    }
    const running = getRunningAgentCount(reference.key);
    if (running > 0) reasons.push(t("archiveRunning", { count: running }));
    if (reasons.length) {
      const confirmed = await confirmArchive(
        t("archiveTitle", { title: workspace.name }), reasons.join("\n"), t("archiveConfirm"), t("cancel"),
      );
      if (!confirmed) return;
    }
    const result = await handle.archive();
    if (result.error) throw new Error(result.error);
  });

  function ghostButton(icon: "Check" | "Pin" | "PinOff" | "Archive" | "Ellipsis", label: string, onPress: () => void, disabled = false) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
        accessibilityState={{ disabled, expanded: icon === "Ellipsis" ? menuOpen : undefined }}
        onPress={onPress} onFocus={() => setActionFocused(true)} onBlur={() => setActionFocused(false)}
        onHoverIn={() => setHoveredAction(icon)}
        onHoverOut={() => setHoveredAction((current) => current === icon ? null : current)}
        style={({ pressed }) => ({
          width: 24, height: 24, borderRadius: 5, alignItems: "center", justifyContent: "center",
          backgroundColor: pressed ? colors.surface2 : undefined, opacity: disabled ? 0.45 : 1,
        })}>
        <Icon name={icon} size={14} color={icon === "Archive" && hoveredAction === icon ? colors.statusDanger : colors.foregroundMuted} />
      </Pressable>
    );
  }

  const pinIcon = workspace.pinnedAt ? "PinOff" : "Pin";
  const pinLabel = t(workspace.pinnedAt ? "unpin" : "pin");
  const menuItems = menuOpen ? (
    <>
      <WorkspaceMenuItem theme={theme} compact={compact} icon="ArrowUpRight" label={t("openWorkspace")}
        disabled={pending} onPress={selectAction(openWorkspace)} />
      <WorkspaceMenuItem theme={theme} compact={compact} icon={pinIcon} label={pinLabel}
        disabled={pending} onPress={selectAction(togglePin)} />
      {hasTree && (
        <WorkspaceMenuItem theme={theme} compact={compact} icon="ChevronsUpDown" label={t(expanded ? "collapseAgents" : "expandAgents")}
          disabled={pending} onPress={selectAction(toggleAgents)} />
      )}
      {mayRead && (
        <WorkspaceMenuItem theme={theme} compact={compact} icon="Check" label={t("markRead")}
          disabled={!canSave || pending} onPress={markRead} />
      )}
      {!inbox && (
        <WorkspaceMenuItem theme={theme} compact={compact} icon="CircleDot" label={t("markUnread")}
          disabled={!canSave || pending} onPress={selectAction(() => void perform(async () => {
            await onUnread(reference.key);
          }))} />
      )}
      <View style={{ height: 0.5, marginVertical: 3, marginHorizontal: 6, backgroundColor: colors.border, opacity: 0.5 }} />
      <WorkspaceMenuItem theme={theme} compact={compact} icon="Archive" label={t("archive")} danger
        disabled={pending || !!workspace.archivingAt} onPress={selectAction(archive)} />
    </>
  ) : null;

  return (
    <View>
      <Animated.View style={{ opacity, transform: [{ translateX: offset }] }}>
        <View ref={rowRef} {...contextProps} style={{ flexDirection: "row", marginHorizontal: 4, marginTop: 2, marginBottom: showTree ? 0 : 2 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[title, statusLabel, detail, hostLabel, relativeTime,
              hasTree && t("agentCount", { count: agentCount }), ...workspace.labels].filter(Boolean).join(" · ")}
            accessibilityState={{ selected: active, expanded: expandOnRowPress ? expanded : undefined }}
            accessibilityActions={[{ name: "menu", label: t("workspaceActions") }]}
            onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === "menu") toggleMenu(); }}
            onPress={selectAction(expandOnRowPress ? pressExpandableRow : openWorkspace)}
            onLongPress={compact ? toggleMenu : undefined}
            onHoverIn={compact ? undefined : () => setRowHovered(true)}
            onHoverOut={compact ? undefined : () => setRowHovered(false)}
            style={({ pressed }) => ({
              flex: 1, minWidth: 0, minHeight: compact ? 46 : 42, justifyContent: "center", borderRadius: 6,
              paddingLeft: 8, paddingRight: 6, paddingVertical: rowPadding,
              backgroundColor: active ? activeBg : pressed ? colors.surface2 : hovered ? rowHoverBg : undefined,
            })}
          >
            {active && <View pointerEvents="none" style={{
              position: "absolute", left: 0, top: 7, bottom: 7, width: 2, borderRadius: 2,
              backgroundColor: colors.accent,
            }} />}
            <View style={{ minHeight: 24, flexDirection: "row", alignItems: "center", gap: 6 }}>
              {hasIndicator && (
                <StatusIndicator status={indicator} size={14} colors={colors} reducedMotion={reducedMotion} />
              )}
              <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text numberOfLines={1} style={{
                  flex: 1, color: colors.foreground, fontSize: 14, fontWeight: active ? "600" : "400",
                }}>
                  {title}
                </Text>
                <Animated.Text numberOfLines={1} style={{
                  flexShrink: 0, paddingLeft: 4, paddingRight: 2, textAlign: "right",
                  color: colors.foregroundMuted, fontSize: 10, opacity: timeOpacity,
                }}>{relativeTime}</Animated.Text>
              </View>
            </View>
            <View style={{ minHeight: 13, marginLeft: hasIndicator ? 20 : 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 3 }}>
                {!!detail && (tree || compact ? (
                  <Text numberOfLines={1} style={detailStyle}>{detail}</Text>
                ) : (
                  <FolderName name={detail} style={detailStyle} pathKey={reference.key}
                    path={(workspace.directory || workspace.projectRootPath || "").trim()}
                    hostLabel={hostLabels.size > 1 ? hostLabels.get(workspace.hostId) ?? workspace.hostId : undefined}
                    onHoverPath={onHoverPath} />
                ))}
                {detail && hostLabel ? (
                  <Text style={{ color: colors.foregroundMuted, fontSize: 10, opacity: 0.45 }}>·</Text>
                ) : null}
                {hostLabel && (
                  <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 10, opacity: 0.65 }}>
                    {hostLabel}
                  </Text>
                )}
              </View>
              <View style={{ paddingLeft: 4, paddingRight: 3, alignItems: "flex-end", opacity: 0.7 }}>
                {expandOnRowPress && <AnimatedChevron expanded={expanded} color={colors.foregroundMuted} reducedMotion={reducedMotion} />}
                {showChevronButton && <View style={{ width: 11 }} />}
              </View>
            </View>
          </Pressable>
          {compact && (
            <Pressable accessibilityRole="button" accessibilityLabel={t("workspaceActions")}
              accessibilityState={{ disabled: pending, expanded: menuOpen }}
              disabled={pending} onPress={toggleMenu} hitSlop={{ top: 4, bottom: 4, left: 2, right: 4 }}
              style={{ width: 28, alignSelf: "stretch", alignItems: "center", justifyContent: "center" }}>
              <View style={{ opacity: active || menuOpen ? 0.85 : 0.45 }}>
                <Icon name="EllipsisVertical" size={15} color={colors.foregroundMuted} />
              </View>
            </Pressable>
          )}
          {showChevronButton && (
            <Pressable accessibilityRole="button" accessibilityLabel={t(expanded ? "collapseAgents" : "expandAgents")}
              accessibilityState={{ expanded }} onPress={selectAction(toggleAgents)} hitSlop={8}
              onHoverIn={compact ? undefined : () => setChevronHovered(true)}
              onHoverOut={compact ? undefined : () => setChevronHovered(false)}
              style={({ pressed }) => ({
                position: "absolute", right: compact ? 35 : 7, bottom: rowPadding,
                width: 15, height: 13, alignItems: "center", justifyContent: "center",
                borderRadius: 4, opacity: 0.7,
                backgroundColor: pressed || (!compact && chevronHovered) ? colors.surface2 : undefined,
              })}>
              <AnimatedChevron expanded={expanded} color={colors.foregroundMuted} reducedMotion={reducedMotion} />
            </Pressable>
          )}
          {!compact && (
            <Animated.View pointerEvents={showActions ? "box-none" : "none"}
              style={{
                position: "absolute", top: rowPadding, right: 6,
                backgroundColor: active ? activeBg : hovered ? rowHoverBg : cardBg, borderRadius: 6, paddingLeft: 4,
                flexDirection: "row", opacity: actionsFade,
              }}>
              {mayRead && ghostButton("Check", t("markRead"), markRead, !canSave || pending)}
              {ghostButton(pinIcon, pinLabel, selectAction(togglePin), pending)}
              {!inbox && ghostButton("Archive", t("archive"), selectAction(archive), pending || !!workspace.archivingAt)}
              {ghostButton("Ellipsis", t("workspaceActions"), toggleMenu, pending)}
            </Animated.View>
          )}
        </View>
        {showTree && (
          <WorkspaceAgentTree workspaceRef={reference} activeAgentKey={activeAgentKey} theme={theme} layout={layout}
            navigation={navigation} dismiss={dismiss} reducedMotion={reducedMotion} />
        )}
      </Animated.View>
      {!compact && menuOpen && (
        <WorkspacePopup anchor={anchor} theme={theme} closeLabel={t("close")} onClose={() => onMenuChange(null)}>
          {menuItems}
        </WorkspacePopup>
      )}
      {compact && menuOpen && (
        <Modal open title={t("workspaceActions")} onOpenChange={(open) => {
          if (!open && !pending) onMenuChange(null);
        }}>
          <Modal.Content contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 10, gap: 2 }}>
            {menuItems}
          </Modal.Content>
        </Modal>
      )}
    </View>
  );
});

function WorkspacePopup({ anchor, theme, closeLabel, onClose, children }: {
  anchor: { x: number; y: number; above: number; alignRight: boolean };
  theme: SidebarSurface["theme"];
  closeLabel: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const [menuHeight, setMenuHeight] = useState(0);
  const menuWidth = Math.min(204, width - 16);
  const left = Math.max(8, Math.min(anchor.x - (anchor.alignRight ? menuWidth : 0), width - menuWidth - 8));
  const top = anchor.y + menuHeight + 12 <= height ? anchor.y + 4 : Math.max(8, anchor.above - menuHeight - 4);
  return (
    <Overlay transparent visible onRequestClose={onClose}>
      <Pressable accessibilityLabel={closeLabel} onPress={onClose} style={{ flex: 1 }} />
      <View onLayout={(event) => setMenuHeight(event.nativeEvent.layout.height)} style={{
        position: "absolute", left, top, width: menuWidth, opacity: menuHeight ? 1 : 0,
        borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, padding: 4,
        backgroundColor: sidebarPalette(theme.colors).cardBg,
        shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 12, elevation: 6,
      }}>
        {children}
      </View>
    </Overlay>
  );
}

function WorkspaceMenuItem({ theme, compact, icon, label, danger, disabled, onPress }: {
  theme: SidebarSurface["theme"];
  compact: boolean;
  icon: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { colors } = theme;
  const { hoverBg } = sidebarPalette(colors);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress}
      onHoverIn={compact ? undefined : () => setHovered(true)}
      onHoverOut={compact ? undefined : () => setHovered(false)}
      style={({ pressed }) => ({
        alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "flex-start",
        gap: compact ? 10 : 8, minHeight: compact ? 44 : 30, paddingHorizontal: compact ? 12 : 10, borderRadius: 6,
        backgroundColor: pressed ? colors.surface2 : hovered && !disabled ? hoverBg : undefined,
        opacity: disabled ? 0.45 : 1,
      })}>
      <Icon name={icon} size={14} color={danger ? colors.statusDanger : colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: compact ? 13 : 12, textAlign: "left",
        color: danger ? colors.statusDanger : colors.foreground }}>{label}</Text>
    </Pressable>
  );
}
