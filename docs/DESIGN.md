# Workspace design contract

**Interface generation: v29. Template and HTTP API: 0.2.0.** These numbers describe different things. The implementation is [the shipped workspace](../ui/dashboard.html); the [README gallery](../README.md) is a set of locally captured examples, not a second implementation.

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

Check a linked and an unlinked session. Open/close a narrow-screen drawer with the keyboard and confirm focus returns to the triggering control. Verify that a long message wraps, the composer remains available, an unavailable action stays clearly disabled, and no drawer creates page-level horizontal scroll. Inspect both themes; do not claim accessibility compliance based only on screenshots. See the [local regression checks](REPRODUCIBILITY.md#verify-the-public-v29-workspace).

Update captures only from the [synthetic fixture](../scripts/demo-fixture.mjs) after the UI change, with reviewed still alternatives to the GIF. Never use a private screenshot, actual owner message, third-party chat, connection detail or copied session data to demonstrate a feature.
