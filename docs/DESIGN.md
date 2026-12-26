# Workspace design contract

**Template 0.4.0 · HTTP API 0.2.0.** Use the [shipped workspace](../ui/dashboard.html) for current layout and behavior. The [README gallery](../README.md) documents the v44 report views in the local synthetic demo.

## A conversation, not a status wall

- **Chat** opens first. The left rail holds navigation, search and recent chats. The centered header pairs a decorative local avatar with a title and an explicit mode label. The conversation scrolls above a fixed composer. An owner's bubble sits on the right; a coordinator's reply sits on the left. A textual author and local timestamp remain visible; don't make color carry attribution.
- **Inspector** follows the visible scope. In Chat, select a message to inspect its author, source and time. The collapsed **Subagent activity** row separates assignments from updates. The progress meter counts the latest recorded **done** reports per assigned slot. A chat without a run link has no assignment meter.
- **Agents** and **Activity history** share three choices. **Selected chat** requires an explicit link. **Workspace** follows one run with direct reports. **Checkpoints** shows coordinator snapshots and the separate report browser. Browsing a historical run cannot change current activity.
- **Files** is an explicit empty state, not an uploader. The local coordinator is a simulation; the optional peer is unpaired. A visible avatar, send button or receipt is not a claim of live delivery.

## Layout and visual tokens

| Element | Shipped values |
| --- | --- |
| Desktop shell | At 1100 CSS px and above: 246 px left rail (64 px collapsed), flexible conversation, 338 px initial inspector, adjustable from 292 to 460 px. The inspector is available across all three tabs and can be closed; it remains scoped to the selected chat. Chat measure: 820 px, with fluid side padding. |
| Narrow screens | At 1099 px and below: main content fills the viewport. Navigation and inspector become separate overlays; don't squeeze all three panes side by side. At 420 px and below, feed/composer side padding is 12 px. |
| Type and spacing | System sans-serif; message text 17 px with 1.48 line height. Message bubbles use 10 × 16 px padding, 20 px corners, max 88% of the text column. Composer min-height: 54 px. Main icon, attachment and send buttons: 44 px. |
| Authorship and focus | Tokens `--workspace-owner-bg` and `--workspace-owner-ink` tint the owner bubble. Agent and peer tokens are separate from success, blocked or current state colors. Light focus: `#1553bb`; dark focus: `#a3c7ff`. |
| Preferences | Dark for first use. Light and System remain available; a saved selection wins. Labels in English and Bahasa Indonesia, and viewer-local timestamps. Respect reduced motion. Keep visible text for unavailable or uncertain states. |

## Before changing a component

Check a linked and an unlinked session. Open/close a narrow-screen drawer with the keyboard and confirm focus returns to the triggering control. Verify that a long message wraps, the composer remains available, an unavailable action stays clearly disabled, and no drawer creates page-level horizontal scroll. Inspect both themes; do not claim accessibility compliance based only on screenshots. See the [local regression checks](REPRODUCIBILITY.md#verify-the-public-workspace).

Update captures only from the [synthetic fixture](../scripts/demo-fixture.mjs) after the UI change, with reviewed still alternatives to the GIF. Never use a private screenshot, actual owner message, third-party chat, connection detail or copied session data to demonstrate a feature.

## Interaction rules

- **Composer.** Reserve space for the keyboard hint. Keep the input focused during a send. Put progress in the thread and float feedback outside the input layout. Successful saves use a polite status. Errors use a persistent alert with a close control. Dismissing a notice does not clear the draft.
- **Retry.** Match a local owner message and its simulated reply to the original session, request key and text. Only clear the original draft if its raw value still matches. Keep the key in memory on an uncertain response. Clear private state on lost access.
- **Focus.** React to input focus, a fresh tap or a conversation click with a short nod. Skip it when motion is paused or reduced, the tab is hidden, the device is offline or access has been denied. Activation sends no draft and does not change agent status.

- **Chat scope.** Use only the selected session’s explicit run ID and the highest direct report sequence for each assigned slot. Count distinct slots with a running report at most two minutes old and an unexpired run. Never combine the count with a separate workspace checkpoint. The hosted starter has no command-run transport. An external adapter must also verify owner, session, command, origin and run before projecting any activity.
- **Presence.** Render the original inline SVG portrait with a pink headset character and up to six mint companions. Fill from the center out, alternating sides. Five appear as three left and two right. Finished and blocked slots leave the group. Missing or expired evidence remains neutral. An offline browser gets the sleeping pose. No part of the drawing establishes a network connection. Artwork gradients stay fixed across themes.
- **Tree.** A native disclosure per slot shows its task, latest reported state, local timestamp and subtasks. A second disclosure preserves earlier reports. Chat and Inspector branches expand independently. On user activation, reveal the opened content inside its own pane. Keep the focused summary, scroll position and open branches through updates. Clear old evidence and selection on denial. Respect reduced motion and pause on hidden tabs.
- **Feedback.** Show Sending and then Waiting for reply while a local submit is unresolved. The dots are a waiting indicator. Only the optional loopback fixture can display Queued for its own scheduled example. Assignment alone is not a running report.
- **Current reports.** Use one run for the avatar, Inspector, Table, Kanban and Activity history. The highest sequence wins per slot. Only direct, recent running reports count. Preserve the last label and local time when a report expires. Zero requires known state for every slot. If some are uncertain, show the number of confirmed running slots alongside the uncertain count or show unknown if none are confirmed.
- **Run choice.** Prefer a run with current running evidence, then one with other current reports, then historical evidence. Break ties using the latest report, creation time and stable ID. Never sum runs or count a coordinator. A newer sequence may revise a result under this HTTP API. Ignore duplicate events, reject conflicting or regressed snapshots, and reread a cached candidate before promoting it.
- **Presentation.** Table has one row per assignment. Kanban groups those same rows by current state, with last-known labels under Unknown. History keeps individual reports newest first, marking previous states as recorded. The mobile Inspector follows the active scope and returns focus on Escape.

## Optional project catalog

On loopback, `demo:projects` adds a collapsible list to the existing conversations rail. Show project and chat counts separately from agent activity. Saved, empty and archived describe chat storage only. Search a project name or a chat title. Keep Unassigned and Archive independent of the historical report browser. An edit dialog is keyed by ID and expected revision. Losing access clears the dialog and selection.

Each session row shows the model from its latest message or Unknown. Summary labels the synthetic source, local timestamp, model and effort. Use separate model and effort fields for each observed agent report in the expandable tree, Table, Kanban and Activity history. No fallback to the coordinator, a sibling slot or a prior message is permitted.
