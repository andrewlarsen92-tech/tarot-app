// Usage events for the owner's stats page (/admin). The page sends small,
// anonymous-by-default events (app opened, time spent, spread started or
// finished, question asked...) to /api/track, which stores them in the
// Supabase table below with the service role key. Row level security is on and
// there are no policies, so browsers can never read or change this table.
const { supaUrl, supaAdmin } = require("./_lib");

const TABLE = "app_events";
const SQL = `create table if not exists public.${TABLE} (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  device text not null,
  visit text,
  user_id uuid,
  kind text not null,
  name text,
  value integer,
  meta jsonb
);
create index if not exists ${TABLE}_ts on public.${TABLE} (ts);
alter table public.${TABLE} enable row level security;
notify pgrst, 'reload schema';`;

const env = process.env;
// The Vercel Supabase integration adds a direct database address. With it the
// server can create the table by itself; without it, the stats page shows the
// SQL to paste into Supabase once.
function dbUrl() {
  for (const n of ["POSTGRES_URL_NON_POOLING", "POSTGRES_URL", "DATABASE_URL", "SUPABASE_DB_URL"]) {
    const v = env[n] || Object.keys(env).filter(k => k.endsWith(n)).map(k => env[k]).find(Boolean);
    if (v) return v;
  }
  return "";
}

let created = false;
async function ensureTable() {
  if (created) return true;
  const url = dbUrl();
  if (!url) return false;
  const { Client } = require("pg");
  // Supabase uses its own certificate, so connect with TLS but without checking the chain.
  const client = new Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/g, ""), ssl: { rejectUnauthorized: false } });
  try {
    await client.connect();
    await client.query(SQL);
    created = true;
    return true;
  } finally {
    client.end().catch(() => {});
  }
}

const rest = (path, opts = {}) => fetch(supaUrl() + "/rest/v1/" + path, Object.assign({}, opts, {
  headers: Object.assign({ apikey: supaAdmin(), Authorization: "Bearer " + supaAdmin(), "Content-Type": "application/json" }, opts.headers || {})
}));
const missingTable = (status, text) => status === 404 || /PGRST205|42P01|does not exist|schema cache/i.test(text || "");

async function insertEvents(rows) {
  const post = () => rest(TABLE, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(rows) });
  let r = await post();
  if (r.ok) return true;
  const text = await r.text();
  if (!missingTable(r.status, text)) throw new Error("Could not save events: " + r.status + " " + text.slice(0, 200));
  if (!(await ensureTable())) return false;
  await new Promise(ok => setTimeout(ok, 1500)); // let Supabase notice the new table
  r = await post();
  return r.ok;
}

// Every event since a date, oldest first. Pages of 1000 rows (Supabase's
// limit), fetched several at a time. Returns null when the table is missing.
const PAGE = 1000, MAX_ROWS = 300000;
async function fetchEvents(sinceIso) {
  const q = TABLE + "?select=ts,device,visit,user_id,kind,name,value,meta&order=id.asc" + (sinceIso ? "&ts=gte." + encodeURIComponent(sinceIso) : "");
  const page = async (from) => {
    const r = await rest(q, { headers: { Range: from + "-" + (from + PAGE - 1), "Range-Unit": "items", Prefer: from ? "" : "count=exact" } });
    if (!r.ok) { const t = await r.text(); const e = new Error(t.slice(0, 200)); e.missing = missingTable(r.status, t); throw e; }
    return { rows: await r.json(), range: r.headers.get("content-range") || "" };
  };
  let first;
  try { first = await page(0); }
  catch (e) {
    if (!e.missing) throw e;
    if (await ensureTable().catch(() => false)) return [];
    return null;
  }
  const total = Math.min(+(first.range.split("/")[1]) || first.rows.length, MAX_ROWS);
  const out = first.rows;
  const starts = [];
  for (let f = PAGE; f < total; f += PAGE) starts.push(f);
  for (let i = 0; i < starts.length; i += 8) {
    const got = await Promise.all(starts.slice(i, i + 8).map(page));
    got.forEach(g => out.push(...g.rows));
  }
  return out;
}

module.exports = { TABLE, SQL, ensureTable, insertEvents, fetchEvents, dbUrl };
