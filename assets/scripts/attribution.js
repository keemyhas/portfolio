/* First-party attribution: first-touch UTM/referrer capture in localStorage and
   a cookie-free landing beacon to the Worker's /api/track counter. Internal
   admin pages set data-analytics="off" on <body> to read the log without
   counting themselves. */
(function () {
  var ATTR_KEY = 'pf_attr_v1';
  var LOG_KEY = 'pf_attr_log_v1';
  var MAX_LOG = 50;
  // github.io is a static mirror with no counter API of its own; its beacon and
  // stats calls go to the live Cloudflare Worker (which allows CORS for it).
  var WORKER_ORIGIN = 'https://portfolio.abdulhakzcool.workers.dev';

  // GitHub Pages is a static mirror with no counter API of its own. Its pages
  // send beacons to, and read stats/build info from, the live Cloudflare
  // Worker (which allows CORS for keemyhas.github.io).
  function apiBase() {
    try {
      if (location.hostname !== 'keemyhas.github.io') return '';
      var cfg = window.PORTFOLIO_CONFIG;
      if (cfg && cfg.workerUrl) return String(cfg.workerUrl).replace(/\/+$/, '');
      return WORKER_ORIGIN;
    } catch (e) { return ''; }
  }

  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function inferSource(referrer) {
    if (!referrer) return 'direct';
    var r = String(referrer).toLowerCase();
    if (r.indexOf('instagram.com') !== -1 || r.indexOf('l.instagram.com') !== -1) return 'instagram';
    if (r.indexOf('whatsapp.com') !== -1 || r.indexOf('wa.me') !== -1) return 'whatsapp';
    if (r.indexOf('facebook.com') !== -1 || r.indexOf('fb.com') !== -1 || r.indexOf('fb.me') !== -1) return 'facebook';
    if (r.indexOf('linkedin.com') !== -1 || r.indexOf('lnkd.in') !== -1) return 'linkedin';
    if (r.indexOf('google.') !== -1) return 'google';
    if (r.indexOf('x.com') !== -1 || r.indexOf('twitter.com') !== -1 || r.indexOf('t.co') !== -1) return 'x';
    if (r.indexOf('github.com') !== -1) return 'github';
    if (r.indexOf('bing.com') !== -1) return 'bing';
    if (r.indexOf('duckduckgo.com') !== -1) return 'duckduckgo';
    return 'referral';
  }

  function cleanParams() {
    var p = new URLSearchParams(window.location.search || '');
    var utmSource = (p.get('utm_source') || p.get('source') || '').trim().slice(0, 60);
    var utmMedium = (p.get('utm_medium') || '').trim().slice(0, 60);
    var utmCampaign = (p.get('utm_campaign') || '').trim().slice(0, 80);
    var ref = (p.get('ref') || '').trim().slice(0, 80);
    return { utmSource: utmSource, utmMedium: utmMedium, utmCampaign: utmCampaign, ref: ref };
  }

  function appendVisitLog(record) {
    var raw = read(LOG_KEY);
    var list = [];
    try { list = raw ? JSON.parse(raw) : []; } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    var dedupe = list.filter(function (x) {
      return !(x && x.source === record.source && x.campaign === record.campaign && x.landingPath === record.landingPath && x.firstSeenAt === record.firstSeenAt);
    });
    dedupe.unshift(record);
    write(LOG_KEY, JSON.stringify(dedupe.slice(0, MAX_LOG)));
  }

  function getAttribution() {
    var raw = read(ATTR_KEY);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function getLocalVisitLog() {
    var raw = read(LOG_KEY);
    if (!raw) return [];
    try {
      var list = JSON.parse(raw);
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function beacon(record) {
    if (!record) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    if (typeof navigator.sendBeacon !== 'function') return;
    var body = JSON.stringify({ s: record.source, p: record.landingPath });
    try {
      // text/plain keeps cross-origin sendBeacon a simple request (no
      // preflight); the Worker parses the JSON body regardless of content type.
      navigator.sendBeacon(apiBase() + '/api/track', new Blob([body], { type: 'text/plain;charset=UTF-8' }));
    } catch (e) {
      /* ignore beacon failures */
    }
  }

  function capture(opts) {
    opts = opts || {};
    if (typeof window === 'undefined') return null;
    var existing = getAttribution();
    var now = new Date().toISOString();
    var q = cleanParams();
    var fresh = !existing;
    var record = existing;

    if (!existing || q.utmSource || q.ref) {
      var inferred = q.utmSource || q.ref || inferSource(document.referrer);
      record = {
        source: inferred || 'direct',
        medium: q.utmMedium || (q.utmSource ? 'social-link' : 'organic'),
        campaign: q.utmCampaign || 'evergreen',
        ref: q.ref,
        referrer: document.referrer || (existing && existing.referrer) || 'direct',
        landingPath: window.location.pathname || '/',
        firstSeenAt: (existing && existing.firstSeenAt) || now,
        lastSeenAt: now
      };
      write(ATTR_KEY, JSON.stringify(record));
      if (opts.record) appendVisitLog(record);
    } else if (existing) {
      record = existing;
    }

    if (opts.beacon && (fresh || q.utmSource || q.ref)) beacon(record);
    return record;
  }

  window.PortfolioAnalytics = {
    keys: { attr: ATTR_KEY, log: LOG_KEY },
    inferSource: inferSource,
    capture: capture,
    apiBase: apiBase,
    getAttribution: getAttribution,
    getLocalVisitLog: getLocalVisitLog
  };

  function autoInit() {
    if (document.body && document.body.getAttribute('data-analytics') === 'off') return;
    capture({ record: true, beacon: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
  else autoInit();
})();
