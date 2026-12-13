import type { PluginProjectSnapshot, PluginTheme } from "@getpaseo/plugin";
import { useProject, useTranslation, type PluginHostSummary, type ProjectRef } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type PointerEvent, type TextStyle, type ViewStyle } from "react-native";
import { messages } from "./translations";
import { sidebarPalette, withAlpha } from "./utils";

export const pickerBodyStyle: ViewStyle = { flex: 1, minHeight: 0 };
export const pickerContentStyle: ViewStyle = { paddingHorizontal: 18, paddingVertical: 16, gap: 12 };
export const insetInputStyle: TextStyle = {
  outlineWidth: 0, outlineColor: "transparent", borderWidth: 0, backgroundColor: "transparent",
};

export function PickerFooter({ theme, children, summary }: {
  summary?: string;
  theme: PluginTheme;
  children: React.ReactNode;
}) {
  return (
    <View style={{
      flexShrink: 0, borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: 12,
      flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10,
    }}>
      {summary && <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: theme.colors.foregroundMuted }}>
        {summary}
      </Text>}
      {children}
    </View>
  );
}

export function projectMatchesSearch(project: PluginProjectSnapshot, term: string, hostLabels: ReadonlyMap<string, string>) {
  return project.displayName.toLowerCase().includes(term)
    || (hostLabels.get(project.hostId) ?? "").toLowerCase().includes(term)
    || (/[\\/]/.test(term) && project.rootPath.toLowerCase().replaceAll("\\", "/").includes(term.replaceAll("\\", "/")));
}

export function compareProjectSearch(
  a: PluginProjectSnapshot, b: PluginProjectSnapshot, term: string, hostLabels: ReadonlyMap<string, string>,
) {
  const rank = (project: PluginProjectSnapshot) => {
    const name = project.displayName.toLowerCase();
    if (name.startsWith(term)) return 0;
    if (name.includes(term)) return 1;
    if ((hostLabels.get(project.hostId) ?? "").toLowerCase().includes(term)) return 2;
    return 3;
  };
  return rank(a) - rank(b) || a.displayName.localeCompare(b.displayName);
}

export function ProjectSearch({ theme, value, onChangeText, placeholder, accessibilityLabel, clearLabel }: {
  theme: PluginTheme;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  clearLabel?: string;
}) {
  const { colors } = theme;
  const { t } = useTranslation(messages);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{
      flexShrink: 0, height: 36, flexDirection: "row", alignItems: "center", gap: 8,
      paddingLeft: 10, paddingRight: value ? 4 : 10, borderRadius: 8, borderWidth: 1,
      borderColor: focused ? colors.accent : colors.border, backgroundColor: colors.surface1,
    }}>
      <Icon name="Search" size={15} color={colors.foregroundMuted} />
      <TextInput value={value} onChangeText={onChangeText}
        accessibilityLabel={accessibilityLabel ?? placeholder ?? t("searchProjects")}
        placeholder={placeholder ?? t("searchProjects")} placeholderTextColor={colors.foregroundMuted}
        selectionColor={colors.accent} autoCapitalize="none" autoCorrect={false}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} underlineColorAndroid="transparent"
        style={[insetInputStyle, { flex: 1, minWidth: 0, alignSelf: "stretch", padding: 0,
          color: colors.foreground, fontSize: 13 }]} />
      {!!value && (
        <Pressable accessibilityRole="button" accessibilityLabel={clearLabel ?? t("clearProjectSearch")}
          onPress={() => onChangeText("")} style={({ pressed }) => ({
            width: 26, height: 26, alignItems: "center", justifyContent: "center", borderRadius: 6,
            backgroundColor: pressed ? colors.surface2 : undefined,
          })}>
          <Icon name="X" size={15} color={colors.foregroundMuted} />
        </Pressable>
      )}
    </View>
  );
}

