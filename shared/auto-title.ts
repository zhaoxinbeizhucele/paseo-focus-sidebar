import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const CONVENTIONAL_PREFIXES = "feat|fix|perf|refactor|docs|test|chore|ops|rfc|debug|plan|ask|design|ci|build";
const conventionalPrefix = new RegExp("^(?:" + CONVENTIONAL_PREFIXES + ")$", "i");
const hanPrefix = /^\p{Script=Han}{2,4}$/u;
const hanColonTitle = /^(\p{Script=Han}{2,4})[:：]\s*(.+)$/u;
export const TITLE_PREFIX = new RegExp(
  String.raw`^\s*(?:(${CONVENTIONAL_PREFIXES}):|\[([^\]\r\n]+)\]|【(\p{Script=Han}{2,4})】)\s*(\S[\s\S]*)$`,
  "iu",
);

export function parseWorkspaceTitle(raw: string, enabled: boolean) {
  const match = enabled ? TITLE_PREFIX.exec(raw) : null;
  const tag = (match?.[1] ?? match?.[2] ?? match?.[3])?.trim();
  return match && tag ? { tag, title: match[4].trim() } : { tag: null, title: raw };
}

export const DEFAULT_ZH_PREFIXES = ["开发", "修复", "优化", "排查", "方案", "咨询", "运维", "整理"] as const;
export const DEFAULT_EN_PREFIXES = ["feat", "fix", "perf", "debug", "rfc", "docs", "ops", "chore"] as const;
export const DEFAULT_ZH_PROMPT = "概括最重要的需求或问题，保留关键需求单号、模块名和技术标识。";
export const DEFAULT_EN_PROMPT = "Summarize the main request or issue. Preserve important ticket IDs, module names, and technical identifiers.";

export function getTitleDefaults(locale: string) {
  const chinese = /^zh(?:-|$)/i.test(locale);
  return {
    prefixes: (chinese ? DEFAULT_ZH_PREFIXES : DEFAULT_EN_PREFIXES).join(", "),
    customPrompt: chinese ? DEFAULT_ZH_PROMPT : DEFAULT_EN_PROMPT,
  };
}

export function normalizeTitleOverrides(
  draft: Pick<AutoTitleSettings, "prefixes" | "customPrompt">,
  defaults: ReturnType<typeof getTitleDefaults>,
) {
  const prefixes = draft.prefixes.trim();
  const customPrompt = draft.customPrompt.trim();
  const canonicalPrefixes = prefixes.split(/[,，、\s]+/u).filter(Boolean).join(", ");
  return {
    prefixes: canonicalPrefixes === defaults.prefixes ? "" : prefixes,
    customPrompt: customPrompt === defaults.customPrompt ? "" : customPrompt,
  };
}

export function parseCustomPrefixes(raw: string): string[] {
  return [...new Set(raw.split(/[,，、\s]+/u)
    .filter((prefix) => prefix && !/[\[\]【】:"“”'‘’\x60\p{C}]/u.test(prefix)))];
}

export function formatTitlePrefix(prefix: string, chinese: boolean): string {
  if (chinese && hanPrefix.test(prefix)) return "【" + prefix + "】";
  if (!chinese && conventionalPrefix.test(prefix)) return prefix.toLowerCase() + ": ";
  return "[" + prefix + "] ";
}

function unwrapTitle(raw: string): string {
  return raw.trim().replace(/^["“”'‘’\x60\s]+|["“”'‘’\x60\s]+$/gu, "");
}

export function cleanGeneratedTitle(
  raw: string,
  chinese: boolean,
  prefixes: readonly string[],
): string | null {
  const unfenced = raw.trim().replace(/^\x60{3}[^\r\n]*\r?\n([\s\S]*?)\r?\n\x60{3}$/u, "$1");
  const line = unwrapTitle(unfenced).replace(/[\p{Cc}\p{Cf}]/gu, (char) => /\s/u.test(char) ? " " : "")
    .replace(/\s+/gu, " ");
  const normalized = line.replace(hanColonTitle, "【$1】$2");
  const { tag, title } = parseWorkspaceTitle(normalized, true);
  const prefix = tag && (prefixes.find((candidate) => candidate.toLowerCase() === tag.toLowerCase())
    ?? (hanPrefix.test(tag) ? tag : null));
  const body = unwrapTitle(title);
  if (!prefix || !body) return null;

  const formattedPrefix = formatTitlePrefix(prefix, chinese || hanPrefix.test(prefix));
  const room = (chinese ? 40 : 60) - Array.from(formattedPrefix).length;
  if (room < 1) return null;
  const trimmed = Array.from(body).slice(0, room).join("").trimEnd();
  return trimmed ? formattedPrefix + trimmed : null;
}

export const autoTitleSettings = defineSettings({
  id: "auto-title",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
    provider: z.string().default(""),
    disableThinking: z.boolean().default(true),
    prefixes: z.string().default(""),
    customPrompt: z.string().default(""),
  }),
});

export type AutoTitleSettings = z.output<typeof autoTitleSettings.schema>;

const titleError = z.enum(["busy", "settings", "workspace", "noAgent", "noMessage", "invalidTitle", "generation"]);
export type GenerateTitleError = z.infer<typeof titleError>;

export const generateTitleRpc = defineRpc({
  name: "focus-sidebar.generate-title",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ title: z.string().nullable(), error: titleError.nullable() }),
});

export const listTitleModelsRpc = defineRpc({
  name: "focus-sidebar.list-title-models",
  input: z.object({}),
  output: z.object({ models: z.array(z.object({
    value: z.string(),
    label: z.string(),
    provider: z.string(),
    providerLabel: z.string(),
    modelLabel: z.string(),
  })) }),
});
