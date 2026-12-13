import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  autoTitleSettings, generateTitleRpc, listTitleModelsRpc, parseWorkspaceTitle, type GenerateTitleError,
} from "./shared/auto-title";
import {
  findMainAgent, generateWorkspaceTitle, HELPER_KEY, isActiveWorkspace, listTitleModels,
  readFirstUserMessage, readLatestUserMessage, TITLED_KEY,
} from "./server/auto-title";

function logTitleError(err: unknown) {
  const reason = err instanceof Error ? err.message : String(err);
  console.error("[focus-sidebar] generate-title error:", reason.replace(/\s+/g, " ").slice(0, 240));
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(autoTitleSettings);
  const inFlightWorkspaces = new Set<string>();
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

  const removePermission = server.addHook("agent.permission.before", async ({ agent, request }, { paseo }) => {
    if (agent.metadata?.[HELPER_KEY] !== true) return;
    await paseo.agents.ref(agent.id).respondToPermission({
      requestId: request.id,
      response: { behavior: "deny", interrupt: true },
    }).catch(() => {});
  });

  const removeTurn = server.addHook("agent.turn.before", async ({ agent, turnId }, { paseo }) => {
    if (agent.background || agent.parentAgentId || agent.metadata?.[HELPER_KEY] === true) return;
    const workspaceId = agent.workspaceId;
    if (!workspaceId || inFlightWorkspaces.has(workspaceId)) return;

    // Reserve synchronously and detach from the user turn. Never propagate errors or log prompts.
    inFlightWorkspaces.add(workspaceId);
    void (async () => {
      try {
        const current = await settings.read();
        if (current.status !== "ready" || !current.values.enabled || stopped) return;
        const workspace = paseo.workspaces.ref(workspaceId);
        const initial = await workspace.refresh();
        if (!isActiveWorkspace(initial) || initial.metadata?.[TITLED_KEY] === true) return;
        if (initial.title && parseWorkspaceTitle(initial.title, true).tag !== null) {
          await workspace.setMetadata({ [TITLED_KEY]: true });
          return;
        }

        const main = paseo.agents.ref(agent.id);
        const message = await readFirstUserMessage(main, turnId);
        if (!message || stopped) return;
        const title = await generateWorkspaceTitle(paseo, workspaceId, main, message, current.values);
        if (!title || stopped) return;

        const after = await workspace.refresh();
        if (!isActiveWorkspace(after) || after.title !== initial.title || after.metadata?.[TITLED_KEY] === true) return;
        await workspace.setTitle(title);
        await workspace.setMetadata({ [TITLED_KEY]: true });
      } catch (err) {
        // Auto-title is optional and must never interrupt a conversation.
        logTitleError(err);
      } finally {
        inFlightWorkspaces.delete(workspaceId);
      }
    })();
  });

  return () => {
    stopped = true;
    removeTurn();
    removePermission();
  };
}