export function ModelChoice({ theme, label, detail, providerLabel, selected, disabled, onPress }: {
  theme: PluginTheme;
  label: string;
  detail: string;
  providerLabel?: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = theme;
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={[label, detail, providerLabel].filter(Boolean).join(" · ")}
      disabled={disabled} onPress={onPress}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingVertical: 8,
        paddingHorizontal: 12, borderRadius: 8, borderWidth: 1,
        borderColor: selected ? colors.accent : "transparent",
        backgroundColor: selected || pressed || (hovered && !disabled) ? colors.surface2 : colors.surface1,
        opacity: disabled ? 0.45 : 1,
      })}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13 }}>{label}</Text>
        <Text numberOfLines={providerLabel ? 1 : 2} style={{ color: colors.foregroundMuted, fontSize: 11 }}>{detail}</Text>
      </View>
      {!!providerLabel && (
        <Text numberOfLines={1} style={{ maxWidth: "35%", color: colors.foregroundMuted, fontSize: 11 }}>
          {providerLabel}
        </Text>
      )}
      <View style={{ width: 16 }}>
        {selected && <Icon name="Check" size={16} color={colors.accent} />}
      </View>
    </Pressable>
  );
}

export function SidebarButton({
  theme, compact, label, onPress, icon, text, selected, disabled, danger, subtle, toolbar, spaceTab, variant,
}: {
  theme: PluginTheme;
  compact: boolean;
  label: string;
  onPress: () => void;
  icon?: string;
  text?: string;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
  subtle?: boolean;
  toolbar?: boolean;
  spaceTab?: boolean;
  variant?: "primary" | "secondary";
}) {
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);
  const compactSpaceTab = compact && spaceTab;
  const selectedTab = spaceTab && selected && (compact || isLight);
  const size = toolbar ? (compact ? 34 : 30) : compactSpaceTab ? 30 : subtle ? (compact ? 32 : 24) : (compact ? 40 : 26);
  const primary = variant === "primary";
  const color = primary ? colors.accentForeground : danger ? colors.statusDanger : selected ? colors.accent : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        { alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 5,
          opacity: disabled ? 0.45 : primary && pressed ? 0.85 : 1 },
        variant ? {
          minHeight: 36, borderRadius: 8, paddingHorizontal: primary ? 18 : 16,
          borderWidth: primary ? 0 : 1, borderColor: primary ? undefined : colors.border,
          backgroundColor: primary ? (danger ? colors.statusDanger : colors.accent) : pressed ? colors.surface2 : colors.surface1,
        } : {
          width: toolbar ? size : undefined,
          height: toolbar ? size : undefined,
          minWidth: size,
          minHeight: size,
          paddingHorizontal: icon && !text ? 0 : 6,
          borderRadius: compactSpaceTab ? 15 : toolbar ? 8 : 6,
          borderWidth: toolbar || selectedTab ? 1 : 0,
          borderColor: toolbar && selected ? colors.accent : colors.border,
          backgroundColor: pressed ? colors.surface2
            : selectedTab || (toolbar && (isLight || !selected)) ? cardBg
            : selected ? colors.surface2 : subtle || spaceTab ? undefined : colors.surface0,
        },
      ]}
    >
      {icon && <Icon name={icon} size={15} color={color} />}
      {text && <Text numberOfLines={1} style={{ color, fontSize: 12, fontWeight: primary ? "600" : undefined }}>{text}</Text>}
    </Pressable>
  );
}

export type HoverPathInfo = {
  path: string;
  hostLabel?: string;
  rowY: number;
  rowHeight: number;
};

export type HoverPathHandler = (key: string, info: HoverPathInfo | null) => void;

type FolderPath = {
  pathKey: string;
  path: string;
  hostLabel?: string;
  onHoverPath?: HoverPathHandler;
};

