import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const DOCK_LIMIT = 4;
export const SEEN_LIMIT = 200;

export const focusSettings = defineSettings({
  id: "focus-sidebar",
  scope: "device",
  version: 1,
  schema: z.object({
    pinnedProjectKeys: z.array(z.string()).default([]),
    dockAutoFill: z.boolean().default(false),
    multiAgentTap: z.enum(["expand", "open"]).default("expand"),
    recentSectionMode: z.enum(["3days", "yesterday", "off"]).default("3days"),
    staleDays: z.union([z.literal(3), z.literal(7), z.literal(14), z.literal(30)]).default(7),
    hideScheduled: z.boolean().default(false),
    hideSubagentWorkspaces: z.boolean().default(true),
    spacesEnabled: z.boolean().default(false),
    spaces: z.array(z.object({
      id: z.string(),
      name: z.string(),
      projectKeys: z.array(z.string()),
      hostIds: z.array(z.string()),
    })).default([]),
    activeSpaceId: z.string().default("all"),
    inboxStyle: z.enum(["orbit", "shimmer", "static"]).default("orbit"),
    seenInbox: z.record(z.string(), z.string()).default({}),
    unreadInbox: z.array(z.string()).default([]),
  }),
});

export type FocusSettings = z.output<typeof focusSettings.schema>;
