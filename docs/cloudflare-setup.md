# Cloudflare setup — portfolio hosting, Overwatch CMS and SEO analytics

Goal: serve this folder as a static site from **Cloudflare Workers** with the
portfolio Worker in front, so `/overwatch` (CMS), `/seo` (analytics), the
first-party traffic counter and the team authenticator all work on the same
origin as the public portfolio. This mirrors GoldBrand's architecture.

> The canonical domain is not chosen yet. `index.html` uses a relative
> canonical (`/`), campaign links use the live origin at runtime, and the
> Worker generates `robots.txt` and `sitemap.xml` from the request origin, so
> no rebuild is needed when a custom domain is attached.

## 0. GitHub Actions TOTP (active on GitHub Pages right now)

The portfolio currently lives at **https://keemyhas.github.io/** with no
Worker in front, so Overwatch's team authenticator is connected to GitHub
instead:

- `.github/workflows/overwatch-auth.yml` (with `.github/scripts/overwatch-auth.mjs`)
  listens for `repository_dispatch` events of type `overwatch-auth`.
- Store the shared base32 TOTP secret as a GitHub Actions secret named
  `OVERWATCH_TOTP_SECRET` (repo Settings → Secrets and variables → Actions, or
  `gh secret set OVERWATCH_TOTP_SECRET --repo keemyhas/portfolio`). Add the same
  key to Google Authenticator as **Portfolio Overwatch** (issuer The Dev Doctor).
- On `/overwatch.html` the editor chooses **I have a code** and enters the
  6-digit code plus their fine-grained GitHub token (`keemyhas/portfolio`,
  Contents read and write). The browser verifies the token, dispatches
  `overwatch-auth` with a random nonce, and polls the **Overwatch Auth** issue.
- The workflow verifies the code against the secret, signs a 10-minute session
  token, and posts it as a comment marked `<!-- overwatch-auth -->`. The secret
  never leaves GitHub Actions. The issue and its comments are public but hold
  only a nonce and a short-lived UI-gate session; publishing still requires
  the editor's GitHub token.
- That session also unlocks `/seo.html` on the same device. To add another
  editor, share the Portfolio Overwatch QR code or setup key out-of-band; they
  add it to Google Authenticator and sign in with **I have a code** on their
  own device.
- If a Cloudflare Worker is deployed with `OVERWATCH_TOTP_SECRET` set, Worker
  team mode takes precedence automatically (instant verification, team QR
  enrollment in the CMS and live traffic stats); otherwise GitHub Actions
  stays in use.

## 1. Create the GitHub repository

Create an empty repository **`keemyhas/portfolio`** (branch `main`). The
current `portfolio/` folder is not a git repository yet; from this folder:

```powershell
git init -b main
git add .
git commit -m "Portfolio with Overwatch CMS, SEO analytics and Worker"
git remote add origin https://github.com/keemyhas/portfolio.git
git push -u origin main
```

The CMS publishes `content.json` and uploaded images under
`assets/uploads/…` back to this repository through the GitHub Contents API.

## 2. Connect Cloudflare Workers Builds

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository**.
2. Pick `keemyhas/portfolio`, production branch `main`.
3. Build command: `npm run build`
4. Deploy command: `npx wrangler deploy`
5. Save and deploy.

`wrangler.toml` sets `main = "worker.js"`, static assets from `./dist`
(`run_worker_first = true`) and the `STATS` Durable Object binding. The build
script (`scripts/build.mjs`) copies the site into `dist/`, regenerates
`assets/scripts/content-data.js` from `content.json`, writes
`seo-audit.json` and stamps `version.json` with the commit SHA
(`WORKERS_CI_COMMIT_SHA` / `GITHUB_SHA`) for the CMS publish status panel.

Optional: set a build variable `SITE_ORIGIN` (for example
`https://your-domain.example`) if you also want static `robots.txt` and
`sitemap.xml` emitted. On the Worker they are always generated dynamically,
so this is only needed for other hosts.

## 3. Set the team authenticator secret

Generate a base32 secret (32+ characters) and store it once on the Worker:

```powershell
npx wrangler secret put OVERWATCH_TOTP_SECRET --name portfolio
```

Paste the base32 secret when prompted. Without it, the CMS falls back to a
per-device authenticator key; with it, every editor shares one **Portfolio
Overwatch** entry in Google Authenticator and signs in with their own GitHub
token. Rotating the secret means everyone re-adds the team QR from
**Overwatch → Team Access**.

## 4. First sign-in

1. Open `https://<your-worker>/overwatch` (or `/overwatch.html`).
2. Click **Add the team authenticator**.
3. Paste a fine-grained GitHub token scoped to `keemyhas/portfolio` with
   **Contents: Read and write** (and optionally **Checks: Read**).
4. Scan the QR in Google Authenticator, enter the 6-digit code, and unlock.
5. The editor opens on **Projects**. Changes are saved as local drafts; press
   **Publish changes** to commit `content.json` and any uploaded images to
   `main`. The status panel polls `/version.json` until Cloudflare is serving
   the new commit.

Each device keeps its own 10-minute session, so several editors can stay
signed in at once. Tokens and local keys live only in that browser's
`localStorage`; signing out clears them.

## 5. SEO page

Open `/seo` (or `/seo.html`; `/analytics` is an alias). It is gated by the
same Overwatch session. It shows:

- on-page SEO audit of `index.html` (title, description, OG, canonical, JSON-LD)
- local visitor channels and session attribution for this browser
- site-wide aggregate traffic from `GET /api/stats` (day, source, country,
  city, region, landing page; no cookies, IPs or per-visitor rows)
- a campaign link builder with UTM parameters
- GEO readiness notes for `/llms.txt`, JSON-LD, `/robots.txt` and `/sitemap.xml`

Landing visits on the homepage send a small beacon to `POST /api/track`
(disabled for Do Not Track and skipped for admin pages). Bot/headless user
agents are ignored by the Worker.

## 6. Routes

| Path | Served |
| --- | --- |
| `/` | public portfolio |
| `/overwatch` or `/overwatch.html` | CMS (login gate or editor) |
| `/admin` | alias for `/overwatch` |
| `/seo` or `/seo.html` | SEO + analytics (Overwatch-gated) |
| `/analytics` | alias for `/seo` |
| `/api/track`, `/api/stats` | Worker traffic counter |
| `/api/overwatch/status`, `/verify`, `/enroll` | Worker team authenticator |
| `/robots.txt`, `/sitemap.xml` | generated by the Worker per origin |

## 7. Local preview

Run `python -m http.server 8080` from this folder (or `npm run build` and serve
`dist/`). On `http://localhost` the shared team authenticator is unavailable,
so Overwatch falls back to a per-device key and lets you preview the editor;
GitHub publishing and live traffic stats need the deployed Worker and a real
GitHub token. Opening `index.html` from `file://` still works as a static
portfolio with the bundled content.
