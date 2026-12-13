// Read-only account lookups across EP's platforms, for one verified email address.
// Each platform is optional: if its key isn't set in Vercel, it's skipped.
// Nothing here changes anything on any platform.
//
//   Circle  (new Course Dashboard)  CIRCLE_API_TOKEN        Admin API v2
//   Uscreen (legacy platform)       USCREEN_API_KEY         Publisher API v1
//   SamCart (checkout, orders)      SAMCART_API_KEY         Public API v1
//   Kit     (email list)            KIT_API_KEY             API v4

const T = 8000;

async function getJson(url, headers) {
  const res = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(T), cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

const day = (d) => (d ? String(d).slice(0, 10) : undefined);
const money = (cents, cur = "USD") => (typeof cents === "number" ? `${(cents / 100).toFixed(2)} ${cur}` : undefined);
const compact = (o) => JSON.parse(JSON.stringify(o)); // drops undefined

// ---------- Circle: is there an account on the new platform, and what can they reach? ----------
async function circle(email) {
  const token = process.env.CIRCLE_API_TOKEN;
  if (!token) return { skipped: "not connected" };
  const base = "https://app.circle.so/api/admin/v2";
  const h = { Authorization: `Bearer ${token}` };
  const found = await getJson(`${base}/community_members/search?email=${encodeURIComponent(email)}`, h);
  const m = found?.records?.[0] || found?.community_member || (found?.id ? found : null);
  if (!m) return { account: false };
  const out = {
    account: true,
    name: m.name || [m.first_name, m.last_name].filter(Boolean).join(" ") || undefined,
    joined: day(m.created_at),
    signed_in_ever: m.accepted_invitation ?? m.active ?? undefined,
    last_seen: day(m.last_seen_at),
    tags: (m.member_tags || []).map((t) => t.name).filter(Boolean),
  };
  // Spaces they belong to (courses and dashboards live in spaces). Optional: ignored if the endpoint isn't allowed.
  try {
    const sm = await getJson(`${base}/space_members?community_member_id=${m.id}&per_page=100`, h);
    const spaces = (sm?.records || []).map((r) => r.space?.name || r.space_name).filter(Boolean);
    if (spaces.length) out.spaces = spaces;
  } catch {}
  // Access groups (memberships) are often the clearest signal of what they bought.
  try {
    const ag = await getJson(`${base}/community_members/${m.id}/access_groups`, h);
    const groups = (ag?.records || ag || []).map((g) => g.name).filter(Boolean);
    if (groups.length) out.access_groups = groups;
  } catch {}
  return compact(out);
}

// ---------- Uscreen: legacy platform account and what it unlocks ----------
async function uscreen(email) {
  const key = process.env.USCREEN_API_KEY;
  if (!key) return { skipped: "not connected" };
  const base = "https://uscreen.io/publisher_api/v1";
  const h = { Authorization: key };
  const c = await getJson(`${base}/customers/${encodeURIComponent(email)}`, h);
  if (!c) return { account: false };
  const acc = (await getJson(`${base}/customers/${encodeURIComponent(email)}/accesses`, h)) || [];
  const list = Array.isArray(acc) ? acc : acc.accesses || acc.data || [];
  return compact({
    account: true,
    joined: day(c.created_at),
    last_sign_in: day(c.last_sign_in_at || c.last_seen_at),
    owns: list.slice(0, 40).map((a) => compact({
      title: a.title || a.product_title || a.name || a.product?.title,
      type: a.product_type || a.type,
      since: day(a.created_at || a.starts_at),
      ends: day(a.expires_at || a.ends_at),
    })),
  });
}

// ---------- SamCart: orders, refunds and subscriptions ----------
async function samcart(email) {
  const key = process.env.SAMCART_API_KEY;
  if (!key) return { skipped: "not connected" };
  const base = "https://api.samcart.com/v1";
  const h = { "sc-api": key };
  const found = await getJson(`${base}/customers?email=${encodeURIComponent(email)}`, h);
  const customers = (found?.data || []).filter((c) => (c.email || "").toLowerCase() === email);
  if (!customers.length) return { customer: false };
  const orders = [];
  const subscriptions = [];
  for (const c of customers.slice(0, 4)) {
    // One email can have several SamCart customer records, so check each.
    const o = await getJson(`${base}/customers/${c.id}/orders`, h).catch(() => null);
    for (const ord of o?.data || []) {
      orders.push(compact({
        order: ord.id,
        date: day(ord.order_date || ord.created_at),
        items: (ord.cart_items || ord.items || []).map((i) => i.product_name || i.name).filter(Boolean),
        total: money(ord.total ?? ord.grand_total, ord.currency),
        status: ord.status || (ord.cart_items || []).map((i) => i.status).filter(Boolean).join(", ") || undefined,
        refunded: ord.refunded ?? undefined,
      }));
    }
    const s = await getJson(`${base}/customers/${c.id}/subscriptions`, h).catch(() => null);
    for (const sub of s?.data || []) {
      subscriptions.push(compact({
        product: sub.product_name || sub.product?.name,
        status: sub.status,
        started: day(sub.created_at || sub.start_date),
        next_bill: day(sub.next_rebilling_date || sub.next_bill_date),
        canceled: day(sub.canceled_at || sub.cancellation_date),
        price: money(sub.recurring_price ?? sub.price, sub.currency),
      }));
    }
  }
  orders.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return compact({ customer: true, orders: orders.slice(0, 25), subscriptions });
}

// ---------- Kit: email list status ----------
async function kit(email) {
  const key = process.env.KIT_API_KEY;
  if (!key) return { skipped: "not connected" };
  const base = "https://api.kit.com/v4";
  const h = { "X-Kit-Api-Key": key };
  const found = await getJson(`${base}/subscribers?email_address=${encodeURIComponent(email)}&status=all`, h);
  const s = found?.subscribers?.[0];
  if (!s) return { subscribed: false, on_list: false };
  const tags = await getJson(`${base}/subscribers/${s.id}/tags?per_page=100`, h).catch(() => null);
  return compact({
    on_list: true,
    state: s.state, // active, cancelled (unsubscribed), bounced, complained, inactive
    since: day(s.created_at),
    tags: (tags?.tags || []).map((t) => t.name).filter(Boolean),
  });
}

const PLATFORMS = { circle, uscreen, samcart, kit };

export const lookupsConfigured = () =>
  Boolean(process.env.CIRCLE_API_TOKEN || process.env.USCREEN_API_KEY || process.env.SAMCART_API_KEY || process.env.KIT_API_KEY);

export async function lookupAccount(email, which = Object.keys(PLATFORMS)) {
  const names = which.filter((n) => PLATFORMS[n]);
  const settled = await Promise.allSettled(names.map((n) => PLATFORMS[n](email)));
  const result = { email, checked_at: new Date().toISOString().slice(0, 16) + "Z" };
  names.forEach((n, i) => {
    result[n] = settled[i].status === "fulfilled" ? settled[i].value : { error: "couldn't reach it just now" };
    if (settled[i].status === "rejected") console.error(`lookup ${n} failed`, settled[i].reason);
  });
  return result;
}
