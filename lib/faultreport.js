// When a handoff looks like a fault in our own systems, tell the Tech Issues helper in Ops (Errors & Fixes). Best effort: it never holds up or breaks the handoff.
// Goes to the Ops dashboard at the address next to KB_PROPOSE_URL, with the same shared key. Only what went wrong travels: no name, email or other personal detail.
const target = () => (process.env.KB_PROPOSE_URL || "").replace(/kb-propose\/?$/, "ether-report");

export async function reportFault(fault, ticketId) {
  const url = target(), key = process.env.KB_PROPOSE_KEY;
  if (!url || !key || !/ether-report$/.test(url) || !fault?.title || !fault?.what) return { sent: false };
  try {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json", "x-kb-key": key }, cache: "no-store", signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ title: fault.title, what: fault.what, system: fault.system, ticket: ticketId, urgency: "today" }),
    });
    return { sent: res.ok };
  } catch (e) { console.error("fault report failed", String(e.message || e).slice(0, 120)); return { sent: false }; }
}
