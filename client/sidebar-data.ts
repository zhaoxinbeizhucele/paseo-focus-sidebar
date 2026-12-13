import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { AgentRef, Group, ProjectRef } from "@getpaseo/plugin/client";
import { DOCK_LIMIT, type FocusSettings } from "../shared/settings";
import { workspaceActivityTime } from "./utils";

export const SECTIONS = ["inbox", "live", "pinned", "today", "recentWindow", "recent", "scheduled", "older"] as const;
export type Section = (typeof SECTIONS)[number];
export type CollapsibleSection = "recent" | "scheduled" | "older";

export function isCollapsibleSection(section: Section): section is CollapsibleSection {
  return section === "recent" || section === "scheduled" || section === "older";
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
  const runningA = a.indicator === "running";
  const runningB = b.indicator === "running";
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

export function countWorkspaceAgents(groups: readonly Group<AgentRef>[]) {
  const children = new Map(groups.filter((group) => group.key.startsWith("parent:"))
    .map((group) => [group.key.slice("parent:".length), group.items]));
  const counts = new Map<string, number>();
  for (const group of groups) {
    if (!group.key.startsWith("workspace:")) continue;
    const queue = [...group.items];
    const visited = new Set(queue.map((agent) => agent.key));
    for (let i = 0; i < queue.length; i++) {
      for (const child of children.get(queue[i].key) ?? []) {
        if (!visited.has(child.key)) {
          visited.add(child.key);
          queue.push(child);
        }
      }
    }
    counts.set(group.key.slice("workspace:".length), queue.length);
  }
  return counts;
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
