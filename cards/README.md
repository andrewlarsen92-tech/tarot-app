# Card images

Every card shows the picture in this folder named after its card id, for example `the-fool.webp`, `ace-of-cups.webp`, `queen-of-swords.webp`. Card ids are the card name in lowercase with dashes.

## Current art

All 78 cards and the card back (`back.webp`) are Andrew's own Fairies Tell art, added 2026-12-01. Each is a 480×720 WebP (2:3), about 70 KB.

## Replacing a card

Export at 2:3 (for example 1024×1536 PNG), then convert to a 480×720 WebP at quality ~78 and save it over the old file with the card's id as its name (for example `the-fool.webp`, `ace-of-cups.webp`). No code change is needed.

## Using your own art

- Easiest: replace a file here with your own picture using the same name (keep it `.webp`, or see below).
- Different file name or format: add it to `CARD_ART` near the top of the script in `index.html`, e.g. `const CARD_ART = { "the-fool": "cards/my-fool.png" };`
- To turn all pictures off and show the plain placeholders, set `USE_DECK_ART = false` in `index.html`.

Card backs can be replaced the same way with `CARD_BACK`.
