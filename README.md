# <img src="assets/icon.png" width="40" height="40" align="middle" alt=""> Focus Sidebar for Paseo

[中文介绍](OVERVIEW.zh-CN.md) · [Features and data access](OVERVIEW.md)

See which workspaces need a reply, which agents are still running, and where their subtasks belong. Pin up to four projects at the top, or switch to a project tree when you want to browse by repository.

<p>
  <img src="assets/sidebar-en.png" width="30%" alt="Green inbox with two updates to review and an expanded agent tree">
  <img src="assets/waiting-zh.png" width="30%" alt="深色主题中，等待输入的任务让收件箱变为琥珀色">
  <img src="assets/shortcuts-en.png" width="34%" alt="Floating Inbox and Live shortcuts above the scrolled workspace list">
</p>

These previews use sample data. In the default themes, the inbox is green when there are updates to review and turns amber when any workspace needs input. An empty inbox disappears.

## Install

Use Paseo 0.19.0 or later on the app and daemon. Enable plugins under **Settings → Plugins** on the host where you want to use the sidebar. Paseo runs plugins as trusted code. Review the [data access details](OVERVIEW.md#data--limits) before installing.

```sh
paseo plugin add git:zhaoxinbeizhucele/paseo-focus-sidebar
```

Choose **Settings → Sidebar → Sidebar view → Focus Sidebar**. To switch back, select the default view in the same menu.

中文界面下，在目标主机的“设置 → 插件”中启用插件，执行上面的安装命令，再到“设置 → 侧边栏 → 侧边栏视图”选择“专注侧栏”。[查看设置与数据说明](OVERVIEW.zh-CN.md)

## Using the sidebar

- **Inbox** collects workspaces that need input or attention, failed tasks and items you mark unread. **Mark all read** keeps requests for input visible.
- **Quick navigation** appears as you scroll past the Inbox and Live groups. Select a floating count to jump back to that group. Search and the project tree have their own layouts.
- **Project dock** starts hidden. Pin projects in the plugin settings or enable autofill. Select a project to filter the list. Select it again to clear the filter.
- **Agent trees** expand when you click a workspace with multiple agents. Select an agent to open its conversation.
- **Search** finds workspaces even in collapsed groups. Use spaces to combine projects across hosts.
- **Folder paths** appear when you hover over the project name under a workspace title or in a project tree heading. Click the path to copy it.
- **Archive** can stop running agents and remove a managed worktree. The sidebar asks for confirmation if it detects running agents, uncommitted changes, unpushed commits or unavailable Git status for a worktree. Otherwise it archives immediately.
- **Titles** are optional. Automatic generation is off by default. Choosing **Generate title** manually also sends up to 1,200 characters of a user prompt to the configured model and can incur provider charges.

## Local development

From a checkout on the daemon host, install development dependencies and check both TypeScript entry points.

```sh
npm ci
npm run typecheck
paseo plugin install /absolute/path/to/paseo-focus-sidebar
```

After editing the local checkout, run `npm run typecheck` and `paseo plugin reload paseo-focus-sidebar`. Check the status with `paseo plugin ls paseo-focus-sidebar`. Paseo compiles the plugin directly from source.

## License

[MIT](LICENSE)
