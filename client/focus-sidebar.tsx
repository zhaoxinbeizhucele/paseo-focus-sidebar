import {
  useAgents, useHosts, useProjects, useSettings, useTranslation, useWorkspaces,
  type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { copyText, FlatList, Icon, Modal, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated, Pressable, Text, View, type FlatList as NativeFlatList, type ListRenderItem,
  type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken,
} from "react-native";
import { focusSettings, SEEN_LIMIT, type FocusSettings } from "../shared/settings";
import { messages } from "./translations";
import {
  HostTabs, ProjectGroupHeader, ProjectPickerEmpty, buildGroupedProjectItems, countHostProjects, orderHostsForPicker,
  PickerFooter, ProjectChoice, ProjectLabel, ProjectSearch, SidebarButton, TreeProjectLabel, type HoverPathInfo,
  compareProjectSearch, insetInputStyle, pickerBodyStyle, pickerContentStyle, projectMatchesSearch,
} from "./controls";
import { ProjectDock, type ProjectSignal } from "./dock";
import { FloatingStatusBar } from "./floating-status-bar";
import { InboxCard, LiveCard } from "./inbox-card";
import {
  agentAttentionPriority, agentGroupKeys, compareActivity, compareWorkspaces, countWorkspaceAgents, createActivityBucketer,
  findDuplicateProjectNames, findSubagentWorkspaceKeys, isCollapsibleSection, isHiddenSubagentWorkspace,
  orderProjects, pickActionableWorkspaceAgent, SECTIONS, workspaceLineageGroupKeys, type CollapsibleSection, type Section,
} from "./sidebar-data";
import { animateLayout, AnimatedChevron, isLiveIndicator, USE_NATIVE_DRIVER, useReducedMotion } from "./indicators";
import {
  addUnread, isInboxCandidate, rememberInbox, removeUnread, sidebarPalette, withAlpha, workspaceActivityTime, workspaceInboxToken,
} from "./utils";
import { WorkspaceRow } from "./workspace-row";

const DEFAULTS = focusSettings.schema.parse({});
const PAGE_SIZE = 10;
const SIGNAL_PRIORITY: readonly ProjectSignal[] = ["failed", "needs_input", "attention", "running", "waiting"];
const SECTION_ICONS = {
  pinned: "Pin", today: "Clock",
  recent: "Clock", scheduled: "Clock", older: "Archive",
};

type FilterKey = string | null;
type ReadEntry = readonly [workspaceKey: string, token: string];
type CardEdges = { start?: boolean; end?: boolean; divider?: boolean };
type ListItem = (
  | { type: "inboxCard"; key: "inboxCard"; workspaces: readonly WorkspaceRef[]; urgent: boolean }
  | { type: "liveCard"; key: "liveCard"; workspaces: readonly WorkspaceRef[] }
  | { type: "section"; key: Exclude<Section, "inbox" | "live" | "recentWindow">; count: number; title?: string }
  | { type: "subdivider"; key: "recentWindowDivider"; title: string; count: number; card: CardEdges }
  | { type: "workspace"; key: string; reference: WorkspaceRef; inbox: boolean }
  | { type: "project"; key: string; reference: ProjectRef }
  | { type: "more"; key: string; groupKey: string; remaining: number; canCollapse: boolean }
  | { type: "notice"; key: "empty" | "noResults" }
) & { card?: CardEdges };

type HoverPath = {
  key: string;
  path: string;
  hostLabel?: string;
  relTop: number;
  relBottom: number;
  containerHeight: number;
};

function WorkspacePathTooltip({ info, colors, isLight, reducedMotion, onHoverChange }: {
  info: HoverPath;
  colors: PluginSidebarViewProps["theme"]["colors"];
  isLight: boolean;
  reducedMotion: boolean;
  onHoverChange: (key: string, hovered: boolean) => void;
}) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 800);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyPath() {
    try {
      await copyText(info.path);
      setCopied(true);
      toast.show(t("pathCopied"), { variant: "success" });
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  function changeHover(next: boolean) {
    setHovered(next);
    onHoverChange(info.key, next);
  }

  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reducedMotion) return;
    const fade = Animated.timing(opacity, {
      toValue: 1, duration: 110, useNativeDriver: USE_NATIVE_DRIVER,
    });
    fade.start();
    return () => fade.stop();
  }, [opacity, reducedMotion]);

  const { containerHeight, relTop, relBottom } = info;
  const below = containerHeight > 0 && relTop < 76;
  const position = containerHeight <= 0 ? { bottom: 42 }
    : below ? { top: Math.max(4, relBottom - 2) }
    : { bottom: Math.max(36, containerHeight - relTop - 2) };

  return (
    <Animated.View style={{
      position: "absolute", left: 10, right: 10, zIndex: 50, ...position,
      opacity: reducedMotion ? 1 : opacity,
    }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("copyPath")}
        onHoverIn={() => changeHover(true)} onHoverOut={() => changeHover(false)}
        onPress={copyPath} style={below ? { paddingTop: 6 } : { paddingBottom: 6 }}>
        <View style={{
          backgroundColor: hovered ? colors.surface1 : isLight ? colors.surface0 : colors.surface2,
          borderWidth: 1, borderRadius: 8,
          borderColor: hovered ? withAlpha(colors.accent, 0.5) ?? colors.accent : colors.border,
          paddingHorizontal: 9, paddingVertical: 6,
          elevation: 4, shadowColor: "#000", shadowOpacity: isLight ? 0.12 : 0.35,
          shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
          flexDirection: "row", alignItems: "flex-start", gap: 6,
        }}>
          <View style={{ marginTop: 2 }}>
            <Icon name="Folder" size={12} color={colors.foregroundMuted} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            {!!info.hostLabel && (
              <Text numberOfLines={1} style={{ fontSize: 10, fontWeight: "600", color: colors.foregroundMuted }}>
                {info.hostLabel}
              </Text>
            )}
            <Text numberOfLines={3} style={{ fontSize: 11, lineHeight: 15, color: colors.foreground }}>
              {info.path}
            </Text>
          </View>
          <View style={{ marginTop: 1, opacity: hovered || copied ? 1 : 0.65 }}>
            <Icon name={copied ? "Check" : "Copy"} size={13}
              color={copied ? colors.statusSuccess : hovered ? colors.accent : colors.foregroundMuted} />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function FocusSidebar({
  active, navigation, dismiss, theme, layout, openSettings,
}: PluginSidebarViewProps & { openSettings: () => void }) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const settings = useSettings(focusSettings);
  const values = settings.status === "ready" ? settings.values : DEFAULTS;
  const canSave = settings.status === "ready" && !settings.saving;
  const hosts = useHosts();
  const projectGroups = useProjects({ orderBy: "displayName", groupBy: (project) => project.displayName });
  const { projects, projectNames, duplicateProjectNames } = useMemo(() => ({
    projects: projectGroups.flatMap(({ items }) => items),
    projectNames: new Map(projectGroups.flatMap(({ key, items }) => items.map((ref) => [ref.key, key] as const))),
    duplicateProjectNames: findDuplicateProjectNames(projectGroups),
  }), [projectGroups]);
  const hostLabels = useMemo(() => new Map(hosts.map((host) => [host.serverId, host.label])), [hosts]);
  const reducedMotion = useReducedMotion();
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [projectFilterKey, setProjectFilterKey] = useState<FilterKey>(null);
  const [hostFilterId, setHostFilterId] = useState<FilterKey>(null);
  const [dialog, setDialog] = useState<"filters" | "new" | null>(null);
  const [pickerHostId, setPickerHostId] = useState<string | null>(null);
  const preferredHostId = hostFilterId ?? active.workspace?.hostId;
  const orderedHosts = useMemo(() => orderHostsForPicker(hosts, preferredHostId), [hosts, preferredHostId]);
  const pinnedSet = useMemo(() => new Set(values.pinnedProjectKeys), [values.pinnedProjectKeys]);
  const [projectSearch, setProjectSearch] = useState("");
  const projectTerm = projectSearch.trim().toLowerCase();
  const matchingProjects = useProjects({
    orderBy: (a, b) => compareProjectSearch(a, b, projectTerm, hostLabels),
    where: (project) => !!projectTerm && projectMatchesSearch(project, projectTerm, hostLabels),
  });
  const [openSections, setOpenSections] = useState<Record<CollapsibleSection, boolean>>({
    today: true, recent: false, older: false, scheduled: false,
  });
  const [extraCounts, setExtraCounts] = useState<Record<string, number>>({});
  const [agentExpansion, setAgentExpansion] = useState<Record<string, boolean>>({});
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const term = search.trim().toLowerCase();
  const isTree = values.activeSpaceId === "tree";
  const currentSpace = values.spacesEnabled && !isTree
    ? values.spaces.find((space) => space.id === values.activeSpaceId)
    : undefined;
  const spaceId = isTree ? "tree" : currentSpace?.id ?? "all";

  const sidebarRef = useRef<View>(null);
  const hoverPathKeyRef = useRef<string | null>(null);
  const [hoverPath, setHoverPath] = useState<HoverPath | null>(null);
  const hideHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tooltipHoveredRef = useRef(false);
  const cancelHoverHide = useCallback(() => {
    if (hideHoverTimerRef.current !== null) {
      clearTimeout(hideHoverTimerRef.current);
      hideHoverTimerRef.current = null;
    }
  }, []);
  useEffect(() => cancelHoverHide, [cancelHoverHide]);

  const clearHoverPath = useCallback(() => {
    cancelHoverHide();
    tooltipHoveredRef.current = false;
    if (hoverPathKeyRef.current === null) return;
    hoverPathKeyRef.current = null;
    setHoverPath(null);
  }, [cancelHoverHide]);

  const scheduleHoverHide = useCallback((key: string, delay: number) => {
    if (hoverPathKeyRef.current !== key) return;
    cancelHoverHide();
    hideHoverTimerRef.current = setTimeout(() => {
      hideHoverTimerRef.current = null;
      if (!tooltipHoveredRef.current && hoverPathKeyRef.current === key) clearHoverPath();
    }, delay);
  }, [cancelHoverHide, clearHoverPath]);

  function handleTooltipHover(key: string, hovered: boolean) {
    if (hoverPathKeyRef.current !== key) return;
    tooltipHoveredRef.current = hovered;
    if (hovered) cancelHoverHide();
    else scheduleHoverHide(key, 140);
  }

  const handleHoverPath = useCallback((key: string, info: HoverPathInfo | null) => {
    if (!info) {
      scheduleHoverHide(key, 180);
      return;
    }
    cancelHoverHide();
    if (hoverPathKeyRef.current !== key) tooltipHoveredRef.current = false;
    hoverPathKeyRef.current = key;
    sidebarRef.current?.measureInWindow((_x, rootY, _w, rootH) => {
      if (hoverPathKeyRef.current !== key) return;
      const relTop = info.rowY - rootY;
      setHoverPath({
        key, path: info.path, hostLabel: info.hostLabel,
        relTop, relBottom: relTop + info.rowHeight, containerHeight: rootH,
      });
    });
  }, [cancelHoverHide, scheduleHoverHide]);

  useEffect(() => {
    clearHoverPath();
  }, [clearHoverPath, openMenuKey, spaceId]);

  const activeHostFilter = useMemo(() => {
    const spaceHosts = currentSpace?.hostIds;
    if (hostFilterId) return !spaceHosts?.length || spaceHosts.includes(hostFilterId) ? [hostFilterId] : [];
    return spaceHosts?.length ? spaceHosts : undefined;
  }, [hostFilterId, currentSpace]);
  const projectInScope = useCallback((key: string) => (
    (!projectFilterKey || projectFilterKey === key) &&
    (!currentSpace?.projectKeys.length || currentSpace.projectKeys.includes(key))
  ), [projectFilterKey, currentSpace]);
  const activeProject = projects.find((project) => project.key === projectFilterKey);
  const { staleDays, recentSectionMode } = values;
  const activityBucket = useMemo(() => createActivityBucketer(now, staleDays, recentSectionMode),
    [now, staleDays, recentSectionMode]);

  useEffect(() => {
    setOpenMenuKey(null);
  }, [active.workspace?.key, active.agent?.key, spaceId, recentSectionMode]);

  const agentGroupsByWorkspace = useAgents({
    where: (agent) => !agent.background,
    groupBy: agentGroupKeys,
  });
  const agentCounts = useMemo(() => countWorkspaceAgents(agentGroupsByWorkspace), [agentGroupsByWorkspace]);
  const workspaceLineage = useWorkspaces({
    where: (workspace) => !workspace.background,
    groupBy: workspaceLineageGroupKeys,
  });
  const subagentWorkspaceKeys = useMemo(
    () => findSubagentWorkspaceKeys(workspaceLineage, agentGroupsByWorkspace),
    [workspaceLineage, agentGroupsByWorkspace],
  );
  const actionableAgentGroups = useAgents({
    where: (agent) => !agent.background && agentAttentionPriority(agent) !== null,
    orderBy: ["lastActivityAt", "desc"],
    groupBy: (agent) => String(agentAttentionPriority(agent)),
  });
  const agentTreeRef = useRef({ agentGroupsByWorkspace, actionableAgentGroups });
  agentTreeRef.current = { agentGroupsByWorkspace, actionableAgentGroups };
  const getActionableAgent = useCallback((workspaceKey: string) => {
    const groups = agentTreeRef.current;
    return pickActionableWorkspaceAgent(workspaceKey, groups.agentGroupsByWorkspace, groups.actionableAgentGroups);
  }, []);
  const runningGroups = useAgents({
    where: (agent) => agent.status === "running",
    groupBy: (agent) => agent.workspace.key,
  });
  // Read after the host answers the worktree check. Only agents in this workspace will stop.
  const runningGroupsRef = useRef(runningGroups);
  runningGroupsRef.current = runningGroups;
  const getRunningAgentCount = useCallback((workspaceKey: string) => {
    return runningGroupsRef.current.find((group) => group.key === workspaceKey)?.items.length ?? 0;
  }, []);
  const scheduledGroups = useAgents({
    where: (agent) => !agent.background && Boolean(agent.labels["paseo.schedule-id"]),
    groupBy: (agent) => agent.workspace.key,
  });
  const scheduledKeys = useMemo(() => new Set(scheduledGroups.map((group) => group.key)), [scheduledGroups]);

  // The same projection gives non-empty project recency and Inbox signals without fetching rows.
  const activityAndInbox = useWorkspaces({
    where: (workspace) => !workspace.background &&
      !isHiddenSubagentWorkspace(workspace, subagentWorkspaceKeys, values.hideSubagentWorkspaces),
    orderBy: compareActivity,
    groupBy: (workspace) => {
      const key = workspace.project.key;
      const groups = ["project:" + key];
      if ((!values.hideScheduled || !scheduledKeys.has(workspace.ref.key)) &&
        (isLiveIndicator(workspace.indicator) || isInboxCandidate(workspace, values.seenInbox, values.unreadInbox))) {
        const signal = workspace.indicator === "done" ? "attention" : workspace.indicator;
        groups.push(signal + ":" + key);
      }
      return groups;
    },
  });
  const activeProjectKeys = useMemo(() => activityAndInbox
    .filter((group) => group.key.startsWith("project:"))
    .map((group) => group.key.slice("project:".length)), [activityAndInbox]);
  const signals = useMemo(() => {
    const result = new Map<string, ProjectSignal>();
    const groups = new Set(activityAndInbox.map((group) => group.key));
    for (const key of activeProjectKeys) {
      const signal = SIGNAL_PRIORITY.find((status) => groups.has(status + ":" + key));
      if (signal) result.set(key, signal);
    }
    return result;
  }, [activityAndInbox, activeProjectKeys]);
  const projectOrder = useMemo(
    () => orderProjects(projects, values.pinnedProjectKeys, activeProjectKeys, values.dockAutoFill),
    [projects, values.pinnedProjectKeys, activeProjectKeys, values.dockAutoFill],
  );

  const pickerProjects = useMemo(() => {
    if (!projectTerm) return projectOrder.picker;
    const matchingKeys = new Set(matchingProjects.map((project) => project.key));
    return projectOrder.picker.filter((project) => matchingKeys.has(project.key));
  }, [matchingProjects, projectOrder.picker, projectTerm]);
  const selectedHostId = dialog === "filters" ? hostFilterId : pickerHostId;
  const selectHost = dialog === "filters" ? setHostFilterId : setPickerHostId;
  const hostProjectCounts = useMemo(() => countHostProjects(pickerProjects), [pickerProjects]);
  const visibleProjectCount = selectedHostId === null ? pickerProjects.length : hostProjectCounts.get(selectedHostId) ?? 0;
  const pickerItems = useMemo(() => dialog ? buildGroupedProjectItems(pickerProjects, orderedHosts, selectedHostId) : [],
    [dialog, pickerProjects, orderedHosts, selectedHostId]);
  const pickerExtraData = useMemo(() => ({ projectFilterKey, pinnedSet, dialog, theme }),
    [projectFilterKey, pinnedSet, dialog, theme]);

  const workspaceGroups = useWorkspaces({
    hosts: activeHostFilter,
    where: (workspace) => {
      if (workspace.background || !projectInScope(workspace.project.key)) return false;
      if (isHiddenSubagentWorkspace(workspace, subagentWorkspaceKeys, values.hideSubagentWorkspaces)) return false;
      if (values.hideScheduled && scheduledKeys.has(workspace.ref.key)) return false;
      return !term || [
        workspace.title, workspace.name, workspace.projectDisplayName, workspace.branch, workspace.directory,
        ...workspace.labels,
      ].some((field) => field?.toLowerCase().includes(term));
    },
    orderBy: term || isTree ? compareActivity : compareWorkspaces,
    groupBy: (workspace) => {
      const inbox = isInboxCandidate(workspace, values.seenInbox, values.unreadInbox);
      if (term) return inbox ? ["search", "inbox"] : "search";
      const section: Section = inbox ? "inbox"
        : scheduledKeys.has(workspace.ref.key) ? "scheduled"
        : isLiveIndicator(workspace.indicator) ? "live"
        : workspace.pinnedAt ? "pinned"
        : activityBucket(workspaceActivityTime(workspace));
      const groups = isTree && section !== "scheduled" && section !== "older"
        ? ["project:" + workspace.project.key] : [section];
      if (!inbox) return groups;
      if (isTree) groups.push("inbox");
      if (workspace.indicator === "needs_input") groups.push("inboxUrgent");
      const hasReadToken = workspace.indicator === "attention" || workspace.indicator === "failed";
      if (hasReadToken || values.unreadInbox.includes(workspace.ref.key)) {
        // An empty token clears a manual unread marker without suppressing future activity.
        return [...groups, { key: "read:" + workspace.ref.key, title: hasReadToken ? workspaceInboxToken(workspace) : "" }];
      }
      return groups;
    },
  });

  const recentBlockTitle = t(recentSectionMode === "off" ? "today" : "recentBlock");
  const recentWindowTitle = t(recentSectionMode === "yesterday" ? "yesterday" : "lastThreeDays");
  const { items, readEntries } = useMemo(() => {
    const items: ListItem[] = [];
    const readEntries: ReadEntry[] = [];
    const groupsByKey = new Map(workspaceGroups.map((group) => [group.key, group.items]));
    const inboxKeys = new Set(groupsByKey.get("inbox")?.map((reference) => reference.key));
    const addRows = (workspaces: readonly WorkspaceRef[], groupKey?: string, initialLimit = workspaces.length, endsCard = true) => {
      const extraCount = groupKey ? extraCounts[groupKey] ?? 0 : 0;
      const shown = Math.min(workspaces.length, initialLimit + extraCount);
      const remaining = workspaces.length - shown;
      const canCollapse = extraCount > 0;
      const hasMoreRow = remaining > 0 || canCollapse;

      workspaces.slice(0, shown).forEach((reference, index) => {
        items.push({
          type: "workspace", key: "workspace:" + reference.key, reference, inbox: inboxKeys.has(reference.key),
          card: groupKey ? { divider: index > 0, end: endsCard && index === shown - 1 && !hasMoreRow } : undefined,
        });
      });
      if (groupKey && hasMoreRow) {
        items.push({ type: "more", key: "more:" + groupKey, groupKey, remaining, canCollapse, card: { end: true } });
      }
    };

    if (term) {
      addRows(groupsByKey.get("search") ?? []);
      if (!items.length) items.push({ type: "notice", key: "noResults" });
    } else {
      for (const group of workspaceGroups) {
        if (group.key.startsWith("read:") && group.title !== null) {
          readEntries.push([group.key.slice("read:".length), group.title]);
        }
      }
      if (isTree) {
        for (const reference of projectOrder.picker) {
          const key = "project:" + reference.key;
          const workspaces = groupsByKey.get(key);
          if (!workspaces?.length) continue;
          items.push({ type: "project", key, reference, card: { start: true } });
          addRows(workspaces, key, 3);
        }
      }
      for (const section of SECTIONS) {
        if (isTree && section !== "scheduled" && section !== "older") continue;
        if (section === "recentWindow") continue;
        const workspaces = groupsByKey.get(section) ?? [];
        if (section === "today") {
          const recentWindow = groupsByKey.get("recentWindow") ?? [];
          if (!workspaces.length && !recentWindow.length) continue;
          items.push({
            type: "section", key: "today", count: workspaces.length + recentWindow.length,
            title: recentBlockTitle,
            card: openSections.today ? { start: true } : undefined,
          });
          if (!openSections.today) continue;
          addRows(workspaces, "today", workspaces.length, !recentWindow.length);
          if (workspaces.length && recentWindow.length) {
            items.push({
              type: "subdivider", key: "recentWindowDivider", title: recentWindowTitle,
              count: recentWindow.length, card: {},
            });
          }
          if (recentWindow.length) addRows(recentWindow, "recentWindow", Math.max(4, 7 - workspaces.length));
          continue;
        }
        if (!workspaces.length) continue;
        if (section === "inbox") {
          items.push({ type: "inboxCard", key: "inboxCard", workspaces,
            urgent: Boolean(groupsByKey.get("inboxUrgent")?.length) });
          continue;
        }
        if (section === "live") {
          items.push({ type: "liveCard", key: "liveCard", workspaces });
          continue;
        }
        const collapsible = isCollapsibleSection(section);
        const expanded = !collapsible || openSections[section];
        const initialLimit = collapsible ? PAGE_SIZE : workspaces.length;
        items.push({ type: "section", key: section, count: workspaces.length, card: expanded ? { start: true } : undefined });
        if (expanded) addRows(workspaces, section, initialLimit);
      }
      if (!items.length) items.push({ type: "notice", key: "empty" });
    }
    return { items, readEntries };
  }, [workspaceGroups, term, projectOrder.picker, isTree, openSections, extraCounts, recentBlockTitle, recentWindowTitle]);

  const { compact } = layout;
  const listRef = useRef<NativeFlatList<ListItem>>(null);
  const scrollOffsetRef = useRef(0);
  const [minVisibleIndex, setMinVisibleIndex] = useState(0);
  const minVisibleIndexRef = useRef(0);
  const updateMinVisibleIndex = useCallback((index: number) => {
    if (index === minVisibleIndexRef.current) return;
    minVisibleIndexRef.current = index;
    setMinVisibleIndex(index);
  }, []);
  const viewabilityConfigRef = useRef({ itemVisiblePercentThreshold: 1, minimumViewTime: 0 });
  const onViewableItemsChangedRef = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    let first = Infinity;
    for (const token of viewableItems) {
      if (token.isViewable && token.index !== null) first = Math.min(first, token.index);
    }
    if (scrollOffsetRef.current <= 2) updateMinVisibleIndex(0);
    else if (first !== Infinity) updateMinVisibleIndex(first);
  });

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!compact) clearHoverPath();
    const y = event.nativeEvent.contentOffset.y;
    scrollOffsetRef.current = y;
    if (y <= 2) updateMinVisibleIndex(0);
  }

  useEffect(() => {
    scrollOffsetRef.current = 0;
    updateMinVisibleIndex(0);
  }, [term, spaceId, projectFilterKey, hostFilterId, updateMinVisibleIndex]);

  const inboxIndex = items.findIndex((item) => item.type === "inboxCard");
  const inboxItem = items[inboxIndex];
  const inboxCount = inboxItem?.type === "inboxCard" ? inboxItem.workspaces.length : 0;
  const inboxUrgent = inboxItem?.type === "inboxCard" && inboxItem.urgent;
  const inboxWorkspaceKeys = useMemo(() => inboxItem?.type === "inboxCard"
    ? inboxItem.workspaces.map((workspace) => workspace.key) : [], [inboxItem]);
  const liveIndex = items.findIndex((item) => item.type === "liveCard");
  const liveItem = items[liveIndex];
  const liveCount = liveItem?.type === "liveCard" ? liveItem.workspaces.length : 0;
  const showInboxPill = !term && !isTree && inboxIndex >= 0 && inboxCount > 0 && minVisibleIndex > inboxIndex;
  const showLivePill = !term && !isTree && liveIndex >= 0 && liveCount > 0 && minVisibleIndex > liveIndex;

  const prevInboxKeysRef = useRef<Set<string> | null>(null);
  const [inboxPulseSeq, setInboxPulseSeq] = useState(0);
  useEffect(() => {
    const previous = prevInboxKeysRef.current;
    if (showInboxPill && previous && inboxWorkspaceKeys.some((key) => !previous.has(key))) {
      setInboxPulseSeq((seq) => seq + 1);
    }
    prevInboxKeysRef.current = new Set(inboxWorkspaceKeys);
  }, [inboxWorkspaceKeys, showInboxPill]);

  function jumpToInbox() {
    setOpenMenuKey(null);
    clearHoverPath();
    listRef.current?.scrollToOffset({ offset: 0, animated: !reducedMotion });
  }

  const liveViewOffset = compact ? 48 : 44;
  const retryingScrollRef = useRef(false);
  function jumpToLive() {
    if (inboxIndex === -1) return jumpToInbox();
    setOpenMenuKey(null);
    clearHoverPath();
    listRef.current?.scrollToIndex({
      index: liveIndex, animated: !reducedMotion, viewPosition: 0, viewOffset: liveViewOffset,
    });
  }

  function handleScrollToIndexFailed(info: { averageItemLength: number; index: number }) {
    if (retryingScrollRef.current) return;
    listRef.current?.scrollToOffset({
      offset: Math.max(0, info.averageItemLength * info.index - liveViewOffset), animated: false,
    });
    requestAnimationFrame(() => {
      retryingScrollRef.current = true;
      listRef.current?.scrollToIndex({
        index: info.index, animated: !reducedMotion, viewPosition: 0, viewOffset: liveViewOffset,
      });
      retryingScrollRef.current = false;
    });
  }

  const savePatch = useCallback(async (patch: Partial<FocusSettings>) => {
    if (settings.status !== "ready" || settings.saving) return false;
    const saved = await settings.save({ ...settings.values, ...patch }, settings.revision);
    if (!saved) toast.error(t("saveFailed"));
    return saved;
  }, [settings, t, toast]);

  const onRead = useCallback((key: string, token: string) => (
    savePatch({
      unreadInbox: removeUnread(values.unreadInbox, [key]),
      ...(token ? { seenInbox: rememberInbox(values.seenInbox, [[key, token]]) } : {}),
    })
  ), [savePatch, values.seenInbox, values.unreadInbox]);

  const onUnread = useCallback((key: string) => {
    const seenInbox = { ...values.seenInbox };
    delete seenInbox[key];
    return savePatch({ seenInbox, unreadInbox: addUnread(values.unreadInbox, key) });
  }, [savePatch, values.seenInbox, values.unreadInbox]);

  async function markAllRead() {
    setOpenMenuKey(null);
    // Query order is most recent first; write oldest first so the newest survive the cap.
    const entries = readEntries.filter(([, token]) => token);
    const saved = await savePatch({
      seenInbox: rememberInbox(values.seenInbox, entries.slice(0, SEEN_LIMIT).reverse()),
      unreadInbox: removeUnread(values.unreadInbox, readEntries.map(([key]) => key)),
    });
    if (saved && entries.length > SEEN_LIMIT) toast.show(t("readLimit"), { variant: "warning" });
  }

  const toggleAgents = useCallback((key: string, expanded: boolean) => {
    animateLayout(reducedMotion);
    setAgentExpansion((previous) => ({ ...previous, [key]: expanded }));
  }, [reducedMotion]);

  const showDialog = useCallback((nextDialog: typeof dialog) => {
    clearHoverPath();
    setOpenMenuKey(null);
    setProjectSearch("");
    if (nextDialog === "new") {
      const id = preferredHostId ?? orderedHosts[0]?.serverId;
      setPickerHostId(orderedHosts.length > 1 && id && orderedHosts[0].serverId === id &&
        projectOrder.picker.some((project) => project.hostId === id) ? id : null);
    }
    setDialog(nextDialog);
  }, [clearHoverPath, preferredHostId, orderedHosts, projectOrder.picker]);

  const dismissSidebar = useCallback(() => {
    clearHoverPath();
    setOpenMenuKey(null);
    dismiss();
  }, [clearHoverPath, dismiss]);

  const startWorkspace = useCallback((project: ProjectRef) => {
    showDialog(null);
    navigation.openProject(project);
    dismissSidebar();
  }, [navigation, dismissSidebar, showDialog]);

  const toggleProject = useCallback((project: ProjectRef) => {
    setOpenMenuKey(null);
    setProjectFilterKey((previous) => previous === project.key ? null : project.key);
  }, []);

  function selectSpace(nextSpaceId: string) {
    if (spaceId === nextSpaceId) return;
    clearHoverPath();
    setOpenMenuKey(null);
    void savePatch({ activeSpaceId: nextSpaceId });
  }

  function clearFilters() {
    setOpenMenuKey(null);
    setProjectFilterKey(null);
    setHostFilterId(null);
    setSearch("");
    if (currentSpace) void savePatch({ activeSpaceId: "all" });
  }

  const { colors } = theme;
  const { isLight, canvasBg, cardBg } = sidebarPalette(colors);
  const listExtraData = useMemo(() => ({
    inboxStyle: values.inboxStyle,
    multiAgentTap: values.multiAgentTap,
    reducedMotion,
    activeWorkspaceKey: active.workspace?.key,
    activeAgentKey: active.agent?.key,
    openMenuKey,
    agentExpansion,
    canSave,
    now,
    theme,
    compact,
  }), [values.inboxStyle, values.multiAgentTap, reducedMotion,
    active.workspace?.key, active.agent?.key, openMenuKey, agentExpansion, canSave, now, theme, compact]);
  const toolbarSize = compact ? 34 : 30;
  const hasFilters = Boolean(term || projectFilterKey || hostFilterId || currentSpace);
  const headerStyle = {
    minHeight: compact ? 30 : 25, flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 12, paddingTop: 7, paddingBottom: 3,
  } as const;
  const headerIconStyle = { width: 14, height: 14, alignItems: "center", justifyContent: "center" } as const;

  function projectHostLabel(reference: ProjectRef, name: string) {
    return duplicateProjectNames.has(name) ? hostLabels.get(reference.hostId) ?? reference.hostId : undefined;
  }
  const activeProjectName = activeProject ? projectNames.get(activeProject.key) ?? activeProject.id : null;
  const onHoverPath = compact || dialog || openMenuKey ? undefined : handleHoverPath;

  const dividerStyle = {
    height: 0.5, marginHorizontal: 12, marginVertical: 3,
    backgroundColor: colors.border, opacity: isLight ? 0.45 : 0.55,
  };

  function renderWorkspace(reference: WorkspaceRef, inbox: boolean) {
    return <WorkspaceRow reference={reference} active={active.workspace?.key === reference.key}
      activeAgentKey={active.agent?.key} tree={isTree} inbox={inbox}
      expanded={agentExpansion[reference.key] ?? false} reducedMotion={reducedMotion}
      agentCount={agentCounts.get(reference.key) ?? 0} multiAgentTap={values.multiAgentTap}
      getRunningAgentCount={getRunningAgentCount}
      getActionableAgent={getActionableAgent}
      hostLabels={hostLabels}
      duplicateProjectNames={duplicateProjectNames} primaryHostId={hosts[0]?.serverId} now={now} canSave={canSave}
      menuOpen={openMenuKey === reference.key} onMenuChange={setOpenMenuKey}
      onHoverPath={onHoverPath}
      onToggleAgents={toggleAgents} onRead={onRead} onUnread={onUnread}
      theme={theme} layout={layout} navigation={navigation} dismiss={dismissSidebar} />;
  }

  function renderCell(item: ListItem) {
    if (item.type === "inboxCard") {
      return (
        <InboxCard styleMode={values.inboxStyle} urgent={item.urgent} count={item.workspaces.length}
          canMarkAllRead={readEntries.length > 0} markAllReadDisabled={!canSave}
          onMarkAllRead={() => void markAllRead()} theme={theme} compact={compact} reducedMotion={reducedMotion}>
          {item.workspaces.map((reference, index) => (
            <Fragment key={reference.key}>
              {index > 0 && <View style={dividerStyle} />}
              {renderWorkspace(reference, true)}
            </Fragment>
          ))}
        </InboxCard>
      );
    }
    if (item.type === "liveCard") {
      return (
        <LiveCard count={item.workspaces.length} theme={theme} compact={compact} reducedMotion={reducedMotion}>
          {item.workspaces.map((reference, index) => (
            <Fragment key={reference.key}>
              {index > 0 && <View style={dividerStyle} />}
              {renderWorkspace(reference, false)}
            </Fragment>
          ))}
        </LiveCard>
      );
    }
    if (item.type === "workspace") return renderWorkspace(item.reference, item.inbox);
    if (item.type === "subdivider") {
      const line = { flex: 1, height: 0.5, backgroundColor: colors.border };
      return (
        <View style={{
          flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 7, paddingBottom: 4,
        }}>
          <View style={line} />
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{item.title} · {item.count}</Text>
          <View style={line} />
        </View>
      );
    }
    if (item.type === "project") {
      const name = projectNames.get(item.reference.key) ?? item.reference.id;
      const hostLabel = projectHostLabel(item.reference, name);
      return (
        <View style={headerStyle}>
          <View style={headerIconStyle}>
            <Icon name="Folder" size={12} color={colors.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <TreeProjectLabel reference={item.reference} name={name} hostLabel={hostLabel} theme={theme} onHoverPath={onHoverPath} />
          </View>
          <SidebarButton theme={theme} compact={compact} subtle icon="Plus"
            label={t("newInProject", { project: name })} onPress={() => startWorkspace(item.reference)} />
        </View>
      );
    }
    if (item.type === "notice") {
      return (
        <Text style={{ paddingHorizontal: 8, paddingVertical: 9, fontSize: 12, color: colors.foregroundMuted }}>
          {t(item.key)}
        </Text>
      );
    }
    if (item.type === "more") {
      const { groupKey } = item;
      const buttonStyle = { minHeight: compact ? 36 : 28, justifyContent: "center" } as const;
      function updateExtraCount(collapse: boolean) {
        setOpenMenuKey(null);
        animateLayout(reducedMotion);
        setExtraCounts((previous) => ({
          ...previous,
          [groupKey]: collapse ? 0 : (previous[groupKey] ?? 0) + PAGE_SIZE,
        }));
      }

      return (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 }}>
          {item.remaining > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t("showMore")}
              style={buttonStyle} onPress={() => updateExtraCount(false)}>
              <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "600" }}>{t("showMore")} ▾</Text>
            </Pressable>
          )}
          {item.canCollapse && (
            <Pressable accessibilityRole="button" accessibilityLabel={t("showLess")}
              style={buttonStyle} onPress={() => updateExtraCount(true)}>
              <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{t("showLess")} ▴</Text>
            </Pressable>
          )}
        </View>
      );
    }

    const section = item.key;
    const color = colors.foregroundMuted;
    const title = section === "recent" ? t("recent", { days: staleDays })
      : item.title ?? t(section);
    const heading = (
      <>
        <View style={headerIconStyle}>
          <Icon name={SECTION_ICONS[section]} size={12} color={color} />
        </View>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 5 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color, fontWeight: "600", fontSize: 11.5 }}>
            {title}
          </Text>
          <Text style={{ fontSize: 10, color: colors.foregroundMuted, opacity: 0.75 }}>{item.count}</Text>
        </View>
      </>
    );
    if (isCollapsibleSection(section)) {
      const expanded = openSections[section];
      return (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          style={[headerStyle, !expanded && { minHeight: compact ? 38 : 32 }]} onPress={() => {
            setOpenMenuKey(null);
            animateLayout(reducedMotion);
            setOpenSections((previous) => ({ ...previous, [section]: !expanded }));
          }}>
          {heading}
          <AnimatedChevron expanded={expanded} color={color} reducedMotion={reducedMotion} />
        </Pressable>
      );
    }
    return <View style={headerStyle}>{heading}</View>;
  }

  const renderItem: ListRenderItem<ListItem> = ({ item }) => {
    const { card } = item;
    return card ? (
      <View style={{
        backgroundColor: cardBg, borderColor: colors.border, borderLeftWidth: 1, borderRightWidth: 1,
        marginTop: card.start ? 12 : 0, borderTopWidth: card.start ? 1 : 0,
        borderTopLeftRadius: card.start ? 10 : 0, borderTopRightRadius: card.start ? 10 : 0,
        borderBottomWidth: card.end ? 1 : 0, paddingBottom: card.end ? 4 : 0,
        borderBottomLeftRadius: card.end ? 10 : 0, borderBottomRightRadius: card.end ? 10 : 0,
      }}>
        {card.divider && <View style={dividerStyle} />}
        {renderCell(item)}
      </View>
    ) : renderCell(item);
  };

  const manageSpacesButton = (
    <SidebarButton theme={theme} compact={compact} spaceTab icon="Plus" label={t("manageSpaces")}
      onPress={() => { openSettings(); dismissSidebar(); }} />
  );
  const spaceTabs = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps={compact ? "handled" : undefined}
      style={compact ? { height: 30, flexGrow: 0 } : { flex: 1 }}
      contentContainerStyle={{ alignItems: "center", gap: 3 }}>
      <SidebarButton theme={theme} compact={compact} spaceTab label={t("all")} text={t("all")} selected={spaceId === "all"}
        disabled={!canSave && spaceId !== "all"} onPress={() => selectSpace("all")} />
      {values.spacesEnabled && values.spaces.map((space) => (
        <SidebarButton key={space.id} theme={theme} compact={compact} spaceTab label={space.name} text={space.name}
          selected={spaceId === space.id} disabled={!canSave && spaceId !== space.id}
          onPress={() => selectSpace(space.id)} />
      ))}
      <SidebarButton theme={theme} compact={compact} spaceTab label={t("tree")} text={t("tree")} selected={isTree}
        disabled={!canSave && !isTree} onPress={() => selectSpace("tree")} />
      {compact && manageSpacesButton}
    </ScrollView>
  );

  return (
    <View ref={sidebarRef} style={{ flex: 1, minHeight: 0, backgroundColor: canvasBg }}>
      <View style={{ paddingHorizontal: 10, paddingTop: 7, paddingBottom: 7, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={{
            flex: 1, minWidth: 0, height: toolbarSize, flexDirection: "row", alignItems: "center",
            paddingHorizontal: 8, gap: 6, borderWidth: 1, borderRadius: 8,
            borderColor: searchFocused ? colors.accent : colors.border, backgroundColor: cardBg,
          }}>
            <Icon name="Search" size={13} color={colors.foregroundMuted} />
            <TextInput value={search} onChangeText={(text) => { setOpenMenuKey(null); setSearch(text); }}
              accessibilityLabel={t("search")} placeholder={t("search")} placeholderTextColor={colors.foregroundMuted}
              selectionColor={colors.accent} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
              underlineColorAndroid="transparent"
              onFocus={() => { setOpenMenuKey(null); setSearchFocused(true); }} onBlur={() => setSearchFocused(false)}
              style={[insetInputStyle, { flex: 1, minWidth: 0, alignSelf: "stretch",
                padding: 0, color: colors.foreground, fontSize: 12 }]} />
          </View>
          <SidebarButton theme={theme} compact={compact} toolbar icon="SlidersHorizontal" label={t("filters")}
            selected={hasFilters} onPress={() => showDialog("filters")} />
          <SidebarButton theme={theme} compact={compact} toolbar icon="Plus" label={t("newWorkspace")}
            onPress={() => showDialog("new")} />
        </View>
        <ProjectDock projects={projectOrder.dock} projectNames={projectNames}
          duplicateProjectNames={duplicateProjectNames} hostLabels={hostLabels} signals={signals}
          projectFilterKey={projectFilterKey} theme={theme} compact={compact} reducedMotion={reducedMotion}
          onToggle={toggleProject} />
        {compact && spaceTabs}
        {hasFilters && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 6,
            backgroundColor: cardBg, paddingLeft: 7 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {activeProject && activeProjectName !== null && (
                <ProjectLabel name={activeProjectName} hostLabel={projectHostLabel(activeProject, activeProjectName)}
                  theme={theme} accented />
              )}
              {(term || currentSpace || hostFilterId) && (
                <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11 }}>
                  {[search.trim(), currentSpace?.name, hostFilterId ? hostLabels.get(hostFilterId) ?? hostFilterId : null]
                    .filter(Boolean).join(" · ")}
                </Text>
              )}
            </View>
            {activeProject && (
              <SidebarButton theme={theme} compact={compact} subtle icon="Plus" text={t("newShort")}
                label={t("newInProject", { project: activeProjectName ?? activeProject.id })}
                onPress={() => startWorkspace(activeProject)} />
            )}
            <SidebarButton theme={theme} compact={compact} subtle icon="X" label={t("clearFilters")}
              disabled={Boolean(currentSpace) && !canSave} onPress={clearFilters} />
          </View>
        )}
      </View>

      <View style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <FlatList ref={listRef} data={items} extraData={listExtraData} keyExtractor={(item) => item.key}
          renderItem={renderItem} onScroll={handleScroll} scrollEventThrottle={16}
          viewabilityConfig={viewabilityConfigRef.current} onViewableItemsChanged={onViewableItemsChangedRef.current}
          onScrollToIndexFailed={handleScrollToIndexFailed}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 4, paddingBottom: compact ? 96 : 10 }}
          initialNumToRender={18} maxToRenderPerBatch={12} windowSize={7} keyboardShouldPersistTaps="handled" />
        <FloatingStatusBar theme={theme} compact={compact} reducedMotion={reducedMotion}
          showInbox={showInboxPill} inboxCount={inboxCount} inboxUrgent={inboxUrgent}
          inboxPulseSeq={inboxPulseSeq} onJumpInbox={jumpToInbox}
          showLive={showLivePill} liveCount={liveCount} onJumpLive={jumpToLive} />
      </View>

      {!compact && (
        <View style={{ backgroundColor: canvasBg, borderTopWidth: 1, borderColor: colors.border,
          flexDirection: "row", alignItems: "center", paddingHorizontal: 6 }}>
          {spaceTabs}
          {manageSpacesButton}
        </View>
      )}

      {!compact && hoverPath && !dialog && !openMenuKey && (
        <WorkspacePathTooltip key={hoverPath.key} info={hoverPath} colors={colors}
          onHoverChange={handleTooltipHover} isLight={isLight} reducedMotion={reducedMotion} />
      )}

      {dialog && (
        <Modal open title={t(dialog === "new" ? "newWorkspace" : "filters")}
          onOpenChange={(open) => { if (!open) showDialog(null); }}>
          <Modal.Content scrollable={false} style={pickerBodyStyle} contentContainerStyle={pickerContentStyle}>
            <ProjectSearch theme={theme} value={projectSearch} onChangeText={setProjectSearch} />
            <HostTabs hosts={orderedHosts} selectedHostId={selectedHostId} onSelect={selectHost}
              counts={hostProjectCounts} totalCount={pickerProjects.length} allFirst={dialog === "filters"} theme={theme} />
            <FlatList data={pickerItems} keyExtractor={(item) => item.key}
              extraData={pickerExtraData}
              style={pickerBodyStyle} contentContainerStyle={{ paddingBottom: 4 }} keyboardShouldPersistTaps="handled"
              ListHeaderComponent={dialog === "filters" && !projectTerm ? (
                <View style={{ marginBottom: 6 }}>
                  <SidebarButton theme={theme} compact label={t("allProjects")} text={t("allProjects")}
                    selected={!projectFilterKey} onPress={() => setProjectFilterKey(null)} />
                </View>
              ) : undefined}
              ListEmptyComponent={<ProjectPickerEmpty theme={theme} searching={!!projectTerm}
                host={selectedHostId === null ? undefined : hostLabels.get(selectedHostId) ?? selectedHostId}
                count={pickerProjects.length} showAll={() => selectHost(null)} />}
              renderItem={({ item }) => item.type === "hostHeader" ? (
                <ProjectGroupHeader item={item} theme={theme} />
              ) : (
                <ProjectChoice reference={item.reference} theme={theme} showPath edge={item.edge}
                  pinned={pinnedSet.has(item.reference.key)} actionIcon={dialog === "new" ? "new" : "none"}
                  selected={dialog === "filters" ? projectFilterKey === item.reference.key : undefined}
                  onPress={() => dialog === "filters" ? toggleProject(item.reference) : startWorkspace(item.reference)} />
              )} />
            <PickerFooter theme={theme} summary={t("projectCount", { count: visibleProjectCount })}>
              {dialog === "filters" && !!(hostFilterId || projectFilterKey) && (
                <SidebarButton theme={theme} compact variant="secondary" label={t("clearFilters")} text={t("clearFilters")}
                  onPress={() => { setHostFilterId(null); setProjectFilterKey(null); }} />
              )}
              <SidebarButton theme={theme} compact variant="secondary" label={t("close")} text={t("close")}
                onPress={() => showDialog(null)} />
            </PickerFooter>
          </Modal.Content>
        </Modal>
      )}
    </View>
  );
}
