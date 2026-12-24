# Workspace design contract

**Template 0.3.1 · HTTP API 0.2.0.** Use the [shipped workspace](../ui/dashboard.html) for current layout and behavior. The [README gallery](../README.md) documents the v36 interface in 0.3.0.

## A conversation, not a status wall

- **Chat** opens first. The left rail holds navigation, search and recent chats. The centered header pairs a decorative local avatar with a title and an explicit mode label. The conversation scrolls above a fixed composer. An owner's bubble sits on the right; a coordinator's reply sits on the left. A textual author and local timestamp remain visible; don't make color carry attribution.
- **Inspector** describes the selected chat. Selecting a message shows its author, source and time. Activity requires an explicit session-to-run link; no link means “no run,” not the latest workspace run. The collapsed **Subagent activity** row separates assignments from updates. A coordinator summary is not a direct agent message. The assignment meter counts only slots whose highest-sequence direct report for this run says **done**. Missing reports are labeled; an unlinked chat has no progress meter. The adjacent roster lists the assignment and the latest reported state, not live presence.
- **Agents** offers Table and Kanban. **Activity history** preserves recorded evidence. Keep **Selected chat** distinct from **Workspace**, and a historical outcome distinct from current activity. A stale checkpoint is not a new failure or success.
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
- **Selected chat views.** Table displays one row per slot. Kanban groups those same rows by their last reported state. History keeps individual recorded updates. A report can outlive the activity indicator. The mobile Inspector preserves the same scope and restores focus on Escape.
