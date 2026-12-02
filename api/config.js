// Gives the web page the public Supabase address and public (anon) key that the
// Vercel Supabase integration stores as environment variables. Both are safe to
// share with browsers: row level security in the database keeps each person's
// readings private to them. It also says whether payments and the AI tarot
// reader are switched on (true or false only, never the secret keys).
const { supaUrl, supaAnon, supaAdmin } = require("./_lib");
module.exports = (req, res) => {
  const env = process.env;
  const url = supaUrl(), key = supaAnon();
  const stripe = !!(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_MONTHLY && env.STRIPE_PRICE_YEARLY && supaAdmin());
  const ai = !!env.ANTHROPIC_API_KEY;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ url, key, stripe, ai }));
};
