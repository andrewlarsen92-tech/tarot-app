// Stripe calls this address when someone pays, starts a trial, renews, stops
// paying or cancels. It turns Premium on or off on their Supabase account.
// The message itself is never trusted: the app asks Stripe directly for the
// checkout or subscription it names, and uses what Stripe says. If a signing
// secret is set in Vercel (STRIPE_WEBHOOK_SECRET), the signature is checked too.
const { send, readRaw, stripe, supaAdmin } = require("./_lib");
const { applySubscription } = require("./_stripe");

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe();
  if (!s || !supaAdmin()) return send(res, 503, { error: "Payments are not set up yet." });
  let event;
  try {
    const raw = await readRaw(req, 1000000);
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    event = secret ? s.webhooks.constructEvent(raw, req.headers["stripe-signature"], secret) : JSON.parse(raw.toString("utf8"));
  } catch (e) {
    return send(res, 400, { error: "Bad request" });
  }
  try {
    const o = event && event.data && event.data.object;
    const id = o && typeof o.id === "string" ? o.id : "";
    if (event.type === "checkout.session.completed" && /^cs_/.test(id)) {
      const cs = await s.checkout.sessions.retrieve(id);
      if (cs.mode === "subscription" && cs.subscription) {
        const sub = await s.subscriptions.retrieve(typeof cs.subscription === "string" ? cs.subscription : cs.subscription.id);
        await applySubscription(sub, cs.client_reference_id);
      }
    } else if (/^customer\.subscription\./.test(event.type) && /^sub_/.test(id)) {
      await applySubscription(await s.subscriptions.retrieve(id));
    }
    send(res, 200, { received: true });
  } catch (e) {
    if (e && e.statusCode === 404) return send(res, 200, { received: true, ignored: true });
    console.error("webhook", event && event.type, e);
    send(res, 500, { error: "Could not update the account" }); // Stripe will try again
  }
};
