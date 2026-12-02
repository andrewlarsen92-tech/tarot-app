// Shared helpers for the server functions. Vercel does not turn files that
// start with "_" into web addresses, so this file is private to the server.
const env = process.env, names = Object.keys(env);

// The Vercel Supabase integration may add a prefix to variable names, so any
// variable ending in the given suffix is accepted.
function pick(suffixes) {
  for (const sfx of suffixes) {
    const exact = env[sfx] || env["NEXT_PUBLIC_" + sfx];
    if (exact) return exact;
    const any = names.find(n => n.endsWith(sfx) && env[n]);
    if (any) return env[any];
  }
  return "";
}
const supaUrl = () => pick(["SUPABASE_URL"]).replace(/\/+$/, "");
const supaAnon = () => pick(["SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"]);
const supaAdmin = () => pick(["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"]);

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function readRaw(req, limit = 200000) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on("data", c => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else parts.push(c); });
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}
async function readJson(req, limit) {
  const raw = await readRaw(req, limit);
  try { return JSON.parse(raw.toString("utf8") || "{}"); } catch (e) { return {}; }
}

// Who is calling? Asks Supabase about the sign-in token the page sends, which
// also returns the account's app_metadata (where Premium is kept). Only the
// server, with the service role key, can change app_metadata.
async function currentUser(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || "");
  if (!m || !supaUrl() || !supaAnon()) return null;
  const r = await fetch(supaUrl() + "/auth/v1/user", { headers: { apikey: supaAnon(), Authorization: "Bearer " + m[1] } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}
const isPremium = u => !!(u && u.app_metadata && u.app_metadata.premium);

async function setAppMeta(userId, meta) {
  const r = await fetch(supaUrl() + "/auth/v1/admin/users/" + encodeURIComponent(userId), {
    method: "PUT",
    headers: { apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin(), "Content-Type": "application/json" },
    body: JSON.stringify({ app_metadata: meta })
  });
  if (!r.ok) throw new Error("Supabase update failed: " + r.status + " " + (await r.text()).slice(0, 200));
}

async function getUserAdmin(userId) {
  const r = await fetch(supaUrl() + "/auth/v1/admin/users/" + encodeURIComponent(userId), { headers: { apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin() } });
  return r.ok ? r.json() : null;
}

// Every account (Supabase Auth admin list, 1000 per page).
async function allUsers() {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const r = await fetch(supaUrl() + "/auth/v1/admin/users?page=" + page + "&per_page=1000", { headers: { apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin() } });
    if (!r.ok) throw new Error("Supabase users: " + r.status + " " + (await r.text()).slice(0, 200));
    const j = await r.json();
    const list = Array.isArray(j) ? j : j.users || [];
    out.push(...list);
    if (list.length < 1000) break;
  }
  return out;
}

// The address the visitor is using (fairiestell.com, www, or a preview), so
// Stripe sends them back to the same place.
function origin(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "fairiestell.com";
  const proto = req.headers["x-forwarded-proto"] || "https";
  return proto.split(",")[0] + "://" + host.split(",")[0];
}

let stripeClient = null;
function stripe() {
  if (!env.STRIPE_SECRET_KEY) return null;
  if (!stripeClient) stripeClient = require("stripe")(env.STRIPE_SECRET_KEY);
  return stripeClient;
}

module.exports = { pick, supaUrl, supaAnon, supaAdmin, send, readRaw, readJson, currentUser, isPremium, setAppMeta, getUserAdmin, allUsers, origin, stripe };
