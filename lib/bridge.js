// Ether reaches EP's platforms through one Make scenario ("Ether · read-only lookups + KB sheet bridge"),
// which already holds the logins for Circle, SamCart, Kit, Google Sheets, Gmail and Zendesk.
// So no platform API keys live in Vercel: only MAKE_BRIDGE_URL, the scenario's webhook address.
// The scenario only allows read-only paths, reading the KB and Members sheets, and appending to the KB's log tabs.

export const bridgeConfigured = () => Boolean(process.env.MAKE_BRIDGE_URL);

export async function bridge(platform, fields = {}, timeoutMs = 25000) {
  const res = await fetch(process.env.MAKE_BRIDGE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platform, ...fields }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error(`bridge ${platform}: not JSON (${res.status}): ${text.slice(0, 120)}`); }
  return { status: res.status, body };
}

// Google Sheets helpers. spreadsheet: "kb" (EP Support KB) or "members" (EP Members).
export async function sheetGet(spreadsheet, range) {
  const { status, body } = await bridge("sheet_get", { spreadsheet, range });
  if (status >= 400) throw new Error(`sheet_get ${range}: ${status}`);
  return body?.values || [];
}
export async function sheetAppend(range, rows) {
  const { status } = await bridge("sheet_append", { range, payload: JSON.stringify({ values: rows }) });
  if (status >= 400) throw new Error(`sheet_append ${range}: ${status}`);
}
export async function sheetSet(range, value) {
  const { status } = await bridge("sheet_update", { range, payload: JSON.stringify({ values: [[value]] }) });
  if (status >= 400) throw new Error(`sheet_update ${range}: ${status}`);
}

// Rows (first row = headers) to objects.
export function rowsToObjects(values) {
  const [head = [], ...rows] = values;
  return rows.filter((r) => r[0]).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
