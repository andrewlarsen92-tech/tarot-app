// "Have a gift code?" on the Account page. A working gift code (made in
// Stripe, see api/_stripe.js) gives the signed-in account Premium for life,
// with no payment.
const { send, readJson, currentUser, isPremium, stripe, supaAdmin, setAppMeta } = require("./_lib");
const { isGiftCode } = require("./_stripe");

module.exports = async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  const s = stripe();
  if (!s || !supaAdmin()) return send(res, 503, { error: "Gift codes are not set up yet." });
  try {
    const user = await currentUser(req);
    if (!user) return send(res, 401, { error: "Please sign in first." });
    if (isPremium(user)) return send(res, 200, { premium: true });
    const body = await readJson(req, 2000);
    if (!(await isGiftCode(s, body.code))) return send(res, 400, { error: "That code didn’t work. Check it and try again." });
    await setAppMeta(user.id, { premium: true, gift: true, premium_status: "gift", stripe_customer: (user.app_metadata || {}).stripe_customer || null });
    send(res, 200, { premium: true });
  } catch (e) {
    console.error("redeem", e);
    send(res, 500, { error: "Could not check the code just now. Please try again." });
  }
};
