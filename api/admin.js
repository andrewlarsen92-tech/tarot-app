// The owner's private stats page (/admin) asks this for its numbers. It only
// answers when the request carries the password saved in Vercel as
// ADMIN_PASSWORD. Accounts come from Supabase Auth, plans from Stripe, and
// usage from the app_events table (see api/track.js).
const crypto = require("crypto");
const { send, readJson, supaUrl, supaAdmin, stripe } = require("./_lib");
const { fetchEvents, SQL, dbUrl } = require("./_events");

const hash = s => crypto.createHash("sha256").update(String(s)).digest();
function passwordOk(given) {
  const real = process.env.ADMIN_PASSWORD || "";
  if (!real || typeof given !== "string" || !given) return false;
  return crypto.timingSafeEqual(hash(given), hash(real));
}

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

// customer id -> subscription summary (the newest subscription per customer)
async function stripeSubs() {
  const s = stripe();
  if (!s) return { ok: false, map: {}, why: "STRIPE_SECRET_KEY is not set" };
  const map = {};
  try {
    let n = 0;
    for await (const sub of s.subscriptions.list({ status: "all", limit: 100 })) {
      const cust = typeof sub.customer === "string" ? sub.customer : sub.customer && sub.customer.id;
      const price = sub.items && sub.items.data[0] && sub.items.data[0].price || {};
      const row = {
        status: sub.status, created: sub.created * 1000,
        interval: price.recurring ? price.recurring.interval : "", amount: (price.unit_amount || 0) / 100,
        currency: (price.currency || "usd").toUpperCase(), cancelling: !!sub.cancel_at_period_end,
        trial_end: sub.trial_end ? sub.trial_end * 1000 : null, livemode: sub.livemode
      };
      if (!map[cust] || map[cust].created < row.created) map[cust] = row;
      if (++n >= 5000) break;
    }
    return { ok: true, map };
  } catch (e) {
    return { ok: false, map, why: e.message };
  }
}

function fmt(tz) {
  let f;
  try { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }); }
  catch (e) { f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }); }
  return ts => {
    const p = {}; f.formatToParts(new Date(ts)).forEach(x => p[x.type] = x.value);
    return { day: p.year + "-" + p.month + "-" + p.day, month: p.year + "-" + p.month, hour: +p.hour % 24 };
  };
}
const inc = (o, k, n = 1) => { if (k != null && k !== "") o[k] = (o[k] || 0) + n; };
const top = (o, n, key = "name") => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ [key]: k, count: v }));

