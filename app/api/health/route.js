// Health check: can Ether read the knowledge base and reach each platform through Make?
// Returns only yes/no and counts, for EP's own test address, never anyone's data.
import { loadKb } from "../../../lib/kb";
import { lookupAccount } from "../../../lib/lookups";
import { bridge, bridgeConfigured } from "../../../lib/bridge";
import { solvedTicketsSince } from "../../../lib/zendesk";
import { callClaude } from "../../../lib/llm";
import { systemPrompt, tools } from "../../../lib/prompt";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const TEST_EMAIL = "jacob@embodiedphilosophy.com";

export async function GET(req) {
  const kb = await loadKb();
  const out = { kb: { source: kb.source, entries: kb.count }, bridge: bridgeConfigured() };
  if (bridgeConfigured()) {
    const r = await lookupAccount(TEST_EMAIL);
    out.lookups = {
      circle: r.circle?.error || (r.circle?.account ? "found" : "not found"),
      samcart: r.samcart?.error || (r.samcart?.customer ? `found, ${r.samcart.orders?.length || 0} orders` : "not found"),
      kit: r.kit?.error || (r.kit?.on_list ? `found (${r.kit.state})` : "not found"),
      members: r.members?.error || `${r.members?.events?.length || 0} events`,
    };
  }
  // ?chat=1: one real answer from Ether to a standard question, to check the model and prompt end to end.
  if (new URL(req.url).searchParams.get("chat") === "1" && process.env.VERCEL_ENV !== "production") {
    const r = await callClaude({
      system: systemPrompt({ kbText: kb.text, handoffMessage: kb.handoffMessage, verifiedEmail: null, lookupsOn: false }),
      messages: [{ role: "user", content: "How do I cancel my membership?" }],
      tools: tools({ lookupsOn: false }),
    });
    out.chat = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  }
  const q = new URL(req.url).searchParams;
  // ?zendesk=1: how many tickets were solved in the last 7 days (count only).
  if (q.get("zendesk") === "1") {
    try { out.zendesk_solved_7d = (await solvedTicketsSince(new Date(Date.now() - 7 * 864e5).toISOString(), 100)).length; }
    catch (e) { out.zendesk_solved_7d = String(e.message || e); }
  }
  // ?sendtest=1 (test deployments only): email a sample code to EP's own address.
  if (q.get("sendtest") === "1" && process.env.VERCEL_ENV !== "production") {
    const r = await bridge("send_code", { to: TEST_EMAIL, code: "123456" }).catch((e) => ({ status: 0, body: String(e) }));
    out.sendtest = r.status === 200 && r.body?.ok ? "sent" : r;
  }
  return Response.json(out);
}