export function FolderName({ name, style, pathKey, path, hostLabel, onHoverPath }: FolderPath & {
  name: string;
  style: TextStyle;
}) {
  const labelRef = useRef<Text>(null);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered || !path || !onHoverPath) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      labelRef.current?.measureInWindow((_x, y, _width, height) => {
        if (!cancelled && height > 0) {
          onHoverPath(pathKey, { path, hostLabel, rowY: y, rowHeight: height });
        }
      });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      onHoverPath(pathKey, null);
    };
  }, [hovered, path, pathKey, hostLabel, onHoverPath]);

  const hoverProps = (onHoverPath || hovered) && {
    onPointerEnter: (event: PointerEvent) => setHovered(event.nativeEvent.pointerType === "mouse"),
    onPointerLeave: () => setHovered(false),
    onPointerDown: () => setHovered(false),
  };
  return <Text ref={labelRef} {...hoverProps} numberOfLines={1} style={style}>{name}</Text>;
}

export function ProjectLabel({ name, hostLabel, theme, accented, fontSize = 12, folder }: {
  name: string;
  hostLabel?: string;
  theme: PluginTheme;
  accented?: boolean;
  fontSize?: number;
  folder?: FolderPath;
}) {
  const { colors } = theme;
  const style: TextStyle = { flexShrink: 1, color: accented ? colors.accent : colors.foreground, fontSize };
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", flexShrink: 1, minWidth: 0, gap: 4 }}>
      {folder ? <FolderName name={name} style={style} {...folder} /> : <Text numberOfLines={1} style={style}>{name}</Text>}
      {hostLabel && <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foregroundMuted, opacity: 0.65, fontSize: 10 }}>
        @{hostLabel}
      </Text>}
    </View>
  );
}

export function TreeProjectLabel({ reference, name, hostLabel, theme, onHoverPath }: {
  reference: ProjectRef;
  name: string;
  hostLabel?: string;
  theme: PluginTheme;
  onHoverPath?: HoverPathHandler;
}) {
  const path = useProject(reference, (project) => project.rootPath);
  return (
    <ProjectLabel name={name} hostLabel={hostLabel} theme={theme} accented fontSize={11.5}
      folder={path ? { pathKey: "project:" + reference.key, path, hostLabel, onHoverPath } : undefined} />
  );
}

type ProjectEdge = { start?: boolean; end?: boolean; divider?: boolean };
type HostHeader = {
  type: "hostHeader";
  key: string;
  hostId: string;
  label: string;
  status?: PluginHostSummary["status"];
  count: number;
  first: boolean;
};
type PickerItem = HostHeader | { type: "project"; key: string; reference: ProjectRef; edge: ProjectEdge };

export function orderHostsForPicker(hosts: readonly PluginHostSummary[], preferredHostId?: string | null) {
  const rank = (host: PluginHostSummary) =>
    host.serverId === preferredHostId ? 0 : host.status === "online" ? 1 : 2;
  return [...hosts].sort((a, b) => rank(a) - rank(b));
}

export function countHostProjects(projects: readonly ProjectRef[]) {
  const counts = new Map<string, number>();
  for (const { hostId } of projects) counts.set(hostId, (counts.get(hostId) ?? 0) + 1);
  return counts;
}

export function buildGroupedProjectItems(
  projects: readonly ProjectRef[], hosts: readonly PluginHostSummary[], selectedHostId: string | null,
) {
  const items: PickerItem[] = [];
  function append(list: readonly ProjectRef[]) {
    list.forEach((reference, index) => items.push({
      type: "project", key: reference.key, reference,
      edge: { start: index === 0, end: index === list.length - 1, divider: index > 0 },
    }));
  }
  if (selectedHostId !== null || hosts.length <= 1) {
    append(selectedHostId === null ? projects : projects.filter((project) => project.hostId === selectedHostId));
    return items;
  }
  const byId = new Map(hosts.map((host) => [host.serverId, host]));
  const groups = new Map<string, ProjectRef[]>();
  for (const host of hosts) groups.set(host.serverId, []);
  for (const project of projects) {
    const list = groups.get(project.hostId);
    if (list) list.push(project);
    else groups.set(project.hostId, [project]);
  }
  for (const [hostId, list] of groups) {
    if (!list.length) continue;
    const host = byId.get(hostId);
    items.push({
      type: "hostHeader", key: "host:" + hostId, hostId, label: host?.label ?? hostId,
      status: host?.status, count: list.length, first: items.length === 0,
    });
    append(list);
  }
  return items;
}

