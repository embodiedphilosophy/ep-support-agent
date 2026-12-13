// Health check: can Ether read the knowledge base and reach each platform through Make?
// Returns only yes/no and counts, for EP's own test address, never anyone's data.
import { loadKb } from "../../../lib/kb";
import { lookupAccount } from "../../../lib/lookups";
import { bridgeConfigured } from "../../../lib/bridge";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const TEST_EMAIL = "jacob@embodiedphilosophy.com";

export async function GET() {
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
  return Response.json(out);
}
