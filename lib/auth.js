// Email verification for account lookups.
// Ether only looks at a visitor's account after they type a 6-digit code we emailed to that address.
// Nothing is stored on the server: the widget carries two signed tokens (pending, verified) between requests.
// The model never sees the code or the tokens; it only calls tools, and the lookup tool reads the
// verified email from the signed token, never from what the visitor or the model types.
import crypto from "node:crypto";

// ETHER_SECRET if set; otherwise derived from the Make bridge address, which is itself secret.
const SECRET = () =>
  process.env.ETHER_SECRET ||
  (process.env.MAKE_BRIDGE_URL ? crypto.createHash("sha256").update(`ether-auth:${process.env.MAKE_BRIDGE_URL}`).digest("hex") : "");
export const authConfigured = () => SECRET().length >= 32;

const b64 = (s) => Buffer.from(s).toString("base64url");
const unb64 = (s) => Buffer.from(s, "base64url").toString();
const sign = (data) => crypto.createHmac("sha256", SECRET()).update(data).digest("base64url");

function seal(obj) {
  const data = b64(JSON.stringify(obj));
  return `${data}.${sign(data)}`;
}
function open(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const expected = sign(data);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const obj = JSON.parse(unb64(data));
    return obj.x > Date.now() ? obj : null;
  } catch {
    return null;
  }
}

export const normEmail = (e) => String(e || "").trim().toLowerCase();
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

export function newCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

// Pending: the email we sent a code to, a hash of the code, and attempts used. Lasts 15 minutes.
export function makePending(email, code, tries = 0, expires = Date.now() + 15 * 60 * 1000) {
  return seal({ k: "p", e: normEmail(email), h: sign(`code:${normEmail(email)}:${code}`), t: tries, x: expires });
}

export function checkCode(pendingToken, code) {
  const p = open(pendingToken);
  if (!p || p.k !== "p") return { ok: false, reason: "expired" };
  if (p.t >= 5) return { ok: false, reason: "too_many" };
  const want = sign(`code:${p.e}:${String(code || "").replace(/\D/g, "")}`);
  if (want !== p.h) return { ok: false, reason: "wrong", pending: seal({ ...p, t: p.t + 1 }), left: 4 - p.t };
  return { ok: true, email: p.e };
}

// Verified: lasts 2 hours, for this browser tab's chat.
export function makeVerified(email) {
  return seal({ k: "v", e: normEmail(email), x: Date.now() + 2 * 60 * 60 * 1000 });
}

export function verifiedEmail(token) {
  const v = open(token);
  return v && v.k === "v" ? v.e : null;
}
