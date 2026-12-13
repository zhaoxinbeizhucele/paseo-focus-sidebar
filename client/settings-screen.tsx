import type { RpcOutput } from "@getpaseo/plugin";
import {
  useHosts, useProjects, useRpc, useSettings, useTranslation, useWorkspaces,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  FlatList, Modal, ScrollView, SettingsAction, SettingsCard, SettingsRow, SettingsSection,
  SettingsSelect, SettingsSwitch, TextInput, useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  autoTitleSettings, getTitleDefaults, listTitleModelsRpc, normalizeTitleOverrides, type AutoTitleSettings,
} from "../shared/auto-title";
import { DOCK_LIMIT, focusSettings, type FocusSettings } from "../shared/settings";
import { messages } from "./translations";
import {
  HostTabs, ProjectGroupHeader, ProjectPickerEmpty, buildGroupedProjectItems, countHostProjects,
  ModelChoice, PickerFooter, ProjectChoice, ProjectSearch, SidebarButton, compareProjectSearch, insetInputStyle,
  pickerBodyStyle, pickerContentStyle, projectMatchesSearch,
} from "./controls";
import { compareActivity } from "./sidebar-data";
import { sidebarPalette } from "./utils";

const DAYS = { "3": 3, "7": 7, "14": 14, "30": 30 } as const;
const DAY_OPTIONS = ["3", "7", "14", "30"] as const;

type Dialog = "dock" | "space" | "clear";

function toggleKey(keys: string[], key: string) {
  return keys.includes(key) ? keys.filter((value) => value !== key) : [...keys, key];
}

