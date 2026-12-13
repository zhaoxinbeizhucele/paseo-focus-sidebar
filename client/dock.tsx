import type { WorkspaceIndicator } from "@getpaseo/plugin";
import { useTranslation, type PluginSidebarViewProps, type ProjectRef } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Pressable } from "react-native";
import { ProjectLabel } from "./controls";
import { StatusIndicator } from "./indicators";
import { messages } from "./translations";
import { sidebarPalette } from "./utils";
import type { DuplicateProjectNames } from "./sidebar-data";

type Theme = PluginSidebarViewProps["theme"];
export type ProjectSignal = Exclude<WorkspaceIndicator, "done">;

export function ProjectDock({
  projects, projectNames, hostLabels, duplicateProjectNames, signals, projectFilterKey,
  theme, compact, reducedMotion, onToggle,
}: {
  projects: readonly ProjectRef[];
  projectNames: ReadonlyMap<string, string>;
  hostLabels: ReadonlyMap<string, string>;
  duplicateProjectNames: DuplicateProjectNames;
  signals: ReadonlyMap<string, ProjectSignal>;
  projectFilterKey: string | null;
  theme: Theme;
  compact: boolean;
  reducedMotion: boolean;
  onToggle: (reference: ProjectRef) => void;
}) {
  const { t } = useTranslation(messages);
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);
  if (!projects.length) return null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
      {projects.map((reference) => {
        const name = projectNames.get(reference.key) ?? reference.id;
        const hostLabel = duplicateProjectNames.has(name) ? hostLabels.get(reference.hostId) ?? reference.hostId : undefined;
        const signal = signals.get(reference.key);
        const selected = projectFilterKey === reference.key;
        return (
          <Pressable key={reference.key} accessibilityRole="button" accessibilityState={{ selected }}
            accessibilityLabel={[name, hostLabel, signal && t(signal)].filter(Boolean).join(" · ")}
            onPress={() => onToggle(reference)}
            style={({ pressed }) => ({
              height: compact ? 30 : 28, maxWidth: 208, borderRadius: 7, paddingHorizontal: 8, gap: 5,
              flexDirection: "row", alignItems: "center", borderWidth: 1,
              borderColor: selected ? colors.accent : colors.border,
              backgroundColor: pressed || (selected && !isLight) ? colors.surface2 : cardBg,
            })}>
            {signal && <StatusIndicator status={signal} size={12} colors={colors} reducedMotion={reducedMotion} />}
            <ProjectLabel name={name} hostLabel={hostLabel} theme={theme} accented={selected} fontSize={11.5} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
