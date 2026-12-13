// Read-only account lookups across EP's platforms, for one verified email address.
// Everything goes through the Make bridge (lib/bridge.js), which holds the platform logins.
//
//   circle   Circle (new Course Dashboard)       Admin API v2, via Make
//   samcart  SamCart (checkout, orders, plans)   API v1, via Make
//   kit      Kit (email list)                    API v3, via Make
//   members  EP Members sheet: joins/cancels logged from Uscreen (legacy platform), Circle and Kajabi
//
// Nothing here changes anything on any platform.
import { bridge, bridgeConfigured, sheetGet } from "./bridge";

const day = (d) => (d ? String(d).slice(0, 10) : undefined);
const money = (cents, cur = "USD") => (typeof cents === "number" ? `${(cents / 100).toFixed(2)} ${cur}` : undefined);
const compact = (o) => JSON.parse(JSON.stringify(o)); // drops undefined
const list = (x) => (Array.isArray(x) ? x : x?.data || x?.records || []); // SamCart returns some lists bare, some under data

async function get(platform, path) {
  const { status, body } = await bridge(platform, { path });
  if (status === 404) return null;
  if (status >= 400) throw new Error(`${platform} ${status}`);
  return body;
}

// ---------- Circle: is there an account on the new platform, and which spaces can they reach? ----------
async function circle(email) {
  const found = await get("circle", `/community_members/search?email=${encodeURIComponent(email)}`);
  const m = found?.records?.[0] || found?.community_member || (found?.id ? found : null);
  if (!m) return { account: false };
  const out = {
    account: true,
    name: m.name || [m.first_name, m.last_name].filter(Boolean).join(" ") || undefined,
    joined: day(m.created_at),
    accepted_invite: m.accepted_invitation ?? undefined,
    last_seen: day(m.last_seen_at),
    tags: (m.member_tags || []).map((t) => t.name).filter(Boolean),
  };
  try {
    const sm = await get("circle", `/space_members?community_member_id=${m.id}&per_page=100`);
    const spaces = (sm?.records || []).map((r) => r.space?.name || r.space_name).filter(Boolean);
    if (spaces.length) out.spaces = spaces;
  } catch {}
  return compact(out);
}

// ---------- SamCart: orders, refunds and subscriptions ----------
async function samcart(email) {
  const found = await get("samcart", `/v1/customers?email=${encodeURIComponent(email)}`);
  const customers = list(found).filter((c) => (c.email || "").toLowerCase() === email);
  if (!customers.length) return { customer: false };
  const orders = [];
  const subscriptions = [];
  // One email can have several SamCart customer records, so check each.
  await Promise.all(customers.slice(0, 4).map(async (c) => {
    const [o, s] = await Promise.all([
      get("samcart", `/v1/customers/${c.id}/orders`).catch(() => null),
      get("samcart", `/v1/customers/${c.id}/subscriptions`).catch(() => null),
    ]);
    for (const ord of list(o)) {
      orders.push(compact({
        order: ord.id,
        date: day(ord.order_date || ord.created_at),
        items: (ord.cart_items || ord.items || []).map((i) => i.product_name || i.name).filter(Boolean),
        total: money(ord.total ?? ord.grand_total, ord.currency),
        status: [...new Set((ord.cart_items || []).map((i) => i.status).filter(Boolean))].join(", ") || ord.status || undefined, // charged, refunded, ...
        refunded: ord.refunded ?? undefined,
      }));
    }
    for (const sub of list(s)) {
      subscriptions.push(compact({
        product: sub.product_name || sub.product?.name,
        status: sub.status,
        started: day(sub.created_at || sub.start_date),
        next_bill: day(sub.next_rebilling_date || sub.next_bill_date),
        canceled: day(sub.canceled_at || sub.cancellation_date),
        price: money(sub.recurring_price ?? sub.price, sub.currency),
      }));
    }
  }));
  orders.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return compact({ customer: true, orders: orders.slice(0, 25), subscriptions });
}

// ---------- Kit: email list status ----------
async function kit(email) {
  const found = await get("kit", `/v3/subscribers?email_address=${encodeURIComponent(email)}`);
  const s = found?.subscribers?.[0];
  if (!s) return { on_list: false };
  const tags = await get("kit", `/v3/subscribers/${s.id}/tags`).catch(() => null);
  return compact({
    on_list: true,
    state: s.state, // active, cancelled (unsubscribed), bounced, complained, inactive
    since: day(s.created_at),
    tags: (tags?.tags || []).map((t) => t.name).filter(Boolean),
  });
}

// ---------- EP Members sheet: membership joins and cancellations (Uscreen legacy, Circle, Kajabi) ----------
let membersCache = { at: 0, rows: null };
const sheetDate = (v) => {
  const n = Number(v);
  if (n > 30000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + n * 864e5).toISOString().slice(0, 10);
  return day(v);
};
async function members(email) {
  if (!membersCache.rows || Date.now() - membersCache.at > 10 * 60 * 1000) {
    membersCache = { at: Date.now(), rows: await sheetGet("members", "Members!A4:G") };
  }
  // Date | Platform | Program | Event | Member email | Member ID | Notes
  const rows = membersCache.rows.filter((r) => String(r[4] || "").trim().toLowerCase() === email);
  if (!rows.length) return { events: [] };
  return {
    events: rows.slice(-30).map((r) => compact({ date: sheetDate(r[0]), platform: r[1], program: r[2], event: r[3], note: r[6] || undefined })),
  };
}

const PLATFORMS = { circle, samcart, kit, members };

export const lookupsConfigured = () => bridgeConfigured();

export async function lookupAccount(email, which = Object.keys(PLATFORMS)) {
  const names = which.map((n) => (n === "uscreen" ? "members" : n)).filter((n, i, a) => PLATFORMS[n] && a.indexOf(n) === i);
  const settled = await Promise.allSettled(names.map((n) => PLATFORMS[n](email)));
  const result = { email, checked_at: new Date().toISOString().slice(0, 16) + "Z" };
  names.forEach((n, i) => {
    result[n] = settled[i].status === "fulfilled" ? settled[i].value : { error: "couldn't reach it just now" };
    if (settled[i].status === "rejected") console.error(`lookup ${n} failed`, settled[i].reason);
  });
  return result;
}
