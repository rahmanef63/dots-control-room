# Dots Control Room

See what your Dot’s team reported, what is blocked, and what needs you next. **Chat** keeps the conversation and its run together. **Agents** shows who is working, blocked or waiting. **Activity history** preserves what was last reported, without mistaking an old update for current activity.

![Dark desktop Chat with a centered avatar, two synthetic exchanges in Keyboard review and the selected chat’s assignment progress.](docs/media/public-chat.png)

*The v29 interface with invented tasks. The two checks in this chat are marked complete because both assignees reported done, not because agents are connected now.*

## Try it in a minute

Use **Node.js 24+** with npm. Clone this repository, or select **Code → Download ZIP**. In the directory containing `package.json`, run:

```sh
npm run dev
```

Open the **127.0.0.1** address printed in the terminal. No npm install, API key or live Dot is needed. The loopback demo supplies a synthetic owner and keeps data in memory; stop it with Ctrl+C to discard changes. Do not expose its port.

1. In **Chat**, select **Keyboard review**. Expand **Subagent activity**: two assignments produced five updates. Open **Inspector → Activity** to see why the mobile drawer was first blocked and then marked done. Other chats do not inherit this run’s evidence. Start a new chat to try an explicitly simulated coordinator reply.
2. In **Agents**, switch between **Table** and **Kanban**. Select a slot to see its last report, evidence and next step. On desktop the Inspector stays in place and keeps its selected-chat scope even when the table shows the whole workspace.
3. In **Activity history**, compare the last recorded state with current activity. A stale checkpoint is **unknown**, not proof somebody finished or is idle.

<details>
<summary>Watch the local walkthrough: Chat → Inspector → Agents → History (GIF)</summary>

![Local demo: expand chat activity, open the reports and Summary, then switch between Agents Table, Kanban and Activity history.](docs/media/public-workflow.gif)

</details>

<details>
<summary>See four stills instead of the animation</summary>

**Mobile inspector.** [See the Summary drawer at full size](docs/media/public-inspector.png): four messages, no external delivery, and two assigned checks last reported done.

![Mobile Summary drawer for Keyboard review with both assigned checks marked done from their last direct reports.](docs/media/public-inspector.png)

**Agents.** Table and Kanban present the same workspace checkpoint, not separate runs.

| Table | Kanban |
| --- | --- |
| ![Workspace table with a coordinator and six synthetic agent slots.](docs/media/public-agents-table.png) | ![The same synthetic workspace checkpoint grouped by reported state in Kanban.](docs/media/public-agents-kanban.png) |

**Activity history.** Compare a direct agent report with a coordinator checkpoint.

![Activity history separating the example agent’s direct reports from the coordinator’s checkpoints.](docs/media/public-history.png)

</details>

<details>
<summary>Looking for the older v18 reporting board?</summary>

These are historical synthetic captures, not the current interface: [Table](docs/media/agents-table.png), [Kanban](docs/media/agents-kanban.png), [v18 walkthrough (GIF)](docs/media/agent-walkthrough.gif).

</details>

## What is actually connected?

| What you see | What it means |
| --- | --- |
| A checkpoint, completed step or next action | An authorized coordinator or assigned reporter supplied it. Inspect its timestamp and source; a dashboard label is not proof of a tool call. |
| A coordinator reply in the local demo | The loopback fixture returned it. No language model, live Dot or external app was called. On a private hosted install you can create an empty chat; the send route is disabled, not a working command inbox. |
| A peer in the mention picker | A name does not establish a connection. **@peer** is unpaired and cannot receive messages; **@coordinator** targets only the local simulation. No external peer, mailbox, scheduler or agent account comes with a clone. |
| An assignment or manual task | A record of intended work, not an instruction that spawns a subagent or grants permissions. One coordinator can track up to six agent slots. |

This release does not ship file attachments, a native MCP server, an external command queue or automatic wake. The [integration guide](docs/TRIGGERS.md) explains what a separate runner would have to prove before the UI could claim delivery.

**Using OpenBot?** [Copy the OpenBot setup prompt](docs/TRIGGERS.md#openbot-quickstart) to check what your own installation supports. Start read-only; a slot report is not a live chat connection.

## Host your own private instance

The source is public; the supported dashboard is **owner-only**. Follow [Setup](docs/SETUP.md) to create your own private Site, fresh D1 database and secure owner binding. Never point the local demo at a real account, expose its synthetic identity to the network, or publish your configured checkout. The existing [reporting API](docs/API.md) can accept a checkpoint from an authorized owner or a narrowly scoped report from an authorized agent. A live chat runner, peer relay or scheduler would need a separate integration; none is silently enabled on deploy.

```sh
npm test          # local Worker, UI and contract tests
npm run privacy   # check the source and approved media
npm run build     # package locally; does not deploy
```

## Reference

- [Setup & troubleshooting](docs/SETUP.md) · [Workspace design](docs/DESIGN.md) · [Reproduce local checks](docs/REPRODUCIBILITY.md)
- [HTTP API](docs/API.md) · [OpenAPI](docs/openapi.yaml) · [Synthetic curl examples](docs/examples.md)
- [Data & migrations](docs/DATA.md) · [Security](docs/SECURITY.md) · [Public-release checklist](docs/PUBLIC_RELEASE.md)

The [MIT license](LICENSE) covers the template source, not private dashboards or third-party trademarks. Dots Control Room is an independent project, not affiliated with or endorsed by OpenAI.
