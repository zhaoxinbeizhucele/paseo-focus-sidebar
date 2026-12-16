import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { AgentRef, Group, ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import { DOCK_LIMIT, type FocusSettings } from "../shared/settings";
import { isLiveIndicator } from "./indicators";
import { workspaceActivityTime } from "./utils";

export const SECTIONS = ["inbox", "live", "pinned", "today", "recentWindow", "recent", "scheduled", "older"] as const;
export type Section = (typeof SECTIONS)[number];
export type CollapsibleSection = "today" | "recent" | "scheduled" | "older";

export function isCollapsibleSection(section: Section): section is CollapsibleSection {
  return section === "today" || section === "recent" || section === "scheduled" || section === "older";
}

const DAY_MS = 86_400_000;

export function createActivityBucketer(now: number, staleDays: number, recentSectionMode: FocusSettings["recentSectionMode"]) {
  const date = new Date(now);
  const today = date.setHours(0, 0, 0, 0);
  const recentWindowStart = recentSectionMode === "3days" ? now - 3 * DAY_MS
    : recentSectionMode === "yesterday" ? date.setDate(date.getDate() - 1)
    : null;
  const cutoff = now - staleDays * DAY_MS;
  return (activity: number) => activity >= today ? "today"
    : recentWindowStart !== null && activity >= recentWindowStart ? "recentWindow"
    : activity >= cutoff ? "recent"
    : "older";
}

export type DuplicateProjectNames = ReadonlySet<PluginProjectSnapshot["displayName"]>;

export function findDuplicateProjectNames(groups: readonly Group<ProjectRef>[]): DuplicateProjectNames {
  return new Set(groups
    .filter(({ items }) => items.some((project) => project.hostId !== items[0].hostId))
    .map(({ key }) => key));
}

export function compareActivity(a: PluginWorkspaceSnapshot, b: PluginWorkspaceSnapshot): number {
  return workspaceActivityTime(b) - workspaceActivityTime(a) || a.ref.key.localeCompare(b.ref.key);
}

export function compareWorkspaces(a: PluginWorkspaceSnapshot, b: PluginWorkspaceSnapshot): number {
  const runningA = isLiveIndicator(a.indicator);
  const runningB = isLiveIndicator(b.indicator);
  if (runningA !== runningB) return runningA ? -1 : 1;
  if (runningA) {
    const enteredA = Date.parse(a.statusEnteredAt ?? "");
    const enteredB = Date.parse(b.statusEnteredAt ?? "");
    return (Number.isNaN(enteredA) ? Infinity : enteredA) -
      (Number.isNaN(enteredB) ? Infinity : enteredB) || a.ref.key.localeCompare(b.ref.key);
  }
  return compareActivity(a, b);
}

export function agentGroupKeys(agent: PluginAgentSnapshot): string[] {
  const keys = ["workspace:" + agent.workspace.key];
  if (agent.parentAgent) keys.push("parent:" + agent.parentAgent.key);
  return keys;
}

export function workspaceLineageGroupKeys(workspace: PluginWorkspaceSnapshot): string[] {
  const keys = ["active"];
  const parent = workspace.parentWorkspace;
  if (parent && parent.hostId === workspace.hostId) keys.push("parent:" + parent.key);
  return keys;
}

export function findSubagentWorkspaceKeys(
  workspaceLineage: readonly Group<WorkspaceRef>[],
  agentGroups: readonly Group<AgentRef>[],
): ReadonlySet<string> {
  const activeWorkspaces = new Set<string>();
  const parentWorkspaceByKey = new Map<string, string>();
  for (const { key, items } of workspaceLineage) {
    if (key === "active") {
      for (const workspace of items) activeWorkspaces.add(workspace.key);
    } else if (key.startsWith("parent:")) {
      const parentKey = key.slice("parent:".length);
      for (const workspace of items) parentWorkspaceByKey.set(workspace.key, parentKey);
    }
  }

  const workspaceAgents = new Map<string, readonly AgentRef[]>();
  const agentByKey = new Map<string, AgentRef>();
  const agentWorkspace = new Map<string, string>();
  const parentAgentByKey = new Map<string, string>();
  for (const { key, items } of agentGroups) {
    if (key.startsWith("workspace:")) {
      const workspaceKey = key.slice("workspace:".length);
      workspaceAgents.set(workspaceKey, items);
      for (const agent of items) {
        agentByKey.set(agent.key, agent);
        agentWorkspace.set(agent.key, workspaceKey);
      }
    } else if (key.startsWith("parent:")) {
      const parentKey = key.slice("parent:".length);
      for (const agent of items) parentAgentByKey.set(agent.key, parentKey);
    }
  }

  function hasExternalRoot(agent: AgentRef, workspaceKey: string): boolean {
    const visited = new Set<string>();
    let rootWorkspaceKey = workspaceKey;
    while (parentAgentByKey.has(agent.key)) {
      if (visited.has(agent.key)) return false;
      visited.add(agent.key);
      const parent = agentByKey.get(parentAgentByKey.get(agent.key)!);
      if (!parent || parent.hostId !== agent.hostId) break;
      const parentWorkspace = agentWorkspace.get(parent.key)!;
      if (!activeWorkspaces.has(parentWorkspace)) break;
      rootWorkspaceKey = parentWorkspace;
      agent = parent;
    }
    return rootWorkspaceKey !== workspaceKey;
  }

  function hasActiveAncestor(workspaceKey: string): boolean {
    const visited = new Set<string>();
    let current = workspaceKey;
    while (parentWorkspaceByKey.has(current)) {
      if (visited.has(current)) return false;
      visited.add(current);
      const parent = parentWorkspaceByKey.get(current)!;
      if (!activeWorkspaces.has(parent)) break;
      current = parent;
    }
    return current !== workspaceKey;
  }

  const keys = new Set<string>();
  for (const workspaceKey of activeWorkspaces) {
    const agents = workspaceAgents.get(workspaceKey);
    if (agents?.length
      ? agents.every((agent) => hasExternalRoot(agent, workspaceKey))
      : hasActiveAncestor(workspaceKey)) {
      keys.add(workspaceKey);
    }
  }
  return keys;
}

export function isHiddenSubagentWorkspace(
  workspace: Pick<PluginWorkspaceSnapshot, "ref" | "pinnedAt" | "indicator">,
  subagentWorkspaceKeys: ReadonlySet<string>,
  hideSubagentWorkspaces: boolean,
): boolean {
  return hideSubagentWorkspaces && subagentWorkspaceKeys.has(workspace.ref.key) &&
    !workspace.pinnedAt && workspace.indicator !== "needs_input";
}

export function agentAttentionPriority(
  agent: Pick<PluginAgentSnapshot, "status" | "requiresAttention" | "attentionReason">,
): 0 | 1 | 2 | null {
  if (agent.attentionReason === "permission") return 0;
  if (agent.status === "error" || agent.attentionReason === "error") return 1;
  return agent.requiresAttention ? 2 : null;
}

function childrenByParent(groups: readonly Group<AgentRef>[]) {
  return new Map(groups.filter((group) => group.key.startsWith("parent:"))
    .map((group) => [group.key.slice("parent:".length), group.items]));
}

function workspaceAgentKeys(local: readonly AgentRef[], children: ReadonlyMap<string, readonly AgentRef[]>) {
  const queue = [...local];
  const visited = new Set(queue.map((agent) => agent.key));
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    for (const child of children.get(current.key) ?? []) {
      if (child.hostId !== current.hostId || visited.has(child.key)) continue;
      visited.add(child.key);
      queue.push(child);
    }
  }
  return visited;
}

