// Open https://fairiestell.com/api/stripe-setup to set Stripe up (or check it).
// It creates whatever is missing and shows a tick for each part. It never shows
// any keys, and running it again changes nothing that is already there.
const { stripe, supaAdmin } = require("./_lib");
const { setup, WEBHOOK_URL } = require("./_stripe");

const page = (rows, note) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fairies Tell payments</title>
<body style="font-family:system-ui,sans-serif;background:#0B2E6F;color:#FBE9CF;padding:24px;line-height:1.5;max-width:560px;margin:auto">
<h1 style="color:#FFD93B">Fairies Tell payments</h1>
<ul style="list-style:none;padding:0">${rows.map(([ok, t, d]) => `<li style="margin:0 0 12px"><b>${ok ? "✅" : "❌"} ${t}</b>${d ? `<br><small>${d}</small>` : ""}</li>`).join("")}</ul>
<p>${note}</p></body>`;
const esc = s => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.STRIPE_SECRET_KEY || "";
  const mode = /_test_/.test(key) ? "Test mode (no real money)" : /_live_/.test(key) ? "Live mode (real payments)" : "";
  const rows = [[!!stripe(), "Stripe key found in Vercel", mode], [!!supaAdmin(), "Supabase service key found in Vercel", supaAdmin() ? "" : "Needed so payments can turn Premium on."]];
  if (!stripe()) return res.end(page(rows, "Add STRIPE_SECRET_KEY in Vercel (Secret, linked to tarot-app), redeploy, then open this page again."));
  const r = await setup(true).catch(e => ({ errors: { prices: e.message } }));
  rows.push([!!r.prices, "Premium product with $4.99 / month and $29.99 / year prices", esc(r.errors.prices)]);
  rows.push([!!r.webhook, "Payment messages sent to " + WEBHOOK_URL, esc(r.errors.webhook)]);
  rows.push([!!r.portal, "“Manage my membership” page", esc(r.errors.portal)]);
  rows.push([!!r.gift, "Gift code for free Premium for life", r.gift ? "Find the code in Stripe: Product catalog → Coupons → “Fairies Tell Gift: Premium for life”." : esc(r.errors.gift)]);
  const ok = rows.every(x => x[0]);
  res.end(page(rows, ok ? "All set! The Start free trial buttons in the app now work." : "Something is missing. If it says permission, give the Stripe key that permission, then open this page again."));
};
