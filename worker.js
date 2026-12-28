// Portfolio Worker: first-party traffic counter, Overwatch team authenticator
// and static asset host for Dr. Hassan A. A.'s portfolio.
//
//   POST /api/track              cookie-free landing beacon from the homepage
//   GET  /api/stats              aggregate counters for the gated /seo page
//   GET  /api/overwatch/status   whether a shared team TOTP secret is configured
//   POST /api/overwatch/verify   verify a 6-digit code, issue a 10-minute session
//   POST /api/overwatch/enroll   hand the team QR/key to a session or write token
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

// ---- Overwatch team authenticator (shared TOTP secret in Worker env) --------
// One shared Google Authenticator entry ("Portfolio Overwatch") for every CMS
// editor. The secret never ships in the browser bundle. Sessions are stateless
// HMAC-signed tokens valid for 10 minutes per device, so several editors can be
// signed in at once without invalidating each other.

const OW_OWNER = 'keemyhas';
const OW_REPO = 'portfolio';
const OW_SESSION_MS = 10 * 60 * 1000;
const OW_B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function owJson(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

function owBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function owBase64UrlText(text) {
  return owBase64Url(new TextEncoder().encode(text));
}
function owDecodeBase32(secret) {
  const clean = String(secret || '').replace(/[\s-]/g, '').toUpperCase();
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const idx = OW_B32.indexOf(ch);
    if (idx < 0) continue;
    buffer = ((buffer << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}
async function owHotp(secretBytes, counter) {
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setBigUint64(0, BigInt(counter));
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = sig[sig.length - 1] & 0x0f;
  const code =
    ((sig[o] & 0x7f) << 24) | ((sig[o + 1] & 0xff) << 16) | ((sig[o + 2] & 0xff) << 8) | (sig[o + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}
async function owVerifyTotp(secret, input) {
  const code = String(input || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return false;
  const keyBytes = owDecodeBase32(secret);
  if (keyBytes.length < 10) return false;
  const counter = Math.floor(Date.now() / 30000);
  for (const offset of [0, -1, 1]) {
    const c = counter + offset;
    if (c < 0) continue;
    if ((await owHotp(keyBytes, c)) === code) return true;
  }
  return false;
}
async function owSessionKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`overwatch-session:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}
async function owIssueSession(secret) {
  const exp = Date.now() + OW_SESSION_MS;
  const payload = owBase64UrlText(JSON.stringify({ exp }));
  const key = await owSessionKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  return { token: `${payload}.${owBase64Url(sig)}`, expiresAt: exp };
}
async function owVerifySession(secret, token) {
  if (typeof token !== 'string') return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (payload.length % 4)) % 4);
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))));
    if (!json || typeof json.exp !== 'number' || Date.now() >= json.exp) return false;
  } catch {
    return false;
  }
  const key = await owSessionKey(secret);
  const expected = owBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))));
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
function owOtpauthUri(secret) {
  const clean = String(secret).replace(/[\s-]/g, '').toUpperCase();
  const label = encodeURIComponent('Portfolio Overwatch');
  const issuer = encodeURIComponent('The Dev Doctor');
  return `otpauth://totp/${label}?secret=${clean}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// Enrollment hands out the shared team secret only to a valid signed session
// or a GitHub token that can push to the repository.
async function owGitHubTokenHasAccess(token) {
  if (typeof token !== 'string' || token.length < 10) return false;
  const gh = (path) =>
    fetch(`https://api.github.com${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'portfolio-overwatch',
      },
    });
  try {
    const userRes = await gh('/user');
    if (!userRes.ok) return false;
    const repoRes = await gh(`/repos/${OW_OWNER}/${OW_REPO}`);
    if (repoRes.ok) {
      const repo = await repoRes.json();
      if (repo && repo.permissions && repo.permissions.push) return true;
    }
    const user = await userRes.json().catch(() => null);
    if (user && user.login) {
      const permRes = await gh(`/repos/${OW_OWNER}/${OW_REPO}/collaborators/${encodeURIComponent(user.login)}/permission`);
      if (permRes.ok) {
        const perm = await permRes.json();
        if (perm && ['admin', 'maintain', 'write'].includes(perm.permission)) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

async function handleOverwatch(request, env, url) {
  const secret = typeof env.OVERWATCH_TOTP_SECRET === 'string' ? env.OVERWATCH_TOTP_SECRET.trim() : '';
  if (url.pathname === '/api/overwatch/status' && request.method === 'GET') {
    return owJson({ shared: !!secret });
  }
  if (url.pathname === '/api/overwatch/verify' && request.method === 'POST') {
    if (!secret) return owJson({ ok: false, error: 'not_configured' }, 503);
    let body = null;
    try {
      body = await request.json();
    } catch {
      return owJson({ ok: false, error: 'bad_request' }, 400);
    }
    const code = typeof body?.code === 'string' ? body.code.replace(/\D/g, '') : '';
    if (!/^\d{6}$/.test(code)) return owJson({ ok: false, error: 'bad_code' }, 400);
    if (!(await owVerifyTotp(secret, code))) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return owJson({ ok: false, error: 'wrong_code' }, 401);
    }
    const session = await owIssueSession(secret);
    return owJson({ ok: true, token: session.token, expiresAt: session.expiresAt });
  }
  if (url.pathname === '/api/overwatch/enroll' && request.method === 'POST') {
    if (!secret) return owJson({ ok: false, error: 'not_configured' }, 503);
    let body = null;
    try {
      body = await request.json();
    } catch {
      return owJson({ ok: false, error: 'bad_request' }, 400);
    }
    const sessionOk = typeof body?.session === 'string' && (await owVerifySession(secret, body.session));
    const tokenOk = !sessionOk && typeof body?.token === 'string' && (await owGitHubTokenHasAccess(body.token));
    if (!sessionOk && !tokenOk) return owJson({ ok: false, error: 'unauthorized' }, 401);
    const clean = secret.replace(/[\s-]/g, '').toUpperCase();
    return owJson({ ok: true, uri: owOtpauthUri(clean), secret: clean });
  }
  return owJson({ ok: false, error: 'not_found' }, 404);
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

const ROUTE_ALIASES = {
  '/overwatch': '/overwatch.html',
  '/overwatch/': '/overwatch.html',
  '/admin': '/overwatch.html',
  '/admin/': '/overwatch.html',
  '/seo': '/seo.html',
  '/seo/': '/seo.html',
  '/analytics': '/seo.html',
  '/analytics/': '/seo.html',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/overwatch/')) return handleOverwatch(request, env, url);

    if (url.pathname === '/api/track' || url.pathname === '/api/stats') {
      const ua = request.headers.get('user-agent') || '';
      if (/bot|crawler|spider|headless/i.test(ua)) return new Response(null, { status: 204 });
      const stub = env.STATS.get(env.STATS.idFromName('site-stats'));
      if (url.pathname === '/api/track') {
        if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
        let body = null;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false }, { status: 400 });
        }
        return stub.fetch('https://do/track', {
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
      }
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return stub.fetch('https://do/stats');
    }

    if (url.pathname === '/robots.txt' && request.method === 'GET') {
      return new Response(robotsTxt(url.origin), {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' },
      });
    }
    if (url.pathname === '/sitemap.xml' && request.method === 'GET') {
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
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};
