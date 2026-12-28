/* SEO Analysis & Traffic Analytics: gated by the Overwatch session. Mirrors
   GoldBrand's /seo page for the portfolio: on-page audit, local attribution,
   first-party Worker traffic stats, campaign link builder and GEO readiness. */
(function () {
  var A = window.PortfolioAdmin;
  var I = window.PortfolioIcons;
  var PA = window.PortfolioAnalytics;
  if (!A || !I) return;
  var C = A.config;
  var esc = A.esc;
  var app = document.getElementById('seoApp');
  var state = {
    source: 'linkedin',
    campaign: 'portfolio-link',
    copied: false,
    stats: null,
    statsLoading: false,
    statsError: ''
  };
  var copyTimer = null;

  function ico(name) { return I.svg(name); }

  function topEntries(map, n) {
    return Object.keys(map || {})
      .map(function (k) { return [k, Number(map[k]) || 0]; })
      .filter(function (e) { return e[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1] || String(a[0]).localeCompare(String(b[0])); })
      .slice(0, n || 8);
  }

  function bars(entries, max) {
    if (!entries.length) return '<p class="seo-empty">No data yet.</p>';
    var top = Math.max(1, Number(max) || 1);
    return '<div class="seo-bars">' + entries.map(function (e) {
      var pct = Math.max(2, Math.round((e[1] / top) * 100));
      return '<div class="seo-bar">' +
        '<div class="seo-bar__top"><span>' + esc(e[0]) + '</span><span>' + e[1] + '</span></div>' +
        '<div class="seo-bar__track" aria-hidden="true"><span class="seo-bar__fill" style="width:' + pct + '%"></span></div>' +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---- Locked gate -------------------------------------------------------- */

  function renderGate() {
    app.innerHTML = '<div class="adm-wrap adm-wrap--narrow"><section class="adm-card adm-gate">' +
      '<div class="adm-gate__icon">' + ico('lock') + '</div>' +
      '<p class="adm-kicker">Overwatch session required</p>' +
      '<h1 class="adm-gate__title">SEO analysis is locked</h1>' +
      '<p class="adm-gate__text">This page is part of the internal Overwatch tools. Sign in with your authenticator code and GitHub token to view the on-page audit, attribution analytics and live traffic counter.</p>' +
      '<div class="adm-gate__actions">' +
        '<a class="adm-btn adm-btn--primary" href="overwatch.html?next=seo.html">' + ico('shield') + 'Open Overwatch sign-in</a>' +
        '<a class="adm-btn adm-btn--ghost" href="index.html">Back to portfolio</a>' +
      '</div>' +
    '</section></div>';
  }

  /* ---- On-page audit ------------------------------------------------------ */

  function auditFromDoc(doc) {
    var title = doc.title || '';
    var desc = (doc.querySelector('meta[name="description"]') || {}).content || '';
    var ogTitle = (doc.querySelector('meta[property="og:title"]') || {}).content || '';
    var canonical = (doc.querySelector('link[rel="canonical"]') || {}).href || '';
    if (canonical) {
      try { canonical = new URL(canonical, location.href).pathname || '/'; } catch (e) {}
    }
    var jsonLdCount = doc.querySelectorAll('script[type="application/ld+json"]').length;
    return { title: title, description: desc, ogTitle: ogTitle, canonical: canonical, jsonLdCount: jsonLdCount };
  }

  function fetchAudit() {
    if (/^https?:$/.test(location.protocol)) {
      return fetch('seo-audit.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('no audit file'); return r.json(); })
        .catch(function () {
          return fetch('index.html', { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('no index');
            return r.text();
          }).then(function (html) {
            return auditFromDoc(new DOMParser().parseFromString(html, 'text/html'));
          });
        })
        .catch(function () { return C.seedAudit; });
    }
    return Promise.resolve(C.seedAudit);
  }

  function computeChecks(audit) {
    var title = String(audit.title || '');
    var desc = String(audit.description || '');
    var ogTitle = String(audit.ogTitle || '');
    var canonical = String(audit.canonical || '');
    var jsonLd = Number(audit.jsonLdCount) || 0;
    return [
      { label: 'Document Title', detail: title ? title.length + ' chars' : 'Missing title', passed: title.length >= 20 && title.length <= 85 },
      { label: 'Meta Description', detail: desc ? desc.length + ' chars' : 'Missing description', passed: desc.length >= 40 },
      { label: 'Open Graph Tags', detail: ogTitle ? 'og:title configured' : 'Missing og:title', passed: !!ogTitle },
      { label: 'Canonical URL', detail: canonical || 'Missing canonical link', passed: !!canonical },
      { label: 'Structured Data (JSON-LD)', detail: jsonLd + ' schema block' + (jsonLd === 1 ? '' : 's') + ' detected', passed: jsonLd > 0 }
    ];
  }

  function renderChecks(checks) {
    var host = document.getElementById('seoChecksHost');
    if (!host) return;
    var score = checks.length ? Math.round((checks.filter(function (c) { return c.passed; }).length / checks.length) * 100) : 100;
    host.innerHTML =
      '<div class="adm-card">' +
        '<div class="adm-card__head">' +
          '<h2 class="adm-card__title">' + ico('globe') + 'Live On-Page SEO Audit</h2>' +
          '<span class="seo-score' + (score < 100 ? ' seo-score--warn' : '') + '">' + score + '% Score</span>' +
        '</div>' +
        '<ul class="seo-checks">' + checks.map(function (c) {
          return '<li class="seo-check ' + (c.passed ? 'is-ok' : 'is-warn') + '">' +
            '<span class="seo-check__label">' + ico(c.passed ? 'check' : 'alert') + esc(c.label) + '</span>' +
            '<span class="seo-check__detail adm-mono">' + esc(c.detail) + '</span>' +
          '</li>';
        }).join('') + '</ul>' +
      '</div>';
  }

  /* ---- Local analytics ---------------------------------------------------- */

  function localAnalytics() {
    var log = PA ? PA.getLocalVisitLog() : [];
    var counts = {};
    log.forEach(function (entry) {
      var src = (entry && entry.source) || 'direct';
      counts[src] = (counts[src] || 0) + 1;
    });
    return { total: log.length, entries: topEntries(counts, 8), log: log };
  }

  function renderLocal() {
    var host = document.getElementById('seoLocalHost');
    if (!host) return;
    var a = localAnalytics();
    host.innerHTML =
      '<div class="adm-card">' +
        '<div class="adm-card__head">' +
          '<h2 class="adm-card__title">' + ico('chart') + 'Visitor &amp; Channel Analytics (this device)</h2>' +
          '<span class="adm-pill">' + a.total + ' visit' + (a.total === 1 ? '' : 's') + '</span>' +
        '</div>' +
        (a.entries.length
          ? bars(a.entries, Math.max.apply(null, [1].concat(a.entries.map(function (e) { return e[1]; }))))
          : '<p class="seo-empty">No local visits recorded yet. Land on the portfolio through a UTM link or referrer on this browser and it will appear here.</p>') +
      '</div>';
  }

  /* ---- Current attribution + log ----------------------------------------- */

  function renderAttribution() {
    var host = document.getElementById('seoAttrHost');
    if (!host || !PA) return;
    var attr = PA.getAttribution();
    if (!attr) {
      host.innerHTML = '<p class="seo-empty">No attribution captured on this browser yet. Open the live site from a campaign link and return here to see the source, campaign and landing page.</p>';
    } else {
      host.innerHTML =
        '<dl class="seo-kv">' +
          '<div><dt>Detected source:</dt><dd>' + esc(attr.source || 'direct') + '</dd></div>' +
          '<div><dt>Campaign:</dt><dd>' + esc(attr.campaign || 'evergreen') + '</dd></div>' +
          '<div><dt>Landing page:</dt><dd>' + esc(attr.landingPath || '/') + '</dd></div>' +
          '<div><dt>First seen:</dt><dd>' + esc(A.fmtDateTime(attr.firstSeenAt)) + '</dd></div>' +
        '</dl>';
    }
    var logHost = document.getElementById('seoLogHost');
    if (!logHost) return;
    var a = localAnalytics();
    if (!a.log.length) {
      logHost.innerHTML = '<p class="seo-empty">No visits recorded on this device yet.</p>';
      return;
    }
    logHost.innerHTML = '<div class="seo-log">' + a.log.map(function (entry) {
      return '<div class="seo-log__row">' +
        '<span>source: <strong>' + esc(entry.source || 'direct') + '</strong> · campaign: <strong>' + esc(entry.campaign || 'evergreen') + '</strong> · page: ' + esc(entry.landingPath || '/') + '</span>' +
        '<span class="adm-mono">' + esc(A.fmtDateTime(entry.firstSeenAt)) + '</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  /* ---- Live site-wide traffic (Worker /api/stats) ------------------------- */

  function statsSkeleton() {
    return '<div class="seo-skel seo-skel--lg"></div>' +
      '<div class="seo-cols">' + [0, 1, 2, 3].map(function () {
        return '<div class="seo-col"><span class="seo-skel" style="width:6.5rem"></span>' +
          [0, 1, 2].map(function () { return '<div><span class="seo-skel seo-skel--row" style="width:100%"></span><span class="seo-skel seo-skel--row" style="width:100%;height:.45rem"></span></div>'; }).join('') +
        '</div>';
      }).join('') + '</div>';
  }

  function renderLive() {
    var host = document.getElementById('seoLiveHost');
    if (!host) return;
    var refreshLabel = state.statsLoading
      ? '<span class="adm-spinner" aria-hidden="true"></span>Refreshing…'
      : ico('refresh') + 'Refresh';
    var head =
      '<div class="adm-card__head">' +
        '<h2 class="adm-card__title">' + ico('chart') + 'Site-wide Traffic (live counter)</h2>' +
        '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="refresh-stats"' + (state.statsLoading ? ' disabled' : '') + '>' + refreshLabel + '</button>' +
      '</div>';

    if (state.statsLoading && !state.stats) {
      host.innerHTML = head + '<div role="status" aria-live="polite" aria-label="Loading live traffic stats">' + statsSkeleton() + '</div>';
      return;
    }
    if (state.statsError && !state.statsLoading) {
      host.innerHTML = head + '<div class="seo-err"><p class="seo-empty">' + esc(state.statsError) + '</p>' +
        '<button type="button" class="adm-btn adm-btn--ghost adm-btn--sm" data-action="refresh-stats">' + ico('refresh') + 'Try again</button></div>';
      return;
    }
    var s = state.stats;
    if (!s) {
      host.innerHTML = head + '<p class="seo-empty">No traffic data available yet.</p>';
      return;
    }
    if (!s.total) {
      host.innerHTML = head + '<p class="seo-empty">No visits recorded yet. The counter starts counting landing visits as soon as the Worker deploy is live.</p>' +
        '<p class="seo-footnote">First-party counter in the Worker: landing visits only, aggregate counts by day, source, country, city, region and page. No cookies, IP addresses, coordinates or per-visitor records.</p>';
      return;
    }
    var daysMap = s.days || {};
    var dayKeys = Object.keys(daysMap).sort().slice(-14);
    var dayEntries = dayKeys.map(function (k) { return [k, Number(daysMap[k]) || 0]; });
    var maxDays = Math.max.apply(null, [1].concat(dayEntries.map(function (e) { return e[1]; })));
    var sources = topEntries(s.sources, 8);
    var countries = topEntries(s.countries, 8);
    var cities = topEntries(s.cities, 6);
    var regions = topEntries(s.regions, 6);
    var landings = topEntries(s.landings, 8);
    host.innerHTML = head +
      '<p class="seo-total"><strong>' + (Number(s.total) || 0) + '</strong> recorded visits across all devices' +
        (s.updatedAt ? ' · last counted ' + esc(A.fmtDateTime(s.updatedAt)) : '') + '</p>' +
      '<div class="seo-cols">' +
        '<div class="seo-col"><div><h3 class="seo-col__title">Last 14 days</h3>' + bars(dayEntries, maxDays) + '</div></div>' +
        '<div class="seo-col"><div><h3 class="seo-col__title">By source</h3>' + bars(sources, Math.max.apply(null, [1].concat(sources.map(function (e) { return e[1]; })))) + '</div></div>' +
        '<div class="seo-col">' +
          '<div><h3 class="seo-col__title">By country</h3>' + bars(countries, Math.max.apply(null, [1].concat(countries.map(function (e) { return e[1]; })))) + '</div>' +
          '<div><h3 class="seo-col__title">By city</h3>' + bars(cities, Math.max.apply(null, [1].concat(cities.map(function (e) { return e[1]; })))) + '</div>' +
          '<div><h3 class="seo-col__title">By region / state</h3>' + bars(regions, Math.max.apply(null, [1].concat(regions.map(function (e) { return e[1]; })))) + '</div>' +
        '</div>' +
        '<div class="seo-col"><div><h3 class="seo-col__title">Top landing pages</h3>' + bars(landings, Math.max.apply(null, [1].concat(landings.map(function (e) { return e[1]; })))) + '</div></div>' +
      '</div>' +
      '<p class="seo-footnote">First-party counter in the Worker: landing visits only, aggregate counts by day, source, country, city, region and page. No cookies, IP addresses, coordinates or per-visitor records.</p>';
  }

  function loadStats() {
    if (state.statsLoading) return;
    state.statsLoading = true;
    state.statsError = '';
    renderLive();
    var base = (window.PortfolioAnalytics && window.PortfolioAnalytics.apiBase)
      ? window.PortfolioAnalytics.apiBase()
      : '';
    fetch(base + '/api/stats', { cache: 'no-store' })
      .then(function (res) {
        var ct = res.headers.get('content-type') || '';
        if (!res.ok || ct.indexOf('application/json') === -1) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (j) {
        state.stats = j;
        state.statsError = '';
      })
      .catch(function () {
        state.stats = null;
        state.statsError = 'Live counter not reachable yet. It starts counting once this site is served by the Cloudflare Worker with the /api/stats route live.';
      })
      .then(function () {
        state.statsLoading = false;
        renderLive();
      });
  }

  /* ---- Campaign link builder --------------------------------------------- */

  function generatedUrl() {
    var base = A.siteBase();
    return base + '?utm_source=' + encodeURIComponent(state.source) +
      '&utm_medium=social&utm_campaign=' + encodeURIComponent(state.campaign || 'evergreen');
  }

  function renderUrl() {
    var code = document.getElementById('seoGeneratedUrl');
    if (code) code.textContent = generatedUrl();
  }

  function copyLink() {
    var url = generatedUrl();
    var finish = function (ok) {
      if (!ok) { A.toast('Copy failed. Select the link and copy it manually.', 'err'); return; }
      state.copied = true;
      var btn = document.getElementById('seoCopyBtn');
      if (btn) btn.innerHTML = ico('check') + 'Copied!';
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(function () {
        state.copied = false;
        var b = document.getElementById('seoCopyBtn');
        if (b) b.innerHTML = ico('copy') + 'Copy Link';
      }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { finish(true); }).catch(function () { finish(false); });
    } else {
      finish(false);
    }
  }

  /* ---- Dashboard ---------------------------------------------------------- */

  function renderDashboard() {
    var sourceOptions = [
      ['linkedin', 'LinkedIn'],
      ['x', 'X / Twitter'],
      ['whatsapp', 'WhatsApp status / broadcast'],
      ['github', 'GitHub'],
      ['email', 'Email signature'],
      ['partner-referral', 'Partner / referral page']
    ];
    app.innerHTML = '<div class="adm-wrap adm-wrap--narrow">' +
      '<a class="seo-back" href="overwatch.html">' + ico('arrowLeft') + 'Back to Overwatch</a>' +
      '<header class="seo-head">' +
        '<p class="adm-kicker">Internal Attribution &amp; AI Discoverability</p>' +
        '<h1 class="adm-title">SEO Analysis &amp; Traffic Analytics</h1>' +
        '<p class="adm-lede">Live on-page SEO health audit, local visitor channel analytics, trackable campaign links for LinkedIn, X and WhatsApp, and the first-party traffic counter.</p>' +
      '</header>' +

      '<div class="seo-grid">' +
        '<div id="seoChecksHost"><div class="adm-card"><span class="seo-skel" style="width:55%"></span><span class="seo-skel seo-skel--row" style="width:85%"></span><span class="seo-skel seo-skel--row" style="width:70%"></span><span class="seo-skel seo-skel--row" style="width:78%"></span></div></div>' +
        '<div id="seoLocalHost"></div>' +
      '</div>' +

      '<div class="adm-card seo-stats-card" id="seoLiveHost"></div>' +

      '<div class="adm-card" style="margin-bottom:1.25rem">' +
        '<div class="adm-card__head"><h2 class="adm-card__title">' + ico('share') + 'Campaign Link Generator</h2></div>' +
        '<div class="adm-formgrid">' +
          '<label class="adm-field"><span class="adm-label">Traffic channel (utm_source)</span>' +
            '<select class="adm-select" id="seoSource">' + sourceOptions.map(function (o) {
              return '<option value="' + o[0] + '"' + (state.source === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
            }).join('') + '</select></label>' +
          '<label class="adm-field"><span class="adm-label">Campaign label (utm_campaign)</span>' +
            '<input class="adm-input" id="seoCampaign" type="text" value="' + esc(state.campaign) + '" maxlength="80" autocomplete="off"></label>' +
        '</div>' +
        '<div class="seo-linkbox">' +
          '<code id="seoGeneratedUrl">' + esc(generatedUrl()) + '</code>' +
          '<button type="button" class="adm-btn adm-btn--primary adm-btn--sm" id="seoCopyBtn" data-action="copy-link">' + ico('copy') + (state.copied ? 'Copied!' : 'Copy Link') + '</button>' +
        '</div>' +
        '<p class="seo-footnote">First-touch attribution is stored in this browser and every landing visit sends a tiny aggregate beacon to the Worker.</p>' +
      '</div>' +

      '<div class="seo-grid">' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h2 class="adm-card__title">' + ico('bot') + 'GEO (AI Engine Discoverability)</h2></div>' +
          '<ul class="seo-geo">' +
            '<li>' + ico('check') + '<span><code>/llms.txt</code> published for ChatGPT, Gemini, Perplexity &amp; Claude</span></li>' +
            '<li>' + ico('check') + '<span>JSON-LD Schema.org (Person, FAQPage)</span></li>' +
            '<li>' + ico('check') + '<span>AI-friendly <code>/robots.txt</code> and <code>/sitemap.xml</code>, generated from the live origin by the Worker</span></li>' +
          '</ul>' +
        '</div>' +
        '<div class="adm-card">' +
          '<div class="adm-card__head"><h2 class="adm-card__title">' + ico('globe') + 'Current Session Attribution</h2></div>' +
          '<div id="seoAttrHost"></div>' +
        '</div>' +
      '</div>' +

      '<div class="adm-card" style="margin-top:1.25rem">' +
        '<div class="adm-card__head"><h2 class="adm-card__title">' + ico('clock') + 'Recent Browser Attribution Log</h2></div>' +
        '<p class="adm-help" style="margin:-.35rem 0 .8rem">Visits recorded on this device only. The site-wide counter above aggregates all visitors without cookies or personal records.</p>' +
        '<div id="seoLogHost"></div>' +
      '</div>' +
    '</div>';

    renderLocal();
    renderAttribution();
    renderLive();
    loadStats();
    fetchAudit().then(function (audit) {
      renderChecks(computeChecks(audit));
    });
  }

  app.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var action = t.getAttribute('data-action');
    if (action === 'refresh-stats') loadStats();
    if (action === 'copy-link') copyLink();
  });

  app.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.id) return;
    if (el.id === 'seoCampaign') { state.campaign = el.value; renderUrl(); }
  });

  app.addEventListener('change', function (e) {
    var el = e.target;
    if (el && el.id === 'seoSource') { state.source = el.value; renderUrl(); }
  });

  if (A.isSeoUnlocked()) renderDashboard();
  else renderGate();
})();
