// Starts a Stripe Checkout page for Premium. The page sends the plan
// ("monthly" or "yearly") and the person's sign-in token. New members get a
// 7-day free trial. The Supabase user id travels with the subscription, so the
// webhook knows whose account to turn Premium on.
const { send, readJson, currentUser, isPremium, origin, stripe, supaAdmin } = require("./_lib");
const { setup } = require("./_stripe");
const TRIAL_DAYS = 7;

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe();
  if (!s || !supaAdmin()) return send(res, 503, { error: "Payments are not set up yet." });
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: "Please sign in first." });
    if (isPremium(user)) return send(res, 409, { error: "You are already a Premium member." });
    const body = await readJson(req, 2000);
    const { prices } = await setup();
    if (!prices) return send(res, 503, { error: "Payments are not set up yet." });
    const price = prices[body.plan];
    if (!price) return send(res, 400, { error: "Unknown plan." });
    const home = origin(req);
    const known = user.app_metadata && user.app_metadata.stripe_customer;
    const session = await s.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price, quantity: 1 }],
      client_reference_id: user.id,
      ...(known ? { customer: known } : { customer_email: user.email }),
      metadata: { user_id: user.id },
      subscription_data: {
        metadata: { user_id: user.id },
        // A free trial only the first time someone joins.
        ...(known ? {} : { trial_period_days: TRIAL_DAYS })
      },
      allow_promotion_codes: true,
      success_url: home + "/?premium=1&session_id={CHECKOUT_SESSION_ID}#account",
      cancel_url: home + "/#home"
    });
    send(res, 200, { url: session.url });
  } catch (e) {
    console.error("checkout", e);
    send(res, 500, { error: "Could not open the payment page. Please try again." });
  }
};
