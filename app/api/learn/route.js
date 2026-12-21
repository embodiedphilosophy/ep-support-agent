// Daily learning job (run by Vercel Cron, see vercel.json).
// 1. Reads Zendesk tickets solved or closed since the last run.
// 2. Logs each one in the "Zendesk Log" tab of the EP Support KB sheet.
// 3. Asks Claude which questions the knowledge base doesn't answer well yet, using Ichha's
//    actual replies, and adds suggested entries to the Entries tab with Status "Proposed".
//    Ether never uses a Proposed entry until Ichha changes its Status to Approved.
import { callClaude } from "../../../lib/llm";
import { bridgeConfigured, rowsToObjects, sheetAppend, sheetGet, sheetSet } from "../../../lib/bridge";
import { kbDbConfigured, dbEntries } from "../../../lib/kbdb";
import { solvedTicketsSince, ticketThread, zendeskReadConfigured } from "../../../lib/zendesk";

export const runtime = "nodejs";
export const maxDuration = 300;

const SKIP_REQUESTERS = /(no-?reply|noreply|mailer-daemon|paypal|stripe|samcart|shopify|uscreen|circle\.so|kit\.com|convertkit|zoom|google|facebook|meta)/i;

// With CRON_SECRET set, Vercel sends it and nothing else can run the job. Without it, only Vercel's cron
// user agent is accepted; a repeat run is harmless because it only reads tickets newer than the last one seen.
function authorised(req) {
  // Test deployments sit behind Vercel's own login, so a manual run is allowed there.
  if (process.env.VERCEL_ENV === "preview" && new URL(req.url).searchParams.get("run") === "1") return true;
  const secret = process.env.CRON_SECRET;
  if (secret) return req.headers.get("authorization") === `Bearer ${secret}`;
  return /vercel-cron/i.test(req.headers.get("user-agent") || "");
}
const CURSOR = "'Data Sources'!Z1";

const INSTRUCTIONS = `You maintain the knowledge base for Ether, Embodied Philosophy's website support assistant. Embodied Philosophy (EP) is a small online school (Wisdom School, Sādhana School, courses on Circle, a legacy Uscreen platform, SamCart checkout, Kit emails). Ichha is the support person.

You'll get the current knowledge base and some recently solved support tickets, with Ichha's replies and internal notes.

Find questions customers keep asking that the knowledge base doesn't answer, or answers wrongly or out of date, judging by how Ichha actually resolved them. Propose at most 5 entries. Propose nothing if the knowledge base already covers these tickets, if a ticket was one person's unique situation, or if it was spam, a sales pitch or a payment-processor notice.

Rules for each proposal:
- Write the answer from what Ichha actually told customers. Never invent prices, dates, links, policies or codes.
- Answers are general: no customer names, emails, order numbers or anything that identifies a person.
- Write warmly and briefly, in plain text, as Ether would say it to a visitor.
- If it corrects an existing entry, put that entry's ID in "replaces".
- "evidence" lists the ticket numbers it is based on, like "#1234, #1301".

Reply with only a JSON object, no other text:
{"proposals":[{"replaces":"","topic":"","programs":"","platform":"","question":"","phrasings":"","answer":"","notes":"","handoff":"","evidence":""}]}`;

// Suggested answers go into Entries as new rows (IDs z01, z02, ...) with Status "Proposed" and Public "No".
// Ichha approves by changing Status to Approved; Jake decides Public for the Help Centre.
function proposalRows(head, entries, proposals) {
  const ids = new Set(entries.map((e) => String(e.ID)));
  const today = new Date().toISOString().slice(0, 10);
  let k = 1;
  return proposals.map((p) => {
    let id;
    do { id = `z${String(k++).padStart(2, "0")}`; } while (ids.has(id));
    ids.add(id);
    const o = {
      "ID": id, "Replaces": p.replaces || "", "Topic": p.topic || "", "Programs": p.programs || "All", "Platform": p.platform || "",
      "Question": p.question, "Other phrasings": p.phrasings || "", "Public answer": p.answer, "Ether notes": p.notes || "",
      "Hand to Ichha when": p.handoff || "", "Public": "No", "Status": "Proposed", "Owner": "Ichha", "Last reviewed": today,
      "Open question": p.evidence ? `Suggested from Zendesk tickets ${p.evidence}` : "Suggested from Zendesk tickets",
    };
    return head.map((h) => o[h] ?? "");
  });
}

