// Gives the web page the public Supabase address and public (anon) key that the
// Vercel Supabase integration stores as environment variables. Both are safe to
// share with browsers: row level security in the database keeps each person's
// readings private to them. The integration may add a prefix to the names, so
// any variable ending in SUPABASE_URL / SUPABASE_ANON_KEY is accepted.
module.exports = (req, res) => {
  const env = process.env, names = Object.keys(env);
  const pick = suffixes => {
    for (const sfx of suffixes) {
      const exact = env[sfx] || env["NEXT_PUBLIC_" + sfx];
      if (exact) return exact;
      const any = names.find(n => n.endsWith(sfx) && env[n]);
      if (any) return env[any];
    }
    return "";
  };
  const url = pick(["SUPABASE_URL"]);
  const key = pick(["SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"]);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ url, key }));
};
