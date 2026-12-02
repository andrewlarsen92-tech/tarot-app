# Fairies Tell

A one-page web app for tarot readers. Start on the home page. Fairy Reading offers 9 spreads (One-Card, Past/Present/Future, Mind/Body/Spirit, Love, Career, Two Paths, Horseshoe, Celtic Cross, Year Ahead) read one card at a time; In Person Reading lets a reader pick the cards drawn for Past / Present / Future or for common questions, generate a report, and give the client a QR code that opens their reading on their phone so they can save it as a PDF.

- Everything lives in `index.html`. No build step and no database: each reading is stored inside its own link.
- Hosted on Vercel as a static site (import this repository, no settings needed).
- Card art: the Fairies Tell deck in `cards/`. To swap in your own art, see `cards/README.md`.
- Home-screen icon, favicons and header logo are in `icons/` (made from the Fairies Tell eye logo); `manifest.webmanifest` lets phones add the app to the home screen.
- Reading history: every revealed reading is saved in the browser (localStorage key `ft.history`) and listed on the home page and at `#history`, grouped by spread.
- Optional accounts: email sign-in link via Supabase (`api/config.js` hands the page the public Supabase address and key from Vercel's environment variables). Signed-in readings sync to the `readings` table.
- Owner stats page: `/admin` (not linked from the app, hidden from search engines). It asks for the password saved in Vercel as `ADMIN_PASSWORD` and shows every account (from Supabase Auth), plans and revenue (from Stripe) and app usage. Usage comes from small events the app sends to `api/track.js` (app opened, time on screen, pages, spreads started and finished, questions asked, AI reader messages, Premium interest), stored in the Supabase table `app_events` (row level security on, no policies, so only the server can read it). The server creates the table itself when Vercel's Supabase integration provides `POSTGRES_URL`; otherwise `/admin` shows the SQL to paste once.
