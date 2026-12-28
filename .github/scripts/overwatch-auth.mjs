// Verifies a Portfolio Overwatch TOTP code against the OVERWATCH_TOTP_SECRET
// Actions secret and posts the result as a signed 10-minute session on the
// "Overwatch Auth" issue. Run by .github/workflows/overwatch-auth.yml.
import crypto from 'node:crypto';

const rawSecret = String(process.env.OVERWATCH_TOTP_SECRET || '').trim().replace(/[\s-]/g, '').toUpperCase();
const nonce = String(process.env.AUTH_NONCE || '').slice(0, 80);
const code = String(process.env.AUTH_CODE || '').replace(/\D/g, '');
const api = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const repo = process.env.GITHUB_REPOSITORY || '';
const token = process.env.GH_TOKEN || '';
const SESSION_MS = 10 * 60 * 1000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const MARKER = '<!-- overwatch-auth -->';
const ISSUE_TITLE = 'Overwatch Auth';

function base32Decode(secret) {
  const clean = String(secret || '').replace(/[\s-]/g, '').toUpperCase();
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    buffer = ((buffer << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function hotp(secretBytes, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const sig = crypto.createHmac('sha1', secretBytes).update(msg).digest();
  const o = sig[sig.length - 1] & 0x0f;
  const value =
    ((sig[o] & 0x7f) << 24) | ((sig[o + 1] & 0xff) << 16) | ((sig[o + 2] & 0xff) << 8) | (sig[o + 3] & 0xff);
  return String(value % 1000000).padStart(6, '0');
}

function verifyTotp(secret, input) {
  if (!/^\d{6}$/.test(input)) return false;
  const key = base32Decode(secret);
  if (key.length < 10) return false;
  const counter = Math.floor(Date.now() / 30000);
  for (const offset of [0, -1, 1]) {
    const c = counter + offset;
    if (c < 0) continue;
    if (hotp(key, c) === input) return true;
  }
  return false;
}

function issueSession(secret, exp) {
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', `overwatch-session:${secret}`).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

async function gh(path, init = {}) {
  return fetch(`${api}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'portfolio-overwatch-auth',
      ...(init.headers || {}),
    },
  });
}

async function main() {
  if (!nonce) {
    console.log('No nonce supplied; nothing to do.');
    return;
  }

  let result;
  if (!rawSecret) {
    result = { ok: false, nonce, error: 'not_configured' };
  } else if (!verifyTotp(rawSecret, code)) {
    result = { ok: false, nonce, error: 'wrong_code' };
  } else {
    const exp = Date.now() + SESSION_MS;
    result = { ok: true, nonce, token: issueSession(rawSecret, exp), expiresAt: exp };
  }

  const issuesRes = await gh(`/repos/${repo}/issues?state=open&per_page=100`);
  let issue = null;
  if (issuesRes.ok) {
    const list = await issuesRes.json();
    issue = (list || []).find((item) => item && !item.pull_request && item.title === ISSUE_TITLE) || null;
  }
  if (!issue) {
    const createRes = await gh(`/repos/${repo}/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: ISSUE_TITLE,
        body: 'Automated TOTP handshake channel for Portfolio Overwatch. Comments here are written by the overwatch-auth GitHub Action and hold only short-lived session markers.',
      }),
    });
    if (!createRes.ok) {
      console.error(`Could not create the ${ISSUE_TITLE} issue (HTTP ${createRes.status})`);
      process.exit(1);
    }
    issue = await createRes.json();
  }

  const commentRes = await gh(`/repos/${repo}/issues/${issue.number}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: `${MARKER}\n${JSON.stringify(result)}\n` }),
  });
  if (!commentRes.ok) {
    console.error(`Could not post the auth result comment (HTTP ${commentRes.status})`);
    process.exit(1);
  }
  console.log(result.ok ? `Overwatch auth OK (nonce ${nonce.slice(0, 8)})` : `Overwatch auth rejected: ${result.error} (nonce ${nonce.slice(0, 8)})`);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
