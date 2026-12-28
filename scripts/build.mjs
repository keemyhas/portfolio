// Builds the static site into ./dist for Cloudflare Workers static assets.
// - regenerates assets/scripts/content-data.js from content.json (source + dist)
// - parses index.html into dist/seo-audit.json for the SEO page
// - writes dist/version.json with the commit SHA for publish status polling
// - emits robots.txt + sitemap.xml when SITE_ORIGIN is set (the Worker also
//   serves both dynamically from the live request origin)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function read(p) {
  return fs.readFileSync(path.join(root, p), 'utf8');
}
function writeDist(rel, data) {
  const target = path.join(dist, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const files = [
  'index.html',
  'styles.css',
  'admin.css',
  'overwatch.html',
  'seo.html',
  'admin.html',
  'analytics.html',
  'content.json',
  '_headers',
  'llms.txt'
];
for (const f of files) {
  if (fs.existsSync(path.join(root, f))) {
    fs.copyFileSync(path.join(root, f), path.join(dist, f));
  }
}

// Copy runtime assets, then regenerate content-data.js from content.json.
fs.cpSync(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });

const content = JSON.parse(read('content.json'));
const contentData = '/* Generated from content.json by scripts/build.mjs. Do not edit by hand. */\n' +
  'window.PORTFOLIO_CONTENT = ' + JSON.stringify(content, null, 2) + ';\n';
fs.writeFileSync(path.join(root, 'assets', 'scripts', 'content-data.js'), contentData);
writeDist('assets/scripts/content-data.js', contentData);

// On-page SEO snapshot parsed from the shipped index.html.
const html = read('index.html');
function first(re) {
  const m = html.match(re);
  return m ? m[1].trim() : '';
}
const audit = {
  title: first(/<title>([\s\S]*?)<\/title>/i),
  description: first(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i),
  ogTitle: first(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i),
  canonical: first(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']*)["']/i),
  jsonLdCount: (html.match(/<script[^>]+type=["']application\/ld\+json["']/gi) || []).length
};
writeDist('seo-audit.json', JSON.stringify(audit, null, 2) + '\n');

// Build fingerprint for the CMS publish status panel.
const sha = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || '';
writeDist('version.json', JSON.stringify({ sha, builtAt: new Date().toISOString() }, null, 2) + '\n');

// Keep GitHub Pages (if the built dist/ is ever served there) from running Jekyll.
writeDist('.nojekyll', '');

// Optional static discoverability files for non-Worker hosts. In production
// the Worker serves both from the live origin.
const origin = String(process.env.SITE_ORIGIN || '').replace(/\/+$/, '');
if (origin) {
  const agents = ['*', 'GPTBot', 'ChatGPT-User', 'Google-Extended', 'PerplexityBot', 'ClaudeBot'];
  const blocked = 'Disallow: /seo\nDisallow: /analytics\nDisallow: /overwatch\nDisallow: /admin';
  const robots = agents.map((a) => `User-agent: ${a}\nAllow: /\n${blocked}`).join('\n\n') + `\n\nSitemap: ${origin}/sitemap.xml\n`;
  writeDist('robots.txt', robots);
  writeDist('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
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
`);
}

function countFiles(dir) {
  let n = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    n += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1;
  }
  return n;
}
console.log(`Built dist/ (${countFiles(dist)} files) · version ${sha || 'local'} · audit ${audit.jsonLdCount} JSON-LD block(s)`);