// Where suggestions go: to the Ops dashboard (which files them as Proposed for Ichha) when KB_PROPOSE_URL and KB_PROPOSE_KEY are set, otherwise onto the sheet as before
async function saveProposals(proposals, entryRows, entries) {
  if (process.env.KB_PROPOSE_URL && process.env.KB_PROPOSE_KEY) {
    const res = await fetch(process.env.KB_PROPOSE_URL, {
      method: "POST", headers: { "Content-Type": "application/json", "x-kb-key": process.env.KB_PROPOSE_KEY }, body: JSON.stringify({ proposals }),
    });
    if (!res.ok) throw new Error(`The Ops dashboard didn't take the suggestions (${res.status})`);
    return;
  }
  await sheetAppend("Entries!A:O", proposalRows((entryRows && entryRows[0]) || [], entries, proposals));
}

export async function GET(req) {
  if (!authorised(req)) return new Response("Unauthorized", { status: 401 });
  if (!bridgeConfigured() || !zendeskReadConfigured()) return Response.json({ error: "not_configured" }, { status: 500 });

  const raw = String((await sheetGet("kb", CURSOR))?.[0]?.[0] || "");
  const cursor = /^\d{4}-\d{2}-\d{2}T/.test(raw) ? raw : "";
  const since = cursor || new Date(Date.now() - 3 * 864e5).toISOString();
  const tickets = await solvedTicketsSince(since, Number(process.env.LEARN_MAX_TICKETS || 15));
  if (!tickets.length) return Response.json({ since, tickets: 0, proposals: 0 });

  const logRows = [];
  const forReview = [];
  for (const t of tickets) {
    const thread = await ticketThread(t.id);
    const fromEther = String(t.subject || "").startsWith("[Chat]");
    const entry = fromEther ? (thread[0]?.text.match(/Knowledge base entry: (\S+)/)?.[1] || "") : "";
    const replies = thread.filter((c) => c.by !== "Customer").map((c) => `${c.internal ? "[note] " : ""}${c.text}`).join("\n---\n");
    // Zendesk Log: Ticket | Created (UTC) | Channel | Subject | Status | Tags | Entry (from chat) | From Ether | Replies
    logRows.push([t.id, t.created_at, t.via?.channel || "", t.subject || "", t.status, (t.tags || []).join(" "), entry, fromEther ? "Yes" : "", replies.slice(0, 45000)]);
    const requester = thread.find((c) => c.by === "Customer");
    if (SKIP_REQUESTERS.test(String(t.subject)) || !requester) continue;
    forReview.push(`TICKET #${t.id} (${t.status}) — ${t.subject}\n` + thread.map((c) => `${c.by}${c.internal ? " (internal note)" : ""}: ${c.text}`).join("\n\n"));
  }
  const seen = new Set((await sheetGet("kb", "'Zendesk Log'!A2:A")).map((r) => String(r[0])));
  const fresh = logRows.filter((r) => !seen.has(String(r[0])));
  if (fresh.length) await sheetAppend("'Zendesk Log'!A:I", fresh);
  const logged = fresh.length;

  let proposals = [];
  if (forReview.length) {
    // What Ether already knows: the answers database when it's connected, otherwise the sheet
    const useDb = kbDbConfigured();
    const entryRows = useDb ? null : await sheetGet("kb", "Entries!A1:O400");
    const entries = useDb ? await dbEntries(["live", "draft", "proposed"]) : rowsToObjects(entryRows);
    const kb = entries
      .map((e) => `[${e.ID}] (${e.Status}) ${e.Topic} — Q: ${e.Question}\nA: ${e["Public answer"]}${e["Hand to Ichha when"] ? `\nHandoff: ${e["Hand to Ichha when"]}` : ""}`)
      .join("\n\n");
    const out = await callClaude({
      system: INSTRUCTIONS,
      max_tokens: 4000,
      messages: [{ role: "user", content: `CURRENT KNOWLEDGE BASE\n\n${kb}\n\nRECENTLY SOLVED TICKETS\n\n${forReview.join("\n\n=====\n\n").slice(0, 150000)}` }],
    });
    const text = out.content.filter((c) => c.type === "text").map((c) => c.text).join("");
    try {
      proposals = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).proposals || [];
    } catch (e) {
      console.error("Couldn't read proposals", text.slice(0, 500));
    }
    proposals = proposals.filter((p) => p.question && p.answer).slice(0, 5);
    if (proposals.length) await saveProposals(proposals, entryRows, entries);
  }

  // Next run starts after the newest ticket handled.
  const newest = tickets.reduce((a, t) => (t.updated_at > a ? t.updated_at : a), since);
  await sheetSet(CURSOR, newest);
  return Response.json({ since, tickets: tickets.length, logged, reviewed: forReview.length, proposals: proposals.length, next_since: newest });
}
