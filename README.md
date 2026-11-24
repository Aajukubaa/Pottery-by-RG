# Pottery by RG website

Upload this whole folder to a public GitHub repository and turn on Pages (Settings > Pages > Deploy from a branch > main / root).
The step-by-step guide for connecting accounts, Etsy and the Play Store is the "Go-Live Guide" document.

- index.html .................. the whole site
- data/listings.json .......... Etsy listings (written automatically by the workflow once Etsy is connected)
- scripts/sync-etsy.mjs ....... the Etsy sync job
- .github/workflows ........... runs the sync every 3 hours
- supabase/schema.sql ......... paste into Supabase SQL Editor
- manifest.webmanifest, sw.js, icons/ ... installable app + Play Store wrapper
- .well-known/assetlinks.json . placeholder for the Play Store app link (replace with the text PWABuilder gives you)