export function countWorkspaceAgents(groups: readonly Group<AgentRef>[]) {
  const children = childrenByParent(groups);
  const counts = new Map<string, number>();
  for (const group of groups) {
    if (!group.key.startsWith("workspace:")) continue;
    counts.set(group.key.slice("workspace:".length), workspaceAgentKeys(group.items, children).size);
  }
  return counts;
}

export function pickActionableWorkspaceAgent(
  workspaceKey: string, agentGroups: readonly Group<AgentRef>[], actionableGroups: readonly Group<AgentRef>[],
): AgentRef | null {
  const local = agentGroups.find((group) => group.key === "workspace:" + workspaceKey);
  if (!local) return null;
  const keys = workspaceAgentKeys(local.items, childrenByParent(agentGroups));
  for (const priority of ["0", "1", "2"]) {
    const group = actionableGroups.find((entry) => entry.key === priority);
    const target = group?.items.find((agent) => keys.has(agent.key));
    if (target) return target;
  }
  return null;
}

export function orderProjects(
  projects: readonly ProjectRef[],
  pinnedProjectKeys: readonly string[],
  activeProjectKeys: readonly string[],
  dockAutoFill: boolean,
) {
  const byKey = new Map(projects.map((project) => [project.key, project]));
  const pinned = [...new Set(pinnedProjectKeys)].filter((key) => byKey.has(key)).slice(0, DOCK_LIMIT);
  const keys = new Set([...pinned, ...activeProjectKeys]);
  const featured = [...keys].flatMap((key) => {
    const project = byKey.get(key);
    return project ? [project] : [];
  });
  return {
    dock: featured.slice(0, dockAutoFill ? DOCK_LIMIT : pinned.length),
    picker: [...featured, ...projects.filter((project) => !keys.has(project.key))],
  };
}
