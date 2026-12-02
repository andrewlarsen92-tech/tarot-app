// Opens Stripe's own "manage my membership" page, where a member can change
// plan, update their card, see receipts or cancel.
const { send, currentUser, origin, stripe } = require("./_lib");
const { setup } = require("./_stripe");

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe();
  if (!s) return send(res, 503, { error: "Payments are not set up yet." });
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: "Please sign in first." });
    const customer = user.app_metadata && user.app_metadata.stripe_customer;
    if (!customer) return send(res, 404, { error: "No membership was found for this account." });
    const { portal } = await setup().catch(() => ({}));
    const p = await s.billingPortal.sessions.create({ customer, return_url: origin(req) + "/#account", ...(portal ? { configuration: portal } : {}) });
    send(res, 200, { url: p.url });
  } catch (e) {
    console.error("portal", e);
    send(res, 500, { error: "Could not open the membership page. Please try again." });
  }
};
