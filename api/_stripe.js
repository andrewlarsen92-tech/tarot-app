// Sets Stripe up by itself, using only the STRIPE_SECRET_KEY in Vercel:
// the "Fairies Tell Premium" product, its monthly and yearly prices, the
// webhook that tells the app about payments, and the "manage my membership"
// page. Each step first looks for what already exists, so running it again
// never makes duplicates.
const { stripe, setAppMeta, getUserAdmin } = require("./_lib");

const APP = "fairies-tell";
const SITE = (process.env.SITE_URL || "https://fairiestell.com").replace(/\/+$/, "");
const WEBHOOK_URL = SITE + "/api/stripe-webhook";
const PLANS = {
  monthly: { lookup: "fairies_tell_premium_monthly", amount: 499, interval: "month", nick: "Monthly" },
  yearly: { lookup: "fairies_tell_premium_yearly", amount: 2999, interval: "year", nick: "Yearly" }
};
const EVENTS = ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"];

async function ensureProduct(s) {
  const list = await s.products.list({ active: true, limit: 100 });
  const found = list.data.find(p => p.metadata && p.metadata.app === APP);
  if (found) return found;
  return s.products.create({ name: "Fairies Tell Premium", description: "Every spread, questions, reading history on all devices and your AI tarot reader.", metadata: { app: APP } });
}

async function ensurePrices(s) {
  // Prices set by hand in Vercel win, if Andrew ever wants different ones.
  if (process.env.STRIPE_PRICE_MONTHLY && process.env.STRIPE_PRICE_YEARLY) {
    return { monthly: process.env.STRIPE_PRICE_MONTHLY, yearly: process.env.STRIPE_PRICE_YEARLY, product: null };
  }
  const product = await ensureProduct(s);
  const have = await s.prices.list({ lookup_keys: Object.values(PLANS).map(p => p.lookup), active: true, limit: 10 });
  const out = { product: product.id };
  for (const [id, p] of Object.entries(PLANS)) {
    const got = have.data.find(x => x.lookup_key === p.lookup);
    out[id] = got ? got.id : (await s.prices.create({
      product: product.id, currency: "usd", unit_amount: p.amount, nickname: "Fairies Tell Premium " + p.nick,
      recurring: { interval: p.interval }, lookup_key: p.lookup, metadata: { app: APP }
    })).id;
  }
  return out;
}

async function ensureWebhook(s) {
  const list = await s.webhookEndpoints.list({ limit: 100 });
  const found = list.data.find(w => w.url === WEBHOOK_URL);
  if (found) {
    const missing = EVENTS.filter(e => !found.enabled_events.includes(e) && !found.enabled_events.includes("*"));
    if (missing.length || found.status !== "enabled") await s.webhookEndpoints.update(found.id, { enabled_events: [...new Set([...found.enabled_events, ...EVENTS])], disabled: false });
    return found.id;
  }
  // The app checks every payment message with Stripe directly, so the signing secret is not needed.
  const w = await s.webhookEndpoints.create({ url: WEBHOOK_URL, enabled_events: EVENTS, description: "Fairies Tell: turns Premium on and off", metadata: { app: APP } });
  return w.id;
}

async function ensurePortal(s, prices) {
  const list = await s.billingPortal.configurations.list({ active: true, limit: 100 });
  const found = list.data.find(c => c.metadata && c.metadata.app === APP);
  if (found) return found.id;
  const features = {
    customer_update: { enabled: true, allowed_updates: ["email"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" }
  };
  if (prices.product) features.subscription_update = { enabled: true, default_allowed_updates: ["price"], proration_behavior: "create_prorations", products: [{ product: prices.product, prices: [prices.monthly, prices.yearly] }] };
  const c = await s.billingPortal.configurations.create({
    business_profile: { headline: "Fairies Tell Premium: change your plan, update your card or cancel." },
    default_return_url: SITE + "/#account", features, metadata: { app: APP }
  });
  return c.id;
}

// A gift code that gives Premium for life, for Andrew and anyone he gives it to.
// It lives in Stripe (Product catalog > Coupons > "Fairies Tell Gift"), never in
// this public code. More codes can be added to that coupon in Stripe, and any
// code can be switched off there.
async function ensureGift(s) {
  const list = await s.coupons.list({ limit: 100 });
  let coupon = list.data.find(c => c.metadata && c.metadata.app === APP && c.metadata.kind === "gift");
  if (!coupon) coupon = await s.coupons.create({ name: "Fairies Tell Gift: Premium for life", percent_off: 100, duration: "forever", metadata: { app: APP, kind: "gift" } });
  const codes = await s.promotionCodes.list({ coupon: coupon.id, active: true, limit: 10 });
  if (!codes.data.length) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", bytes = require("crypto").randomBytes(8);
    const code = "FAIRY" + [...bytes].map(b => abc[b % abc.length]).join("");
    await s.promotionCodes.create({ promotion: { type: "coupon", coupon: coupon.id }, code, metadata: { app: APP } });
  }
  return coupon.id;
}
// Is this a working gift code? Checked with Stripe every time.
async function isGiftCode(s, code) {
  const clean = String(code || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{4,40}$/.test(clean)) return false;
  const list = await s.promotionCodes.list({ code: clean, active: true, limit: 5 });
  for (const pc of list.data) {
    if (pc.expires_at && pc.expires_at * 1000 < Date.now()) continue;
    const c = (pc.promotion && pc.promotion.coupon) || pc.coupon;
    const coupon = typeof c === "string" ? await s.coupons.retrieve(c) : c;
    if (coupon && coupon.valid !== false && coupon.metadata && coupon.metadata.app === APP && coupon.metadata.kind === "gift") return true;
  }
  return false;
}

// Runs every step once per server instance. Prices must work for payments to
// start; the webhook and membership page are tried each time until they work.
let done = null;
async function setup(force) {
  const s = stripe(); if (!s) throw new Error("STRIPE_SECRET_KEY is not set");
  if (done && !force && done.webhook && done.portal && done.gift) return done;
  const r = done && !force ? done : { prices: null, webhook: null, portal: null, gift: null, errors: {} };
  r.errors = {};
  try { if (!r.prices) r.prices = await ensurePrices(s); } catch (e) { r.errors.prices = e.message; }
  try { if (!r.webhook) r.webhook = await ensureWebhook(s); } catch (e) { r.errors.webhook = e.message; }
  try { if (!r.portal && r.prices) r.portal = await ensurePortal(s, r.prices); } catch (e) { r.errors.portal = e.message; }
  try { if (!r.gift) r.gift = await ensureGift(s); } catch (e) { r.errors.gift = e.message; }
  if (r.prices) done = r;
  return r;
}

// Premium is on while the subscription is active or in its free trial.
const LIVE = ["active", "trialing"];
async function applySubscription(sub, fallbackUser) {
  const userId = (sub.metadata && sub.metadata.user_id) || fallbackUser;
  if (!userId) return null;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer && sub.customer.id;
  let premium = LIVE.includes(sub.status);
  if (!premium) {
    // Gift code members keep Premium for life, even if a paid plan ends.
    const u = await getUserAdmin(userId).catch(() => null);
    if (u && u.app_metadata && u.app_metadata.gift) premium = true;
  }
  await setAppMeta(userId, { premium, stripe_customer: customer || null, premium_status: sub.status });
  return premium;
}

module.exports = { setup, applySubscription, isGiftCode, PLANS, WEBHOOK_URL, EVENTS };
