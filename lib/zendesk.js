// Zendesk.
// 1. createHandoffTicket: opens a ticket for Ichha when Ether hands off. Uses Zendesk's anonymous
//    Requests API (the same one EP's web form uses), so it needs no credentials.
// 2. Reading tickets for the daily learning job: needs ZENDESK_EMAIL and ZENDESK_API_TOKEN
//    (an agent's email and an API token from Admin Center > Apps and integrations > Zendesk API).

const SUBDOMAIN = process.env.ZENDESK_SUBDOMAIN || "embodiedphilosophy";
const BASE = `https://${SUBDOMAIN}.zendesk.com/api/v2`;

function lookupLines(lookup) {
  if (!lookup) return [];
  const lines = ["", "What Ether found on their account (read-only, at handoff):"];
  for (const [k, v] of Object.entries(lookup)) {
    if (k === "email" || k === "checked_at") continue;
    lines.push(`${k}: ${JSON.stringify(v)}`);
  }
  return lines;
}

export async function createHandoffTicket({ name, email, topic, summary, details, entry_used, transcript, verifiedEmail, lookup }) {
  const body = [
    "Handed off by the website chat assistant.",
    "",
    `Topic: ${topic}`,
    `Summary: ${summary}`,
    details ? `Details: ${details}` : null,
    entry_used ? `Knowledge base entry: ${entry_used}` : "Knowledge base entry: none (gap)",
    verifiedEmail ? `Verified email: ${verifiedEmail} (the visitor entered a code we emailed there)` : "Email not verified.",
    ...lookupLines(lookup),
    "",
    "Chat transcript:",
    transcript,
  ]
    .filter((l) => l !== null)
    .join("\n");

  const res = await fetch(`${BASE}/requests.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      request: {
        requester: { name, email },
        subject: `[Chat] ${topic}: ${summary.slice(0, 80)}`,
        comment: { body },
      },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Zendesk ${res.status}: ${text.slice(0, 300)}`);
  }
  const json = await res.json();
  return json.request?.id;
}

// Reading goes through the Make bridge (Make holds the Zendesk login), or directly with
// ZENDESK_EMAIL + ZENDESK_API_TOKEN if those are set instead.
import { bridge, bridgeConfigured } from "./bridge";

export const zendeskReadConfigured = () => bridgeConfigured() || Boolean(process.env.ZENDESK_EMAIL && process.env.ZENDESK_API_TOKEN);

async function zget(pathOrUrl) {
  const path = pathOrUrl.startsWith("http") ? new URL(pathOrUrl).pathname.replace(/^\/api\/v2/, "") + new URL(pathOrUrl).search : pathOrUrl;
  if (!(process.env.ZENDESK_EMAIL && process.env.ZENDESK_API_TOKEN)) {
    // Zendesk rate-limits (search especially). Make then answers with a non-JSON "Accepted",
    // so any failure here is retried a few times with a pause before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        const { status, body } = await bridge("zendesk", { path: `/api/v2${path}` }, 40000);
        if (status >= 400) throw new Error(`Zendesk (via Make) ${status}`);
        await new Promise((r) => setTimeout(r, 6500)); // EP's Zendesk allows about 10 requests a minute through Make
        return body;
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 30000));
      }
    }
  }
  const auth = Buffer.from(`${process.env.ZENDESK_EMAIL}/token:${process.env.ZENDESK_API_TOKEN}`).toString("base64");
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after") || 10);
    await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
    return zget(path);
  }
  if (!res.ok) throw new Error(`Zendesk ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
// Solved or closed tickets updated since `since` (ISO date), oldest first, up to `limit`.
export async function solvedTicketsSince(since, limit = 40) {
  const q = encodeURIComponent(`type:ticket status>=solved updated>${since.slice(0, 19)}Z`);
  let url = `/search.json?query=${q}&sort_by=updated_at&sort_order=asc&per_page=100`;
  const out = [];
  while (url && out.length < limit) {
    const page = await zget(url);
    out.push(...(page.results || []));
    url = page.next_page;
  }
  return out.slice(0, limit);
}

// All comments on a ticket, public replies and internal notes, with who wrote each.
export async function ticketThread(id) {
  const page = await zget(`/tickets/${id}/comments.json?include=users&per_page=100`);
  const users = Object.fromEntries((page.users || []).map((u) => [u.id, u]));
  return (page.comments || []).map((c) => ({
    by: users[c.author_id]?.role === "end-user" ? "Customer" : users[c.author_id]?.name || "Team",
    internal: c.public === false,
    at: c.created_at,
    text: String(c.plain_body || c.body || "").slice(0, 3000),
  }));
}