function HostDot({ status, theme }: { status: HostHeader["status"]; theme: PluginTheme }) {
  const { colors } = theme;
  return <View style={{ width: 6, height: 6, borderRadius: 3,
    backgroundColor: status === "online" ? colors.statusSuccess
      : withAlpha(colors.foregroundMuted, 0.45) ?? colors.foregroundMuted }} />;
}

export function ProjectGroupHeader({ item, theme }: { item: HostHeader; theme: PluginTheme }) {
  const color = theme.colors.foregroundMuted;
  return (
    <View style={{ paddingTop: item.first ? 2 : 12, paddingBottom: 5, paddingHorizontal: 4,
      flexDirection: "row", alignItems: "center", gap: 6 }}>
      <HostDot status={item.status} theme={theme} />
      <Text numberOfLines={1} style={{ color, flexShrink: 1, fontSize: 11.5, fontWeight: "600" }}>{item.label}</Text>
      <Text style={{ color, fontSize: 11, opacity: 0.65 }}>{item.count}</Text>
    </View>
  );
}

export function HostTabs({ hosts, selectedHostId, counts, totalCount, allFirst = false, allLabel, theme, onSelect }: {
  hosts: readonly PluginHostSummary[];
  selectedHostId: string | null;
  counts: ReadonlyMap<string, number>;
  totalCount: number;
  allFirst?: boolean;
  allLabel?: string;
  theme: PluginTheme;
  onSelect: (hostId: string | null) => void;
}) {
  const { t } = useTranslation(messages);
  const [hoverId, setHoverId] = useState<string | null | undefined>();
  if (hosts.length <= 1) return null;
  const { colors } = theme;
  const { isLight } = sidebarPalette(colors);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 6, alignItems: "center" }}>
      {(allFirst ? [null, ...hosts] : [...hosts, null]).map((host) => {
        const id = host?.serverId ?? null;
        const selected = id === selectedHostId;
        const hovered = hoverId === id;
        const color = selected ? colors.accent : hovered ? colors.foreground : colors.foregroundMuted;
        const fontWeight = selected ? "600" : "500";
        return (
          <Pressable key={id === null ? "all" : "host:" + id} accessibilityRole="tab" accessibilityState={{ selected }}
            onPress={() => onSelect(id)} onHoverIn={() => setHoverId(id)} onHoverOut={() => setHoverId(undefined)}
            style={({ pressed }) => ({
              height: 30, paddingHorizontal: 10, borderRadius: 999, flexDirection: "row", alignItems: "center",
              gap: 6, borderWidth: 1,
              borderColor: selected ? withAlpha(colors.accent, isLight ? 0.45 : 0.55) ?? colors.accent
                : hovered ? colors.border : "transparent",
              backgroundColor: selected ? withAlpha(colors.accent, isLight ? 0.1 : 0.18) ?? colors.surface2
                : pressed ? colors.surface2 : colors.surface1,
            })}>
            {host && <HostDot status={host.status} theme={theme} />}
            <Text style={{ color, fontWeight, fontSize: 12 }}>{host?.label ?? allLabel ?? t("allHosts")}</Text>
            <Text style={{ color, fontWeight, fontSize: 11, opacity: 0.72 }}>
              {host ? counts.get(host.serverId) ?? 0 : totalCount}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function ProjectPickerEmpty({ theme, host, count, searching, showAll }: {
  theme: PluginTheme;
  host?: string;
  count: number;
  searching: boolean;
  showAll: () => void;
}) {
  const { t } = useTranslation(messages);
  const label = t("showAllHostsMatches", { count });
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: theme.colors.foregroundMuted }}>
        {host && count ? t("noMatchingProjectsOnHost", { host }) : t(searching ? "noMatchingProjects" : "noProjects")}
      </Text>
      {!!host && count > 0 && (
        <SidebarButton theme={theme} compact variant="secondary" label={label} text={label} onPress={showAll} />
      )}
    </View>
  );
}

export function ProjectChoice({
  reference, theme, hostLabel, selected, disabled, onPress, showPath, edge, pinned, actionIcon = "none",
}: {
  reference: ProjectRef;
  theme: PluginTheme;
  hostLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  showPath?: boolean;
  edge?: ProjectEdge;
  pinned?: boolean;
  actionIcon?: "new" | "none";
}) {
  const project = useProject(reference, (project) => ({ name: project.displayName, rootPath: project.rootPath }));
  const [hovered, setHovered] = useState(false);
  if (!project) return null;
  const { name, rootPath } = project;
  const path = showPath && rootPath ? rootPath.replaceAll("\\", "/") : "";
  const { colors } = theme;
  const { isLight } = sidebarPalette(colors);
  const start = !edge || edge.start;
  const end = !edge || edge.end;
  const highlight = isLight ? colors.surface1 : colors.surface2;
  return (
    <View style={{
      backgroundColor: isLight ? colors.surface0 : colors.surface1, overflow: "hidden",
      borderColor: isLight ? withAlpha(colors.border, 0.9) ?? colors.border : colors.border,
      borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: start ? 1 : 0, borderBottomWidth: end ? 1 : 0,
      borderTopLeftRadius: start ? 10 : 0, borderTopRightRadius: start ? 10 : 0,
      borderBottomLeftRadius: end ? 10 : 0, borderBottomRightRadius: end ? 10 : 0,
    }}>
      {edge?.divider && <View style={{ height: 1, marginHorizontal: 12,
        backgroundColor: withAlpha(colors.border, isLight ? 0.5 : 0.55) ?? colors.border }} />}
      <Pressable accessibilityRole={selected === undefined ? "button" : "checkbox"}
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={[name, hostLabel, path].filter(Boolean).join(" · ")}
        disabled={disabled} onPress={onPress}
        onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46,
          paddingVertical: 9, paddingHorizontal: 12, opacity: disabled ? 0.45 : 1,
          backgroundColor: selected ? withAlpha(colors.accent, isLight ? 0.08 : 0.16) ?? highlight
            : pressed || (hovered && !disabled) ? highlight : "transparent",
        })}>
        {({ pressed }) => (
          <>
            {selected !== undefined ? (
              <Icon name={selected ? "SquareCheck" : "Square"} size={16}
                color={selected ? colors.accent : colors.foregroundMuted} />
            ) : (
              <View style={{ opacity: hovered ? 1 : 0.72 }}>
                <Icon name="Folder" size={15} color={hovered ? colors.accent : colors.foregroundMuted} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13.5,
                  fontWeight: selected ? "600" : "500", color: colors.foreground }}>{name}</Text>
                {pinned && <View style={{ opacity: 0.8 }}><Icon name="Pin" size={11} color={colors.accent} /></View>}
              </View>
              {!!path && <Text numberOfLines={1} ellipsizeMode="head"
                style={{ fontSize: 11, color: colors.foregroundMuted, opacity: 0.72 }}>{path}</Text>}
            </View>
            {hostLabel && <Text numberOfLines={1}
              style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 11 }}>{hostLabel}</Text>}
            {actionIcon === "new" && (hovered || pressed ? (
              <Icon name="Plus" size={15} color={colors.accent} />
            ) : (
              <View style={{ opacity: 0.45 }}><Icon name="ChevronRight" size={14} color={colors.foregroundMuted} /></View>
            ))}
          </>
        )}
      </Pressable>
    </View>
  );
}