export function SettingsScreen({ theme, host }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const settings = useSettings(focusSettings);
  const projects = useProjects({ orderBy: "displayName" });
  const projectActivity = useWorkspaces({
    where: (workspace) => !workspace.background,
    orderBy: compareActivity,
    groupBy: (workspace) => workspace.project.key,
  });
  const hosts = useHosts();
  const hostLabels = new Map(hosts.map((host) => [host.serverId, host.label]));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pickerHostId, setPickerHostId] = useState<string | null>(null);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const [spaceName, setSpaceName] = useState("");
  const [spaceNameFocused, setSpaceNameFocused] = useState(false);
  const [projectSearch, setProjectSearch] = useState("");
  const projectTerm = projectSearch.trim().toLowerCase();
  const matchingProjects = useProjects({
    orderBy: (a, b) => compareProjectSearch(a, b, projectTerm, hostLabels),
    where: (project) => !!projectTerm && projectMatchesSearch(project, projectTerm, hostLabels),
  });
  const { colors } = theme;

  if (settings.status !== "ready") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface0, padding: 16, gap: 10 }}>
        <Text style={{ color: colors.foreground }}>
          {t(settings.status === "loading" ? "loadingSettings" : "settingsUnavailable")}
        </Text>
        {settings.status !== "loading" && (
          <SidebarButton theme={theme} compact label={t("reload")} text={t("reload")}
            onPress={() => void settings.reload()} />
        )}
      </View>
    );
  }

  const { values, saving } = settings;
  const availableKeys = new Set(projects.map((project) => project.key));
  const pinned = values.pinnedProjectKeys.filter((key) => availableKeys.has(key)).slice(0, DOCK_LIMIT);
  const dayValue = String(values.staleDays) as keyof typeof DAYS;

  async function save(patch: Partial<FocusSettings>) {
    if (settings.status !== "ready" || saving) return false;
    const saved = await settings.save({ ...values, ...patch }, settings.revision);
    if (!saved) toast.error(t("saveFailed"));
    return saved;
  }

  function closeDialog() {
    setSpaceNameFocused(false);
    setProjectSearch("");
    setDialog(null);
  }

  function showPicker(nextDialog: "dock" | "space") {
    setPickerHostId(null);
    setProjectSearch("");
    setSelectedProjects(nextDialog === "dock" ? pinned : []);
    setSelectedHosts([]);
    setSpaceName("");
    setDialog(nextDialog);
  }

  async function saveDialog() {
    if (dialog === "dock" && await save({ pinnedProjectKeys: selectedProjects.slice(0, DOCK_LIMIT) })) {
      closeDialog();
    } else if (dialog === "space" && spaceName.trim()) {
      const space = {
        id: "space-" + Date.now().toString(36), name: spaceName.trim(),
        projectKeys: selectedProjects, hostIds: selectedHosts,
      };
      if (await save({ spaces: [...values.spaces, space] })) closeDialog();
    } else if (dialog === "clear" && await save({ seenInbox: {} })) {
      closeDialog();
      toast.show(t("readHistoryCleared"), { variant: "success" });
    }
  }

  const selectedProjectKeys = new Set(selectedProjects);
  const activityRanks = new Map(projectActivity.map((group, index) => [group.key, index]));
  const pickerProjects = projectTerm ? matchingProjects : [...projects].sort((a, b) => {
    if (dialog === "dock") {
      const aSelected = selectedProjectKeys.has(a.key);
      const bSelected = selectedProjectKeys.has(b.key);
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      if (aSelected) return 0;
    }
    return (activityRanks.get(a.key) ?? activityRanks.size) - (activityRanks.get(b.key) ?? activityRanks.size);
  });
  const pickerItems = buildGroupedProjectItems(pickerProjects, hosts, pickerHostId);

  const pickerFooter = (
    <PickerFooter theme={theme} summary={dialog === "dock" ? t("pinCount", { count: selectedProjects.length }) : undefined}>
      <SidebarButton theme={theme} compact variant="secondary" label={t("cancel")} text={t("cancel")}
        disabled={saving} onPress={closeDialog} />
      <SidebarButton theme={theme} compact variant="primary" label={t("save")} text={t("save")}
        disabled={saving || (dialog === "space" && !spaceName.trim())} onPress={() => void saveDialog()} />
    </PickerFooter>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
        <SettingsSection title={t("dock")}>
          <SettingsCard>
            <SettingsAction label={t("pinned")} hint={t("dockHint")} actionLabel={t("chooseProjects")}
              disabled={saving} onPress={() => showPicker("dock")} />
            <SettingsRow label={t("pinCount", { count: pinned.length })} />
            <SettingsSwitch label={t("dockAutoFill")} value={values.dockAutoFill} disabled={saving}
              onValueChange={(dockAutoFill) => void save({ dockAutoFill })} />
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title={t("appearance")}>
          <SettingsCard>
            <SettingsSelect label={t("multiAgentTap")} value={values.multiAgentTap} disabled={saving}
              options={[
                { value: "expand", label: t("multiAgentTapExpand") },
                { value: "open", label: t("multiAgentTapOpen") },
              ]}
              onValueChange={(multiAgentTap) => void save({ multiAgentTap })} />
            <SettingsSelect label={t("recentSectionMode")} value={values.recentSectionMode} disabled={saving}
              options={[
                { value: "3days", label: t("lastThreeDays") },
                { value: "yesterday", label: t("yesterday") },
                { value: "off", label: t("hideRecentSection") },
              ]}
              onValueChange={(recentSectionMode) => void save({ recentSectionMode })} />
            <SettingsSelect label={t("staleDays")} value={dayValue} disabled={saving}
              options={DAY_OPTIONS.map((value) => ({ value, label: t("days", { days: value }) }))}
              onValueChange={(value) => void save({ staleDays: DAYS[value] })} />
            <SettingsSwitch label={t("hideScheduled")} value={values.hideScheduled} disabled={saving}
              onValueChange={(hideScheduled) => void save({ hideScheduled })} />
          </SettingsCard>
        </SettingsSection>
        <AutoTitleSection key={host.id} theme={theme} prefixSwitch={
          <SettingsSwitch label={t("cleanTitle")} value={values.cleanTitlePrefix} disabled={saving}
            onValueChange={(cleanTitlePrefix) => void save({ cleanTitlePrefix })} />
        } />
        <SettingsSection title={t("spaces")}>
          <SettingsCard>
            <SettingsSwitch label={t("enableSpaces")} value={values.spacesEnabled} disabled={saving}
              onValueChange={(spacesEnabled) => void save({
                spacesEnabled,
                activeSpaceId: !spacesEnabled && values.activeSpaceId !== "tree" ? "all" : values.activeSpaceId,
              })} />
            {values.spacesEnabled && (
              <>
                {!values.spaces.length && <SettingsRow label={t("noSpaces")} />}
                {values.spaces.map((space) => (
                  <SettingsAction key={space.id} label={space.name} actionLabel={t("delete")} disabled={saving}
                    onPress={() => void save({
                      spaces: values.spaces.filter((candidate) => candidate.id !== space.id),
                      activeSpaceId: values.activeSpaceId === space.id ? "all" : values.activeSpaceId,
                    })} />
                ))}
                <SettingsAction label={t("addSpace")} actionLabel={t("addSpace")} disabled={saving}
                  onPress={() => showPicker("space")} />
              </>
            )}
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title={t("inbox")}>
          <SettingsCard>
            <SettingsSelect label={t("inboxStyle")} value={values.inboxStyle} disabled={saving}
              options={[
                { value: "orbit", label: t("inboxStyleOrbit") },
                { value: "shimmer", label: t("inboxStyleShimmer") },
                { value: "static", label: t("inboxStyleStatic") },
              ]}
              onValueChange={(inboxStyle) => void save({ inboxStyle })} />
            <SettingsAction label={t("clearReadHistory")} hint={t("clearReadHistoryHint")} actionLabel={t("clear")}
              disabled={saving || !Object.keys(values.seenInbox).length} onPress={() => setDialog("clear")} />
          </SettingsCard>
        </SettingsSection>
      </ScrollView>

      {dialog && (
        <Modal open title={t(dialog === "dock" ? "chooseProjects" : dialog === "space" ? "addSpace" : "clearReadHistory")}
          onOpenChange={(open) => { if (!open && !saving) closeDialog(); }}>
          {dialog === "clear" ? (
            <Modal.Content>
              <Text style={{ color: colors.foreground }}>{t("clearReadHistoryHint")}</Text>
              <PickerFooter theme={theme}>
                <SidebarButton theme={theme} compact variant="secondary" label={t("cancel")} text={t("cancel")}
                  disabled={saving} onPress={closeDialog} />
                <SidebarButton theme={theme} compact variant="primary" danger label={t("clear")} text={t("clear")}
                  disabled={saving} onPress={() => void saveDialog()} />
              </PickerFooter>
            </Modal.Content>
          ) : (
            <Modal.Content scrollable={false} style={pickerBodyStyle} contentContainerStyle={pickerContentStyle}>
              <View style={{ flexShrink: 0, gap: 10 }}>
                {dialog === "space" && (
                  <View style={{ height: 36, borderWidth: 1, borderRadius: 8,
                    borderColor: spaceNameFocused ? colors.accent : colors.border, backgroundColor: colors.surface1 }}>
                    <TextInput value={spaceName} onChangeText={setSpaceName} accessibilityLabel={t("spaceName")}
                      placeholder={t("spaceName")} placeholderTextColor={colors.foregroundMuted}
                      selectionColor={colors.accent} maxLength={50} editable={!saving} underlineColorAndroid="transparent"
                      onFocus={() => setSpaceNameFocused(true)} onBlur={() => setSpaceNameFocused(false)}
                      style={[insetInputStyle, { flex: 1, paddingHorizontal: 10, paddingVertical: 0,
                        color: colors.foreground, fontSize: 13 }]} />
                  </View>
                )}
                <ProjectSearch theme={theme} value={projectSearch} onChangeText={setProjectSearch} />
                <HostTabs hosts={hosts} selectedHostId={pickerHostId} onSelect={setPickerHostId}
                  counts={countHostProjects(pickerProjects)} totalCount={pickerProjects.length} allFirst theme={theme} />
              </View>
              <FlatList data={pickerItems} keyExtractor={(item) => item.key}
                keyboardShouldPersistTaps="handled" style={pickerBodyStyle} contentContainerStyle={{ paddingBottom: 4 }}
                ListHeaderComponent={dialog === "space" ? (
                  <View style={{ gap: 6, marginBottom: 6 }}>
                    <Text style={{ color: colors.foregroundMuted }}>{t("spaceScope")}</Text>
                    <Text style={{ color: colors.foreground }}>{t("projects")}</Text>
                  </View>
                ) : undefined}
                ListEmptyComponent={<ProjectPickerEmpty theme={theme} searching={!!projectTerm}
                  host={pickerHostId === null ? undefined : hostLabels.get(pickerHostId) ?? pickerHostId}
                  count={pickerProjects.length} showAll={() => setPickerHostId(null)} />}
                renderItem={({ item }) => {
                  if (item.type === "hostHeader") return <ProjectGroupHeader item={item} theme={theme} />;
                  const { reference, edge } = item;
                  const selected = selectedProjectKeys.has(reference.key);
                  return <ProjectChoice reference={reference} theme={theme} selected={selected} showPath edge={edge}
                    disabled={saving || (dialog === "dock" && !selected && selectedProjects.length >= DOCK_LIMIT)}
                    onPress={() => setSelectedProjects((keys) => toggleKey(keys, reference.key))} />;
                }}
                ListFooterComponent={dialog === "space" ? (
                  <View style={{ gap: 6, marginTop: 10 }}>
                    <Text style={{ color: colors.foreground }}>{t("hosts")}</Text>
                    {hosts.length ? hosts.map((host) => (
                      <SettingsSwitch key={host.serverId} label={host.label} value={selectedHosts.includes(host.serverId)}
                        disabled={saving} onValueChange={() => setSelectedHosts((keys) => toggleKey(keys, host.serverId))} />
                    )) : <Text style={{ color: colors.foregroundMuted }}>{t("noHosts")}</Text>}
                  </View>
                ) : undefined} />
              {pickerFooter}
            </Modal.Content>
          )}
        </Modal>
      )}
    </View>
  );
}

