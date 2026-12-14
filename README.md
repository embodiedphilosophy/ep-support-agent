# Ether: EP Support Agent

Ether is Embodied Philosophy's website chat assistant, powered by Claude.

- `public/widget.js`: the chat bubble. Add it to any page with `<script src="https://ep-support-agent.vercel.app/widget.js" defer></script>`.
- `app/api/chat/route.js`: the chat service. It calls Claude with the knowledge base, runs Ether's tools, and hands conversations to Ichha.
- `lib/kb.js`: loads the knowledge base live from the Entries tab of the "EP Support KB" Google Sheet (statuses in `KB_STATUSES`), refreshed every 5 minutes. The older built-in list is only a fallback if the sheet can't be reached.
- `lib/bridge.js`: Ether reaches Circle, SamCart, Kit, Zendesk, Gmail and the Google Sheets through one Make scenario, "Ether · read-only lookups + KB sheet bridge" (`MAKE_BRIDGE_URL`). Make holds every login, so no platform keys are stored in Vercel. The scenario only allows read-only paths, reading the KB and EP Members sheets, and appending to the KB's log tabs.
- `lib/auth.js`: email verification. Ether only looks at an account after the visitor types a 6-digit code emailed to that address.
- `lib/lookups.js`: read-only lookups for the verified email: Circle, SamCart, Kit, and the EP Members sheet (membership joins and cancellations from Uscreen, Circle, Kajabi).
- `lib/prompt.js`: Ether's instructions and tools.
- `lib/zendesk.js`: creates a Zendesk ticket for Ichha when Ether hands off (with what Ether found on the account), and reads solved tickets for the learning job.
- `app/api/learn/route.js`: job that runs twice a day (`vercel.json`, 06:17 and 18:17 UTC, up to 15 tickets each; Zendesk only allows about 10 requests a minute through Make). Reads Zendesk tickets solved since the last run, logs them in the Zendesk Log tab, and adds suggested answers to Entries with Status "Proposed". Ether ignores those until Ichha sets Status to Approved. Its place is kept in 'Data Sources'!Z1.

Claude is reached through Vercel AI Gateway by default, billed to the Vercel team. No API key is needed.

Environment variables:
- `MAKE_BRIDGE_URL`: webhook address of the Make scenario above. Live KB, lookups, verification codes and learning need it.
- `KB_STATUSES`: which Entries statuses Ether uses. Default `Approved,Live`.
- `LOOKUPS=off`: turns account lookups off.
- `HANDOFF_DRY_RUN`: leave unset while testing (no real tickets). Set to `0` to create real Zendesk tickets.
- `CRON_SECRET` (optional): if set, only Vercel's cron can run `/api/learn`. Without it, Vercel's cron user agent is accepted; a repeat run only reads newer tickets.
- `LEARN_MAX_TICKETS`: tickets per run, default 15.
- `GATEWAY_MODEL`: defaults to `anthropic/claude-sonnet-5.5`. `LLM_PROVIDER=anthropic` with `ANTHROPIC_API_KEY` calls Anthropic directly.
- `ALLOWED_ORIGINS`, `ZENDESK_SUBDOMAIN`.
