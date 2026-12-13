// Calls Claude. Through Vercel AI Gateway by default (billed to the Vercel team, no API key needed).
// Set LLM_PROVIDER=anthropic to call the Anthropic API directly with ANTHROPIC_API_KEY instead.
import { getVercelOidcToken } from "@vercel/oidc";

const PROVIDER = () => process.env.LLM_PROVIDER || "gateway";
const GATEWAY_MODEL = process.env.GATEWAY_MODEL || "anthropic/claude-sonnet-5.5";
const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

export const llmConfigured = () => PROVIDER() !== "anthropic" || Boolean(process.env.ANTHROPIC_API_KEY);

export async function callClaude({ system, messages, tools, max_tokens = 900 }) {
  const gateway = PROVIDER() === "gateway";
  const headers = { "content-type": "application/json", "anthropic-version": "2023-06-01" };
  if (gateway) {
    const token = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
    headers.authorization = `Bearer ${token}`;
  } else {
    headers["x-api-key"] = process.env.ANTHROPIC_API_KEY;
  }
  const url = gateway ? "https://ai-gateway.vercel.sh/v1/messages" : "https://api.anthropic.com/v1/messages";
  const body = { model: gateway ? GATEWAY_MODEL : MODEL, max_tokens, system, messages };
  if (tools?.length) body.tools = tools;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${gateway ? "Gateway" : "Anthropic"} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}
