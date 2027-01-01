<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- The original AtentAI React app lives in `src/legacy/` and renders client-only via `src/components/LegacyShell.tsx`; keep it isolated so SSR never imports browser-only code.
- Former Supabase Edge Functions run as TanStack server routes through `src/routes/api/public/fn/$.ts` → `src/server/edge/*` (with `_shim.ts` providing Deno env/createClient compatibility); each function authenticates its own callers.
- Agent replies (run-agent) use the Lovable AI Gateway SDK (@lovable.dev/ai-gateway), not OpenAI directly, so no provider key is needed.
- Employee CRM extends the existing scale employees; manager-authorized transactional RPC saves contact and follow-up together to prevent partial records.
- Scale WhatsApp resolves active employees by company and normalized phone, using only their published shifts in employee context to preserve team privacy.
- Both agent channels enforce plain-text output through the shared normalizer; module prompts are authoritative rather than conflicting generic registry instructions.
- Guided Scale setup persists versioned per-unit drafts with RLS and audit triggers; existing employee IDs are selected rather than copied to avoid duplicates and cross-device overwrites.
- Store individual rest preferences in the unit setup, separate from approved availability; confirmations apply preferences without creating shifts, publishing, or sending messages.
- Weekly planning uses a bounded integer-programming solver with timezone-aware intervals; server analysis must revalidate edited proposals before atomic publication creates immutable shifts and a version snapshot.
- Approved recurring rest days are stored separately from preferences in the unit setup and enforced by generation, server review, and publication guards so soft wishes cannot silently become mandatory days off.
- Dated coverage exceptions are explicitly entered by managers in the unit setup; effective date coverage replaces weekly defaults while closures forbid shifts, with the same resolution in generation, review, and database publication.
- Approved vacations use a manager-controlled dated ledger with inclusive unit-local dates, cancellation-only history and unit locking shared with publication; leave blocks overlapping shifts and reduces required weekly workdays without reducing coverage.
- Protege is a lazy client-only personal workspace at `/protege` using authenticated server functions, owner-only RLS and private file storage; keep it independent of organization managers so personal assets cannot leak across teams.
- Protege general WhatsApp remains explicitly simulated until an official Business connector, verified phone flow and durable signed webhook inbox/outbound reconciliation are installed. SOS has a separate, opt-in Evolution pilot requested by the owner; use only explicitly allowlisted personal users and a dedicated Protege instance, never any company/Scale/Wallet or simulated connection. Reserve the durable service-only SOS ledger before sending; do not retry ambiguous attempts or claim delivery from provider acceptance.
- Module introductions are persisted per authenticated user and scope; previews are explicitly non-mutating and never auto-open competing connection dialogs.
- Existing Evolution connection greetings use provider-resolved owner identity and a durable conditional claim; never automatically replay ambiguous sends or enable replies to bot-authored self-message echoes.
- Module area navigation uses shared primary actions and an inline searchable objective directory; home and global search pass validated section targets through the URL hash so destinations open directly without horizontal scrolling.
- Wallet shortcuts open the existing validated entry flow and reuse the existing wallet-context agent; shopping checklists and shortcut preferences are browser-local and keyed by authenticated user, never treated as financial records or payments.

- The signed-in home reuses the existing agent transport with an explicit enabled-module context; switching organization or context resets the conversation, while local destination search consumes only the filtered navigation list and never invokes AI.
- Optional home check-ins are browser-local, user-and-module scoped, disabled by default and never schedule outbound messages or model calls; WhatsApp automation requires separate durable consent and delivery.
- Home snapshots query only authorized personal or active-organization records and distinguish calendar windows, published shifts, missing data and educational scores; these deterministic summaries never invoke AI or consume prepaid tokens.
- Agent inference shares an atomic prepaid input/output reservation in both channels; settle against reported usage, keep ambiguous calls reserved for reconciliation, and never let legacy monthly quotas block a credited balance. Scale WhatsApp charges the verified company owner rather than employees' personal balances.

- Personal profile edits reuse the owner-scoped Bolso profile endpoint; account email remains auth-owned and contact phone never connects WhatsApp. Show organization connection details only to managers, separately from personal contact data.
- Legacy JSX modules imported by TypeScript expose matching adjacent declaration files so strict typing remains enabled without moving browser-only code into SSR.
- Scale publication compatibility is checked against the unchanged transactional contract, and monthly retries reuse stored weekly identities and skip only identical published weeks; this prevents unsupported confirmations and duplicate partial publications.

- Protege reminders have a separate opt-in and a dedicated, administrator-verified personal phone pilot; never reuse simulated numbers, SOS recipients, organization credentials, or company instances. A service-only daily reservation precedes sending; no automatic retries of uncertain results. The full Protege purge uses authenticated account scope, Storage API and a service-only transaction; schema and scheduler setup are managed in Lovable.

- Protege check-ins use a separately enabled, short-horizon pilot on the dedicated SOS instance; require scheduler heartbeat before scheduling, atomic reservation, current authorized contact and no GPS. Antigolpe uses a separate signed relay endpoint, verified phone allowlist and opt-in, deterministic rules, service-only deduplication, no raw message persistence or URL fetch. Breach checks use only the authenticated account's confirmed email and explicit consent, a bounded pilot and no stored results. Platform administrators see aggregate operational counts/flags only; company administrators cannot inspect personal data. Keep every new ledger in the full account purge.
