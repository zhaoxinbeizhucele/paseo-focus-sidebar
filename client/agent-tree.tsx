import type { WorkspaceIndicator } from "@getpaseo/plugin";
import {
  useAgent, useAgents, useTranslation,
  type AgentRef, type Group, type PluginSidebarViewProps, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { ProviderIcon } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { StatusIndicator, USE_NATIVE_DRIVER } from "./indicators";
import { messages } from "./translations";
import { sidebarPalette } from "./utils";

export type SidebarSurface = Pick<PluginSidebarViewProps, "theme" | "layout" | "navigation" | "dismiss">;

const LOCAL_AGENTS = "local";
const MAX_TRACKS = 3;

type AgentNode = {
  reference: AgentRef;
  outside: boolean;
  depth: number;
  ancestors: boolean[];
  isLast: boolean;
};

type AgentBranch = Pick<AgentNode, "reference" | "outside"> & { children: AgentBranch[] };

export function buildAgentTree(local: readonly Group<AgentRef>[], remote: readonly Group<AgentRef>[]): AgentNode[] {
  const all = local.find((group) => group.key === LOCAL_AGENTS)?.items ?? [];
  const localKeys = new Set(all.map((reference) => reference.key));
  const localChildren = new Map(local
    .filter((group) => localKeys.has(group.key))
    .map((group) => [group.key, group.items]));
  const remoteChildren = new Map(remote.map((group) => [group.key, group.items]));
  const nested = new Set([...localChildren.values()].flatMap((children) => children.map((child) => child.key)));
  const visited = new Set<AgentRef["key"]>();

  function appendBranch(siblings: AgentBranch[], reference: AgentRef, outside: boolean) {
    if (visited.has(reference.key)) return;
    visited.add(reference.key);
    const children: AgentBranch[] = [];
    siblings.push({ reference, outside, children });
    for (const child of localChildren.get(reference.key) ?? []) appendBranch(children, child, false);
    for (const child of remoteChildren.get(reference.key) ?? []) appendBranch(children, child, true);
  }

  const roots: AgentBranch[] = [];
  for (const reference of all) {
    if (!nested.has(reference.key)) appendBranch(roots, reference, false);
  }

  const tree: AgentNode[] = [];
  function flatten(siblings: AgentBranch[], depth: number, ancestors: boolean[]) {
    siblings.forEach(({ reference, outside, children }, index) => {
      const isLast = index === siblings.length - 1;
      tree.push({ reference, outside, depth, ancestors, isLast });
      if (children.length) {
        flatten(children, depth + 1, depth < MAX_TRACKS ? [...ancestors, !isLast] : ancestors);
      }
    });
  }
  flatten(roots, 1, []);
  return tree;
}

export function WorkspaceAgentTree({
  workspaceRef, activeAgentKey, theme, layout, navigation, dismiss, reducedMotion,
}: SidebarSurface & { workspaceRef: WorkspaceRef; activeAgentKey?: AgentRef["key"]; reducedMotion: boolean }) {
  const local = useAgents({
    hosts: [workspaceRef.hostId],
    where: (agent) => !agent.background && agent.workspace.key === workspaceRef.key,
    orderBy: ["createdAt", "asc"],
    groupBy: (agent) => agent.parentAgent ? [LOCAL_AGENTS, agent.parentAgent.key] : LOCAL_AGENTS,
  });
  const remote = useAgents({
    hosts: [workspaceRef.hostId],
    where: (agent) => !agent.background && agent.parentAgent !== null && agent.workspace.key !== workspaceRef.key,
    orderBy: ["createdAt", "asc"],
    groupBy: (agent) => agent.parentAgent?.key ?? [],
  });
  const tree = useMemo(() => buildAgentTree(local, remote), [local, remote]);
  const visible = tree.length > 1;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return;
    if (reducedMotion) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: USE_NATIVE_DRIVER });
    animation.start();
    return () => animation.stop();
  }, [opacity, reducedMotion, visible]);
  if (!visible) return null;

  return (
    <Animated.View style={{ opacity: reducedMotion ? 1 : opacity, paddingBottom: 4 }}>
      {tree.map((node) => (
        <AgentRow key={node.reference.key} {...node} active={node.reference.key === activeAgentKey} theme={theme} layout={layout}
          navigation={navigation} dismiss={dismiss} reducedMotion={reducedMotion} />
      ))}
    </Animated.View>
  );
}

const AgentRow = memo(function AgentRow({
  reference, depth, outside, ancestors, isLast, active, theme, layout, navigation, dismiss, reducedMotion,
}: SidebarSurface & AgentNode & { active: boolean; reducedMotion: boolean }) {
  const agent = useAgent(reference, (agent) => ({
    title: agent.title || agent.model || agent.provider,
    provider: agent.provider,
    hostId: agent.hostId,
    status: agent.status,
    requiresAttention: agent.requiresAttention,
    attentionReason: agent.attentionReason,
  }));
  const { t } = useTranslation(messages);
  const [hovered, setHovered] = useState(false);
  if (!agent) return null;

  const { colors } = theme;
  const { rowHoverBg, activeBg } = sidebarPalette(colors);
  const status: WorkspaceIndicator = agent.attentionReason === "permission" ? "needs_input"
    : agent.status === "error" || agent.attentionReason === "error" ? "failed"
    : agent.status === "running" ? "running"
    : agent.requiresAttention ? "attention"
    : "done";
  return (
    <View style={{ marginLeft: 12, flexDirection: "row", alignItems: "center" }}>
      {Array.from({ length: Math.min(depth, MAX_TRACKS) }, (_, column) => {
        const current = column === ancestors.length;
        return (
          <View key={column} pointerEvents="none" style={{ width: 14, alignSelf: "stretch" }}>
            {(current || ancestors[column]) && <View style={{
              position: "absolute", left: 6.5, top: 0, height: current && isLast ? "50%" : "100%",
              width: 1, backgroundColor: colors.border,
            }} />}
            {current && <View style={{
              position: "absolute", left: 7, top: "50%", width: 7, height: 1, backgroundColor: colors.border,
            }} />}
          </View>
        );
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[agent.title, t(status), outside && t("otherWorkspace")].filter(Boolean).join(" · ")}
        accessibilityState={{ selected: active }}
        onPress={() => { navigation.openAgent(reference); dismiss(); }}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={({ pressed }) => ({
          flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center",
          minHeight: layout.compact ? 42 : 31, paddingVertical: 4, paddingHorizontal: 6,
          marginVertical: 1, marginRight: 4, borderRadius: 6, gap: 6,
          backgroundColor: active ? activeBg : pressed ? colors.surface2 : hovered ? rowHoverBg : undefined,
        })}
      >
        <ProviderIcon provider={agent.provider} hostId={agent.hostId} size={13} />
        {status !== "done" && (
          <StatusIndicator status={status} size={12} colors={colors} reducedMotion={reducedMotion} />
        )}
        <Text numberOfLines={1} style={{
          flex: 1, color: colors.foreground, fontSize: layout.compact ? 13 : 12.5,
          fontWeight: active ? "600" : "400", opacity: active ? 1 : 0.9,
        }}>
          {agent.title}
        </Text>
        {outside && <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>↗</Text>}
      </Pressable>
    </View>
  );
});
