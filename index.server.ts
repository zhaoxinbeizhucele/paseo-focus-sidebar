import type { PluginHookAgent, PluginServerContext } from "@getpaseo/plugin/server";
import {
  autoTitleSettings, generateTitleRpc, listTitleModelsRpc, parseWorkspaceTitle, type GenerateTitleError,
} from "./shared/auto-title";
import {
  derivePromptTitle, findMainAgent, generateWorkspaceTitle, HELPER_KEY, isActiveWorkspace, listTitleModels,
  quotePromptTitle, readFirstUserMessage, readLatestUserMessage, TITLED_KEY,
} from "./server/auto-title";

const CREATE_PLACEHOLDER_KEY = "focus-sidebar.createTitlePlaceholder";
const FIRST_QUESTION_KEY = "focus-sidebar.firstQuestion";

function mainWorkspaceId(agent: PluginHookAgent) {
  if (agent.background || agent.parentAgentId || agent.metadata?.[HELPER_KEY] === true) return null;
  return agent.workspaceId;
}

function firstQuestionTicket(workspaceId: string, agentId: string) {
  // Bind to both IDs so copying agent metadata cannot transfer eligibility.
  return workspaceId + "/" + agentId;
}

function logTitleError(err: unknown) {
  const reason = err instanceof Error ? err.message : String(err);
  console.error("[focus-sidebar] generate-title error:", reason.replace(/\s+/g, " ").slice(0, 240));
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(autoTitleSettings);
  const inFlightWorkspaces = new Set<string>();
  const observedWorkspaces = new Map<string, { agentId: string; persisted: Promise<void> } | null>();
  const consumingTickets = new Set<string>();
  let stopped = false;

  server.handle(listTitleModelsRpc, (_, { paseo }) => listTitleModels(paseo));
  server.handle(generateTitleRpc, async ({ workspaceId }, { paseo }) => {
    const fail = (error: GenerateTitleError) => ({ title: null, error });
    if (inFlightWorkspaces.has(workspaceId)) return fail("busy");
    inFlightWorkspaces.add(workspaceId);
    try {
      const current = await settings.read();
      if (current.status !== "ready") return fail("settings");
      const workspace = paseo.workspaces.ref(workspaceId);
      if (!isActiveWorkspace(await workspace.refresh())) return fail("workspace");

      const agent = await findMainAgent(paseo, workspaceId);
      if (!agent) return fail("noAgent");
      const message = await readLatestUserMessage(agent);
      if (!message) return fail("noMessage");
      const title = await generateWorkspaceTitle(paseo, workspaceId, agent, message, current.values);
      if (!title) return fail("invalidTitle");
      if (stopped || !isActiveWorkspace(await workspace.refresh())) return fail("workspace");

      await workspace.setTitle(title);
      return { title, error: null };
    } catch (err) {
      logTitleError(err);
      return fail("generation");
    } finally {
      inFlightWorkspaces.delete(workspaceId);
    }
  });

  const removeCreate = server.addHook("workspace.create.before", async ({ request }) => {
    // New Workspace submits its first chat message with the explicit create request.
    // Leave named, empty (no submitted text), and potentially inherited background workspaces alone.
    if (request.title?.trim() || request.background || request.callerAgentId) return;
    const promptTitle = derivePromptTitle(request.firstAgentContext?.prompt);
    if (!promptTitle || promptTitle !== derivePromptTitle(request.agent?.initialPrompt) ||
        parseWorkspaceTitle(promptTitle, true).tag !== null) return;

    const current = await settings.read().catch(() => null);
    if (current?.status !== "ready" || !current.values.enabled || stopped) return;
    return {
      ...request,
      title: quotePromptTitle(promptTitle),
      metadata: { ...request.metadata, [CREATE_PLACEHOLDER_KEY]: true },
    };
  });

  // Only a workspace whose creation we observed can grant a ticket. A legacy
  // workspace's visible agents cannot prove there was never an earlier session.
  const removeWorkspaceCreated = server.addHook("workspace.create.after", async ({ workspace }) => {
    if (!stopped && !workspace.archivedAt) observedWorkspaces.set(workspace.id, null);
  });

  const removeWorkspaceArchived = server.addHook("workspace.archive.after", async ({ workspace }) => {
    observedWorkspaces.delete(workspace.id);
  });

  // Provider-session import does not emit agent.create.after. If it would be
  // the first main, leave the workspace to manual naming rather than promote a later session.
  const removeAgentOpening = server.addHook("agent.open.before", async ({ request }) => {
    if (request.reason !== "import" || !request.workspaceId || request.background ||
        request.labels["paseo.parent-agent-id"]?.trim() || request.metadata[HELPER_KEY] === true) return;
    if (observedWorkspaces.get(request.workspaceId) === null) observedWorkspaces.delete(request.workspaceId);
  });

  const removeAgentCreated = server.addHook("agent.create.after", async ({ agent }, { paseo }) => {
    const workspaceId = mainWorkspaceId(agent);
    if (stopped || !workspaceId || observedWorkspaces.get(workspaceId) !== null) return;
    // Claim synchronously and keep the ID until the first turn. A queued turn
    // notification's snapshot may not carry the ticket even after it is saved.
    const persisted = paseo.agents.ref(agent.id).setMetadata({
      [FIRST_QUESTION_KEY]: firstQuestionTicket(workspaceId, agent.id),
    });
    observedWorkspaces.set(workspaceId, { agentId: agent.id, persisted });
    try {
      await persisted;
    } catch (err) {
      observedWorkspaces.delete(workspaceId);
      logTitleError(err);
    }
  });

  const removePermission = server.addHook("agent.permission.before", async ({ agent, request }, { paseo }) => {
    if (agent.metadata?.[HELPER_KEY] !== true) return;
    await paseo.agents.ref(agent.id).respondToPermission({
      requestId: request.id,
      response: { behavior: "deny", interrupt: true },
    }).catch(() => {});
  });

  const removeTurn = server.addHook("agent.turn.before", async ({ agent, turnId }, { paseo }) => {
    const workspaceId = mainWorkspaceId(agent);
    if (stopped || !workspaceId) return;
    const observed = observedWorkspaces.get(workspaceId);
    const persisted = observed?.agentId === agent.id ? observed.persisted : undefined;
    const ticket = firstQuestionTicket(workspaceId, agent.id);
    if (!persisted && agent.metadata?.[FIRST_QUESTION_KEY] !== ticket) return;
    if (consumingTickets.has(agent.id)) return;
    if (persisted) observedWorkspaces.delete(workspaceId);
    consumingTickets.add(agent.id);

    // Reserve before awaiting anything. A manual RPC already in flight wins,
    // but does not leave a ticket that can retry on a later turn.
    const busy = inFlightWorkspaces.has(workspaceId);
    if (!busy) inFlightWorkspaces.add(workspaceId);
    void (async () => {
      try {
        const settingsAtStart = busy ? null : settings.read().catch(() => null);
        await persisted;
        if (stopped) return;
        const main = paseo.agents.ref(agent.id);
        const snapshot = (await main.refresh())?.agent;
        if (stopped || !snapshot || snapshot.archivedAt || snapshot.workspaceId !== workspaceId ||
            snapshot.metadata?.[FIRST_QUESTION_KEY] !== ticket) return;

        // Consume before reading history or checking settings/model/title. Failure,
        // disabled settings, or a user-set title must not make this eligible again.
        await main.setMetadata({ [FIRST_QUESTION_KEY]: null });
        const current = await settingsAtStart;
        if (current?.status !== "ready" || !current.values.enabled || stopped) return;

        const message = await readFirstUserMessage(main, turnId);
        if (!message || stopped) return;

        const workspace = paseo.workspaces.ref(workspaceId);
        const initial = await workspace.refresh();
        if (stopped || !isActiveWorkspace(initial) || initial.metadata?.[TITLED_KEY] === true) return;
        if (initial.title && parseWorkspaceTitle(initial.title, true).tag !== null) {
          await workspace.setMetadata({ [TITLED_KEY]: true });
          return;
        }

        const promptTitle = derivePromptTitle(message);
        const placeholder = promptTitle && quotePromptTitle(promptTitle);
        const createdWithPlaceholder = initial.title === placeholder && initial.metadata?.[CREATE_PLACEHOLDER_KEY] === true;
        let expectedTitle = initial.title;
        if (placeholder && initial.title === promptTitle) {
          // Implicit creation bypasses workspace.create.before. Keep only the summary
          // already visible; Paseo's native updater will no longer treat it as provisional.
          await workspace.setTitle(placeholder);
          expectedTitle = placeholder;
        } else if (initial.title && !createdWithPlaceholder) {
          // A custom title or an already-written native result has no public provenance.
          return;
        }
        // An empty title can receive a model result, but never a raw prompt placeholder.

        if (stopped) return;
        const title = await generateWorkspaceTitle(paseo, workspaceId, main, message, current.values);
        if (!title || stopped) return;
        const latest = await settings.read();
        if (latest.status !== "ready" || !latest.values.enabled || stopped) return;

        const after = await workspace.refresh();
        if (stopped || !isActiveWorkspace(after) || after.title !== expectedTitle ||
            after.metadata?.[TITLED_KEY] === true) return;
        await workspace.setTitle(title);
        await workspace.setMetadata({ [TITLED_KEY]: true, [CREATE_PLACEHOLDER_KEY]: null });
      } catch (err) {
        // Auto-title is optional and must never interrupt a conversation.
        logTitleError(err);
      } finally {
        consumingTickets.delete(agent.id);
        if (!busy) inFlightWorkspaces.delete(workspaceId);
      }
    })();
  });

  return () => {
    stopped = true;
    removeCreate();
    removeWorkspaceCreated();
    removeWorkspaceArchived();
    removeAgentOpening();
    removeAgentCreated();
    removeTurn();
    removePermission();
  };
}
