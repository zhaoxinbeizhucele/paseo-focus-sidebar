import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { FocusSidebar } from "./client/focus-sidebar";
import { SettingsScreen } from "./client/settings-screen";
import { messages } from "./client/translations";

const SETTINGS_SCREEN_ID = "focus-sidebar";

export default function contribute(client: PluginClientContext) {
  const openSettings = () => client.openSettings(SETTINGS_SCREEN_ID);

  function SidebarView(props: PluginSidebarViewProps) {
    return <FocusSidebar {...props} openSettings={openSettings} />;
  }

  const removeSettings = client.addSettingsScreen({
    id: SETTINGS_SCREEN_ID,
    title: messages.message("settings"),
    icon: "PanelsTopLeft",
    Component: SettingsScreen,
  });
  const removeView = client.addSidebarView({
    id: "focus-sidebar",
    title: messages.message("title"),
    description: messages.message("description"),
    Component: SidebarView,
  });

  return async () => {
    await removeView();
    await removeSettings();
  };
}
