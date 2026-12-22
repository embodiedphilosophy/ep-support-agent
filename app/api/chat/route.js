import { systemPrompt, tools } from "../../../lib/prompt";
import { createHandoffTicket } from "../../../lib/zendesk";
import { loadKb } from "../../../lib/kb";
import { callClaude, llmConfigured } from "../../../lib/llm";
import { bridge, bridgeConfigured, sheetAppend } from "../../../lib/bridge";
import { reportFault } from "../../../lib/faultreport";
import { lookupAccount, lookupsConfigured } from "../../../lib/lookups";
import { authConfigured, checkCode, makePending, makeVerified, newCode, normEmail, validEmail, verifiedEmail } from "../../../lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const DRY_RUN = process.env.HANDOFF_DRY_RUN !== "0"; // tickets are only created when HANDOFF_DRY_RUN=0
const ALLOWED = (process.env.ALLOWED_ORIGINS ||
  "https://embodiedphilosophy.com,https://www.embodiedphilosophy.com,https://ep-website-beta.vercel.app")
  .split(",").map((s) => s.trim()).filter(Boolean);

const MAX_MESSAGES = 40;
const MAX_CHARS = 2000;

// Simple per-instance rate limits.
const hits = new Map();
function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

function corsHeaders(req) {
  const origin = req.headers.get("origin") || "";
  const ok = ALLOWED.includes(origin) || /^https:\/\/ep-(website|support-agent)[a-z0-9-]*\.vercel\.app$/.test(origin);
  return ok
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" }
    : {};
}

export async function OPTIONS(req) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

function json(req, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...corsHeaders(req) } });
}

export async function POST(req) {
  if (!llmConfigured()) return json(req, { error: "not_configured" }, 500);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (rateLimited(`chat:${ip}`, 30, 10 * 60 * 1000)) return json(req, { error: "rate_limited" }, 429);

  let body;
  try { body = await req.json(); } catch { return json(req, { error: "bad_request" }, 400); }
  const incoming = Array.isArray(body?.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  const messages = incoming
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") return json(req, { error: "bad_request" }, 400);

  // Verification state travels with the widget, signed so it can't be forged.
  const auth = { pending: typeof body?.auth?.pending === "string" ? body.auth.pending : null, verified: typeof body?.auth?.verified === "string" ? body.auth.verified : null };
  let verified = verifiedEmail(auth.verified);
  if (!verified) auth.verified = null;

  const lookupsOn = lookupsConfigured() && authConfigured() && process.env.LOOKUPS !== "off";
  const kb = await loadKb();
  const transcript = messages.map((m) => `${m.role === "user" ? "Visitor" : "Assistant"}: ${m.content}`).join("\n\n");
  let handedOff = false;
  let ticketId = null;
  let lastLookup = null;

  async function runTool(tu) {
    const input = tu.input || {};
    switch (tu.name) {
      case "send_verification_code": {
        if (!lookupsOn) return "Not available.";
        const email = normEmail(input.email);
        if (!validEmail(email)) return "That doesn't look like a valid email address. Ask the visitor to check it.";
        if (rateLimited(`code:${ip}`, 4, 60 * 60 * 1000) || rateLimited(`code:${email}`, 3, 60 * 60 * 1000))
          return "Too many codes requested. Ask the visitor to try again in an hour, or offer to hand off to Ichha.";
        const code = newCode();
        const sent = await bridge("send_code", { to: email, code });
        if (sent.status >= 400 || !sent.body?.ok) throw new Error(`send_code ${sent.status}`);
        auth.pending = makePending(email, code);
        return `Code sent to ${email}. It works for 15 minutes.`;
      }
      case "check_verification_code": {
        if (!lookupsOn) return "Not available.";
        const r = checkCode(auth.pending, input.code);
        if (r.ok) {
          auth.verified = makeVerified(r.email);
          auth.pending = null;
          verified = r.email;
          return `Verified: ${r.email}. You can now call lookup_account.`;
        }
        if (r.reason === "wrong") { auth.pending = r.pending; return `Wrong code. ${r.left} tries left.`; }
        auth.pending = null;
        return r.reason === "too_many" ? "Too many wrong codes. Offer to send a new code." : "The code has expired or wasn't requested. Offer to send a new one.";
      }
      case "lookup_account": {
        if (!lookupsOn) return "Not available.";
        if (!verified) return "No verified email yet. Verify the visitor's email first.";
        const which = Array.isArray(input.platforms) && input.platforms.length ? input.platforms : undefined;
        lastLookup = await lookupAccount(verified, which);
        return JSON.stringify(lastLookup);
      }
      case "handoff_to_ichha": {
        if (handedOff) return "Already handed off.";
        const lookup = lastLookup || (verified && lookupsOn ? await lookupAccount(verified).catch(() => null) : null);
        ticketId = DRY_RUN ? "TEST" : await createHandoffTicket({ ...input, transcript, verifiedEmail: verified, lookup });
        handedOff = true;
        if (input.system_fault && !DRY_RUN) await reportFault(input.system_fault, ticketId);
        if (bridgeConfigured()) {
          // Handoffs tab: Time | Zendesk ticket | Entry used | Topic | Gap (no entry) | Summary for Ichha | Test run
          await sheetAppend("Handoffs!A:G", [
            [new Date().toISOString(), String(ticketId), input.entry_used || "", input.topic || "", input.entry_used ? "" : "Yes", input.summary || "", DRY_RUN ? "Yes" : ""],
          ]).catch((e) => console.error("handoff log failed", e));
        }
        return `Ticket created (${ticketId}).`;
      }
      default:
        return null;
    }
  }

  try {
    let convo = [...messages];
    for (let i = 0; i < 6; i++) {
      // Rebuilt each round, so Ether knows as soon as a visitor verifies.
      const system = systemPrompt({ kbText: kb.text, handoffMessage: kb.handoffMessage, verifiedEmail: verified, lookupsOn });
      const out = await callClaude({ system, messages: convo, tools: tools({ lookupsOn }) });
      const toolUses = out.content.filter((c) => c.type === "tool_use");
      if (out.stop_reason !== "tool_use" || !toolUses.length) {
        const text = out.content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
        return json(req, { reply: text, handedOff, ticketId, dryRun: DRY_RUN, auth });
      }
      const results = [];
      for (const tu of toolUses) {
        try {
          const content = await runTool(tu);
          results.push(content === null
            ? { type: "tool_result", tool_use_id: tu.id, content: "Not available.", is_error: true }
            : { type: "tool_result", tool_use_id: tu.id, content });
        } catch (e) {
          console.error(`${tu.name} failed`, e);
          results.push({ type: "tool_result", tool_use_id: tu.id, content: `${tu.name} failed. Apologise, and offer to hand off to Ichha (or email hello@embodiedphilosophy.com if the handoff failed).`, is_error: true });
        }
      }
      convo = [...convo, { role: "assistant", content: out.content }, { role: "user", content: results }];
    }
    return json(req, { reply: "Sorry, something went wrong on my side. Please email hello@embodiedphilosophy.com and we'll help.", handedOff, ticketId, auth });
  } catch (e) {
    console.error(e);
    return json(req, { error: "upstream_error" }, 502);
  }
}
