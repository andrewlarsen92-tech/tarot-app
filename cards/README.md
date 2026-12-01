# Card images

Every card shows the picture in this folder named after its card id, for example `the-fool.webp`, `ace-of-cups.webp`, `queen-of-swords.webp`. Card ids are the card name in lowercase with dashes.

## Current art

- **Andrew's own art:** all 22 Major Arcana (0 The Fool through XXI The World) and the card back (`back.webp`), added 2026-12-01. 480×720 WebP (2:3), about 60 KB each.
- **Everything else:** the original 1909 Rider-Waite-Smith deck drawn by Pamela Colman Smith, which is in the public domain (in the US since the 1909 copyright lapsed, and in the EU and UK since 2022, 70 years after the artist died in 1951). Those are 300px wide WebP files, about 26 KB each.

Cards are shown in a 2:3 frame to match the custom art; the older Rider-Waite-Smith pictures are slightly narrower and sit inside the frame with a thin border.

## Adding more of your own cards

Export at 2:3 (for example 1024×1536 PNG), then convert to a 480×720 WebP at quality ~78 and save it over the old file with the card's id as its name (for example `the-fool.webp`, `ace-of-cups.webp`). No code change is needed.

## Using your own art

- Easiest: replace a file here with your own picture using the same name (keep it `.webp`, or see below).
- Different file name or format: add it to `CARD_ART` near the top of the script in `index.html`, e.g. `const CARD_ART = { "the-fool": "cards/my-fool.png" };`
- To turn all pictures off and show the plain placeholders, set `USE_DECK_ART = false` in `index.html`.

Card backs can be replaced the same way with `CARD_BACK`.
