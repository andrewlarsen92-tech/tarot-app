// Stripe calls this address when someone pays, starts a trial, renews, stops
// paying or cancels. It turns Premium on or off on their Supabase account.
// Stripe signs every call; anything without a good signature is refused.
const { send, readRaw, setAppMeta, stripe, supaAdmin } = require("./_lib");

const LIVE = ["active", "trialing"]; // past_due, unpaid, canceled, etc. turn Premium off

async function applySubscription(sub) {
  const userId = sub.metadata && sub.metadata.user_id;
  if (!userId) return;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer && sub.customer.id;
  await setAppMeta(userId, {
    premium: LIVE.includes(sub.status),
    stripe_customer: customer || null,
    premium_status: sub.status
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe(), secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret || !supaAdmin()) return send(res, 503, { error: "Payments are not set up yet." });
  let event;
  try {
    const raw = await readRaw(req, 1000000);
    event = s.webhooks.constructEvent(raw, req.headers["stripe-signature"], secret);
  } catch (e) {
    return send(res, 400, { error: "Bad signature" });
  }
  try {
    const o = event.data.object;
    if (event.type === "checkout.session.completed" && o.mode === "subscription" && o.subscription) {
      const sub = await s.subscriptions.retrieve(typeof o.subscription === "string" ? o.subscription : o.subscription.id);
      if (!(sub.metadata && sub.metadata.user_id) && o.client_reference_id) sub.metadata = { ...sub.metadata, user_id: o.client_reference_id };
      await applySubscription(sub);
    } else if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      await applySubscription(o);
    }
    send(res, 200, { received: true });
  } catch (e) {
    console.error("webhook", event.type, e);
    send(res, 500, { error: "Could not update the account" }); // Stripe will try again
  }
};
