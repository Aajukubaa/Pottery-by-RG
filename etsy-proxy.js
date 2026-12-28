// Pottery by RG: live Etsy proxy for a free Cloudflare Worker.
// It asks Etsy for your active listings, keeps the answer for 30 minutes, and hands the website the same JSON that
// data/listings.json holds. The site therefore never shows details older than about half an hour (Etsy's limit is 6 hours).
// Your Etsy key lives in the Worker's Secrets, never in the website.
//
// Secrets to add in Cloudflare (Worker > Settings > Variables and Secrets):
//   ETSY_API_KEYSTRING  (secret)
//   ETSY_API_SECRET     (secret, only if Etsy shows you one)
// Optional plain variables: ETSY_SHOP_NAME (default PotterybyRG), ALLOWED_ORIGIN (default https://aajukubaa.github.io)

const BASE = 'https://api.etsy.com/v3/application';
const CACHE_SECONDS = 1800;

async function etsy(path, headers, tries = 3) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(BASE + path, { headers });
    if (r.status === 429 || r.status >= 500) { await new Promise(res => setTimeout(res, 800 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`Etsy ${r.status} on ${path}`);
    return r.json();
  }
  throw new Error('Etsy kept failing: ' + path);
}

async function build(env) {
  const key = env.ETSY_API_SECRET ? `${env.ETSY_API_KEYSTRING}:${env.ETSY_API_SECRET}` : env.ETSY_API_KEYSTRING;
  const headers = { 'x-api-key': key, Accept: 'application/json' };
  const name = env.ETSY_SHOP_NAME || 'PotterybyRG';
  const shop = await etsy(`/shops?shop_name=${encodeURIComponent(name)}`, headers);
  const id = shop.results?.[0]?.shop_id;
  if (!id) throw new Error('Shop not found');

  const sections = {};
  try { for (const s of (await etsy(`/shops/${id}/sections`, headers)).results || []) sections[s.shop_section_id] = s.title; } catch {}

  const listings = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await etsy(`/shops/${id}/listings/active?limit=100&offset=${offset}&sort_on=created&sort_order=desc&includes=Images`, headers);
    for (const l of page.results || []) {
      const imgs = (l.images || []).map(i => i.url_570xN || i.url_fullxfull).filter(Boolean);
      listings.push({
        id: l.listing_id, title: l.title, description: (l.description || '').slice(0, 4000), url: l.url,
        price: l.price ? l.price.amount / l.price.divisor : 0, currency: l.price?.currency_code || 'GBP',
        qty: l.quantity ?? 0, state: l.state, img: imgs[0] || '', imgs: imgs.slice(0, 4),
        section: sections[l.shop_section_id] || '', tags: l.tags || [],
        updated: l.last_modified_timestamp ? new Date(l.last_modified_timestamp * 1000).toISOString() : null
      });
    }
    if (!page.results || page.results.length < 100) break;
  }
  return { generatedAt: new Date().toISOString(), shop: { name, id: String(id), url: `https://www.etsy.com/uk/shop/${name}` }, listings };
}

export default {
  async fetch(request, env, ctx) {
    const allowed = env.ALLOWED_ORIGIN || 'https://aajukubaa.github.io';
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': origin === allowed ? origin : allowed,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.ETSY_API_KEYSTRING) return new Response('Missing ETSY_API_KEYSTRING secret', { status: 500, headers: cors });

    const cache = caches.default;
    const cacheKey = new Request(new URL(request.url).origin + '/listings-v1');
    let res = await cache.match(cacheKey);
    if (!res) {
      try {
        const data = await build(env);
        res = new Response(JSON.stringify(data), {
          headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` }
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      } catch (e) {
        return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 502, headers: { ...cors, 'content-type': 'application/json' } });
      }
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  }
};
