// Receives usage events from the app (see track() in index.html) and stores
// them for the owner's stats page. Only a short list of event kinds is
// accepted, every text is clipped, and a batch holds at most 40 events.
// Sign-in tokens are checked with Supabase, so an event is only linked to an
// account when it really comes from that account.
const { send, readJson, supaUrl, supaAnon, supaAdmin } = require("./_lib");
const { insertEvents } = require("./_events");

const KINDS = new Set(["open", "time", "view", "spread_start", "spread_done", "question", "ai", "premium_view", "locked", "checkout", "card", "search", "share", "signin"]);
const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

function cleanMeta(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const out = {}; let n = 0;
  for (const k of Object.keys(m)) {
    if (n >= 8 || !/^[a-z_]{1,16}$/.test(k)) continue;
    const v = m[k];
    if (typeof v === "string") out[k] = clip(v, 300);
    else if (typeof v === "number" && isFinite(v)) out[k] = Math.round(v * 100) / 100;
    else if (typeof v === "boolean") out[k] = v;
    else continue;
    n++;
  }
  return n ? out : null;
}

// token -> { id, until }: one Supabase check per token every few minutes.
const tokens = new Map();
async function userIdFor(token) {
  if (!token || typeof token !== "string" || token.length > 4000 || !supaAnon()) return null;
  const hit = tokens.get(token);
  if (hit && hit.until > Date.now()) return hit.id;
  let id = null;
  try {
    const r = await fetch(supaUrl() + "/auth/v1/user", { headers: { apikey: supaAnon(), Authorization: "Bearer " + token } });
    if (r.ok) { const u = await r.json(); id = u && u.id || null; }
  } catch (e) { id = null; }
  if (tokens.size > 500) tokens.clear();
  tokens.set(token, { id, until: Date.now() + 5 * 60 * 1000 });
  return id;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  if (!supaUrl() || !supaAdmin()) return send(res, 200, { ok: false });
  let body;
  try { body = await readJson(req, 30000); } catch (e) { return send(res, 413, { error: "Too large" }); }
  const device = clip(body.d, 40), visit = clip(body.v, 40);
  if (!/^[a-z0-9]{8,40}$/.test(device) || !Array.isArray(body.e)) return send(res, 400, { error: "Bad request" });
  const user = await userIdFor(body.t);
  const now = Date.now();
  const rows = body.e.slice(0, 40).map(e => {
    if (!Array.isArray(e) || !KINDS.has(e[0])) return null;
    let value = e[2] != null && e[2] !== "" && Number.isFinite(+e[2]) ? Math.round(+e[2]) : null;
    if (e[0] === "time") { if (!(value > 0)) return null; value = Math.min(value, 1800); }
    // The page queues events while offline; keep the time they happened if it is recent.
    const at = +e[4], ts = at > now - 3 * 86400000 && at <= now + 60000 ? new Date(at) : new Date(now);
    return { ts: ts.toISOString(), device, visit: /^[a-z0-9]{4,40}$/.test(visit) ? visit : null, user_id: user, kind: e[0], name: clip(e[1], 120) || null, value, meta: cleanMeta(e[3]) };
  }).filter(Boolean);
  if (!rows.length) return send(res, 200, { ok: true, saved: 0 });
  try {
    const ok = await insertEvents(rows);
    send(res, 200, { ok, saved: ok ? rows.length : 0 });
  } catch (e) {
    console.error("track", e.message);
    send(res, 200, { ok: false });
  }
};
