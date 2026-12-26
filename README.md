# Dots Control Room

Follow an assignment from chat to its latest report. When a teammate finishes, the avatar, Inspector, Table, Kanban and Activity history agree on who is still working.

![Synthetic v44 Chat showing six release checks in progress, a headset mascot with three teammates on each side and the selected conversation’s Inspector.](docs/media/v44-chat.png)

**Template 0.4.0 · HTTP API 0.2.0 · MIT.** This release brings the v44 report views to the independent starter. All screenshots and the GIF come from its local synthetic demo. The template includes no hosted agent runtime.

## Run it locally

Use Node.js 24+ and npm. Clone the repository or use **Code → Download ZIP**, extract it and open a terminal in the folder containing `package.json`. No install or credentials are needed.

```sh
npm run demo:swarm
```

Open the printed **127.0.0.1** address. In **Release review**, send an invented message such as “Check the release and flag any blockers.” The first saved message starts a scripted six-agent review. Expand **Subagent activity**, choose an assignment, then open **Earlier reports**. Watch the count fall as reports arrive. Five checks finish and one remains blocked.

Try **Enter** or the send arrow. While the local reply is pending, type a follow-up. The input stays put, and the first reply leaves your new draft intact. Confirmation and errors appear in a floating notification. Use **Escape** or the close button to dismiss it. If a save is uncertain, refresh before retrying.

Use **Ctrl+C** to stop and discard the in-memory database. Restart for a fresh replay. For the smaller, untimed Keyboard review and Handoff notes examples, run `npm run dev` instead. **Keep both previews on loopback.** They supply a synthetic owner.

### Try Projects and model evidence locally

```sh
npm run demo:projects
```

Open the printed loopback address. Expand **Interface review**, **Help center** or **Release planning** to see two example chats per project. **Unassigned** holds new chats. **Archive** stays separate from the project folders and from historical agent checkpoints.

1. Look for **Model** under each chat title. Select **Keyboard review** and check its source and **Effort** in Summary. Expand each assignment to compare its own report. **Handoff notes** has no linked run or model evidence.
2. Use the **···** menu beside a project to rename it. Beside a chat, rename it, move it or toggle **Archive**. Reload to check the same selection and history. To restore a chat, open Archive and clear that checkbox.
3. Send an invented message in Keyboard review. The fixed local reply has no model observation, so the latest model and effort become **Unknown**. A model name typed into a message cannot populate either field.

All names, metadata and observations in this example are synthetic. No model runs. Each chat has a stable ID independent of its title. The catalog and edits exist only in the current preview process. Stop it to reset the demo. Hosted builds do not receive the catalog or an organization writer. The [local checks](docs/REPRODUCIBILITY.md) cover isolation, conflicts and access denial.

<details>
<summary>Play the 12-second synthetic walkthrough (GIF)</summary>

![Accelerated local run from Send and Waiting for reply through six, five and zero reported active, expanding an agent and prior reports, Table, Kanban and Activity history.](docs/media/v44-workflow.gif)

The playback is accelerated. Its timing does not measure a live agent. The stills below show the same example without motion.

</details>

<details>
<summary>Inspect the desktop tree, agent views and history</summary>

**Inspector** shows the latest state per assignment. The language check has a completed step, a blocker and a queued follow-up. The other five assignments remain independently expandable.

![Synthetic v44 desktop Inspector with the blocked language check expanded beside completed and in-progress checks.](docs/media/v44-tree.png)

**Agents → Workspace** follows one run with recent direct reports. Toggle **Table** and **Kanban** to see the same four active checks, one result and one blocker.

| Table | Kanban |
| --- | --- |
| ![Synthetic v44 table of six assignments with their most recent reports and local times.](docs/media/v44-agents-table.png) | ![Synthetic v44 Kanban grouping the same assignments into Done, In progress and Blocked lanes.](docs/media/v44-agents-kanban.png) |

**Activity history → Workspace** keeps the same run selected. Each update has its own timestamp. Earlier progress is labeled “Reported” once a newer update arrives.

![Synthetic v44 history with a glossary blocker, a keyboard result and earlier progress in the same run.](docs/media/v44-history.png)

