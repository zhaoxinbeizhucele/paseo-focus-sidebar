import type { PluginTheme, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { SEEN_LIMIT } from "../shared/settings";

export { TITLE_PREFIX, parseWorkspaceTitle } from "../shared/auto-title";

function parseRgb(color: string): number[] | null {
  const value = color.trim();
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1];
  const rgb = /^rgb\(\s*(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})\s*\)$/i.exec(value);
  if (hex) {
    const expandedHex = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    return [0, 2, 4].map((index) => parseInt(expandedHex.slice(index, index + 2), 16));
  }
  return rgb ? rgb.slice(1).map((channel) => Math.min(Number(channel), 255)) : null;
}

export function withAlpha(color: string, alpha: number): string | null {
  const channels = parseRgb(color);
  return channels ? `rgba(${channels.join(", ")}, ${alpha})` : null;
}

export function isLightSurface(surface: string): boolean {
  const channels = parseRgb(surface);
  if (!channels) return false;
  const [red, green, blue] = channels.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.5;
}

export function sidebarPalette(colors: PluginTheme["colors"]) {
  const { surface0, surface1, surface2 } = colors;
  const isLight = isLightSurface(surface0);
  const cardBg = isLight ? surface0 : surface1;
  const rowBg = isLight ? surface1 : surface2;
  const rowChannels = parseRgb(rowBg);
  const rowHoverBg = rowChannels
    ? `rgb(${rowChannels.map((channel) => Math.round(channel * (isLight ? 0.96 : 0.92))).join(", ")})`
    : rowBg;
  const tagTintBg = withAlpha(colors.accent, isLight ? 0.1 : 0.18);
  return { isLight, canvasBg: isLight ? surface1 : surface0, cardBg, rowHoverBg, hoverBg: rowBg, activeBg: rowBg, tagBg: rowBg, tagTintBg };
}

type ActivityFields = Pick<PluginWorkspaceSnapshot, "lastPromptAt" | "statusEnteredAt" | "createdAt">;

export function workspaceActivityTime(workspace: ActivityFields): number {
  for (const timestamp of [workspace.lastPromptAt, workspace.statusEnteredAt, workspace.createdAt]) {
    const ms = Date.parse(timestamp ?? "");
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function workspaceInboxToken(workspace: ActivityFields): string {
  return workspace.statusEnteredAt ?? workspace.lastPromptAt ?? workspace.createdAt ?? "0";
}

export function isInboxCandidate(
  workspace: PluginWorkspaceSnapshot,
  seenInbox: Readonly<Record<string, string>>,
  unreadInbox: readonly string[],
): boolean {
  if (unreadInbox.includes(workspace.ref.key) || workspace.indicator === "needs_input") return true;
  return (workspace.indicator === "failed" || workspace.indicator === "attention") &&
    seenInbox[workspace.ref.key] !== workspaceInboxToken(workspace);
}

export function addUnread(unread: readonly string[], key: string): string[] {
  return [...new Set([...unread.filter((entry) => entry !== key), key])].slice(-SEEN_LIMIT);
}

export function removeUnread(unread: readonly string[], keys: readonly string[]): string[] {
  const removed = new Set(keys);
  return unread.filter((key) => !removed.has(key));
}

// Move updated entries to the end so the cap retains the most recently marked reads.
export function rememberInbox(
  seen: Readonly<Record<string, string>>,
  entries: readonly (readonly [string, string])[],
): Record<string, string> {
  const next = new Map(Object.entries(seen));
  for (const [key, token] of entries) {
    next.delete(key);
    next.set(key, token);
  }
  return Object.fromEntries(Array.from(next).slice(-SEEN_LIMIT));
}

export function formatRelativeTime(ms: number, locale: string, now = Date.now()): string {
  if (!ms) return "";
  const chinese = /^zh(?:-|$)/i.test(locale);
  const minutes = Math.max(0, Math.floor((now - ms) / 60_000));
  if (minutes === 0) return chinese ? "刚刚" : "now";
  if (minutes < 60) return minutes + (chinese ? "分" : "m");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (chinese ? "时" : "h");
  return Math.floor(hours / 24) + (chinese ? "天" : "d");
}