type TitleModel = RpcOutput<typeof listTitleModelsRpc>["models"][number];

function modelSearchRank(model: TitleModel, term: string) {
  const name = model.modelLabel.toLowerCase();
  if (name.startsWith(term)) return 0;
  if (name.includes(term)) return 1;
  if (model.value.toLowerCase().includes(term) || model.providerLabel.toLowerCase().includes(term)) return 2;
  return -1;
}

function AutoTitleSection({ theme, prefixSwitch }: Pick<PluginSurfaceProps, "theme"> & { prefixSwitch: ReactNode }) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const settings = useSettings(autoTitleSettings);
  const listModels = useRpc(listTitleModelsRpc);
  const [models, setModels] = useState<TitleModel[] | null>(null);
  const [dialog, setDialog] = useState<"model" | "prompt" | null>(null);
  const [selectedModel, setSelectedModel] = useState("");
  const [modelSearch, setModelSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [prefixes, setPrefixes] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [focusedInput, setFocusedInput] = useState<"prefixes" | "prompt" | null>(null);
  const { colors } = theme;
  const { isLight, cardBg } = sidebarPalette(colors);

  useEffect(() => {
    let active = true;
    void listModels({}).then(({ models }) => {
      if (active) setModels(models);
    }).catch(() => {
      if (active) setModels([]);
    });
    return () => { active = false; };
  }, [listModels]);

  async function save(patch: Partial<AutoTitleSettings>) {
    if (settings.status !== "ready" || settings.saving) return false;
    const saved = await settings.save({ ...settings.values, ...patch }, settings.revision);
    if (!saved) toast.error(t("saveFailed"));
    return saved;
  }

  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("autoTitle")}>
        <SettingsCard>
          {prefixSwitch}
          {settings.status === "loading" ? <SettingsRow label={t("loadingSettings")} /> : (
            <SettingsAction label={t("settingsUnavailable")} actionLabel={t("reload")}
              onPress={() => void settings.reload()} />
          )}
        </SettingsCard>
      </SettingsSection>
    );
  }

  const { values, saving } = settings;
  const modelHint = values.provider
    ? models?.find(({ value }) => value === values.provider)?.label ?? values.provider
    : t("followWorkspaceModel");
  const providerOptions = new Map((models ?? []).map(({ provider, providerLabel }) => [provider, providerLabel]));
  const modelTerm = modelSearch.trim().toLowerCase();
  const matchingModels = (models ?? []).filter(({ provider }) => !providerFilter || provider === providerFilter);
  const modelChoices = modelTerm ? matchingModels
    .map((model) => ({ model, rank: modelSearchRank(model, modelTerm) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.model.modelLabel.localeCompare(b.model.modelLabel))
    .map(({ model }) => model)
    : matchingModels;
  const pickerModels = !modelTerm && !providerFilter
    ? [{ value: "", modelLabel: t("followWorkspaceModel"), providerLabel: "" }, ...modelChoices]
    : modelChoices;
  const defaults = getTitleDefaults(locale);
  const inputBox = (input: typeof focusedInput) => ({
    borderWidth: 1, borderRadius: 8, backgroundColor: colors.surface1,
    borderColor: focusedInput === input ? colors.accent : colors.border,
  });

  function fillPrompt(nextPrefixes: string, nextPrompt: string) {
    setPrefixes(nextPrefixes);
    setCustomPrompt(nextPrompt);
  }

  function closeDialog() {
    setFocusedInput(null);
    setDialog(null);
  }
  const inputStyle = [insetInputStyle, { color: colors.foreground, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 }];

  return (
    <SettingsSection title={t("autoTitle")}>
      <SettingsCard>
        {prefixSwitch}
        <SettingsSwitch label={t("autoTitleEnabled")} hint={t("autoTitleHint")} value={values.enabled}
          disabled={saving} onValueChange={(enabled) => void save({ enabled })} />
        <SettingsAction label={t("titleModel")} hint={modelHint} actionLabel={t("chooseModel")} disabled={saving}
          onPress={() => {
            setSelectedModel(values.provider);
            setModelSearch("");
            setProviderFilter("");
            setDialog("model");
          }} />
        <SettingsSwitch label={t("titleDisableThinking")} value={values.disableThinking}
          disabled={saving} onValueChange={(disableThinking) => void save({ disableThinking })} />
        <SettingsAction label={t("prefixesAndPrompt")} actionLabel={t("editTitlePrompt")} disabled={saving}
          onPress={() => {
            fillPrompt(values.prefixes.trim() ? values.prefixes : defaults.prefixes,
              values.customPrompt.trim() ? values.customPrompt : defaults.customPrompt);
            setDialog("prompt");
          }} />
      </SettingsCard>
      {dialog === "model" && (
        <Modal open title={t("chooseModel")} onOpenChange={(open) => { if (!open && !saving) closeDialog(); }}>
          <Modal.Content scrollable={false} style={pickerBodyStyle} contentContainerStyle={pickerContentStyle}>
            <ProjectSearch theme={theme} value={modelSearch} onChangeText={setModelSearch}
              placeholder={t("searchModels")} clearLabel={t("clearModelSearch")} />
            {providerOptions.size > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 6 }}>
                {[["", t("all")] as const, ...providerOptions].map(([provider, label]) => {
                  const selected = providerFilter === provider;
                  return (
                    <Pressable key={provider} accessibilityRole="button" accessibilityState={{ selected }}
                      accessibilityLabel={label} onPress={() => setProviderFilter(provider)}
                      style={({ pressed }) => ({
                        height: 34, maxWidth: 208, borderRadius: 7, paddingHorizontal: 8,
                        flexDirection: "row", alignItems: "center", borderWidth: 1,
                        borderColor: selected ? colors.accent : colors.border,
                        backgroundColor: pressed || (selected && !isLight) ? colors.surface2 : cardBg,
                      })}>
                      <Text numberOfLines={1} style={{ flexShrink: 1,
                        color: selected ? colors.accent : colors.foreground, fontSize: 11.5 }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            <FlatList data={pickerModels} keyExtractor={(item) => item.value} extraData={selectedModel}
              renderItem={({ item }) => (
                <ModelChoice theme={theme} label={item.modelLabel}
                  detail={item.value || t("followWorkspaceModelHint")} providerLabel={item.providerLabel}
                  selected={selectedModel === item.value} disabled={saving}
                  onPress={() => setSelectedModel(item.value)} />
              )}
              ListEmptyComponent={models !== null
                ? <Text style={{ color: colors.foregroundMuted }}>{t("noMatchingModels")}</Text> : undefined}
              ListFooterComponent={models === null
                ? <Text style={{ color: colors.foregroundMuted }}>{t("loadingModels")}</Text> : undefined}
              keyboardShouldPersistTaps="handled" style={pickerBodyStyle} contentContainerStyle={{ gap: 6 }} />
            <PickerFooter theme={theme}>
              <SidebarButton theme={theme} compact variant="secondary" label={t("cancel")} text={t("cancel")}
                disabled={saving} onPress={closeDialog} />
              <SidebarButton theme={theme} compact variant="primary" label={t("save")} text={t("save")}
                disabled={saving} onPress={async () => {
                  if (selectedModel === values.provider || await save({ provider: selectedModel })) closeDialog();
                }} />
            </PickerFooter>
          </Modal.Content>
        </Modal>
      )}
      {dialog === "prompt" && (
        <Modal open title={t("prefixesAndPrompt")} onOpenChange={(open) => { if (!open && !saving) closeDialog(); }}>
          <Modal.Content contentContainerStyle={pickerContentStyle}>
            <View style={{ gap: 5 }}>
              <Text style={{ color: colors.foreground }}>{t("customTitlePrefixes")}</Text>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("customTitlePrefixesHint")}</Text>
              <View style={inputBox("prefixes")}>
                <TextInput accessibilityLabel={t("customTitlePrefixes")} value={prefixes} onChangeText={setPrefixes}
                  editable={!saving} multiline selectionColor={colors.accent} underlineColorAndroid="transparent"
                  onFocus={() => setFocusedInput("prefixes")} onBlur={() => setFocusedInput(null)}
                  style={inputStyle} />
              </View>
            </View>
            <View style={{ gap: 5 }}>
              <Text style={{ color: colors.foreground }}>{t("customTitlePrompt")}</Text>
              <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("customTitlePromptHint")}</Text>
              <View style={inputBox("prompt")}>
                <TextInput accessibilityLabel={t("customTitlePrompt")} value={customPrompt} onChangeText={setCustomPrompt}
                  editable={!saving} multiline selectionColor={colors.accent} underlineColorAndroid="transparent"
                  onFocus={() => setFocusedInput("prompt")} onBlur={() => setFocusedInput(null)}
                  style={[inputStyle, { minHeight: 92, textAlignVertical: "top" }]} />
              </View>
            </View>
            <PickerFooter theme={theme}>
              <SidebarButton theme={theme} compact variant="secondary" label={t("resetTitleDefaults")}
                text={t("resetTitleDefaults")}
                disabled={saving || (prefixes === defaults.prefixes && customPrompt === defaults.customPrompt)}
                onPress={() => fillPrompt(defaults.prefixes, defaults.customPrompt)} />
              <SidebarButton theme={theme} compact variant="secondary" label={t("cancel")} text={t("cancel")}
                disabled={saving} onPress={closeDialog} />
              <SidebarButton theme={theme} compact variant="primary" label={t("save")} text={t("save")}
                disabled={saving} onPress={async () => {
                  if (await save(normalizeTitleOverrides({ prefixes, customPrompt }, defaults))) closeDialog();
                }} />
            </PickerFooter>
          </Modal.Content>
        </Modal>
      )}
    </SettingsSection>
  );
}