function usageStats(events, when, users) {
  const deviceUser = {};
  for (const e of events) if (e.user_id) deviceUser[e.device] = e.user_id;
  const per = {}; // user id -> usage numbers
  const P = id => per[id] || (per[id] = { visits: 0, time: 0, readings: 0, questions: 0, ai: 0, last: 0 });
  const emailOf = {}; users.forEach(u => emailOf[u.id] = u.email);

  const devices = new Set(), visits = new Set(), days = {}, hours = Array(24).fill(0);
  const spreads = {}, topics = {}, qtext = {}, views = {}, cards = {}, searches = {}, platforms = {}, checkout = {};
  const recentQ = [], visitTime = {};
  let time = 0, ai = 0, premiumView = 0, locked = 0, shares = 0, pwa = 0, browser = 0, signins = 0;
  const aiUsers = new Set(), platformSeen = new Set();

  for (const e of events) {
    const t = Date.parse(e.ts), w = when(t), uid = e.user_id || deviceUser[e.device] || null;
    const d = days[w.day] || (days[w.day] = { devices: new Set(), visits: 0, time: 0, readings: 0 });
    d.devices.add(e.device); devices.add(e.device);
    const m = e.meta || {};
    if (uid) P(uid).last = Math.max(P(uid).last, t);
    switch (e.kind) {
      case "open":
        if (e.visit) visits.add(e.visit);
        d.visits++; hours[w.hour]++;
        if (uid) P(uid).visits++;
        if (!platformSeen.has(e.device)) { platformSeen.add(e.device); inc(platforms, m.os || "Other"); if (m.pwa) pwa++; else browser++; }
        break;
      case "time":
        time += e.value || 0; d.time += e.value || 0;
        if (e.visit) visitTime[e.visit] = (visitTime[e.visit] || 0) + (e.value || 0);
        if (uid) P(uid).time += e.value || 0;
        break;
      case "view": inc(views, e.name); break;
      case "spread_start": case "spread_done": {
        const key = (m.mode === "inperson" ? "In Person" : "Fairy") + "|" + (e.name || "?");
        const s = spreads[key] || (spreads[key] = { started: 0, done: 0 });
        if (e.kind === "spread_start") s.started++; else { s.done++; d.readings++; if (uid) P(uid).readings++; }
        break;
      }
      case "question": {
        inc(topics, e.name || "General");
        const txt = (m.text || "").trim();
        if (txt) inc(qtext, txt.charAt(0).toUpperCase() + txt.slice(1));
        if (uid) P(uid).questions++;
        recentQ.push({ ts: t, text: txt, topic: e.name || "", mode: m.mode === "inperson" ? "In Person" : "Fairy", preset: !!m.preset, who: uid ? emailOf[uid] || "account" : "" });
        break;
      }
      case "ai": ai++; aiUsers.add(uid || e.device); if (uid) P(uid).ai++; break;
      case "premium_view": premiumView++; break;
      case "locked": locked++; inc(checkout, "locked:" + (e.name || "?")); break;
      case "checkout": inc(checkout, e.name || "?"); break;
      case "card": inc(cards, e.name); break;
      case "search": inc(searches, (e.name || "").toLowerCase()); break;
      case "share": shares++; break;
      case "signin": signins++; break;
    }
  }
  const vt = Object.values(visitTime).filter(v => v > 0).sort((a, b) => a - b);
  const lockedBySpread = Object.entries(checkout).filter(([k]) => k.startsWith("locked:")).map(([k, v]) => ({ name: k.slice(7), count: v })).sort((a, b) => b.count - a.count);
  return {
    per,
    usage: {
      devices: devices.size, visits: visits.size || Object.values(days).reduce((a, d) => a + d.visits, 0),
      signed_in_devices: Object.keys(deviceUser).length,
      time_total: time, time_avg_visit: vt.length ? Math.round(time / vt.length) : 0, time_median_visit: vt.length ? vt[Math.floor(vt.length / 2)] : 0,
      time_avg_device: devices.size ? Math.round(time / devices.size) : 0,
      per_day: Object.keys(days).sort().map(k => ({ day: k, devices: days[k].devices.size, visits: days[k].visits, time: days[k].time, readings: days[k].readings })),
      hours,
      spreads: Object.entries(spreads).map(([k, v]) => ({ mode: k.split("|")[0], name: k.split("|").slice(1).join("|"), started: v.started, done: v.done })).sort((a, b) => (b.done + b.started) - (a.done + a.started)),
      topics: top(topics, 30), top_questions: top(qtext, 25, "text"),
      recent_questions: recentQ.sort((a, b) => b.ts - a.ts).slice(0, 60),
      views: top(views, 20), cards: top(cards, 15), searches: top(searches, 15, "text"),
      platforms: top(platforms, 10), pwa, browser,
      ai: { messages: ai, people: aiUsers.size },
      funnel: { premium_view: premiumView, locked, checkout_monthly: checkout.monthly || 0, checkout_yearly: checkout.yearly || 0, locked_by_spread: lockedBySpread.slice(0, 10) },
      shares, signins
    }
  };
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  if (!process.env.ADMIN_PASSWORD) return send(res, 503, { error: "no_password" });
  const body = await readJson(req, 5000).catch(() => ({}));
  if (!passwordOk(body.password)) {
    await new Promise(ok => setTimeout(ok, 1500)); // slows down password guessing
    return send(res, 401, { error: "Wrong password" });
  }
  if (!supaUrl() || !supaAdmin()) return send(res, 503, { error: "Supabase is not connected (SUPABASE_SERVICE_ROLE_KEY missing)." });

  const days = [7, 30, 90, 365].includes(+body.days) ? +body.days : 0;
  const tz = typeof body.tz === "string" && /^[A-Za-z_\/+-]{1,40}$/.test(body.tz) ? body.tz : "Asia/Bangkok";
  const when = fmt(tz);
  const since = days ? new Date(Date.now() - days * 86400000).toISOString() : null;

  try {
    const [users, subs, events] = await Promise.all([
      allUsers(),
      stripeSubs(),
      fetchEvents(since).catch(e => { console.error("admin events", e.message); return undefined; })
    ]);
    const { per, usage } = usageStats(events || [], when, users);

    let paid = 0, trial = 0, gift = 0, free = 0, mrr = 0, currency = "USD", monthly = 0, yearly = 0;
    Object.values(subs.map).forEach(s => {
      if (s.status !== "active") return;
      currency = s.currency;
      if (s.interval === "year") { yearly++; mrr += s.amount / 12; } else { monthly++; mrr += s.amount; }
    });
    const months = {};
    const accounts = users.map(u => {
      const am = u.app_metadata || {}, sub = am.stripe_customer ? subs.map[am.stripe_customer] : null;
      let status = "Free";
      if (am.gift) status = "Gift";
      else if (sub ? sub.status === "trialing" : am.premium && am.premium_status === "trialing") status = "Trial";
      else if (am.premium) status = "Premium";
      if (status === "Premium") paid++; else if (status === "Trial") trial++; else if (status === "Gift") gift++; else free++;
      let plan = "";
      if (sub) {
        plan = (sub.interval === "year" ? "Yearly" : "Monthly") + " · $" + sub.amount.toFixed(2);
        if (sub.status === "trialing") plan += " · trial ends " + new Date(sub.trial_end).toISOString().slice(0, 10);
        else if (sub.status !== "active") plan += " · " + sub.status.replace(/_/g, " ");
        if (sub.cancelling) plan += " · cancelling";
      } else if (am.gift) plan = "Gift code (lifetime)";
      else if (am.premium_status && !am.premium) plan = "Ended (" + am.premium_status + ")";
      const created = Date.parse(u.created_at);
      const mk = when(created).month;
      const mo = months[mk] || (months[mk] = { month: mk, total: 0, free: 0, premium: 0 });
      mo.total++; if (status === "Free") mo.free++; else mo.premium++;
      const p = per[u.id] || {};
      return {
        id: u.id, name: (u.user_metadata && u.user_metadata.name) || "", email: u.email || u.phone || "",
        created, last_sign_in: u.last_sign_in_at ? Date.parse(u.last_sign_in_at) : null, confirmed: !!(u.email_confirmed_at || u.confirmed_at),
        status, plan, visits: p.visits || 0, time: p.time || 0, readings: p.readings || 0, questions: p.questions || 0, ai: p.ai || 0, last_active: p.last || null
      };
    }).sort((a, b) => b.created - a.created);

    const now = when(Date.now());
    send(res, 200, {
      generated: Date.now(), tz, days,
      setup: {
        events: events !== null && events !== undefined, events_error: events === undefined,
        sql: events === null ? SQL.replace(/\nnotify[^\n]*/, "") : "", db: !!dbUrl(),
        stripe: subs.ok, stripe_why: subs.ok ? "" : subs.why
      },
      totals: {
        accounts: users.length, premium: paid, trial, gift, free,
        mrr: Math.round(mrr * 100) / 100, currency, monthly, yearly,
        new_this_month: accounts.filter(a => when(a.created).month === now.month).length,
        new_30d: accounts.filter(a => a.created >= Date.now() - 30 * 86400000).length,
        active_30d: accounts.filter(a => (a.last_active || 0) >= Date.now() - 30 * 86400000 || (a.last_sign_in || 0) >= Date.now() - 30 * 86400000).length
      },
      signups: Object.values(months).sort((a, b) => a.month < b.month ? -1 : 1),
      accounts, usage, this_month: now.month
    });
  } catch (e) {
    console.error("admin", e);
    send(res, 500, { error: e.message || "Could not load the stats." });
  }
};
