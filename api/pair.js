// Signs in the Home Screen app when the email link opens in the browser.
// On iPhone, a Home Screen app keeps its own storage, apart from Safari, so a
// sign-in link that opens in Safari can't sign the app in by itself. The app
// makes a long random "pair" id and puts it in the link. When the link signs
// Safari in, Safari hands its sign-in to this route under that id (then signs
// itself out), and the waiting app collects it once and is signed in.
// Hand-overs are kept in the readings table (marked deleted, so they never
// show up as readings), last at most 20 minutes, and can be collected once.
const { send, readJson, currentUser, supaUrl, supaAdmin } = require("./_lib");

const MAX_AGE = 20 * 60 * 1000;
const okId = id => /^[a-f0-9]{32}$/.test(id || "");
const rest = (path, init = {}) => fetch(supaUrl() + "/rest/v1/" + path, {
  ...init, headers: { apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin(), "Content-Type": "application/json", ...(init.headers || {}) }
});

module.exports = async (req, res) => {
  if (!supaUrl() || !supaAdmin()) return send(res, 503, { error: "Not set up" });
  try {
    if (req.method === "POST") {
      const user = await currentUser(req);
      if (!user) return send(res, 401, { error: "Not signed in" });
      const body = await readJson(req, 8000);
      if (!okId(body.id) || typeof body.refresh_token !== "string" || body.refresh_token.length > 2000) return send(res, 400, { error: "Bad request" });
      const r = await rest("readings", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ user_id: user.id, id: "pair:" + body.id, ts: Date.now(), k: "pair", d: { rt: body.refresh_token }, deleted: true }) });
      if (!r.ok) throw new Error("save " + r.status + " " + (await r.text()).slice(0, 200));
      return send(res, 200, { ok: true });
    }
    const id = new URL(req.url, "http://x").searchParams.get("id");
    if (!okId(id)) return send(res, 400, { error: "Bad request" });
    const q = "readings?id=eq." + encodeURIComponent("pair:" + id);
    const r = await rest(q + "&select=ts,d");
    const rows = r.ok ? await r.json() : [];
    if (!rows.length) return send(res, 200, { waiting: true });
    await rest(q, { method: "DELETE" });
    const row = rows[0];
    if (Date.now() - Number(row.ts) > MAX_AGE || !row.d || !row.d.rt) return send(res, 200, { waiting: true });
    send(res, 200, { refresh_token: row.d.rt });
  } catch (e) {
    console.error("pair", e);
    send(res, 500, { error: "Try again" });
  }
};
