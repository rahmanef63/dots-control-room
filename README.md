# Dots Control Room

Open a chat, see which assignments have a report, and follow a blocker down to the next step. The Inspector keeps the selected conversation in view while you switch to Table, Kanban or Activity history.

![Synthetic v36 Chat showing six release checks in progress, a headset mascot with three teammates on each side and the selected conversation’s Inspector.](docs/media/v36-chat.png)

**Template 0.3.1 · HTTP API 0.2.0 · MIT.** This independent starter includes a local simulator. The gallery shows the v36 interface from 0.3.0 with synthetic messages, tasks and reports. The current composer and Inspector include the refinements below.

## Run it locally

Use Node.js 24+ and npm. Clone the repository or use **Code → Download ZIP**, extract it and open a terminal in the folder containing `package.json`. No install or credentials are needed.

```sh
npm run demo:swarm
```

Open the printed **127.0.0.1** address. In **Release review**, send an invented message such as “Check the release and flag any blockers.” The first saved message starts a scripted six-agent review. Expand **Subagent activity**, choose an assignment, then open **Earlier reports**. Watch the count fall as reports arrive. Five checks finish and one remains blocked.

Try **Enter** or the send arrow. While the local reply is pending, type a follow-up. The input stays put, and the first reply leaves your new draft intact. Confirmation and errors appear in a floating notification. Use **Escape** or the close button to dismiss it. If a save is uncertain, refresh before retrying.

Use **Ctrl+C** to stop and discard the in-memory database. Restart for a fresh replay. For the smaller, untimed Keyboard review and Handoff notes examples, run `npm run dev` instead. **Keep both previews on loopback.** They supply a synthetic owner.

<details>
<summary>Play the 12-second synthetic walkthrough (GIF)</summary>

![Accelerated local run from Send and Waiting for reply through six, five and zero reported active, expanding an agent and prior reports, Table, Kanban and Activity history.](docs/media/v36-workflow.gif)

The playback is accelerated. Its timing does not measure a live agent. The stills below show the same example without motion.

</details>

<details>
<summary>Inspect the desktop tree, agent views and history</summary>

**Inspector** shows the latest state per assignment. The language check has a completed step, a blocker and a queued follow-up. The other five assignments remain independently expandable.

![Synthetic v36 desktop Inspector with the blocked language check expanded beside completed and in-progress checks.](docs/media/v36-tree.png)

**Agents → Selected chat** uses one run for both views. **Workspace** shows the separate coordinator checkpoint.

| Table | Kanban |
| --- | --- |
| ![Synthetic v36 table of six assignments with their most recent reports and local times.](docs/media/v36-agents-table.png) | ![Synthetic v36 Kanban grouping the same assignments into Done, In progress and Blocked lanes.](docs/media/v36-agents-kanban.png) |

**Activity history → Selected chat** lists the actual recorded updates, newest first. More than one update can belong to a single assignment.

![Synthetic v36 history with a glossary blocker, a keyboard result and earlier progress in the same run.](docs/media/v36-history.png)

</details>

<details>
<summary>See the mobile conversation and Inspector drawer</summary>

| Chat | Inspector |
| --- | --- |
| ![Synthetic mobile Chat with the release review and a collapsed activity summary above the composer.](docs/media/v36-mobile-chat.png) | ![Synthetic mobile Inspector showing six agents, a glossary blocker, subtasks and an earlier report.](docs/media/v36-mobile-inspector.png) |

</details>

## What the starter includes

| Capability | Local demo | Owner-only hosted template |
| --- | --- | --- |
| Chat and history | Temporary SQLite data and fixed simulated replies | Create and list sessions in fresh D1. Sending is disabled. |
| Assignments and reports | Examples go through the bundled reporting API | Authorized checkpoints and ticket-scoped reports for up to six slots |
| Tree, Inspector, Table and Kanban | Select a linked example or a workspace checkpoint | Requires a stored link to show run evidence in a chat. The generic chat API does not create that link. |
| Event start, receipts, warm follow-up | No native runtime or performance test | Optional [external MCP Events contract](docs/TRIGGERS.md#optional-v36-event-contract) only. No server, subscription or scheduler is installed. |
| Peers and files | `@coordinator` stays local. `@peer` is disabled. | No peer pairing, OpenBot delivery or file upload |

The animated dots by the composer mean **waiting for a reply**. They do not show token streaming. The headset’s companions count recent running reports for this chat only. A missing or expired report leaves activity unknown. Open the tree to read what was last recorded.

**Using OpenBot?** [Copy the read-only OpenBot setup prompt](docs/TRIGGERS.md#openbot-quickstart) to check your own installation. A slot report alone cannot establish a bidirectional chat connection.

## Changes in 0.3.1

- The input keeps its position and focus when you send. A pending turn shows its progress inside the conversation. The keyboard hint stays unchanged.
- The Inspector shows a single summary per assignment. Expand a row for its steps and earlier reports. Session switches keep drafts separate.
- Tapping the input, opening a conversation or clicking the thread cues the local avatar. The gesture respects reduced motion and leaves reported activity unchanged. Only the optional external receiver can provide [warm follow-up](docs/TRIGGERS.md#optional-v36-event-contract).
- The local demo checks both messages in a saved pair before clearing a draft. Repeating an unconfirmed send reuses its key in this tab. The HTTP API, storage schema and hosted permissions are unchanged.

## Changes in 0.3.0

- Added the opt-in six-agent replay and the v36 chat tree with subtasks, prior reports, automatic reveal and reduced motion.
- Kept the original quickstart, Worker routes, owner gate, HTTP API version and migrations. No database upgrade is required.
- Published the v36 gallery with synthetic captures from 0.3.0. Historical [v29 chat](docs/media/public-chat.png) and [v18 table](docs/media/agents-table.png) remain available.

## Host and verify

Use [Setup](docs/SETUP.md) for a **new private instance**, a fresh D1 database and a secure owner binding. Keep the configured checkout private. Publishing this starter does not deploy a dashboard.

```sh
npm test
npm run privacy
npm run build
```

- [Design](docs/DESIGN.md) · [Reproduce tests and captures](docs/REPRODUCIBILITY.md) · [Public release checks](docs/PUBLIC_RELEASE.md)
- [HTTP API](docs/API.md) · [OpenAPI](docs/openapi.yaml) · [Examples](docs/examples.md)
- [Data and migrations](docs/DATA.md) · [Security](docs/SECURITY.md) · [Integration options](docs/TRIGGERS.md)

The [MIT license](LICENSE) covers the template source. Private deployments and third-party trademarks are separate. Dots Control Room is independent of OpenAI and has no endorsement from OpenAI.
