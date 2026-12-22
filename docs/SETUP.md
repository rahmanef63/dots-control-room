# Set up a private Dots Control Room

Copy this prompt into a session with access to your approved template source. Keep account identifiers and credentials out of the prompt.

```text
Create and deploy one new owner-only ChatGPT Site in my account from the Dots Control Room template. Leave existing Sites, repositories, data, memberships and billing unchanged.

Read README.md, docs/API.md, docs/DATA.md and docs/SECURITY.md. On the clean template, use Node.js 24+ to run npm test and npm run privacy. If private Sites, fresh D1 or secure runtime configuration is unavailable, explain the gap and offer npm run dev on loopback only. Keep hosting pending.

Copy only approved source into the new Site checkout. Exclude Git history, dist, instance configuration, data and credentials. Create .openai/hosting.json from the example with the new Sites project ID and a fresh D1 binding named DB. Use the Worker ES module, env.DB and ordered drizzle migrations. Omit static hosting and R2. Run npm test and npm run build:hosted. Verify the Worker, manifest and migrations before private deployment.

Use the owner's authenticated /api/whoami response to set OWNER_SITE_USER_ID securely. If I must do this, explain how without asking for the value in chat. Trust identity only through private Sites ingress. Keep ENABLE_SCOPED_REPORTS off. Verify that only the owner can read the dashboard and that initial status is empty. Keep synthetic write tests local unless I authorize persistent test records.

Check the English default, Bahasa Indonesia, theme, local time, matching Table and Kanban views, stale status and History > Debug log. List local results, completed hosted checks and blockers separately. Exclude tickets, identifiers, raw logs, transcripts and private reasoning.

Do not launch agents or connect reporters during setup. For any separately authorized agent run, select the highest effort offered for that account and model, preferring Max. GPT-6.2 Astra with Max is only an example when the host explicitly offers that combination. If no effort selector exists, leave the host default. Report model and effort only from confirmed runtime evidence.

For MCP metadata, use a done report step labeled "MCP used" or "MCP available" (Indonesian "MCP digunakan" or "MCP tersedia"). Put only recognized comma-separated names in result, such as "GitHub, Google Drive". Record actual calls separately from available tools. Omit unknowns.
```
