// Right after Checkout, the app asks this to turn Premium on straight away
// (without waiting for the webhook). It only accepts a checkout that belongs to
// the signed-in person, and checks the subscription with Stripe.
const { send, readJson, currentUser, stripe, supaAdmin } = require("./_lib");
const { applySubscription } = require("./_stripe");

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe();
  if (!s || !supaAdmin()) return send(res, 503, { error: "Payments are not set up yet." });
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: "Please sign in first." });
    const body = await readJson(req, 2000);
    let sub = null;
    if (/^cs_[A-Za-z0-9_]+$/.test(body.session_id || "")) {
      const cs = await s.checkout.sessions.retrieve(body.session_id);
      if (cs.client_reference_id !== user.id) return send(res, 403, { error: "That payment belongs to another account." });
      if (cs.subscription) sub = await s.subscriptions.retrieve(typeof cs.subscription === "string" ? cs.subscription : cs.subscription.id);
    } else if (user.app_metadata && user.app_metadata.stripe_customer) {
      const list = await s.subscriptions.list({ customer: user.app_metadata.stripe_customer, status: "all", limit: 10 });
      sub = list.data.find(x => ["active", "trialing"].includes(x.status)) || list.data[0] || null;
    }
    if (!sub) return send(res, 200, { premium: false });
    const premium = await applySubscription(sub, user.id);
    send(res, 200, { premium: !!premium });
  } catch (e) {
    console.error("premium-sync", e);
    send(res, 500, { error: "Could not check your membership just now." });
  }
};
