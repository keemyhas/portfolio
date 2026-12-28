/* Shared helpers for Portfolio Overwatch (CMS) and the SEO analytics page. */
(function () {
  var C = window.PORTFOLIO_CONFIG;
  var K = C.keys;
  var B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  /* ---- storage ----------------------------------------------------------- */
  function lsGet(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  /* ---- escaping / small utils -------------------------------------------- */
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function slugify(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
  }
  function fmtDateTime(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function timeAgo(ts) {
    var sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 60) return sec + 's ago';
    var min = Math.round(sec / 60);
    if (min < 60) return min + ' min ago';
    return Math.round(min / 60) + ' h ago';
  }

  /* ---- base64 / encoding -------------------------------------------------- */
  function b64Utf8(s) {
    var bytes = new TextEncoder().encode(String(s));
    return bytesToBase64(bytes);
  }
  function bytesToBase64(bytes) {
    var bin = '';
    var chunk = 0x8000;
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (var i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function base64ToBytes(b64) {
    var bin = atob(String(b64 || '').replace(/\s+/g, ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function b64DecodeUtf8(b64) {
    return new TextDecoder().decode(base64ToBytes(b64));
  }
  function dataUrlToBase64(dataUrl) {
    return String(dataUrl || '').split(',').pop();
  }
  function extFor(blob, fileName) {
    if (blob && blob.type) {
      if (blob.type.indexOf('png') !== -1) return 'png';
      if (blob.type.indexOf('webp') !== -1) return 'webp';
      if (blob.type.indexOf('jpeg') !== -1 || blob.type.indexOf('jpg') !== -1) return 'jpg';
      if (blob.type.indexOf('svg') !== -1) return 'svg';
    }
    var m = String(fileName || '').toLowerCase().match(/\.(png|jpe?g|webp|svg)$/);
    return m ? (m[1].indexOf('jp') === 0 ? 'jpg' : m[1]) : 'jpg';
  }
  function compressImage(file, maxDim, quality) {
    maxDim = maxDim || 1400;
    quality = quality || 0.84;
    return new Promise(function (resolve, reject) {
      function finish(blob) {
        if (!blob) { reject(new Error('Could not read that image.')); return; }
        var reader = new FileReader();
        reader.onload = function () {
          resolve({ blob: blob, dataUrl: String(reader.result), base64: dataUrlToBase64(reader.result), ext: extFor(blob, file.name) });
        };
        reader.onerror = function () { reject(new Error('Could not read that image.')); };
        reader.readAsDataURL(blob);
      }
      function draw(source, w, h) {
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext('2d');
        if (!ctx) { finish(file); return; }
        ctx.drawImage(source, 0, 0, cw, ch);
        canvas.toBlob(function (blob) { finish(blob || file); }, 'image/webp', quality);
      }
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(file).then(function (bmp) { draw(bmp, bmp.width, bmp.height); }).catch(function () {
          var img = new Image();
          img.onload = function () { draw(img, img.naturalWidth, img.naturalHeight); };
          img.onerror = function () { reject(new Error('Could not read that image.')); };
          img.src = URL.createObjectURL(file);
        });
      } else {
        var img = new Image();
        img.onload = function () { draw(img, img.naturalWidth, img.naturalHeight); };
        img.onerror = function () { reject(new Error('Could not read that image.')); };
        img.src = URL.createObjectURL(file);
      }
    });
  }

  /* ---- TOTP (RFC 6238, SHA-1, 6 digits, 30 s) ----------------------------- */
  function generateTotpSecret() {
    var bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    var out = '';
    var buffer = 0;
    var bits = 0;
    for (var i = 0; i < bytes.length; i++) {
      buffer = (buffer << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += B32[(buffer >> bits) & 31];
      }
    }
    if (bits > 0) out += B32[(buffer << (5 - bits)) & 31];
    return out;
  }
  function base32Decode(secret) {
    var clean = String(secret || '').replace(/[\s-]/g, '').toUpperCase();
    var bytes = [];
    var buffer = 0;
    var bits = 0;
    for (var i = 0; i < clean.length; i++) {
      var idx = B32.indexOf(clean[i]);
      if (idx < 0) continue;
      buffer = (buffer << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 0xff);
      }
    }
    return new Uint8Array(bytes);
  }
  function hotp(secretBytes, counter) {
    var msg = new Uint8Array(8);
    var view = new DataView(msg.buffer);
    var high = Math.floor(counter / 0x100000000);
    view.setUint32(0, high);
    view.setUint32(4, counter >>> 0);
    return crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
      .then(function (key) { return crypto.subtle.sign('HMAC', key, msg); })
      .then(function (sigBuf) {
        var sig = new Uint8Array(sigBuf);
        var o = sig[sig.length - 1] & 0x0f;
        var code = ((sig[o] & 0x7f) << 24) | ((sig[o + 1] & 0xff) << 16) | ((sig[o + 2] & 0xff) << 8) | (sig[o + 3] & 0xff);
        return String(code % 1000000).padStart(6, '0');
      });
  }
  function verifyTotp(secret, input) {
    var code = String(input || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return Promise.resolve(false);
    var keyBytes = base32Decode(secret);
    if (keyBytes.length < 10) return Promise.resolve(false);
    var counter = Math.floor(Date.now() / 30000);
    var offsets = [0, -1, 1];
    var chain = Promise.resolve(false);
    offsets.forEach(function (offset) {
      chain = chain.then(function (ok) {
        if (ok) return true;
        var c = counter + offset;
        if (c < 0) return false;
        return hotp(keyBytes, c).then(function (expected) { return expected === code; });
      });
    });
    return chain;
  }
  function totpUri(secret) {
    var clean = String(secret || '').replace(/[\s-]/g, '').toUpperCase();
    var label = encodeURIComponent(C.labels.app);
    var issuer = encodeURIComponent(C.labels.issuer);
    return 'otpauth://totp/' + label + '?secret=' + clean + '&issuer=' + issuer + '&algorithm=SHA1&digits=6&period=30';
  }
  function qrSvg(uri) {
    if (!uri) return '';
    if (typeof window.qrcode !== 'function') {
      return '<div style="padding:14px;font-size:12px;color:#111;word-break:break-all">' + esc(uri) + '</div>';
    }
    var qr = window.qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true, alt: 'Authenticator QR code' });
  }

  /* ---- GitHub Contents API ------------------------------------------------ */
  function ghHeaders(token, extra) {
    var h = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }
  function ghFetch(token, path, init) {
    init = init || {};
    return fetch('https://api.github.com/repos/' + C.owner + '/' + C.repo + '/contents/' + path, Object.assign({}, init, {
      headers: ghHeaders(token, Object.assign({ 'User-Agent': 'portfolio-overwatch' }, init.headers || {}))
    }));
  }
  function ghJson(res) {
    return res.json().catch(function () { return null; });
  }
  function verifyGitHubToken(token) {
    if (!token || String(token).trim().length < 10) return Promise.resolve({ ok: false, error: 'Paste a GitHub fine-grained token first.' });
    token = String(token).trim();
    return fetch('https://api.github.com/user', { headers: ghHeaders(token, { 'User-Agent': 'portfolio-overwatch' }) })
      .then(function (res) {
        if (!res.ok) throw new Error('GitHub rejected that token. Check that it is current and has Contents: Read and write.');
        return res.json();
      })
      .then(function (user) {
        return fetch('https://api.github.com/repos/' + C.owner + '/' + C.repo, { headers: ghHeaders(token, { 'User-Agent': 'portfolio-overwatch' }) })
          .then(function (res) {
            if (res.status === 404) {
              return { ok: false, error: 'Token is valid, but ' + C.owner + '/' + C.repo + ' is not accessible. Create the repo and grant this token Contents: Read and write.' };
            }
            if (!res.ok) throw new Error('Could not check ' + C.owner + '/' + C.repo + ' access (HTTP ' + res.status + ').');
            return res.json();
          })
          .then(function (repo) {
            if (repo && repo.permissions && repo.permissions.push) return { ok: true, login: user.login, token: token };
            return fetch('https://api.github.com/repos/' + C.owner + '/' + C.repo + '/collaborators/' + encodeURIComponent(user.login) + '/permission', { headers: ghHeaders(token, { 'User-Agent': 'portfolio-overwatch' }) })
              .then(function (pr) { return pr.ok ? pr.json() : null; })
              .then(function (perm) {
                if (perm && ['admin', 'maintain', 'write'].indexOf(perm.permission) !== -1) return { ok: true, login: user.login, token: token };
                return { ok: false, error: 'That token cannot write to ' + C.owner + '/' + C.repo + '. Set Contents: Read and write on that repository.' };
              });
          });
      })
      .catch(function (err) {
        var msg = String(err && err.message ? err.message : err);
        if (/failed to fetch|networkerror|load failed/i.test(msg)) msg = 'Could not reach GitHub. Check your connection and try again.';
        return { ok: false, error: msg };
      });
  }
  function ghGetFile(token, path) {
    return ghFetch(token, path + '?ref=' + encodeURIComponent(C.branch)).then(function (res) {
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) return res.json().catch(function () { return null; }).then(function (j) { throw new Error((j && j.message) || 'GitHub denied access (HTTP ' + res.status + ').'); });
      if (!res.ok) throw new Error('Could not read ' + path + ' (HTTP ' + res.status + ').');
      return res.json();
    });
  }
  function ghGetContent(token) {
    return ghGetFile(token, C.contentPath).then(function (file) {
      if (!file) return null;
      var text = b64DecodeUtf8(file.content || '');
      return { data: JSON.parse(text), sha: file.sha, path: C.contentPath };
    });
  }
  function ghGetSha(token, path) {
    return ghGetFile(token, path).then(function (file) { return file ? file.sha : undefined; });
  }
  function ghPutFile(token, path, base64, message) {
    return ghGetSha(token, path).then(function (sha) {
      var body = { message: message, content: base64, branch: C.branch };
      if (sha) body.sha = sha;
      return ghFetch(token, path, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'User-Agent': 'portfolio-overwatch' }, body: JSON.stringify(body) });
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return null; }).then(function (j) {
          throw new Error('Write ' + path + ' failed (HTTP ' + res.status + ')' + (j && j.message ? ': ' + j.message : ''));
        });
      }
      return res.json();
    }).then(function (j) {
      return { sha: j && j.commit ? j.commit.sha : undefined, htmlUrl: j && j.commit ? j.commit.html_url : undefined, contentSha: j && j.content ? j.content.sha : undefined };
    });
  }

  /* ---- GitHub Actions TOTP (works on GitHub Pages without a Worker) ------- */
  function detectGitHubTotp() {
    var path = (C.auth && C.auth.workflowPath) || '.github/workflows/overwatch-auth.yml';
    var url = 'https://raw.githubusercontent.com/' + C.owner + '/' + C.repo + '/' + C.branch + '/' + path;
    return fetch(url, { cache: 'no-store' }).then(function (res) { return res.ok; }).catch(function () { return false; });
  }

  function dispatchGitHubAuth(token, code, nonce) {
    return fetch('https://api.github.com/repos/' + C.owner + '/' + C.repo + '/dispatches', {
      method: 'POST',
      headers: ghHeaders(token, { 'Content-Type': 'application/json', 'User-Agent': 'portfolio-overwatch' }),
      body: JSON.stringify({ event_type: 'overwatch-auth', client_payload: { nonce: nonce, code: code } })
    }).then(function (res) {
      if (res.status === 204) return { ok: true };
      if (res.status === 401) return { ok: false, error: 'GitHub rejected that token.' };
      if (res.status === 403 || res.status === 404 || res.status === 422) {
        return { ok: false, error: 'That token cannot trigger the Overwatch auth workflow. It needs Contents: Read and write on ' + C.owner + '/' + C.repo + '.' };
      }
      return { ok: false, error: 'GitHub could not queue the authenticator check (HTTP ' + res.status + ').' };
    }).catch(function () {
      return { ok: false, error: 'Could not reach GitHub to check that code. Check your connection and try again.' };
    });
  }

  function pollGitHubAuth(token, nonce, sinceIso, timeoutMs) {
    var headers = ghHeaders(token, { 'User-Agent': 'portfolio-overwatch' });
    var deadline = Date.now() + (timeoutMs || 90000);
    var issueNumber = null;
    var marker = '<!-- overwatch-auth -->';
    var issueTitle = (C.auth && C.auth.issueTitle) || 'Overwatch Auth';

    function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

    function findIssue() {
      return fetch('https://api.github.com/repos/' + C.owner + '/' + C.repo + '/issues?state=open&per_page=100', { headers: headers, cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (list) {
          if (!Array.isArray(list)) return null;
          var issue = list.filter(function (i) { return i && !i.pull_request && i.title === issueTitle; })[0];
          return issue ? issue.number : null;
        }).catch(function () { return null; });
    }

    function checkComments(num) {
      var url = 'https://api.github.com/repos/' + C.owner + '/' + C.repo + '/issues/' + num + '/comments?per_page=100&since=' + encodeURIComponent(sinceIso);
      return fetch(url, { headers: headers, cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (list) {
          if (!Array.isArray(list)) return null;
          var sorted = list.slice().sort(function (a, b) { return String(a.created_at).localeCompare(String(b.created_at)); });
          for (var i = sorted.length - 1; i >= 0; i--) {
            var body = String((sorted[i] && sorted[i].body) || '');
            var idx = body.indexOf(marker);
            if (idx === -1) continue;
            var rest = body.slice(idx + marker.length).trim();
            var end = rest.indexOf('}');
            if (end === -1) continue;
            try {
              var result = JSON.parse(rest.slice(0, end + 1));
              if (result && result.nonce === nonce) return result;
            } catch (e) { /* ignore malformed comments */ }
          }
          return null;
        }).catch(function () { return null; });
    }

    function loop() {
      var p = issueNumber != null ? Promise.resolve(issueNumber) : findIssue();
      return p.then(function (num) {
        if (num != null) {
          issueNumber = num;
          return checkComments(num);
        }
        return null;
      }).then(function (result) {
        if (result) return result;
        if (Date.now() >= deadline) {
          return { ok: false, error: 'GitHub Actions did not answer in time. Check that Actions are enabled for ' + C.owner + '/' + C.repo + ' and try again.' };
        }
        return sleep(2200).then(loop);
      });
    }
    return loop();
  }

  /* ---- Worker endpoints --------------------------------------------------- */
  function fetchSharedStatus() {
    return fetch('/api/overwatch/status', { cache: 'no-store' }).then(function (res) {
      var ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.indexOf('application/json') === -1) return false;
      return res.json().then(function (j) { return !!(j && j.shared); });
    }).catch(function () { return false; });
  }
  function verifyTeamCode(code) {
    return fetch('/api/overwatch/verify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code })
    }).then(function (res) {
      var ct = res.headers.get('content-type') || '';
      if (ct.indexOf('application/json') === -1) return { ok: false, error: 'Team authenticator service is unavailable.' };
      return res.json().then(function (j) {
        if (j && j.ok) return { ok: true, token: j.token, expiresAt: j.expiresAt };
        if (j && j.error === 'wrong_code') return { ok: false, error: 'That code is not valid. Check the time on your phone and try again.' };
        if (j && j.error === 'not_configured') return { ok: false, error: 'Team mode is not configured on this Worker yet.' };
        return { ok: false, error: 'Could not verify that code. Try again.' };
      });
    }).catch(function () { return { ok: false, error: 'Team authenticator service is unavailable right now.' }; });
  }
  function enrollTeam(payload) {
    return fetch('/api/overwatch/enroll', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {})
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (j) {
        if (j && j.ok && j.secret) return { ok: true, secret: j.secret, uri: j.uri };
        if (j && j.error === 'not_configured') return { ok: false, error: 'Team mode is not configured on this Worker yet.' };
        if (j && j.error === 'unauthorized') return { ok: false, error: 'That GitHub token does not have write access to ' + C.owner + '/' + C.repo + '.' };
        return { ok: false, error: 'Could not load the team authenticator.' };
      });
    }).catch(function () { return { ok: false, error: 'Team authenticator service is unavailable right now.' }; });
  }
  function fetchLiveVersion() {
    return fetch('/version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (res) {
      var ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.indexOf('application/json') === -1) return null;
      return res.json();
    }).catch(function () { return null; });
  }

  /* ---- Auth state --------------------------------------------------------- */
  function readAuth() {
    return {
      token: lsGet(K.token),
      totp: lsGet(K.totp),
      sessionToken: lsGet(K.sessionToken),
      exp: Number(lsGet(K.sessionExp) || 0)
    };
  }
  function isUnlocked() {
    return isSeoUnlocked();
  }
  function isSeoUnlocked() {
    var a = readAuth();
    return !!a.token && !!(a.totp || a.sessionToken) && a.exp > Date.now();
  }
  function saveToken(token) { lsSet(K.token, token); }
  function saveSession(exp, sessionToken) {
    lsSet(K.sessionExp, String(exp));
    if (sessionToken) lsSet(K.sessionToken, sessionToken);
  }
  function saveTotp(secret) { lsSet(K.totp, secret); }
  function clearAuth() {
    lsRemove(K.token);
    lsRemove(K.totp);
    lsRemove(K.sessionToken);
    lsRemove(K.sessionExp);
  }
  function signOut() {
    lsRemove(K.token);
    lsRemove(K.sessionToken);
    lsRemove(K.sessionExp);
  }

  /* ---- Drafts / status persistence --------------------------------------- */
  function loadDrafts() {
    try {
      var raw = lsGet(K.drafts);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && d.content ? d : null;
    } catch (e) { return null; }
  }
  function saveDrafts(content) {
    try {
      lsSet(K.drafts, JSON.stringify({ content: content, savedAt: Date.now() }));
      return true;
    } catch (e) { return false; }
  }
  function clearDrafts() { lsRemove(K.drafts); }
  function loadPublishStatus() {
    try {
      var raw = lsGet(K.status);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || typeof s.stage !== 'string') return null;
      if ((s.stage === 'uploading' || s.stage === 'committing') && !s.githubDone) return null;
      return s;
    } catch (e) { return null; }
  }
  function savePublishStatus(status) {
    if (!status) { lsRemove(K.status); return; }
    try { lsSet(K.status, JSON.stringify(status)); } catch (e) {}
  }

  function siteBase() {
    if (C.siteUrl) return C.siteUrl.replace(/\/+$/, '') + '/';
    if (/^https?:$/.test(location.protocol)) return location.origin + '/';
    return 'https://keemyhas.github.io/';
  }

  var toastTimer = null;
  function toast(message, tone) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'adm-toast' + (tone ? ' adm-toast--' + tone : '');
    el.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.hidden = true; }, 3200);
  }

  window.PortfolioAdmin = {
    config: C,
    keys: K,
    lsGet: lsGet, lsSet: lsSet, lsRemove: lsRemove,
    esc: esc, clone: clone, slugify: slugify, fmtDateTime: fmtDateTime, timeAgo: timeAgo,
    b64Utf8: b64Utf8, bytesToBase64: bytesToBase64, b64DecodeUtf8: b64DecodeUtf8, dataUrlToBase64: dataUrlToBase64,
    compressImage: compressImage, extFor: extFor,
    generateTotpSecret: generateTotpSecret, verifyTotp: verifyTotp, totpUri: totpUri, qrSvg: qrSvg,
    verifyGitHubToken: verifyGitHubToken, ghGetFile: ghGetFile, ghGetContent: ghGetContent, ghGetSha: ghGetSha, ghPutFile: ghPutFile,
    detectGitHubTotp: detectGitHubTotp, dispatchGitHubAuth: dispatchGitHubAuth, pollGitHubAuth: pollGitHubAuth,
    fetchSharedStatus: fetchSharedStatus, verifyTeamCode: verifyTeamCode, enrollTeam: enrollTeam, fetchLiveVersion: fetchLiveVersion,
    readAuth: readAuth, isUnlocked: isUnlocked, isSeoUnlocked: isSeoUnlocked,
    saveToken: saveToken, saveSession: saveSession, saveTotp: saveTotp, clearAuth: clearAuth, signOut: signOut,
    loadDrafts: loadDrafts, saveDrafts: saveDrafts, clearDrafts: clearDrafts,
    loadPublishStatus: loadPublishStatus, savePublishStatus: savePublishStatus,
    siteBase: siteBase, toast: toast
  };
})();
