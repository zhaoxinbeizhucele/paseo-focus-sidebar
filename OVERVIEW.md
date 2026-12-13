## What it does

Focus Sidebar replaces the workspace list with an optional dock for up to four projects, an inbox for work that needs attention, and expandable agent trees.

## How it works

The inbox collects requests for input, updates, failed tasks and workspaces you mark unread. In the default themes, it turns amber when any workspace needs input and green when the remaining items only need review. It disappears when empty.

Running and pinned workspaces stay near the top. Scroll past the Inbox or Live group to see a floating count. Select it to jump back to that group. The inbox shortcut briefly pulses when a new workspace enters the inbox, unless reduced motion is on.

The section after Today shows up to four workspaces from the last 3 days at first. You can switch it to yesterday or hide it. The rest of the recent window (7 days by default), older work and scheduled tasks start collapsed. Search includes older work without expanding those sections. You can switch to a project tree or filter by host, project or custom space. On desktop, hover over a project name under a workspace title or in a tree heading to see the full path. Click the path to copy it.

## Setup

Use Paseo 0.19.0 or later on both the app and daemon. Select **Settings → Sidebar → Sidebar view → Focus Sidebar**. The view follows the app language and supports English and Chinese. It uses Paseo's built-in capabilities and requires no additional tools or accounts.

In the plugin settings, pin projects or fill empty dock slots with recently active projects. You can also adjust the age cutoff, hide scheduled tasks, create spaces and choose whether clicking a multi-agent row expands the tree or opens the workspace. The inbox uses Orbit beam by default. Choose Top shimmer or Static highlight under **Inbox**. Mark a workspace as unread from its menu to bring it back into the inbox.

Automatic titles are off by default. Under **Titles & prefixes**, turn on **Generate prefixed titles for new workspaces** to use the first user prompt of a main agent. The workspace menu's **Generate title** action works independently and uses the latest text prompt from the most recently updated main agent. Both options require a configured model. You can follow the workspace model or choose another model on the host and customize the prefixes and prompt.

## Data & limits

The sidebar reads Paseo project, workspace and agent state. Sidebar preferences and up to 200 read and 200 unread markers stay on this device. Marking a workspace as read never dismisses a request for input. Agent trees follow parent links reported by the same host.

Archiving can stop running agents and delete a managed worktree. The sidebar checks for running agents in the workspace. For worktrees it also checks Git status. It asks for confirmation if it detects running agents, uncommitted changes, unpushed commits or unavailable Git status. Otherwise it archives immediately. Undoing an archive cannot resume a stopped turn.

Title generation reads the agent timeline and starts a background agent in a temporary directory on the host. The selected model receives up to 1,200 characters of one user message along with the title instructions and prefixes. The provider may process this text remotely and charge for the request. The plugin denies permission requests from the helper, archives it after use and writes a successful title to the workspace. Title settings are saved on the host.
