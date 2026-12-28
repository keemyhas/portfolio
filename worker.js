// Portfolio Worker: first-party traffic counter and static asset host for
// Dr. Hassan A. A.'s portfolio. (Overwatch sign-in is personal TOTP verified by
// the GitHub Actions workflow in .github/workflows/overwatch-auth.yml.)
//
//   POST /api/track              cookie-free landing beacon from the homepage
//   GET  /api/stats              aggregate counters for the gated SEO page
//   GET  /robots.txt             generated from the live origin
//   GET  /sitemap.xml            generated from the live origin
//
// Traffic is aggregated in one Durable Object (no cookies, no IPs, no
// per-visitor rows). Static files are served from the ASSETS binding; the
// Worker is configured with run_worker_first so the routes above are handled.

const MAX_KEYS = 300;

function cleanStr(v, max) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}
function sanitizeSource(v) {
  const s = cleanStr(v, 40).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return s || 'direct';
}
function sanitizePath(v) {
  const p = cleanStr(v, 200).split('?')[0].split('#')[0];
  return p.startsWith('/') && p.length > 1 ? p : '/';
}
function sanitizeCountry(v) {
  const c = cleanStr(v, 10).toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : 'XX';
}
function sanitizePlace(v) {
  const s = cleanStr(v, 48).replace(/[^\p{L} .'-]/gu, '').trim();
  return s || 'Unknown';
}
function bump(map, key) {
  if (map[key] === undefined && Object.keys(map).length >= MAX_KEYS) return;
  map[key] = (map[key] || 0) + 1;
}

export class StatsCounter {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.queue = Promise.resolve();
  }

  enqueue(op) {
    const run = () => op();
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  async load() {
    const stored = (await this.ctx.storage.get('counters')) || {};
    const c = {
      total: 0,
      days: {},
      sources: {},
      landings: {},
      countries: {},
      cities: {},
      regions: {},
      updatedAt: null,
      ...stored,
    };
    for (const k of ['days', 'sources', 'landings', 'countries', 'cities', 'regions']) {
      if (!c[k] || typeof c[k] !== 'object') c[k] = {};
    }
    return c;
  }

  async record(evt) {
    return this.enqueue(async () => {
      const c = await this.load();
      c.total += 1;
      bump(c.days, evt.day);
      bump(c.sources, evt.source);
      bump(c.landings, evt.path);
      bump(c.countries, evt.country);
      bump(c.cities, `${evt.city}, ${evt.country}`);
      bump(c.regions, `${evt.region}, ${evt.country}`);
      c.updatedAt = new Date().toISOString();
      const dayKeys = Object.keys(c.days).sort();
      while (dayKeys.length > 90) delete c.days[dayKeys.shift()];
      await this.ctx.storage.put('counters', c);
      return c;
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/track' && request.method === 'POST') {
      let evt;
      try {
        evt = await request.json();
      } catch {
        return Response.json({ ok: false }, { status: 400 });
      }
      await this.record({
        day: cleanStr(evt.day, 10) || new Date().toISOString().slice(0, 10),
        source: sanitizeSource(evt.source),
        path: sanitizePath(evt.path),
        country: sanitizeCountry(evt.country),
        city: sanitizePlace(evt.city),
        region: sanitizePlace(evt.region),
      });
      return Response.json({ ok: true });
    }
    if (url.pathname === '/stats' && request.method === 'GET') {
      return Response.json(await this.load(), {
        headers: { 'cache-control': 'private, no-store' },
      });
    }
    return new Response('Not found', { status: 404 });
  }
}

// ---- Discoverability files generated from the live origin -----------------

function robotsTxt(origin) {
  const blocked = 'Disallow: /seo\nDisallow: /analytics\nDisallow: /overwatch\nDisallow: /admin';
  const agents = ['*', 'GPTBot', 'ChatGPT-User', 'Google-Extended', 'PerplexityBot', 'ClaudeBot'];
  return agents.map((a) => `User-agent: ${a}\nAllow: /\n${blocked}`).join('\n\n') + `\n\nSitemap: ${origin}/sitemap.xml\n`;
}

function sitemapXml(origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${origin}/llms.txt</loc>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>
</urlset>
`;
}

// Cloudflare's static-asset layer canonicalises `.html` URLs to extensionless
// routes, so `/overwatch` and `/seo` must pass through untouched. Only the
// convenience aliases are rewritten before hitting the assets binding.
const ROUTE_ALIASES = {
  '/admin': '/overwatch',
  '/admin/': '/overwatch',
  '/analytics': '/seo',
  '/analytics/': '/seo',
};

// GitHub Pages serves the same built site as a static mirror with no counter
// API. Allow that origin to send the landing beacon (text/plain, so sendBeacon
// stays a simple request) and to read aggregate stats and the build
// fingerprint.
const MIRROR_ORIGIN = 'https://keemyhas.github.io';

function corsHeaders(request) {
  const origin = request.headers.get('origin') || '';
  if (origin !== MIRROR_ORIGIN) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function withCors(response, request) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request))) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/track' || url.pathname === '/api/stats') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders(request) });
      }
      const ua = request.headers.get('user-agent') || '';
      if (/bot|crawler|spider|headless/i.test(ua)) {
        return new Response(null, { status: 204, headers: corsHeaders(request) });
      }
      const stub = env.STATS.get(env.STATS.idFromName('site-stats'));
      if (url.pathname === '/api/track') {
        if (request.method !== 'POST') {
          return new Response('Method not allowed', { status: 405, headers: corsHeaders(request) });
        }
        let body = null;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false }, { status: 400, headers: corsHeaders(request) });
        }
        const res = await stub.fetch('https://do/track', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            day: new Date().toISOString().slice(0, 10),
            source: body?.s,
            path: body?.p,
            country: request.cf?.country,
            city: request.cf?.city,
            region: request.cf?.region,
          }),
        });
        return withCors(res, request);
      }
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: corsHeaders(request) });
      }
      return withCors(await stub.fetch('https://do/stats'), request);
    }

    if (url.pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(robotsTxt(url.origin), {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }
    if (url.pathname === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(sitemapXml(url.origin), {
        headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }

    if (env.ASSETS) {
      const alias = ROUTE_ALIASES[url.pathname];
      if (alias) {
        const assetUrl = new URL(request.url);
        assetUrl.pathname = alias;
        return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      }
      if (url.pathname === '/version.json' && (request.method === 'GET' || request.method === 'HEAD')) {
        return withCors(await env.ASSETS.fetch(request), request);
      }
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};
