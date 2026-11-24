// Runs in GitHub Actions (Node 20+). Reads your public Etsy listings and writes data/listings.json.
// The key stays in GitHub Secrets: it is never in the website code.
import { writeFile } from 'node:fs/promises';

const KEYSTRING = process.env.ETSY_API_KEYSTRING;
const SECRET = process.env.ETSY_API_SECRET;
const SHOP_NAME = process.env.ETSY_SHOP_NAME || 'PotterybyRG';
let SHOP_ID = process.env.ETSY_SHOP_ID || '';
if (!KEYSTRING) { console.error('Missing ETSY_API_KEYSTRING secret'); process.exit(1); }

const BASE = 'https://api.etsy.com/v3/application';
// Etsy expects "keystring:shared_secret" in x-api-key. If your app only shows a keystring, leave ETSY_API_SECRET empty.
const headers = { 'x-api-key': SECRET ? `${KEYSTRING}:${SECRET}` : KEYSTRING, Accept: 'application/json' };

async function get(path, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(BASE + path, { headers });
    if (r.status === 429 || r.status >= 500) {
      const wait = (Number(r.headers.get('retry-after')) || 2 ** i) * 1000;
      await new Promise(res => setTimeout(res, wait));
      continue;
    }
    if (!r.ok) throw new Error(`Etsy ${r.status} on ${path}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  }
  throw new Error('Etsy kept failing: ' + path);
}

if (!SHOP_ID) {
  const s = await get(`/shops?shop_name=${encodeURIComponent(SHOP_NAME)}`);
  SHOP_ID = String(s.results?.[0]?.shop_id || '');
  if (!SHOP_ID) throw new Error('Could not find the shop id for ' + SHOP_NAME);
}

const listings = [];
for (let offset = 0; ; offset += 100) {
  const page = await get(`/shops/${SHOP_ID}/listings/active?limit=100&offset=${offset}&includes=Images`);
  for (const l of page.results || []) {
    const imgs = (l.images || []).map(i => i.url_570xN || i.url_fullxfull).filter(Boolean);
    listings.push({
      id: l.listing_id,
      title: l.title,
      url: l.url,
      price: l.price ? l.price.amount / l.price.divisor : 0,
      currency: l.price?.currency_code || 'GBP',
      qty: l.quantity ?? 0,
      state: l.state,                 // 'active' for everything returned here
      img: imgs[0] || '',
      imgs: imgs.slice(0, 4),
      skus: l.skus || [],
      tags: l.tags || [],
      updated: l.last_modified_timestamp ? new Date(l.last_modified_timestamp * 1000).toISOString() : null
    });
  }
  if (!page.results || page.results.length < 100) break;
}

await writeFile('data/listings.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  shop: { name: SHOP_NAME, id: SHOP_ID, url: `https://www.etsy.com/uk/shop/${SHOP_NAME}` },
  listings
}, null, 1));
console.log(`Wrote ${listings.length} listings`);
