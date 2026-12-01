# Fairies Tell

A one-page web app for tarot readers. Pick the cards drawn for a Past / Present / Future spread or for common questions, generate a report, and give the client a QR code that opens their reading on their phone so they can save it as a PDF.

- Everything lives in `index.html`. No build step and no database: each reading is stored inside its own link.
- Hosted on Vercel as a static site (import this repository, no settings needed).
- Card art: the Fairies Tell deck in `cards/`. To swap in your own art, see `cards/README.md`.
- Home-screen icon, favicons and header logo are in `icons/` (made from the Fairies Tell eye logo); `manifest.webmanifest` lets phones add the app to the home screen.
