// Username and password sign-in.
// A new account confirms its email once, with the link we email. After that
// the person signs in with their username (or email) and password, and stays
// signed in on that device until they tap Sign out.
//
// The username is kept in the account's app_metadata, which only this server
// (with the service role key) can change, so two accounts can never share one.
//
// POST { action: "check",  username }            -> is the username free?
// POST { action: "login",  who, password }       -> sign in (who = username or email)
// POST { action: "forgot", who, redirect }       -> email a one-time sign-in link
// POST { action: "setup",  username?, password? } (signed in) -> save username and/or password
const { send, readJson, currentUser, supaUrl, supaAnon, supaAdmin, allUsers, origin } = require("./_lib");

const cleanName = u => String(u || "").trim().toLowerCase();
const nameOk = u => /^[a-z0-9][a-z0-9._-]{2,19}$/.test(u);
const passOk = p => typeof p === "string" && p.length >= 8 && p.length <= 72;
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const userName = u => ((u && u.app_metadata) || {}).username || "";

async function findByUsername(name) {
  const users = await allUsers();
  return users.find(u => userName(u) === name) || null;
}

// Supabase Auth calls made for the visitor, passing on their address so
// Supabase's own limits on repeated tries apply per person.
function authFetch(req, path, body) {
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const headers = { apikey: supaAnon(), Authorization: "Bearer " + supaAnon(), "Content-Type": "application/json" };
  if (ip) headers["X-Forwarded-For"] = ip;
  return fetch(supaUrl() + "/auth/v1/" + path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function login(req, res, body) {
  const who = String(body.who || "").trim(), password = body.password;
  if (!who || typeof password !== "string" || !password) return send(res, 400, { error: "Please enter your username and password." });
  let email = "";
  if (isEmail(who)) email = who.toLowerCase();
  else { const u = await findByUsername(cleanName(who)); email = u ? u.email : ""; }
  const wrong = () => send(res, 401, { error: "That username and password don’t match. Please try again, or tap “Forgot your password?”." });
  if (!email) return wrong();
  const r = await authFetch(req, "token?grant_type=password", { email, password });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.access_token) return send(res, 200, { access_token: j.access_token, refresh_token: j.refresh_token });
  const why = String(j.error_code || j.msg || j.error_description || j.message || "");
  if (r.status === 429) return send(res, 429, { error: "Too many tries. Please wait a few minutes and try again." });
  if (/not.?confirmed/i.test(why)) return send(res, 403, { error: "Please confirm your email first: tap the link in the email we sent you." });
  return wrong();
}

async function forgot(req, res, body) {
  const who = String(body.who || "").trim();
  if (!who) return send(res, 400, { error: "Please enter your username or email." });
  const home = origin(req);
  const redirect = typeof body.redirect === "string" && body.redirect.startsWith(home + "/") ? body.redirect : home + "/?reset=1";
  let email = "";
  if (isEmail(who)) email = who.toLowerCase();
  else { const u = await findByUsername(cleanName(who)); email = u ? u.email : ""; }
  if (email) {
    const r = await authFetch(req, "otp?redirect_to=" + encodeURIComponent(redirect), { email, create_user: false });
    if (r.status === 429) return send(res, 429, { error: "Please wait a minute before asking for another email." });
  }
  // The same answer whether or not the account exists, so nobody can use this to find out who has one.
  send(res, 200, { ok: true });
}

async function setup(req, res, body) {
  const user = await currentUser(req);
  if (!user) return send(res, 401, { error: "Please sign in again." });
  if (!userName(user) && body.username === undefined) return send(res, 400, { error: "Please choose a username." });
  const change = {};
  if (body.username !== undefined) {
    const name = cleanName(body.username);
    if (!nameOk(name)) return send(res, 400, { error: "Usernames are 3 to 20 letters or numbers (dots, dashes and underscores are fine too)." });
    if (name !== userName(user)) {
      const other = await findByUsername(name);
      if (other && other.id !== user.id) return send(res, 409, { error: "Sorry, that username is taken. Please try another." });
      change.app_metadata = Object.assign({}, user.app_metadata, { username: name });
    }
  }
  if (body.password !== undefined) {
    if (!passOk(body.password)) return send(res, 400, { error: "Your password needs at least 8 characters." });
    change.password = body.password;
    change.app_metadata = Object.assign({}, user.app_metadata, change.app_metadata, { has_pw: true });
  }
  if (Object.keys(change).length) {
    const r = await fetch(supaUrl() + "/auth/v1/admin/users/" + encodeURIComponent(user.id), {
      method: "PUT",
      headers: { apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin(), "Content-Type": "application/json" },
      body: JSON.stringify(change)
    });
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      if (/weak|pwned|password/i.test(t)) return send(res, 400, { error: "Please choose a stronger password." });
      throw new Error("save " + r.status + " " + t);
    }
  }
  send(res, 200, { ok: true });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  if (!supaUrl() || !supaAnon() || !supaAdmin()) return send(res, 503, { error: "Sign-in is not set up yet." });
  try {
    const body = await readJson(req, 8000);
    if (body.action === "check") {
      const name = cleanName(body.username);
      if (!nameOk(name)) return send(res, 200, { ok: false, free: false });
      return send(res, 200, { ok: true, free: !(await findByUsername(name)) });
    }
    if (body.action === "login") return await login(req, res, body);
    if (body.action === "forgot") return await forgot(req, res, body);
    if (body.action === "setup") return await setup(req, res, body);
    send(res, 400, { error: "Unknown action" });
  } catch (e) {
    console.error("auth", e);
    send(res, 500, { error: "Something went wrong. Please try again." });
  }
};
