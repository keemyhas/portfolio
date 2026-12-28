# Portfolio hosting, Overwatch CMS and SEO analytics

This folder is the source for Dr. Hassan A. A.'s portfolio.

- **Source repository:** `keemyhas/portfolio` (public, branch `main`)
- **Live site:** https://keemyhas.github.io/ (built `dist/` published to `keemyhas/keemyhas.github.io` branch `main`)
- **Personal CMS:** `/overwatch.html` (alias `/admin` on Cloudflare)
- **SEO + attribution analytics:** `/seo.html` (alias `/analytics` on Cloudflare)

Overwatch is **personal to this portfolio**: there is no team account system, no
shared team QR enrollment and no multi-editor registry. One authenticator entry
(Google Authenticator, account **Portfolio Overwatch**, issuer **The Dev
Doctor**) plus a GitHub token with write access to `keemyhas/portfolio` is all
that is needed.

## 1. Personal TOTP connected to GitHub (active on GitHub Pages)

Sign-in codes are checked by GitHub Actions, so no server is required on
GitHub Pages:

- `.github/workflows/overwatch-auth.yml` listens for `repository_dispatch`
  events of type `overwatch-auth`.
- `.github/scripts/overwatch-auth.mjs` verifies the 6-digit code against the
  **`OVERWATCH_TOTP_SECRET`** GitHub Actions secret, signs a 10-minute session
  token, and posts it as a comment on the **Overwatch Auth** issue.
- On `/overwatch.html`, enter your 6-digit code and a fine-grained GitHub token
  scoped to `keemyhas/portfolio` with **Contents: Read and write** (classic
  `repo` tokens work too). The browser verifies the token, dispatches the
  workflow with a random nonce, and polls the auth issue for the matching
  result. The TOTP secret never leaves GitHub Actions.
- The resulting session lives in that browser's `localStorage` for 10 minutes
  and also unlocks `/seo.html`. Publishing always requires the GitHub token.
- The **Overwatch Auth** issue and its comments are public because the repo is
  public; they contain only the nonce, the signed session and its expiry. The
  TOTP secret is never posted. Delete old comments whenever you like; the
  workflow recreates the issue if it is missing.

Set or rotate the personal secret (base32, 32+ characters):

```powershell
gh secret set OVERWATCH_TOTP_SECRET --repo keemyhas/portfolio
# or: repo Settings -> Secrets and variables -> Actions -> New repository secret
```

Add the same key manually in Google Authenticator (account **Portfolio
Overwatch**, time based). Rotating the secret invalidates the old entry; add
the new key and reload the CMS. The current setup key was delivered with the
project handoff; it is not stored in this repository.

Secrets can be checked without revealing them:

```powershell
gh secret list --repo keemyhas/portfolio
gh run list --repo keemyhas/portfolio --workflow overwatch-auth.yml
```

### Fallback without Actions

If the workflow cannot be reached (for example an offline preview or a fork
without Actions), `/overwatch.html` falls back to a per-device authenticator:
generate a key locally, add it to Google Authenticator, and verify it in the
browser together with the GitHub token. The GitHub Actions flow takes over
automatically once the workflow file is present on the default branch.

## 2. Publishing content

- CMS edits (Projects, About, FAQ, Links & contact) autosave as drafts in
  `localStorage`; **Publish changes** commits `content.json` plus uploaded
  images under `assets/uploads/...` to `keemyhas/portfolio` (`main`) through
  the GitHub Contents API.
- The publish status panel polls `/version.json` until the live commit matches
  the new commit.
- On **GitHub Pages**, the live site is the built `dist/` copied to
  `keemyhas/keemyhas.github.io`. After a CMS publish, refresh Pages by building
  (`npm run build`) and updating that repository, or connect the repo to
  Cloudflare Workers Builds (below) so every push deploys automatically.
- `scripts/build.mjs` copies the site into `dist/`, regenerates
  `assets/scripts/content-data.js` from `content.json`, writes
  `seo-audit.json` and stamps `version.json` with the commit SHA
  (`WORKERS_CI_COMMIT_SHA` / `GITHUB_SHA`). The homepage hydrates from
  `content-data.js` before the scroll scenes initialise.

## 3. Optional Cloudflare Worker (live traffic + pretty routes)

GitHub Pages cannot run `/api/track`, `/api/stats`, `/robots.txt` or
`/sitemap.xml` dynamically. The included Worker adds the first-party traffic
counter and those routes; it does **not** handle TOTP.

1. Cloudflare dashboard -> **Workers & Pages** -> **Create** -> import
   `keemyhas/portfolio`, branch `main`.
2. Build command: `npm run build`; deploy command: `npx wrangler deploy`.
3. `wrangler.toml` sets `main = "worker.js"`, assets from `./dist`
   (`run_worker_first = true`) and the `STATS` Durable Object binding.
4. No Worker secret is required. Sign-in still goes through the GitHub Actions
   workflow.

Routes on the Worker:

| Path | Served |
| --- | --- |
| `/` | public portfolio |
| `/overwatch` or `/overwatch.html` | CMS (personal TOTP + GitHub token) |
| `/admin` | alias for `/overwatch` |
| `/seo` or `/seo.html` | SEO + analytics (same Overwatch session) |
| `/analytics` | alias for `/seo` |
| `/api/track`, `/api/stats` | Worker traffic counter |
| `/robots.txt`, `/sitemap.xml` | generated from the live origin |

Optional: set a build variable `SITE_ORIGIN` (for example
`https://your-domain.example`) if you also want static `robots.txt` and
`sitemap.xml` emitted for non-Worker hosts.

## 4. SEO page

`/seo.html` is gated by the same personal Overwatch session. It shows the
on-page audit of `index.html` (title, description, OG, canonical, JSON-LD),
local visitor attribution, the campaign link builder, GEO readiness notes, and
(when the Worker is deployed) aggregate traffic from `GET /api/stats`: day,
source, country, city, region and landing page, with no cookies, IPs or
per-visitor rows. On GitHub Pages alone the live traffic card shows its
"counter not reachable" state; everything else works.

Attribution beacons are skipped for Do Not Track, admin pages and bot/headless
user agents.

## 5. Local preview

Run `python -m http.server 8080` from this folder (or `npm run build` and serve
`dist/`). Over localhost, GitHub Actions TOTP still requires a real GitHub
token with repo write access; without the workflow reachable, the per-device
fallback works. Opening `index.html` from `file://` works as a static portfolio
with the bundled content.
