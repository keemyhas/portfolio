/* Portfolio Overwatch: in-site CMS for projects, About, FAQ and links.
   Auth mirrors GoldBrand: shared team TOTP + GitHub token via the Worker when
   present, with a per-device TOTP fallback for static previews. Publishes
   content.json and uploaded images to GitHub through the Contents API. */
(function () {
  var A = window.PortfolioAdmin;
  var I = window.PortfolioIcons;
  if (!A || !I) return;
  var C = A.config;
  var K = A.keys;

  var app = document.getElementById('owApp');
  var modalRoot = document.getElementById('modalRoot');
  var seoNavLink = document.getElementById('seoNavLink');
  var signOutBtn = document.getElementById('signOutBtn');
  var esc = A.esc;
  var DEFAULT_COVERS = {
    synapse: 'assets/synapse-logo.webp',
    goldbrand: 'assets/goldbrand-logo.png',
    kritamcp: 'assets/krita-mcp.webp'
  };
  var COVER_THEMES = { digibrain: 'paper', forgeledger: 'ivory' };

  var state = {
    active: false,
    booted: false,
    section: 'projects',
    shared: false,
    githubTotp: false,
    token: '',
    sessionToken: '',
    exp: 0,
    totpSecret: '',
    pendingToken: '',
    localSetupSecret: '',
    useExistingKey: false,
    content: null,
    published: null,
    pending: {},
    status: null,
    busy: false,
    bootError: '',
    gateView: 'team',
    error: '',
    form: {},
    enroll: null,
    teamEnroll: null,
    teamEnrollLoading: false,
    teamError: '',
    modal: null,
    gateFocus: ''
  };
  var pollSeq = 0;
  var sessionTimer = null;
  var toastTimer = null;

  function ico(name) { return I.svg(name || 'globe'); }

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function seedContent() {
    return copy(window.PORTFOLIO_CONTENT || { projects: [], about: {}, faq: { items: [] }, links: { socials: [] } });
  }

  function ensureContent(data) {
    var base = seedContent();
    if (!data || typeof data !== 'object') return base;
    if (!Array.isArray(data.projects) || !data.projects.length) data.projects = base.projects;
    if (!data.about || typeof data.about !== 'object') data.about = base.about;
    if (!data.faq || typeof data.faq !== 'object') data.faq = base.faq;
    if (!Array.isArray(data.faq.items)) data.faq.items = [];
    if (!data.links || typeof data.links !== 'object') data.links = base.links;
    if (!Array.isArray(data.links.socials)) data.links.socials = [];
    if (!data.links.contact) data.links.contact = base.links.contact;
    if (!data.links.synapse) data.links.synapse = base.links.synapse;
    if (!Array.isArray(data.about.paragraphs)) data.about.paragraphs = [];
    if (!Array.isArray(data.about.facts)) data.about.facts = [];
    return data;
  }

  function localContent() {
    if (/^https?:$/.test(location.protocol)) {
      return fetch('content.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(ensureContent)
        .catch(function () { return seedContent(); });
    }
    return Promise.resolve(seedContent());
  }

  function setPath(obj, path, value) {
    var keys = String(path).split('.');
    var last = keys.pop();
    var target = obj;
    keys.forEach(function (k) {
      if (target[k] == null) target[k] = /^\d+$/.test(k) ? [] : {};
      target = target[k];
    });
    target[last] = value;
  }

  function isDirty() { return state.dirty; }

  function isUploadPath(p) {
    return /^assets\/uploads\//.test(String(p || ''));
  }

  function pendingProject(key) { return state.pending[key] || null; }

  function markDirty() {
    if (!state.content) return;
    state.dirty = true;
    A.saveDrafts(state.content);
    updateDirtyBadge();
  }

  function setBootError(el) { state.bootError = el || ''; }

  function updateHeader() {
    if (seoNavLink) seoNavLink.hidden = !state.active;
    if (signOutBtn) signOutBtn.hidden = !state.active;
  }

  /* ---- Gate rendering ----------------------------------------------------- */

  function gateShell(inner) {
    return '<div class="adm-wrap adm-wrap--narrow"><section class="adm-card adm-gate">' + inner + '</section></div>';
  }

  function errorHtml(id) {
    return '<p class="adm-note adm-note--err"' + (id ? ' id="' + id + '"' : '') + (state.error ? '' : ' hidden') + '>' + esc(state.error || '') + '</p>';
  }

  function renderGate() {
    var html = '';
    var busy = state.busy;
    var dis = busy ? ' disabled' : '';
    var codeVal = esc(state.form.code || '');
    var tokenVal = esc(state.form.token || '');

    if (state.gateView === 'team') {
      var teamText = state.githubTotp
        ? 'The team authenticator is connected to GitHub. Overwatch uses one shared <strong>' + esc(C.labels.app) + '</strong> entry in Google Authenticator, checks every code through GitHub Actions, and signs each editor in with their own GitHub token.'
        : 'The team authenticator is already set up. Overwatch uses one shared <strong>' + esc(C.labels.app) + '</strong> entry in Google Authenticator; each editor signs in with their own GitHub token, and several people can be signed in at the same time.';
      var teamHelp = state.githubTotp
        ? 'Codes are verified by GitHub Actions against the repository secret <code>OVERWATCH_TOTP_SECRET</code>, so nothing sensitive ships in this page. Each device keeps its own 10-minute session. New editor? Get the <strong>' + esc(C.labels.app) + '</strong> QR or setup key from Dr. Hassan, add it in Google Authenticator, then sign in here.'
        : 'Each device keeps its own 10-minute session. New phone? Add the team authenticator with your GitHub token first, then sign in with your 6-digit code.';
      html = gateShell(
        '<div class="adm-gate__icon">' + ico('shield') + '</div>' +
        '<p class="adm-kicker">Internal CMS</p>' +
        '<h1 class="adm-gate__title">Team Access</h1>' +
        '<p class="adm-gate__text">' + teamText + '</p>' +
        '<div class="adm-gate__actions">' +
          '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-show-code">' + ico('key') + 'I have a code</button>' +
          (state.githubTotp ? '' : '<button type="button" class="adm-btn adm-btn--ghost" data-action="gate-show-setup">' + ico('shield') + 'Add the team authenticator</button>') +
        '</div>' +
        '<p class="adm-help" style="margin-top:1rem">' + teamHelp + '</p>'
      );
    } else if (state.gateView === 'code') {
      var tokenField = '';
      if (!state.token && !state.pendingToken) {
        tokenField =
          '<label class="adm-field" style="margin-top:.9rem"><span class="adm-label">GitHub token</span>' +
          '<input class="adm-input" type="password" autocomplete="off" data-gate="token" value="' + tokenVal + '" placeholder="Fine-grained token for ' + esc(C.owner + '/' + C.repo) + '"></label>';
      }
      var codeText = state.githubTotp
        ? 'Type the current 6-digit code from Google Authenticator for <strong>' + esc(C.labels.app) + '</strong>. GitHub Actions checks it in the background, so give it a few seconds.'
        : 'Type the current 6-digit code from Google Authenticator' + (state.shared ? ' for <strong>' + esc(C.labels.app) + '</strong>' : '') + ' to unlock editing for 10 minutes.';
      html = gateShell(
        '<div class="adm-gate__icon">' + ico('lock') + '</div>' +
        '<p class="adm-kicker">Overwatch unlock</p>' +
        '<h1 class="adm-gate__title">Enter your authenticator code</h1>' +
        '<p class="adm-gate__text">' + codeText + '</p>' +
        '<div class="adm-row" style="margin-top:1rem;align-items:flex-end">' +
          '<label class="adm-field"><span class="adm-label">6-digit code</span>' +
          '<input class="adm-input adm-code-input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-gate="code" data-autofocus value="' + codeVal + '" placeholder="000000" aria-label="Authenticator 6-digit code"></label>' +
          '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-unlock"' + dis + '>' + (busy ? '<span class="adm-spinner" aria-hidden="true"></span>Checking…' : 'Unlock') + '</button>' +
        '</div>' +
        tokenField +
        errorHtml('gateError') +
        '<div class="adm-row" style="margin-top:1rem;gap:1rem">' +
          (state.shared ? '<button type="button" class="adm-link" data-action="gate-back-team">Back to Team Access</button>' : '') +
          (!state.shared && state.totpSecret ? '<button type="button" class="adm-link" data-action="gate-reset-local">Set up a new authenticator on this device</button>' : '') +
        '</div>'
      );
    } else if (state.gateView === 'setup') {
      if (!state.enroll) {
        html = gateShell(
          '<div class="adm-gate__icon">' + ico('shield') + '</div>' +
          '<p class="adm-kicker">Team Access</p>' +
          '<h1 class="adm-gate__title">Set up the team authenticator</h1>' +
          '<p class="adm-gate__text">Paste a GitHub token that can write to <strong>' + esc(C.owner + '/' + C.repo) + '</strong> to confirm you have access. It is checked now and not saved yet.</p>' +
          '<label class="adm-field" style="margin-top:1rem"><span class="adm-label">GitHub token</span>' +
          '<input class="adm-input" type="password" autocomplete="off" data-gate="setupToken" data-autofocus value="' + esc(state.form.setupToken || '') + '" placeholder="Fine-grained token for ' + esc(C.repo) + '"></label>' +
          errorHtml('gateError') +
          '<div class="adm-gate__actions">' +
            '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-enroll"' + dis + '>' + (busy ? '<span class="adm-spinner" aria-hidden="true"></span>Checking…' : ico('shield') + 'Show team QR &amp; key') + '</button>' +
            '<button type="button" class="adm-btn adm-btn--quiet" data-action="gate-back-team">Back</button>' +
          '</div>'
        );
      } else {
        html = gateShell(
          '<div class="adm-gate__icon">' + ico('shield') + '</div>' +
          '<p class="adm-kicker">Team Access</p>' +
          '<h1 class="adm-gate__title">Add this device to Google Authenticator</h1>' +
          '<ol class="adm-steps">' +
            '<li>Open <strong>Google Authenticator</strong> and tap <strong>+</strong> → <strong>Scan a QR code</strong>.</li>' +
            '<li>Or choose <strong>Enter a setup key</strong>: account <strong>' + esc(C.labels.app) + '</strong>, time based, then paste the key below.</li>' +
          '</ol>' +
          '<div class="adm-enroll">' +
            '<div class="adm-qr" role="img" aria-label="Team authenticator QR code">' + A.qrSvg(state.enroll.uri) + '</div>' +
            '<div class="adm-enroll__body">' +
              '<p class="adm-help" style="margin-top:0">Team key</p>' +
              '<div class="adm-secret"><code>' + esc(formatSecret(state.enroll.secret)) + '</code>' +
              '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="gate-copy-secret">' + ico('copy') + 'Copy key</button></div>' +
              '<p class="adm-help">This key came from the Worker. Anyone with it and a write token can sign in, so keep it inside the team.</p>' +
            '</div>' +
          '</div>' +
          '<div class="adm-gate__actions">' +
            '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-enroll-continue">I\'ve added it — enter my code</button>' +
            '<button type="button" class="adm-btn adm-btn--quiet" data-action="gate-back-team">Back</button>' +
          '</div>'
        );
      }
    } else if (state.gateView === 'setupIntro') {
      html = gateShell(
        '<div class="adm-gate__icon">' + ico('lock') + '</div>' +
        '<p class="adm-kicker">Device security</p>' +
        '<h1 class="adm-gate__title">Google Authenticator required</h1>' +
        '<p class="adm-gate__text">This page is protected by an authenticator app on your device. Set it up once here — after that, opening this page only asks for the 6-digit code. A fine-grained GitHub token for <strong>' + esc(C.owner + '/' + C.repo) + '</strong> is also required to publish.</p>' +
        '<div class="adm-gate__actions">' +
          '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-local-start">' + ico('shield') + 'Set up authenticator</button>' +
        '</div>' +
        '<p class="adm-help" style="margin-top:1rem">Shared team mode is not configured on this deployment. Add the Worker secret <code>OVERWATCH_TOTP_SECRET</code> to switch everyone to one team QR.</p>'
      );
    } else if (state.gateView === 'setupLocal') {
      var setupBody = '';
      if (state.useExistingKey) {
        setupBody =
          '<label class="adm-field" style="margin-top:.9rem"><span class="adm-label">Existing authenticator key</span>' +
          '<input class="adm-input adm-mono" autocomplete="off" data-gate="existingKey" value="' + esc(state.form.existingKey || '') + '" placeholder="Paste authenticator key"></label>';
      } else {
        setupBody =
          '<div class="adm-enroll">' +
            '<div class="adm-qr" role="img" aria-label="Authenticator QR code">' + A.qrSvg(A.totpUri(state.localSetupSecret)) + '</div>' +
            '<div class="adm-enroll__body">' +
              '<p class="adm-help" style="margin-top:0">Generated on this device only. Scan it with Google Authenticator or enter the key manually.</p>' +
              '<div class="adm-secret"><code>' + esc(formatSecret(state.localSetupSecret)) + '</code>' +
              '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="gate-copy-secret">' + ico('copy') + 'Copy key</button></div>' +
            '</div>' +
          '</div>';
      }
      var needsToken = !state.token;
      html = gateShell(
        '<div class="adm-gate__icon">' + ico('shield') + '</div>' +
        '<p class="adm-kicker">Device setup</p>' +
        '<h1 class="adm-gate__title">Set up this device</h1>' +
        '<div class="adm-row" style="margin-top:.9rem">' +
          '<button type="button" class="adm-btn adm-btn--sm ' + (state.useExistingKey ? 'adm-btn--ghost' : 'adm-btn--primary') + '" data-action="gate-use-new">Generate a new key</button>' +
          '<button type="button" class="adm-btn adm-btn--sm ' + (state.useExistingKey ? 'adm-btn--primary' : 'adm-btn--ghost') + '" data-action="gate-use-existing">I already have a key</button>' +
        '</div>' +
        setupBody +
        '<p class="adm-steps" style="margin-top:1rem;padding:0;list-style:none"><strong>Step 2.</strong> Enter the current 6-digit code from the app to finish.</p>' +
        '<div class="adm-row" style="align-items:flex-end">' +
          '<label class="adm-field"><span class="adm-label">6-digit code</span>' +
          '<input class="adm-input adm-code-input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-gate="code" data-autofocus value="' + codeVal + '" placeholder="000000" aria-label="Authenticator 6-digit code"></label>' +
          '<button type="button" class="adm-btn adm-btn--primary" data-action="gate-local-verify"' + dis + '>' + (busy ? '<span class="adm-spinner" aria-hidden="true"></span>Checking…' : 'Verify &amp; enable') + '</button>' +
        '</div>' +
        (needsToken
          ? '<label class="adm-field" style="margin-top:.95rem"><span class="adm-label">GitHub token (required to finish setup)</span>' +
            '<input class="adm-input" type="password" autocomplete="off" data-gate="token" value="' + tokenVal + '" placeholder="Fine-grained token for ' + esc(C.owner + '/' + C.repo) + ' (Contents read/write)"></label>' +
            '<p class="adm-help">Checked with GitHub now and saved only on this device. The authenticator key is not saved until GitHub accepts your token.</p>'
          : '') +
        errorHtml('gateError') +
        '<div class="adm-row" style="margin-top:1rem"><button type="button" class="adm-link" data-action="gate-local-back">Back</button></div>'
      );
    }
    app.innerHTML = html;
    focusGate();
  }

  function formatSecret(s) {
    return String(s || '').replace(/(.{4})/g, '$1 ').trim();
  }

  function focusGate() {
    if (!state.gateFocus) return;
    var el = app.querySelector(state.gateFocus);
    state.gateFocus = '';
    if (el) try { el.focus(); } catch (e) {}
  }

  function writeFormField(name, value) {
    state.form[name] = value;
  }

  function setGateError(msg) {
    state.error = msg || '';
    var el = document.getElementById('gateError');
    if (el) {
      el.textContent = state.error;
      el.hidden = !state.error;
      el.classList.add('adm-note--err');
    }
  }

  /* ---- Auth actions ------------------------------------------------------- */

  function normalizeSecret(s) {
    return String(s || '').replace(/[\s-]/g, '').toUpperCase();
  }

  function hasGateToken() {
    return !!(state.token || state.pendingToken || String(state.form.token || '').trim());
  }

  function gateToken() {
    return state.token || state.pendingToken || String(state.form.token || '').trim();
  }

  function showGate(view, opts) {
    state.gateView = view;
    state.error = '';
    state.busy = false;
    if (opts && opts.focus) state.gateFocus = opts.focus;
    render();
  }

  function unlockWithCode() {
    if (state.busy) return;
    var code = String(state.form.code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) {
      setGateError('Enter the 6-digit code from your authenticator app.');
      state.gateFocus = '[data-gate="code"]';
      focusGate();
      return;
    }
    var token = gateToken();
    if (!token) {
      setGateError('Paste your fine-grained GitHub token for ' + C.owner + '/' + C.repo + '.');
      state.gateFocus = '[data-gate="token"]';
      focusGate();
      return;
    }
    state.busy = true;
    state.error = '';
    setGateError('');
    var btn = app.querySelector('[data-action="gate-unlock"]');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="adm-spinner" aria-hidden="true"></span>Checking…'; }

    var verifyStep;
    if (state.shared && state.githubTotp) {
      var nonce = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      var sinceIso = new Date(Date.now() - 15000).toISOString();
      verifyStep = A.verifyGitHubToken(token).then(function (tv) {
        if (!tv.ok) throw new Error(tv.error || 'GitHub rejected that token.');
        if (btn) btn.innerHTML = '<span class="adm-spinner" aria-hidden="true"></span>Asking GitHub…';
        return A.dispatchGitHubAuth(token, code, nonce);
      }).then(function (d) {
        if (!d.ok) throw new Error(d.error || 'GitHub could not queue the authenticator check.');
        if (btn) btn.innerHTML = '<span class="adm-spinner" aria-hidden="true"></span>Waiting for GitHub Actions…';
        return A.pollGitHubAuth(token, nonce, sinceIso, 90000);
      }).then(function (result) {
        if (!result.ok) {
          if (result.error === 'wrong_code') throw new Error('That code is not valid. Check the time on your phone and try again.');
          if (result.error === 'not_configured') throw new Error('The OVERWATCH_TOTP_SECRET GitHub Actions secret is not configured on ' + C.owner + '/' + C.repo + '.');
          throw new Error(result.error || 'GitHub Actions rejected that code.');
        }
        return { kind: 'team', expiresAt: result.expiresAt, sessionToken: result.token };
      });
    } else if (state.shared) {
      verifyStep = A.verifyTeamCode(code).then(function (r) {
        if (!r.ok) throw new Error(r.error || 'Could not verify that code.');
        return { kind: 'team', expiresAt: r.expiresAt, sessionToken: r.token };
      });
    } else {
      verifyStep = A.verifyTotp(state.totpSecret, code).then(function (ok) {
        if (!ok) throw new Error('That code is not valid. Check the time on your phone and try again.');
        return { kind: 'local' };
      });
    }

    verifyStep
      .then(function (res) {
        if (state.shared && res.kind !== 'team') throw new Error('Team authenticator session required.');
        if (!state.shared && res.kind === 'team') throw new Error('Local authenticator session required.');
        return A.verifyGitHubToken(token).then(function (tv) {
          if (!tv.ok) throw new Error(tv.error || 'GitHub rejected that token.');
          if (res.kind === 'team') {
            A.saveToken(token);
            A.saveSession(res.expiresAt || (Date.now() + C.sessionMs), res.sessionToken || '');
            A.lsRemove(K.totp);
            state.token = token;
            state.pendingToken = '';
            state.sessionToken = res.sessionToken || '';
            state.exp = res.expiresAt || (Date.now() + C.sessionMs);
            state.totpSecret = '';
          } else {
            A.saveToken(token);
            A.saveTotp(state.totpSecret);
            A.lsRemove(K.sessionToken);
            A.lsRemove(K.sessionExp);
            A.saveSession(Date.now() + C.sessionMs, '');
            state.token = token;
            state.pendingToken = '';
            state.exp = Date.now() + C.sessionMs;
          }
          state.form = {};
          state.busy = false;
          state.error = '';
          startSessionWatch();
          enterEditor();
        });
      })
      .catch(function (err) {
        state.busy = false;
        setGateError(err && err.message ? err.message : String(err));
        state.gateFocus = '[data-gate="code"]';
        // Restore the button after the failed attempt.
        var b = app.querySelector('[data-action="gate-unlock"]');
        if (b) { b.disabled = false; b.textContent = 'Unlock'; }
        focusGate();
      });
  }

  function enrollTeam() {
    if (state.busy) return;
    var token = String(state.form.setupToken || '').trim();
    if (!token) {
      setGateError('Paste a GitHub token that can write to ' + C.owner + '/' + C.repo + '.');
      state.gateFocus = '[data-gate="setupToken"]';
      focusGate();
      return;
    }
    state.busy = true;
    state.error = '';
    render();
    A.enrollTeam({ token: token }).then(function (r) {
      state.busy = false;
      if (!r.ok) {
        state.error = r.error || 'Could not load the team authenticator.';
        state.gateFocus = '[data-gate="setupToken"]';
        render();
        return;
      }
      state.pendingToken = token;
      state.enroll = { secret: r.secret, uri: r.uri };
      state.error = '';
      state.gateFocus = '[data-action="gate-enroll-continue"]';
      render();
    });
  }

  function startLocalSetup() {
    state.shared = false;
    state.localSetupSecret = A.generateTotpSecret();
    state.useExistingKey = false;
    state.form.existingKey = '';
    showGate('setupLocal', { focus: '[data-gate="code"]' });
  }

  function verifyLocalSetup() {
    if (state.busy) return;
    var secret = state.useExistingKey ? normalizeSecret(state.form.existingKey) : state.localSetupSecret;
    if (!secret || secret.length < 16) {
      setGateError('Enter the authenticator key (at least 16 characters) or generate a new one.');
      state.gateFocus = state.useExistingKey ? '[data-gate="existingKey"]' : '[data-gate="code"]';
      focusGate();
      return;
    }
    var code = String(state.form.code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) {
      setGateError('Enter the 6-digit code from your authenticator app.');
      state.gateFocus = '[data-gate="code"]';
      focusGate();
      return;
    }
    var token = gateToken();
    if (!token) {
      setGateError('Paste your fine-grained GitHub token for ' + C.owner + '/' + C.repo + '.');
      state.gateFocus = '[data-gate="token"]';
      focusGate();
      return;
    }
    state.busy = true;
    state.error = '';
    setGateError('');
    var btn = app.querySelector('[data-action="gate-local-verify"]');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="adm-spinner" aria-hidden="true"></span>Checking…'; }
    A.verifyTotp(secret, code)
      .then(function (ok) {
        if (!ok) throw new Error('That code is not valid for this key. Check the code and the time on your phone, then try again.');
        return A.verifyGitHubToken(token);
      })
      .then(function (tv) {
        if (!tv.ok) throw new Error(tv.error || 'GitHub rejected that token.');
        A.saveToken(token);
        A.saveTotp(secret);
        A.lsRemove(K.sessionToken);
        A.lsRemove(K.sessionExp);
        A.saveSession(Date.now() + C.sessionMs, '');
        state.token = token;
        state.pendingToken = '';
        state.totpSecret = secret;
        state.localSetupSecret = '';
        state.exp = Date.now() + C.sessionMs;
        state.form = {};
        state.busy = false;
        state.error = '';
        startSessionWatch();
        enterEditor();
      })
      .catch(function (err) {
        state.busy = false;
        setGateError(err && err.message ? err.message : String(err));
        var b = app.querySelector('[data-action="gate-local-verify"]');
        if (b) { b.disabled = false; b.textContent = 'Verify & enable'; }
        state.gateFocus = '[data-gate="code"]';
        focusGate();
      });
  }

  function startSessionWatch() {
    window.clearInterval(sessionTimer);
    sessionTimer = window.setInterval(function () {
      if (state.active && state.exp && Date.now() >= state.exp) {
        lockSession('Your 10-minute Overwatch session expired. Enter a fresh code to keep editing.');
      }
    }, 10000);
  }

  function lockSession(message) {
    A.lsRemove(K.sessionToken);
    A.lsRemove(K.sessionExp);
    state.active = false;
    state.sessionToken = '';
    state.exp = 0;
    state.modal = null;
    state.error = message || '';
    state.gateView = 'code';
    state.form = {};
    state.busy = false;
    state.gateFocus = '[data-gate="code"]';
    render();
  }

  function signOut() {
    window.clearInterval(sessionTimer);
    A.lsRemove(K.token);
    A.lsRemove(K.sessionToken);
    A.lsRemove(K.sessionExp);
    state.token = '';
    state.pendingToken = '';
    state.sessionToken = '';
    state.exp = 0;
    state.active = false;
    state.content = null;
    state.published = null;
    state.modal = null;
    state.status = null;
    state.error = '';
    state.form = {};
    state.pending = {};
    state.dirty = false;
    state.gateView = !state.shared && state.totpSecret ? 'code' : (state.shared ? 'team' : 'setupIntro');
    render();
  }

  /* ---- Loading content after unlock --------------------------------------- */

  function nextParam() {
    try {
      var n = new URLSearchParams(location.search).get('next') || '';
      return ['seo.html', 'overwatch.html', 'admin.html'].indexOf(n) !== -1 ? n : '';
    } catch (e) { return ''; }
  }

  function enterEditor() {
    var next = nextParam();
    if (next) { location.replace(next); return; }
    state.active = true;
    state.booted = false;
    state.bootError = '';
    render();
    localContent().then(function (localData) {
      var published = localData;
      if (state.token) {
        return A.ghGetContent(state.token).then(function (remote) {
          if (remote && remote.data) published = ensureContent(remote.data);
          return { data: published, error: '' };
        }).catch(function (err) {
          return { data: published, error: 'Using bundled content because GitHub could not be read: ' + (err.message || err) };
        });
      }
      return { data: published, error: '' };
    }).then(function (res) {
      state.published = copy(res.data);
      state.bootError = res.error || '';
      var drafts = A.loadDrafts();
      if (drafts && drafts.content) {
        ensureContent(drafts.content);
        state.content = copy(drafts.content);
        // Uploads cannot survive a reload before publishing; fall back to the
        // published image for any pending upload path so nothing breaks.
        if (isUploadPath(state.content.about.portrait)) state.content.about.portrait = state.published.about.portrait;
        state.content.projects.forEach(function (p) {
          if (isUploadPath(p.coverImage)) {
            var pub = state.published.projects.filter(function (x) { return x.id === p.id; })[0];
            p.coverImage = pub ? (pub.coverImage || '') : '';
          }
        });
        state.dirty = true;
      } else {
        state.content = copy(state.published);
        state.dirty = false;
      }
      state.pending = {};
      state.booted = true;
      state.section = state.section || 'projects';
      render();
      if (state.status && state.status.stage === 'deploying' && state.status.commitSha) {
        startPolling(state.status.commitSha);
      }
    });
  }

  /* ---- Editor rendering --------------------------------------------------- */

  function dirtyBadge() {
    var cls = '';
    var text = 'Published';
    if (state.busy) { text = 'Publishing…'; cls = ' is-dirty'; }
    else if (state.dirty) { text = 'Draft saved · not published'; cls = ' is-dirty'; }
    else { text = 'Published · no local draft'; cls = ' is-saved'; }
    return '<span class="ow-dirty' + cls + '">' + esc(text) + '</span>';
  }

  function updateDirtyBadge() {
    var el = app.querySelector('.ow-dirty');
    if (!el) return;
    if (state.busy) { el.className = 'ow-dirty is-dirty'; el.textContent = 'Publishing…'; }
    else if (state.dirty) { el.className = 'ow-dirty is-dirty'; el.textContent = 'Draft saved · not published'; }
    else { el.className = 'ow-dirty is-saved'; el.textContent = 'Published · no local draft'; }
  }

  function statusPanelHtml() {
    var st = state.status;
    if (!st) return '';
    var live = st.stage === 'live';
    var err = st.stage === 'error';
    var cls = 'ow-status' + (live ? ' ow-status--live' : '') + (err ? ' ow-status--error' : '');
    var titleIcon = err ? 'alert' : live ? 'check' : 'refresh';
    var title = st.title || 'Update Status';
    var detail = err ? (st.error || st.detail || '') : (st.detail || '');
    var pct = Math.max(0, Math.min(100, Number(st.progress) || 0));
    var githubDone = !!st.githubDone;
    var cfDone = live;
    var actions = '';
    if (st.commitUrl && githubDone) actions += '<a class="adm-btn adm-btn--ghost adm-btn--sm" href="' + esc(st.commitUrl) + '" target="_blank" rel="noopener noreferrer">' + ico('ext') + 'View commit</a>';
    if (st.stage === 'deploying' && st.commitSha) actions += '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="retry-poll">' + ico('refresh') + 'Check live status</button>';
    if (err) actions += '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="publish">' + ico('upload') + 'Try publish again</button>';
    actions += '<button type="button" class="adm-btn adm-btn--quiet adm-btn--sm" data-action="dismiss-status">Dismiss</button>';
    return '<section class="' + cls + '" role="status" aria-live="polite">' +
      '<div class="ow-status__head">' +
        '<h2 class="ow-status__title">' + ico(titleIcon) + esc(title) + '</h2>' +
        '<span class="adm-pill ' + (live ? 'adm-pill--mint' : err ? 'adm-pill--danger' : 'adm-pill--warn') + '">' + (live ? 'Live' : err ? 'Failed' : Math.round(pct) + '%') + '</span>' +
      '</div>' +
      (detail ? '<p class="ow-status__detail">' + esc(detail) + '</p>' : '') +
      (err ? '' : '<div class="ow-status__bar" aria-hidden="true"><span class="ow-status__fill" style="width:' + pct + '%"></span></div>') +
      '<div class="ow-status__steps" aria-hidden="true">' +
        '<span class="' + (githubDone ? 'is-done' : '') + '">' + ico(githubDone ? 'check' : 'clock') + 'GitHub commit</span>' +
        '<span class="' + ((st.stage === 'deploying' || live) ? 'is-done' : '') + '">' + ico((st.stage === 'deploying' || live) ? 'check' : 'clock') + 'Cloudflare deploy</span>' +
        '<span class="' + (live ? 'is-done' : '') + '">' + ico(live ? 'check' : 'clock') + 'Live</span>' +
      '</div>' +
      '<div class="ow-status__actions">' + actions + '</div>' +
    '</section>';
  }

  function updateStatusUI() {
    var host = document.getElementById('owStatusHost');
    if (host) host.innerHTML = statusPanelHtml();
    updateDirtyBadge();
  }

  var SECTIONS = [
    { id: 'projects', label: 'Projects', icon: 'grid' },
    { id: 'about', label: 'About', icon: 'user' },
    { id: 'faq', label: 'FAQ', icon: 'help' },
    { id: 'links', label: 'Links', icon: 'link' },
    { id: 'team', label: 'Team Access', icon: 'shield' }
  ];

  function railHtml() {
    return SECTIONS.map(function (s) {
      var count = '';
      if (s.id === 'projects') count = '<span class="ow-rail__count">' + state.content.projects.length + '</span>';
      else if (s.id === 'faq') count = '<span class="ow-rail__count">' + state.content.faq.items.length + '</span>';
      else if (s.id === 'links') count = '<span class="ow-rail__count">' + state.content.links.socials.length + '</span>';
      return '<button type="button" class="ow-rail__btn' + (state.section === s.id ? ' is-active' : '') + '" data-section="' + s.id + '"' + (state.section === s.id ? ' aria-current="true"' : '') + '>' +
        ico(s.icon) + '<span>' + esc(s.label) + '</span>' + count + '</button>';
    }).join('');
  }

  function projectPreview(p) {
    var key = 'project:' + p.id;
    var pending = state.pending[key];
    if (pending && pending.path === p.coverImage) return pending.dataUrl;
    if (isUploadPath(p.coverImage)) return '';
    if (p.coverImage) return p.coverImage;
    return DEFAULT_COVERS[p.id] || '';
  }

  function projectCardHtml(p) {
    var img = projectPreview(p);
    var theme = COVER_THEMES[p.id] || 'blue';
    var themeClass = img ? (!p.coverImage ? ' ow-project__thumb--asset' : '') : ' ow-project__thumb--' + theme;
    var thumbCls = 'ow-project__thumb' + themeClass;
    return '<article class="ow-project">' +
      '<div class="' + thumbCls + '">' +
        '<span class="ow-project__tag">' + esc(p.index || '') + '</span>' +
        (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span>' + esc(p.title || 'Project') + '</span>') +
      '</div>' +
      '<div class="ow-project__body">' +
        '<h3 class="ow-project__title">' + esc(p.title) + '</h3>' +
        '<p class="ow-project__meta">' + esc([p.field, p.year].filter(Boolean).join(' · ')) + '</p>' +
        '<p class="ow-project__lede">' + esc(p.lede || '') + '</p>' +
        '<div class="ow-project__actions">' +
          '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="edit-project" data-id="' + esc(p.id) + '">' + ico('edit') + 'Edit project</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function projectsHtml() {
    return '<div class="ow-section-head"><div>' +
      '<h2 class="ow-section-title">Projects (' + state.content.projects.length + ')</h2>' +
      '<p class="ow-section-sub">Five fixed slots keep the liquid section rhythm intact. Edit copy, links and plate images; the order stays locked to the light/dark choreography.</p>' +
      '</div></div>' +
      '<div class="ow-projects">' + state.content.projects.map(projectCardHtml).join('') + '</div>';
  }

  function aboutPortraitSrc() {
    var pending = state.pending['about:portrait'];
    if (pending && pending.path === state.content.about.portrait) return pending.dataUrl;
    if (isUploadPath(state.content.about.portrait)) return 'assets/about-portrait.webp';
    return state.content.about.portrait || 'assets/about-portrait.webp';
  }

  function aboutHtml() {
    var a = state.content.about;
    var paras = a.paragraphs.map(function (p, i) {
      return '<div class="ow-para">' +
        '<textarea class="adm-textarea" rows="3" data-bind="about.paragraphs.' + i + '" aria-label="Paragraph ' + (i + 1) + '">' + esc(p) + '</textarea>' +
        '<button type="button" class="adm-iconbtn ow-para__remove" data-action="remove-paragraph" data-idx="' + i + '" aria-label="Remove paragraph ' + (i + 1) + '">' + ico('trash') + '</button>' +
      '</div>';
    }).join('');
    var facts = a.facts.map(function (f, i) {
      return '<div class="ow-fact">' +
        '<label class="adm-field"><span class="adm-label">Label</span><input class="adm-input" data-bind="about.facts.' + i + '.label" value="' + esc(f.label) + '"></label>' +
        '<label class="adm-field" style="margin-top:.55rem"><span class="adm-label">Value</span><input class="adm-input" data-bind="about.facts.' + i + '.value" value="' + esc(f.value) + '"></label>' +
        '<label class="adm-field" style="margin-top:.55rem"><span class="adm-label">Link (optional)</span><input class="adm-input" data-bind="about.facts.' + i + '.href" value="' + esc(f.href || '') + '" placeholder="https://…"></label>' +
      '</div>';
    }).join('');
    return '<div class="ow-section-head"><div>' +
        '<h2 class="ow-section-title">About</h2>' +
        '<p class="ow-section-sub">The doctor behind the systems chapter: portrait, bio paragraphs and fact grid.</p>' +
      '</div></div>' +
      '<div class="adm-stack">' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('user') + 'Portrait &amp; identity</h3></div>' +
          '<div class="ow-portrait">' +
            '<div class="ow-portrait__preview"><img id="aboutPortraitPreview" src="' + esc(aboutPortraitSrc()) + '" alt=""></div>' +
            '<div class="ow-portrait__fields">' +
              '<div class="adm-actions">' +
                '<label class="adm-btn adm-btn--ghost adm-btn--sm" for="aboutFile">' + ico('upload') + 'Upload portrait<input class="adm-file" id="aboutFile" type="file" accept="image/*" data-file-kind="about"></label>' +
                '<button type="button" class="adm-btn adm-btn--quiet adm-btn--sm" data-action="reset-portrait">Use default</button>' +
              '</div>' +
              '<p class="adm-help">Images are resized (max 1400px) and saved as WebP when you publish. A 4:5 portrait fills the plate cleanly.</p>' +
              '<div class="adm-formgrid">' +
                '<label class="adm-field"><span class="adm-label">Name</span><input class="adm-input" data-bind="about.name" value="' + esc(a.name) + '"></label>' +
                '<label class="adm-field"><span class="adm-label">Role line</span><input class="adm-input" data-bind="about.role" value="' + esc(a.role) + '"></label>' +
                '<label class="adm-field"><span class="adm-label">Photo stamp</span><input class="adm-input" data-bind="about.stamp" value="' + esc(a.stamp) + '"></label>' +
                '<label class="adm-field"><span class="adm-label">Portrait alt text</span><input class="adm-input" data-bind="about.portraitAlt" value="' + esc(a.portraitAlt) + '"></label>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('file') + 'Heading &amp; copy</h3></div>' +
          '<label class="adm-field"><span class="adm-label">Section heading</span><input class="adm-input" data-bind="about.title" value="' + esc(a.title) + '"></label>' +
          '<div class="adm-divider"></div>' +
          '<div class="ow-paras">' + paras + '</div>' +
          '<div class="adm-actions" style="margin-top:.8rem"><button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="add-paragraph">' + ico('plus') + 'Add paragraph</button></div>' +
        '</div>' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('grid') + 'Facts</h3></div>' +
          '<div class="ow-facts">' + facts + '</div>' +
        '</div>' +
      '</div>';
  }

  function faqHtml() {
    var f = state.content.faq;
    var rows = f.items.map(function (item, i) {
      return '<div class="ow-row">' +
        '<span class="ow-row__icon">' + ico('help') + '</span>' +
        '<div class="ow-row__main">' +
          '<p class="ow-row__title">' + (i + 1) + '. ' + esc(item.q) + '</p>' +
          '<p class="ow-row__sub ow-row__sub--clamp">' + esc(item.a) + '</p>' +
        '</div>' +
        '<div class="ow-row__actions">' +
          '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="edit-faq" data-idx="' + i + '">' + ico('edit') + 'Edit</button>' +
        '</div>' +
      '</div>';
    }).join('');
    return '<div class="ow-section-head"><div>' +
        '<h2 class="ow-section-title">FAQ (' + f.items.length + ')</h2>' +
        '<p class="ow-section-sub">Questions and answers. Plain URLs and email addresses in answers become links automatically; the first answer is open by default.</p>' +
      '</div>' +
      '<button type="button" class="adm-btn adm-btn--primary adm-btn--sm" data-action="add-faq">' + ico('plus') + 'Add question</button></div>' +
      '<div class="adm-card ow-formcard">' +
        '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('edit') + 'Section intro</h3></div>' +
        '<div class="ow-formgrid">' +
          '<label class="adm-field"><span class="adm-label">Heading</span><input class="adm-input" data-bind="faq.title" value="' + esc(f.title) + '"></label>' +
          '<label class="adm-field"><span class="adm-label">CTA label</span><input class="adm-input" data-bind="faq.ctaLabel" value="' + esc(f.ctaLabel) + '"></label>' +
          '<label class="adm-field adm-field--span2"><span class="adm-label">Intro text</span><textarea class="adm-textarea" rows="2" data-bind="faq.lede">' + esc(f.lede) + '</textarea></label>' +
          '<label class="adm-field adm-field--span2"><span class="adm-label">CTA link</span><input class="adm-input" data-bind="faq.ctaHref" value="' + esc(f.ctaHref) + '"></label>' +
        '</div>' +
      '</div>' +
      '<div class="ow-list">' + (rows || '<p class="ow-empty">No questions yet. Add your first one above.</p>') + '</div>';
  }

  function linksHtml() {
    var links = state.content.links;
    var contact = links.contact;
    var rows = links.socials.map(function (s, i) {
      return '<div class="ow-row">' +
        '<span class="ow-row__icon">' + I.svg(s.icon || 'globe') + '</span>' +
        '<div class="ow-row__main">' +
          '<p class="ow-row__title">' + esc(s.label) + '</p>' +
          '<p class="ow-row__sub">' + esc(s.href) + '</p>' +
        '</div>' +
        '<div class="ow-row__actions">' +
          '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="edit-social" data-idx="' + i + '">' + ico('edit') + 'Edit</button>' +
        '</div>' +
      '</div>';
    }).join('');
    return '<div class="ow-section-head"><div>' +
        '<h2 class="ow-section-title">Links &amp; contact</h2>' +
        '<p class="ow-section-sub">Social pills in About and the footer, plus the contact call to action. External links open in a new tab automatically.</p>' +
      '</div></div>' +
      '<div class="adm-stack">' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('share') + 'Social links (' + links.socials.length + ')</h3>' +
            '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="add-social">' + ico('plus') + 'Add link</button></div>' +
          '<div class="ow-list">' + (rows || '<p class="ow-empty">No social links yet. Add one above.</p>') + '</div>' +
        '</div>' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('user') + 'Contact &amp; footer</h3></div>' +
          '<div class="adm-formgrid">' +
            '<label class="adm-field"><span class="adm-label">Eyebrow</span><input class="adm-input" data-bind="links.contact.kicker" value="' + esc(contact.kicker) + '"></label>' +
            '<label class="adm-field"><span class="adm-label">Button label</span><input class="adm-input" data-bind="links.contact.buttonLabel" value="' + esc(contact.buttonLabel) + '"></label>' +
            '<label class="adm-field adm-field--span2"><span class="adm-label">Heading</span><input class="adm-input" data-bind="links.contact.title" value="' + esc(contact.title) + '"></label>' +
            '<label class="adm-field adm-field--span2"><span class="adm-label">Blurb</span><textarea class="adm-textarea" rows="3" data-bind="links.contact.blurb">' + esc(contact.blurb) + '</textarea></label>' +
            '<label class="adm-field"><span class="adm-label">Button link</span><input class="adm-input" data-bind="links.contact.buttonHref" value="' + esc(contact.buttonHref) + '"></label>' +
            '<label class="adm-field"><span class="adm-label">Contact email (structured data)</span><input class="adm-input" data-bind="links.contact.email" value="' + esc(contact.email) + '"></label>' +
            '<label class="adm-field adm-field--span2"><span class="adm-label">Footer tagline</span><input class="adm-input" data-bind="links.contact.tagline" value="' + esc(contact.tagline) + '"></label>' +
            '<label class="adm-field"><span class="adm-label">Synapse link label</span><input class="adm-input" data-bind="links.synapse.label" value="' + esc(links.synapse.label) + '"></label>' +
            '<label class="adm-field"><span class="adm-label">Synapse link URL</span><input class="adm-input" data-bind="links.synapse.href" value="' + esc(links.synapse.href) + '"></label>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function teamHtml() {
    var localTime = state.exp ? new Date(state.exp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    var isGh = !!state.githubTotp;
    var enrollHtml = '';
    if (isGh) {
      var workflowUrl = 'https://github.com/' + C.owner + '/' + C.repo + '/actions/workflows/overwatch-auth.yml';
      enrollHtml =
        '<p class="adm-help" style="margin-top:0">Codes are verified by the <strong>Overwatch auth</strong> GitHub Actions workflow. The shared TOTP secret lives in this repository\'s Actions secrets as <code>OVERWATCH_TOTP_SECRET</code> and never reaches the browser.</p>' +
        '<p class="adm-help">To add another editor, give them the <strong>' + esc(C.labels.app) + '</strong> QR code or setup key out-of-band. On their device they choose <strong>I have a code</strong> and sign in with their own fine-grained GitHub token (' + esc(C.owner + '/' + C.repo) + ', Contents read and write).</p>' +
        '<div class="adm-actions" style="margin-top:.8rem"><a class="adm-btn adm-btn--ghost adm-btn--sm" href="' + workflowUrl + '" target="_blank" rel="noopener noreferrer">' + ico('ext') + 'View auth workflow runs</a></div>';
    } else if (state.shared) {
      if (state.teamEnroll) {
        enrollHtml =
          '<div class="adm-enroll">' +
            '<div class="adm-qr" role="img" aria-label="Team authenticator QR code">' + A.qrSvg(state.teamEnroll.uri) + '</div>' +
            '<div class="adm-enroll__body">' +
              '<p class="adm-help" style="margin-top:0">Scan with Google Authenticator, or copy the team key into <strong>Enter a setup key</strong> (account name <strong>' + esc(C.labels.app) + '</strong>, time based).</p>' +
              '<div class="adm-secret"><code>' + esc(formatSecret(state.teamEnroll.secret)) + '</code>' +
              '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="team-copy-key">' + ico('copy') + 'Copy key</button></div>' +
            '</div>' +
          '</div>' +
          '<div class="adm-actions" style="margin-top:.8rem"><button type="button" class="adm-btn adm-btn--quiet adm-btn--sm" data-action="team-hide-enroll">Hide team QR</button></div>';
      } else {
        enrollHtml = '<p class="adm-help">Share one authenticator entry with everyone who needs Overwatch. Each editor signs in with the 6-digit code and their own GitHub token.</p>' +
          '<div class="adm-actions" style="margin-top:.8rem"><button type="button" class="adm-btn adm-btn--primary adm-btn--sm" data-action="team-enroll"' + (state.teamEnrollLoading ? ' disabled' : '') + '>' + ico('shield') + (state.teamEnrollLoading ? 'Loading…' : 'Show team QR & key') + '</button></div>' +
          (state.teamError ? '<p class="adm-note adm-note--err" style="margin-top:.8rem">' + esc(state.teamError) + '</p>' : '');
      }
    } else {
      enrollHtml = '<p class="adm-help">Team TOTP is not configured on this deployment yet. Add the <code>.github/workflows/overwatch-auth.yml</code> workflow and the <code>OVERWATCH_TOTP_SECRET</code> Actions secret (see <code>docs/cloudflare-setup.md</code>) to switch everyone to one team code, or deploy the Worker. This device is using its own authenticator key in the meantime.</p>';
    }
    var modePill = isGh ? 'GitHub TOTP active' : (state.shared ? 'Shared authenticator active' : 'Device-key mode');
    var deviceMode = isGh ? 'GitHub Actions TOTP' : (state.shared ? 'Shared team session' : 'Device key');
    var signInText = isGh
      ? 'More than one person can use Overwatch at the same time. Everyone adds the same <strong>' + esc(C.labels.app) + '</strong> entry to Google Authenticator and signs in with the 6-digit code plus their own fine-grained GitHub token (' + esc(C.owner + '/' + C.repo) + ', Contents read and write). GitHub Actions verifies each code, so this works on GitHub Pages without a Worker.'
      : 'More than one person can use Overwatch at the same time. Everyone adds the same <strong>' + esc(C.labels.app) + '</strong> entry to Google Authenticator, then signs in with their own fine-grained GitHub token (' + esc(C.owner + '/' + C.repo) + ', Contents read and write).';
    return '<div class="ow-section-head"><div>' +
        '<h2 class="ow-section-title">Team Access</h2>' +
        '<p class="ow-section-sub">One shared authenticator entry for every editor, with 10-minute sessions kept separately on each device.</p>' +
      '</div>' +
      '<span class="adm-pill ' + (state.shared ? 'adm-pill--mint' : 'adm-pill--warn') + '">' + modePill + '</span></div>' +
      '<div class="adm-stack">' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('shield') + 'Editor sign-in</h3></div>' +
          '<p class="adm-help" style="margin-top:0">' + signInText + '</p>' +
          '<div class="adm-divider"></div>' + enrollHtml +
        '</div>' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h3 class="adm-card__title">' + ico('key') + 'This device</h3></div>' +
          '<dl class="seo-kv">' +
            '<div><dt>Mode:</dt><dd>' + deviceMode + '</dd></div>' +
            '<div><dt>Session ends:</dt><dd>' + esc(localTime || '—') + '</dd></div>' +
            '<div><dt>Repository:</dt><dd>' + esc(C.owner + '/' + C.repo) + ' · ' + esc(C.branch) + '</dd></div>' +
          '</dl>' +
          '<p class="adm-help">Signing out clears the GitHub token, session and local key from this browser. Drafts stay saved until you publish or discard them.</p>' +
          '<div class="adm-actions" style="margin-top:.8rem">' +
            '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="sign-out">' + ico('logout') + 'Sign out</button>' +
            '<button type="button" class="adm-btn adm-btn--danger adm-btn--sm" data-action="discard-drafts">Discard local drafts</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function sectionHtml(section) {
    if (section === 'about') return aboutHtml();
    if (section === 'faq') return faqHtml();
    if (section === 'links') return linksHtml();
    if (section === 'team') return teamHtml();
    return projectsHtml();
  }

  function renderEditor() {
    var publishBtn = function (cls) {
      return '<button type="button" class="' + cls + '" data-action="publish"' + (state.busy ? ' disabled' : '') + '>' + ico('upload') + (state.busy ? 'Publishing…' : 'Publish changes') + '</button>';
    };
    app.innerHTML = '<div class="adm-wrap">' +
      '<div class="ow-topbar">' +
        '<div>' +
          '<p class="adm-kicker">In-site CMS</p>' +
          '<h1 class="adm-title">Portfolio Overwatch</h1>' +
          '<p class="adm-lede">Edit projects, the About chapter, FAQ and contact links. Publishing commits to <span class="adm-mono">' + esc(C.owner + '/' + C.repo) + '</span> and redeploys through Cloudflare.</p>' +
        '</div>' +
        '<div class="ow-publish">' + dirtyBadge() + publishBtn('adm-btn adm-btn--primary') + '</div>' +
      '</div>' +
      (state.bootError ? '<p class="adm-note adm-note--err" style="margin-bottom:1rem">' + esc(state.bootError) + '</p>' : '') +
      '<div id="owStatusHost">' + statusPanelHtml() + '</div>' +
      '<div class="ow-layout">' +
        '<nav class="ow-rail" aria-label="CMS sections">' + railHtml() + '</nav>' +
        '<section class="ow-panel" aria-label="Editor">' + sectionHtml(state.section) + '</section>' +
      '</div>' +
      '<div class="ow-publish" style="justify-content:flex-end;margin-top:1.35rem">' + publishBtn('adm-btn adm-btn--primary') + '</div>' +
    '</div>';
    if (state.modal) renderModal(); else modalRoot.innerHTML = '';
  }

  function render() {
    updateHeader();
    if (!state.active) {
      modalRoot.innerHTML = '';
      renderGate();
      return;
    }
    if (!state.booted) {
      app.innerHTML = '<div class="adm-boot" role="status"><span class="adm-spinner" aria-hidden="true"></span><span>Loading portfolio content and drafts…</span></div>';
      modalRoot.innerHTML = '';
      return;
    }
    renderEditor();
  }

  /* ---- Modals ------------------------------------------------------------- */

  function renderModal() {
    var m = state.modal;
    if (!m) { modalRoot.innerHTML = ''; return; }
    var html = '';
    if (m.type === 'project') html = projectModalHtml(m);
    else if (m.type === 'faq') html = faqModalHtml(m);
    else if (m.type === 'social') html = socialModalHtml(m);
    modalRoot.innerHTML = html;
    var focusEl = modalRoot.querySelector('[data-mfocus]');
    if (focusEl) try { focusEl.focus(); } catch (e) {}
  }

  function modalShell(title, body, foot) {
    return '<div class="adm-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="adm-modal__backdrop" data-maction="close"></div>' +
      '<div class="adm-modal__panel">' +
        '<div class="adm-modal__head"><h2 class="adm-modal__title">' + esc(title) + '</h2>' +
        '<button type="button" class="adm-iconbtn" data-maction="close" aria-label="Close editor">' + ico('close') + '</button></div>' +
        '<div class="adm-modal__body">' + body + '</div>' +
        (foot ? '<div class="adm-modal__foot">' + foot + '</div>' : '') +
      '</div>' +
    '</div>';
  }

  function imagePreviewBox(src) {
    return '<div class="adm-preview" id="projectPreviewBox">' +
      (src ? '<img id="projectPreviewImg" src="' + esc(src) + '" alt="">' : '<span class="adm-preview__empty">No custom plate image. The built-in plate stays in place.</span>') +
    '</div>';
  }

  function projectModalHtml(m) {
    var p = m.data;
    var key = 'project:' + m.id;
    var pending = state.pending[key];
    var preview = pending && pending.path === p.coverImage ? pending.dataUrl : (p.coverImage || DEFAULT_COVERS[m.id] || '');
    var body =
      imagePreviewBox(preview) +
      '<div class="adm-actions">' +
        '<label class="adm-btn adm-btn--ghost adm-btn--sm" for="projectFile">' + ico('upload') + 'Upload plate image<input class="adm-file" id="projectFile" type="file" accept="image/*" data-file-kind="project" data-id="' + esc(m.id) + '"></label>' +
        (p.coverImage ? '<button type="button" class="adm-btn adm-btn--quiet adm-btn--sm" data-maction="remove-project-image">Remove custom image</button>' : '') +
      '</div>' +
      '<p class="adm-help" style="margin-top:-.35rem">A custom image replaces the built-in plate inside the ink frame. Landscape or 16:10 artwork works best; uploaded images are resized to 1400px and saved as WebP on publish.</p>' +
      '<div class="adm-formgrid">' +
        '<label class="adm-field adm-field--span2"><span class="adm-label">Title</span><input class="adm-input" data-mbind="title" data-mfocus value="' + esc(p.title) + '"></label>' +
        '<label class="adm-field adm-field--span2"><span class="adm-label">Lede</span><textarea class="adm-textarea" rows="3" data-mbind="lede">' + esc(p.lede) + '</textarea></label>' +
        '<label class="adm-field"><span class="adm-label">Role</span><input class="adm-input" data-mbind="role" value="' + esc(p.role) + '"></label>' +
        '<label class="adm-field"><span class="adm-label">Field</span><input class="adm-input" data-mbind="field" value="' + esc(p.field) + '"></label>' +
        '<label class="adm-field"><span class="adm-label">Year</span><input class="adm-input" data-mbind="year" value="' + esc(p.year) + '"></label>' +
        '<label class="adm-field"><span class="adm-label">Link label</span><input class="adm-input" data-mbind="linkLabel" value="' + esc(p.linkLabel) + '"></label>' +
        '<label class="adm-field adm-field--span2"><span class="adm-label">Link URL</span><input class="adm-input" data-mbind="linkHref" value="' + esc(p.linkHref) + '" placeholder="https://… or mailto:…"></label>' +
      '</div>';
    var foot = '<span class="adm-help" style="margin:0">Slot ' + esc(p.index || '') + ' · saved to draft</span>' +
      '<div class="adm-actions"><button type="button" class="adm-btn adm-btn--quiet" data-maction="close">Cancel</button>' +
      '<button type="button" class="adm-btn adm-btn--primary" data-maction="save-project">Save changes</button></div>';
    return modalShell('Edit project — ' + (m.origTitle || p.title), body, foot);
  }

  function faqModalHtml(m) {
    var d = m.data;
    var body =
      '<label class="adm-field"><span class="adm-label">Question</span><input class="adm-input" data-mbind="q" data-mfocus value="' + esc(d.q) + '"></label>' +
      '<label class="adm-field"><span class="adm-label">Answer</span><textarea class="adm-textarea" rows="6" data-mbind="a">' + esc(d.a) + '</textarea></label>' +
      '<p class="adm-help">Links and email addresses in the answer are linked automatically on the site.</p>';
    var foot =
      '<div class="adm-actions">' +
        '<button type="button" class="adm-iconbtn" data-maction="faq-up" aria-label="Move question up"' + (m.idx <= 0 ? ' disabled' : '') + '>' + ico('arrowUp') + '</button>' +
        '<button type="button" class="adm-iconbtn" data-maction="faq-down" aria-label="Move question down"' + (m.idx >= state.content.faq.items.length - 1 ? ' disabled' : '') + '>' + ico('arrowDown') + '</button>' +
        '<button type="button" class="adm-btn adm-btn--danger adm-btn--sm" data-maction="delete-faq">' + ico('trash') + 'Delete</button>' +
      '</div>' +
      '<div class="adm-actions"><button type="button" class="adm-btn adm-btn--quiet" data-maction="close">Cancel</button>' +
      '<button type="button" class="adm-btn adm-btn--primary" data-maction="save-faq">Save question</button></div>';
    return modalShell('Edit question ' + (m.idx + 1), body, foot);
  }

  function socialModalHtml(m) {
    var d = m.data;
    var opts = I.socialNames.map(function (n) {
      return '<option value="' + n + '"' + (d.icon === n ? ' selected' : '') + '>' + n + '</option>';
    }).join('');
    var body =
      '<div class="adm-formgrid">' +
        '<label class="adm-field"><span class="adm-label">Label</span><input class="adm-input" data-mbind="label" data-mfocus value="' + esc(d.label) + '"></label>' +
        '<label class="adm-field"><span class="adm-label">Icon</span><select class="adm-select" data-mbind="icon">' + opts + '</select></label>' +
        '<label class="adm-field adm-field--span2"><span class="adm-label">Link</span><input class="adm-input" data-mbind="href" value="' + esc(d.href) + '" placeholder="https://… or mailto:…"></label>' +
      '</div>' +
      '<p class="adm-help">Shown in the About "Elsewhere" row and in the footer. Links starting with http(s) open in a new tab.</p>';
    var foot =
      '<div class="adm-actions">' +
        '<button type="button" class="adm-iconbtn" data-maction="social-up" aria-label="Move link up"' + (m.idx <= 0 ? ' disabled' : '') + '>' + ico('arrowUp') + '</button>' +
        '<button type="button" class="adm-iconbtn" data-maction="social-down" aria-label="Move link down"' + (m.idx >= state.content.links.socials.length - 1 ? ' disabled' : '') + '>' + ico('arrowDown') + '</button>' +
        '<button type="button" class="adm-btn adm-btn--danger adm-btn--sm" data-maction="delete-social">' + ico('trash') + 'Delete</button>' +
      '</div>' +
      '<div class="adm-actions"><button type="button" class="adm-btn adm-btn--quiet" data-maction="close">Cancel</button>' +
      '<button type="button" class="adm-btn adm-btn--primary" data-maction="save-social">Save link</button></div>';
    return modalShell('Edit social link', body, foot);
  }

  function openProjectModal(id) {
    var idx = state.content.projects.findIndex(function (p) { return p.id === id; });
    if (idx === -1) return;
    var p = state.content.projects[idx];
    var key = 'project:' + id;
    state.modal = {
      type: 'project', id: id, idx: idx, origTitle: p.title,
      data: copy(p),
      pendingPrev: state.pending[key] || null
    };
    renderModal();
  }

  function closeModal(keepPending) {
    var m = state.modal;
    if (!m) { modalRoot.innerHTML = ''; return; }
    if (!keepPending && m.type === 'project') {
      var key = 'project:' + m.id;
      if (m.pendingPrev) state.pending[key] = m.pendingPrev;
      else delete state.pending[key];
    }
    state.modal = null;
    modalRoot.innerHTML = '';
  }

  function openFaqModal(idx) {
    var item = state.content.faq.items[idx];
    if (!item) return;
    state.modal = { type: 'faq', idx: idx, data: { q: item.q, a: item.a } };
    renderModal();
  }

  function openSocialModal(idx) {
    var item = state.content.links.socials[idx];
    if (!item) return;
    state.modal = { type: 'social', idx: idx, data: { label: item.label, href: item.href, icon: item.icon || 'globe' } };
    renderModal();
  }

  function saveProjectModal() {
    var m = state.modal;
    if (!m) return;
    var d = m.data;
    if (!String(d.title || '').trim()) { A.toast('Project title cannot be empty.', 'err'); return; }
    var p = state.content.projects[m.idx];
    ['title', 'lede', 'role', 'field', 'year', 'linkLabel', 'linkHref', 'coverImage'].forEach(function (k) {
      p[k] = String(d[k] == null ? '' : d[k]).trim();
    });
    if (!p.linkHref) p.linkHref = '#';
    if (!p.linkLabel) p.linkLabel = p.linkHref;
    var key = 'project:' + m.id;
    if (state.pending[key] && state.pending[key].path !== p.coverImage) delete state.pending[key];
    state.modal = null;
    markDirty();
    render();
  }

  function saveFaqModal() {
    var m = state.modal;
    if (!m) return;
    var q = String(m.data.q || '').trim();
    var a = String(m.data.a || '').trim();
    if (!q) { A.toast('Add a question first.', 'err'); return; }
    if (!a) { A.toast('Add an answer first.', 'err'); return; }
    state.content.faq.items[m.idx].q = q;
    state.content.faq.items[m.idx].a = a;
    state.modal = null;
    markDirty();
    render();
  }

  function saveSocialModal() {
    var m = state.modal;
    if (!m) return;
    var d = m.data;
    if (!String(d.label || '').trim()) { A.toast('Add a label first.', 'err'); return; }
    if (!String(d.href || '').trim()) { A.toast('Add a link first.', 'err'); return; }
    var s = state.content.links.socials[m.idx];
    s.label = String(d.label).trim();
    s.href = String(d.href).trim();
    s.icon = d.icon || 'globe';
    state.modal = null;
    markDirty();
    render();
  }

  /* ---- Image uploads ------------------------------------------------------ */

  function newUploadPath(kind, name, ext) {
    var stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var base = kind === 'about' ? C.uploadPaths.about : C.uploadPaths.project;
    return base + String(name).replace(/[^a-z0-9-]/gi, '') + '-' + stamp + '.' + ext;
  }

  function handleFileUpload(input) {
    var file = input.files && input.files[0];
    var kind = input.getAttribute('data-file-kind');
    if (!file) return;
    if (!/^image\//.test(file.type)) { A.toast('Choose an image file.', 'err'); input.value = ''; return; }
    if (file.size > 20 * 1024 * 1024) { A.toast('That image is larger than 20 MB. Choose a smaller one.', 'err'); input.value = ''; return; }
    A.compressImage(file, 1400, 0.84).then(function (img) {
      if (kind === 'about') {
        var path = newUploadPath('about', 'portrait', img.ext || 'webp');
        state.pending['about:portrait'] = { dataUrl: img.dataUrl, base64: img.base64, ext: img.ext, path: path, label: 'About portrait' };
        state.content.about.portrait = path;
        markDirty();
        render();
        A.toast('Portrait added to draft. Publish to make it live.', 'ok');
      } else if (kind === 'project' && state.modal && state.modal.type === 'project') {
        var id = input.getAttribute('data-id') || state.modal.id;
        var key = 'project:' + id;
        var pPath = newUploadPath('project', id, img.ext || 'webp');
        state.pending[key] = { dataUrl: img.dataUrl, base64: img.base64, ext: img.ext, path: pPath, label: 'Project ' + id };
        state.modal.data.coverImage = pPath;
        renderModal();
        A.toast('Image ready. Save the project, then publish.', 'ok');
      }
      input.value = '';
    }).catch(function (err) {
      A.toast(err && err.message ? err.message : 'Could not process that image.', 'err');
      input.value = '';
    });
  }

  /* ---- Publishing --------------------------------------------------------- */

  function startPolling(sha, commitUrl) {
    var id = ++pollSeq;
    var started = Date.now();
    function step() {
      if (id !== pollSeq || !state.status) return;
      var shortSha = String(sha).slice(0, 7);
      A.fetchLiveVersion().then(function (v) {
        if (id !== pollSeq || !state.status) return;
        var matches = !!(v && v.sha && (String(v.sha).indexOf(shortSha) === 0 || String(sha).indexOf(String(v.sha)) === 0));
        if (matches) {
          state.status = Object.assign({}, state.status, {
            stage: 'live', progress: 100, title: 'Live',
            detail: 'Cloudflare is serving this commit (' + shortSha + ').',
            githubDone: true, cloudflareDone: true, finishedAt: Date.now(), commitSha: sha, commitUrl: commitUrl || state.status.commitUrl
          });
          A.savePublishStatus(null);
          updateStatusUI();
          A.toast('Published and live.', 'ok');
          return;
        }
        var elapsed = Math.round((Date.now() - started) / 1000);
        if (elapsed >= 90) {
          state.status = Object.assign({}, state.status, {
            stage: 'deploying', progress: 90,
            detail: 'Committed to GitHub. Cloudflare is still deploying after ' + elapsed + 's; this can take a minute. Use Check live status again shortly.',
            commitSha: sha, commitUrl: commitUrl || state.status.commitUrl
          });
          A.savePublishStatus(state.status);
          updateStatusUI();
          return;
        }
        state.status = Object.assign({}, state.status, {
          stage: 'deploying', progress: Math.min(92, 65 + Math.round(elapsed / 3)),
          detail: 'Waiting for Cloudflare to redeploy the live site… (' + elapsed + 's)',
          githubDone: true, cloudflareDone: false, commitSha: sha, commitUrl: commitUrl || state.status.commitUrl
        });
        A.savePublishStatus(state.status);
        updateStatusUI();
        window.setTimeout(step, 4000);
      });
    }
    step();
  }

  function publish() {
    if (state.busy || !state.active) return;
    if (!state.token) { lockSession('Your session token is missing. Sign in again to publish.'); return; }
    if (!state.content) return;
    pollSeq++;
    state.busy = true;
    state.modal = null;
    state.status = {
      stage: 'uploading', progress: 8, title: 'Publishing changes',
      detail: 'Preparing files for GitHub…', githubDone: false, cloudflareDone: false, startedAt: Date.now()
    };
    render();
    var pendingKeys = Object.keys(state.pending);
    var chain = Promise.resolve();
    pendingKeys.forEach(function (key, i) {
      chain = chain.then(function () {
        var img = state.pending[key];
        state.status = Object.assign({}, state.status, {
          stage: 'uploading', progress: 8 + Math.round((i / Math.max(1, pendingKeys.length)) * 34),
          detail: 'Uploading ' + (img.label || img.path) + ' (' + (i + 1) + ' of ' + pendingKeys.length + ')…'
        });
        updateStatusUI();
        return A.ghPutFile(state.token, img.path, img.base64, 'CMS: upload image ' + img.path);
      });
    });
    chain.then(function () {
      state.status = Object.assign({}, state.status, {
        stage: 'committing', progress: 48, title: 'Committing content',
        detail: 'Writing content.json to ' + C.owner + '/' + C.repo + '…'
      });
      updateStatusUI();
      var payload = JSON.stringify(state.content, null, 2) + '\n';
      return A.ghPutFile(state.token, C.contentPath, A.b64Utf8(payload), 'CMS: update portfolio content');
    }).then(function (res) {
      state.pending = {};
      state.published = copy(state.content);
      state.dirty = false;
      A.clearDrafts();
      if (res && res.sha) {
        state.status = {
          stage: 'deploying', progress: 65, title: 'Committed to GitHub',
          detail: 'Waiting for Cloudflare to redeploy the live site…',
          githubDone: true, cloudflareDone: false, commitSha: res.sha, commitUrl: res.htmlUrl,
          startedAt: Date.now()
        };
        A.savePublishStatus(state.status);
      } else {
        state.status = {
          stage: 'live', progress: 100, title: 'Published',
          detail: 'Committed to GitHub. Cloudflare will redeploy the live site from this commit.',
          githubDone: true, cloudflareDone: false, commitUrl: res && res.htmlUrl, startedAt: Date.now(), finishedAt: Date.now()
        };
        A.savePublishStatus(null);
      }
      state.busy = false;
      render();
      if (state.status.stage === 'deploying') startPolling(state.status.commitSha, state.status.commitUrl);
    }).catch(function (err) {
      state.busy = false;
      state.status = {
        stage: 'error', progress: 0, title: 'Publish failed',
        detail: '', error: err && err.message ? err.message : String(err),
        githubDone: false, cloudflareDone: false, startedAt: Date.now()
      };
      A.savePublishStatus(null);
      render();
    });
  }

  function startTeamEnroll() {
    if (state.teamEnrollLoading) return;
    state.teamEnrollLoading = true;
    state.teamError = '';
    render();
    var payload = state.sessionToken ? { session: state.sessionToken } : { token: state.token };
    A.enrollTeam(payload).then(function (r) {
      state.teamEnrollLoading = false;
      if (!r.ok) { state.teamError = r.error || 'Could not load the team authenticator.'; render(); return; }
      state.teamEnroll = { secret: r.secret, uri: r.uri };
      state.teamError = '';
      render();
    });
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { A.toast(okMsg || 'Copied to clipboard.', 'ok'); })
        .catch(function () { A.toast('Copy failed. Select the text and copy manually.', 'err'); });
    } else {
      A.toast('Clipboard is unavailable in this browser.', 'err');
    }
  }

  function discardDrafts() {
    if (!window.confirm('Discard local drafts and reload the published content?')) return;
    A.clearDrafts();
    state.content = copy(state.published);
    state.pending = {};
    state.dirty = false;
    state.modal = null;
    state.bootError = '';
    render();
    A.toast('Local drafts discarded.', 'ok');
  }

  /* ---- Event handling ----------------------------------------------------- */

  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-action], [data-section], [data-maction]') : null;
    if (!t) return;
    var action = t.getAttribute('data-action');
    var section = t.getAttribute('data-section');
    var mact = t.getAttribute('data-maction');

    if (section) {
      state.section = section;
      if (section === 'team') { state.teamError = ''; }
      render();
      return;
    }

    if (mact) {
      if (mact === 'close') { closeModal(false); return; }
      if (mact === 'save-project') { saveProjectModal(); return; }
      if (mact === 'remove-project-image') {
        if (state.modal && state.modal.type === 'project') {
          state.modal.data.coverImage = '';
          renderModal();
        }
        return;
      }
      if (mact === 'save-faq') { saveFaqModal(); return; }
      if (mact === 'delete-faq') {
        var fm = state.modal;
        if (!fm) return;
        if (!window.confirm('Delete this question?')) return;
        state.content.faq.items.splice(fm.idx, 1);
        state.modal = null;
        markDirty();
        render();
        return;
      }
      if (mact === 'faq-up' || mact === 'faq-down') {
        var m = state.modal;
        if (!m) return;
        var dir = mact === 'faq-up' ? -1 : 1;
        var j = m.idx + dir;
        var arr = state.content.faq.items;
        if (j < 0 || j >= arr.length) return;
        arr[m.idx].q = m.data.q;
        arr[m.idx].a = m.data.a;
        var tmp = arr[j]; arr[j] = arr[m.idx]; arr[m.idx] = tmp;
        m.idx = j;
        m.data = { q: arr[j].q, a: arr[j].a };
        markDirty();
        renderModal();
        return;
      }
      if (mact === 'save-social') { saveSocialModal(); return; }
      if (mact === 'delete-social') {
        var sm = state.modal;
        if (!sm) return;
        if (!window.confirm('Delete this social link?')) return;
        state.content.links.socials.splice(sm.idx, 1);
        state.modal = null;
        markDirty();
        render();
        return;
      }
      if (mact === 'social-up' || mact === 'social-down') {
        var mm = state.modal;
        if (!mm) return;
        var d = mact === 'social-up' ? -1 : 1;
        var k = mm.idx + d;
        var list = state.content.links.socials;
        if (k < 0 || k >= list.length) return;
        list[mm.idx].label = mm.data.label;
        list[mm.idx].href = mm.data.href;
        list[mm.idx].icon = mm.data.icon;
        var t2 = list[k]; list[k] = list[mm.idx]; list[mm.idx] = t2;
        mm.idx = k;
        mm.data = { label: list[k].label, href: list[k].href, icon: list[k].icon };
        markDirty();
        renderModal();
        return;
      }
      return;
    }

    if (!action) return;
    switch (action) {
      /* gate */
      case 'gate-show-code':
        state.error = '';
        state.gateView = 'code';
        state.gateFocus = '[data-gate="code"]';
        render();
        break;
      case 'gate-show-setup':
        state.error = '';
        state.enroll = null;
        state.gateView = 'setup';
        state.gateFocus = '[data-gate="setupToken"]';
        render();
        break;
      case 'gate-back-team':
        state.error = '';
        state.gateView = 'team';
        render();
        break;
      case 'gate-unlock':
        unlockWithCode();
        break;
      case 'gate-enroll':
        enrollTeam();
        break;
      case 'gate-enroll-continue':
        state.error = '';
        state.gateView = 'code';
        state.gateFocus = '[data-gate="code"]';
        render();
        break;
      case 'gate-local-start':
        startLocalSetup();
        break;
      case 'gate-use-new':
        state.useExistingKey = false;
        state.error = '';
        render();
        break;
      case 'gate-use-existing':
        state.useExistingKey = true;
        state.error = '';
        render();
        break;
      case 'gate-local-verify':
        verifyLocalSetup();
        break;
      case 'gate-local-back':
        state.gateView = 'setupIntro';
        state.error = '';
        render();
        break;
      case 'gate-reset-local':
        state.totpSecret = '';
        A.lsRemove(K.totp);
        A.lsRemove(K.sessionToken);
        A.lsRemove(K.sessionExp);
        state.form = {};
        state.gateView = 'setupIntro';
        state.error = '';
        render();
        break;
      case 'gate-copy-secret': {
        var sec = state.enroll && state.enroll.secret ? state.enroll.secret : (state.useExistingKey ? '' : state.localSetupSecret);
        if (sec) copyText(sec, 'Authenticator key copied.');
        break;
      }
      /* editor */
      case 'publish':
        publish();
        break;
      case 'dismiss-status':
        pollSeq++;
        state.status = null;
        A.savePublishStatus(null);
        render();
        break;
      case 'retry-poll':
        if (state.status && state.status.commitSha) {
          state.status = Object.assign({}, state.status, { detail: 'Checking the live version…' });
          updateStatusUI();
          startPolling(state.status.commitSha, state.status.commitUrl);
        }
        break;
      case 'edit-project':
        openProjectModal(t.getAttribute('data-id'));
        break;
      case 'add-paragraph':
        state.content.about.paragraphs.push('');
        markDirty();
        render();
        break;
      case 'remove-paragraph': {
        var pi = Number(t.getAttribute('data-idx'));
        if (state.content.about.paragraphs.length <= 1) { A.toast('Keep at least one paragraph.', 'err'); break; }
        state.content.about.paragraphs.splice(pi, 1);
        markDirty();
        render();
        break;
      }
      case 'reset-portrait':
        delete state.pending['about:portrait'];
        state.content.about.portrait = 'assets/about-portrait.webp';
        markDirty();
        render();
        break;
      case 'add-faq': {
        var newId = 'faq-' + Date.now().toString(36);
        state.content.faq.items.push({ id: newId, q: 'New question', a: '' });
        state.modal = { type: 'faq', idx: state.content.faq.items.length - 1, data: { q: 'New question', a: '' } };
        markDirty();
        render();
        var qEl = modalRoot.querySelector('[data-mbind="q"]');
        if (qEl) try { qEl.focus(); qEl.select(); } catch (err) {}
        break;
      }
      case 'edit-faq':
        openFaqModal(Number(t.getAttribute('data-idx')));
        break;
      case 'add-social': {
        var sid = 'link-' + Date.now().toString(36);
        state.content.links.socials.push({ id: sid, icon: 'globe', label: 'New link', href: 'https://' });
        markDirty();
        state.modal = { type: 'social', idx: state.content.links.socials.length - 1, data: { label: 'New link', href: 'https://', icon: 'globe' } };
        render();
        renderModal();
        break;
      }
      case 'edit-social':
        openSocialModal(Number(t.getAttribute('data-idx')));
        break;
      case 'team-enroll':
        startTeamEnroll();
        break;
      case 'team-hide-enroll':
        state.teamEnroll = null;
        render();
        break;
      case 'team-copy-key':
        if (state.teamEnroll && state.teamEnroll.secret) copyText(state.teamEnroll.secret, 'Team key copied.');
        break;
      case 'sign-out':
        signOut();
        break;
      case 'discard-drafts':
        discardDrafts();
        break;
      default:
        break;
    }
  }

  function onInput(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-gate')) {
      var g = el.getAttribute('data-gate');
      if (g === 'code') el.value = el.value.replace(/\D/g, '').slice(0, 6);
      writeFormField(g, el.value);
      return;
    }
    if (el.hasAttribute('data-mbind')) {
      if (state.modal) state.modal.data[el.getAttribute('data-mbind')] = el.value;
      return;
    }
    var path = el.getAttribute('data-bind');
    if (path && state.content) {
      setPath(state.content, path, el.value);
      markDirty();
    }
  }

  function onChange(e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-mbind')) {
      if (state.modal) state.modal.data[el.getAttribute('data-mbind')] = el.value;
      return;
    }
    if (el.matches && el.matches('input[type="file"][data-file-kind]')) {
      handleFileUpload(el);
      return;
    }
    var path = el.getAttribute('data-bind');
    if (path && state.content) {
      setPath(state.content, path, el.value);
      markDirty();
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && state.modal) {
      closeModal(false);
      return;
    }
    if (e.key === 'Enter' && state.active === false) {
      var t = e.target;
      if (t && t.getAttribute && t.getAttribute('data-gate') === 'code') {
        if (state.gateView === 'setupLocal') verifyLocalSetup();
        else if (state.gateView === 'code') unlockWithCode();
      } else if (t && t.getAttribute && t.getAttribute('data-gate') === 'setupToken') {
        enrollTeam();
      }
    }
    if (e.key === 'Enter' && state.modal && e.target && e.target.getAttribute && e.target.getAttribute('data-mbind')) {
      // Keep Enter inside text inputs from reloading or closing the modal.
      e.preventDefault();
    }
  }

  function boot() {
    var a = A.readAuth();
    state.token = a.token;
    state.sessionToken = a.sessionToken;
    state.exp = a.exp;
    state.totpSecret = a.totp;
    state.dirty = false;
    state.status = A.loadPublishStatus();

    var workerStatus = A.fetchSharedStatus();
    var ghTotp = workerStatus.then(function (workerShared) {
      if (workerShared) return false;
      return A.detectGitHubTotp();
    });
    Promise.all([workerStatus, ghTotp]).then(function (res) {
      var workerShared = !!res[0];
      var githubTotp = !workerShared && !!res[1];
      state.shared = workerShared || githubTotp;
      state.githubTotp = githubTotp;
      if (state.token && (state.totpSecret || state.sessionToken) && state.exp > Date.now()) {
        startSessionWatch();
        enterEditor();
      } else {
        if (state.shared) {
          state.gateView = state.form && state.gateView === 'code' ? 'code' : 'team';
        } else if (state.totpSecret) {
          state.gateView = 'code';
        } else {
          state.gateView = 'setupIntro';
        }
        state.active = false;
        render();
      }
    });
  }

  app.addEventListener('click', onClick);
  app.addEventListener('input', onInput);
  app.addEventListener('change', onChange);
  modalRoot.addEventListener('click', onClick);
  modalRoot.addEventListener('input', onInput);
  modalRoot.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeyDown);
  if (signOutBtn) signOutBtn.addEventListener('click', signOut);

  boot();
})();