</details>

<details>
<summary>See the mobile conversation and Inspector drawer</summary>

| Chat | Inspector |
| --- | --- |
| ![Synthetic mobile Chat with the release review and a collapsed activity summary above the composer.](docs/media/v44-mobile-chat.png) | ![Synthetic mobile Inspector showing six agents, a glossary blocker, subtasks and an earlier report.](docs/media/v44-mobile-inspector.png) |

</details>

## Which reports am I seeing?

Open **Agents** after sending the example. A linked chat starts on **Selected chat**. Switch to **Workspace**, open **Activity history** and compare the visible slots with the Inspector. Use **Checkpoints** to look up a coordinator snapshot. Return to **Chat** to see only that conversation’s assignments.

## What the starter includes

| Capability | Local demo | Owner-only hosted template |
| --- | --- | --- |
| Chat and history | Temporary SQLite data and fixed simulated replies | Create and list sessions in fresh D1. Sending is disabled. |
| Project folders, Archive and model evidence | Optional `demo:projects` example with per-chat and per-report metadata | No seeded catalog or project edits |
| Assignments and reports | Examples go through the bundled reporting API | Authorized checkpoints and ticket-scoped reports for up to six slots |
| Tree, Inspector, Table and Kanban | Follow one run or browse coordinator checkpoints | Workspace reads direct reports. Chat requires an explicit run link, which the generic chat API does not create. |
| Event start, receipts, warm follow-up | No native runtime or performance test | Optional [external MCP Events contract](docs/TRIGGERS.md#optional-v36-event-contract) only. No server, subscription or scheduler is installed. |
| Peers and files | `@coordinator` stays local. `@peer` is disabled. | No peer pairing, OpenBot delivery or file upload |

The [coordinator ordering contract](docs/COORDINATOR.md) includes a local test for confirmed launches, results, closure and reconnect. It requires no native runner.

The animated dots in Chat mean **waiting for a reply**. They do not show token streaming. Each companion represents one assigned slot with a recent running report.

**Using OpenBot?** [Copy the read-only OpenBot setup prompt](docs/TRIGGERS.md#openbot-quickstart) to check your own installation. A slot report alone cannot establish a bidirectional chat connection.

## Projects preview

- `npm run demo:projects` groups example chats by stable IDs. Rename a project, move a chat, or restore it from Archive. Each model label follows its own message or report.
- A local coordinator test checks message order and reconnect behavior. The hosted API and database schema stay unchanged.

## Changes in 0.4.0

- **Selected chat** follows only that conversation’s explicit run link. An unlinked chat shows no borrowed activity.
- **Workspace** shows one recent run, preferring one with active reports. The header, Inspector and board use the same slots. Switching between Agents and Activity history preserves your selection.
- **Checkpoints** keeps the coordinator’s snapshots and older reports available separately. Neither a coordinator nor an old snapshot adds to the running count.
- Reports age out after two minutes or when their reporting window ends. Missing or outdated evidence stays unknown. Zero active requires a current report for every slot. The Inspector still shows recorded results.
- The [previous v36 walkthrough](docs/media/v36-workflow.gif) remains available. Storage, permissions and HTTP routes are unchanged.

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
npm run lint
npm run build
npm test
npm run privacy
```

[GitHub Actions](.github/workflows/ci.yml) checks the exact pull request head and each push to `main` on Node 24. It scans a clean source export, checks JavaScript syntax, builds locally and tests the access controls with synthetic data. The [optional browser checks](docs/REPRODUCIBILITY.md) run separately.

- [Design](docs/DESIGN.md) · [Reproduce tests and captures](docs/REPRODUCIBILITY.md) · [Public release checks](docs/PUBLIC_RELEASE.md)
- [HTTP API](docs/API.md) · [OpenAPI](docs/openapi.yaml) · [Examples](docs/examples.md)
- [Data and migrations](docs/DATA.md) · [Security](docs/SECURITY.md) · [Integration options](docs/TRIGGERS.md)

The [MIT license](LICENSE) covers the template source. Private deployments and third-party trademarks are separate. Dots Control Room is independent of OpenAI and has no endorsement from OpenAI.
