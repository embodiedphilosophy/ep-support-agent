// Talks to the Apps Script bridge in the "EP Support KB" Google Sheet (apps-script/EtherBridge.gs).
// KB_URL = the web app URL, KB_TOKEN = the shared token set in the script's properties.

export const bridgeConfigured = () => Boolean(process.env.KB_URL && process.env.KB_TOKEN);

export async function bridgeGet(params, timeoutMs = 8000) {
  const url = new URL(process.env.KB_URL);
  for (const [k, v] of Object.entries({ ...params, token: process.env.KB_TOKEN })) url.searchParams.set(k, v);
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  const json = await res.json();
  if (json.error) throw new Error(`KB bridge: ${json.error}`);
  return json;
}

export async function bridgePost(action, payload, timeoutMs = 15000) {
  const res = await fetch(process.env.KB_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" }, // Apps Script reads the raw body
    body: JSON.stringify({ ...payload, action, token: process.env.KB_TOKEN }),
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json();
  if (json.error) throw new Error(`KB bridge: ${json.error}`);
  return json;
}
