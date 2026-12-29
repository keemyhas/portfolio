/* Project scroll scenes: Synapse EMS (black ink on white) and GoldBrand (white ink
   on black, mirrored onto the opposing side).
   Phase 1: three teardrop ink drips with thick, straight trails fall from the seam;
            the longest one lands on the picture frame.
   Phase 2: ink runs around the rounded picture frame, laying a liquid border with
            travelling lumps along its edge.
   Phase 3: ink pours into the frame from the bottom, filling the vessel halfway with
            a slow wavy surface. Only when it reaches half full does the picture show.
   Once the flow settles the two hanging trails let go of their teardrop heads in
   turn, one drop every five seconds: the head pinches off, drifts down slowly with
   a thick ink trail onto the frame rail, and a new teardrop swells on the stem before
   that trail's next turn. The drip resting on the frame never lets go. Every landing
   sends a swell running both ways around the whole ink frame.
   GSAP + ScrollTrigger drive the flow; without them, or with reduced motion, the
   sections rest fully drawn. Each section runs its own independent scene. */
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !window.gsap || !window.ScrollTrigger) return;

  function initProject(section) {
    var mirror = section.getAttribute('data-mirror') === '1';

    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });

    var stage = section.querySelector('.project__stage');
    var media = section.querySelector('.project__media');
    var frameEl = section.querySelector('.liquid-frame');
    var inkEl = section.querySelector('.project__ink');
    var ringPath = section.querySelector('.ring-path');
    var ringBlobEls = section.querySelectorAll('.ring-blob');
    var dripEls = section.querySelectorAll('.liquid-drips .drip');
    var glossEls = section.querySelectorAll('.liquid-gloss .drip-gloss');
    var dropEls = section.querySelectorAll('.liquid-drops .drop');
    var poolEls = section.querySelectorAll('.liquid-splash .splash-pool');
    var spotEls = section.querySelectorAll('.drip-spot');

    var target = 0;     // scroll driven progress (0..1)
    var shift = 0;      // eased progress that is actually drawn
    var inView = false;
    var lastT = 0;
    var mediaReveal = -1;
    var LAST_FILL = -1;
    var lastRingDash = '';

    // Phase windows along the scroll progress.
    var RING_START = 0.50, RING_END = 0.74;
    var FILL_START = 0.72, FILL_END = 0.95;

    var START_Y = 6;
    var FRAME_TOP = 290;        // outer top edge of the ink frame rail the drops land on

    // Release rhythm, timed from the moment the scroll reaches the resting point:
    // drop 1 at 05s, drop 2 at 10s, drop 1 at 15s, drop 2 at 20s, then the loop repeats.
    // The two hanging trails take turns, so each trail drops every ten seconds. A new
    // head swells over GROW_TIME, and the point starts pinching RELEASE_LEAD seconds
    // before the drop lets go.
    var RELEASE_INTERVAL = 5.0;
    var RELEASE_LEAD = 0.42;
    var GROW_TIME = 4.6;
    var FIRST_RELEASE = 5.0;
    var GRAVITY = 6.0;          // heavy ink drifts down very slowly
    var ST_SPEED = 45;          // fall speed at which a drop reaches full stretch

    // Frame wave: each landing sends a wobble both ways round the ink frame.
    var WAVE_SPEED = 560;       // travel speed around the perimeter (viewBox units / s)
    var WAVE_LIFE = 5.2;        // seconds for a swell to make its full lap and fade
    var WAVE_AMP = 6.6;         // swell amplitude of one wave front at a crest
    var WAVE_SPREAD = 80;       // half-length of the wave packet
    var WAVE_LEN = 76;          // crest-to-crest distance
    var BAND_W = 15;            // half thickness of the resting rail
    var BAND_OUT = 1.2;         // how much a crest pushes the outer edge out
    var BAND_IN = 0.55;         // and the inner edge in (keeps the picture clear)
    var WAVE_MAX = 12;          // clamp on the summed swell

    // Centerline of the drawn blob ring (.ring-path: a 68..932 x 300..825 rounded
    // rect, radius 28, starting at the top-right seam). Sampled analytically so
    // blob positions never call SVG getPointAtLength(), which forced a layout
    // on every call and ran this scene at 15fps on throttled CPUs.
    var RING = (function () {
      var segs = [
        { arc: false, x0: 866, y0: 300, x1: 96, y1: 300, nx: 0, ny: -1 },
        { arc: true, cx: 96, cy: 328, r: 28, a0: -Math.PI / 2, a1: -Math.PI },
        { arc: false, x0: 68, y0: 328, x1: 68, y1: 797, nx: -1, ny: 0 },
        { arc: true, cx: 96, cy: 797, r: 28, a0: Math.PI, a1: Math.PI / 2 },
        { arc: false, x0: 96, y0: 825, x1: 904, y1: 825, nx: 0, ny: 1 },
        { arc: true, cx: 904, cy: 797, r: 28, a0: Math.PI / 2, a1: 0 },
        { arc: false, x0: 932, y0: 797, x1: 932, y1: 328, nx: 1, ny: 0 },
        { arc: true, cx: 904, cy: 328, r: 28, a0: 0, a1: -Math.PI / 2 },
        { arc: false, x0: 904, y0: 300, x1: 866, y1: 300, nx: 0, ny: -1 }
      ];
      var acc = 0;
      for (var i = 0; i < segs.length; i++) {
        var g = segs[i];
        g.s0 = acc;
        g.len = g.arc ? g.r * Math.abs(g.a1 - g.a0)
          : Math.sqrt((g.x1 - g.x0) * (g.x1 - g.x0) + (g.y1 - g.y0) * (g.y1 - g.y0));
        acc += g.len;
      }
      return { segs: segs, total: acc };
    })();

    // Ink frame rail centreline: rounded rect 73..927 x 305..820, radius 23.
    var RAIL = (function () {
      var segs = [
        { arc: false, x0: 96, y0: 305, x1: 904, y1: 305, nx: 0, ny: -1 },
        { arc: true, cx: 904, cy: 328, r: 23, a0: -Math.PI / 2, a1: 0 },
        { arc: false, x0: 927, y0: 328, x1: 927, y1: 797, nx: 1, ny: 0 },
        { arc: true, cx: 904, cy: 797, r: 23, a0: 0, a1: Math.PI / 2 },
        { arc: false, x0: 904, y0: 820, x1: 96, y1: 820, nx: 0, ny: 1 },
        { arc: true, cx: 96, cy: 797, r: 23, a0: Math.PI / 2, a1: Math.PI },
        { arc: false, x0: 73, y0: 797, x1: 73, y1: 328, nx: -1, ny: 0 },
        { arc: true, cx: 96, cy: 328, r: 23, a0: Math.PI, a1: Math.PI * 1.5 }
      ];
      var acc = 0;
      for (var i = 0; i < segs.length; i++) {
        var g = segs[i];
        g.s0 = acc;
        g.len = g.arc ? g.r * (g.a1 - g.a0)
          : Math.sqrt((g.x1 - g.x0) * (g.x1 - g.x0) + (g.y1 - g.y0) * (g.y1 - g.y0));
        acc += g.len;
      }
      return { segs: segs, total: acc, topLen: 808 };
    })();

    function ringAt(s) {
      var P = RAIL.total;
      s = ((s % P) + P) % P;
      for (var i = 0; i < RAIL.segs.length; i++) {
        var g = RAIL.segs[i];
        if (s < g.s0 + g.len || i === RAIL.segs.length - 1) {
          var u = (s - g.s0) / g.len;
          if (g.arc) {
            var a = g.a0 + (g.a1 - g.a0) * u;
            return { x: g.cx + g.r * Math.cos(a), y: g.cy + g.r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) };
          }
          return {
            x: g.x0 + (g.x1 - g.x0) * u,
            y: g.y0 + (g.y1 - g.y0) * u,
            nx: g.nx,
            ny: g.ny
          };
        }
      }
      return { x: 96, y: 305, nx: 0, ny: -1 };
    }

    // Dense samples of the rail so the wave is drawn smoothly all the way round.
    var RING_PTS = (function () {
      var n = Math.round(RAIL.total / 6);
      var pts = [];
      for (var i = 0; i < n; i++) {
        var s = i * RAIL.total / n;
        var p = ringAt(s);
        p.s = s;
        pts.push(p);
      }
      return pts;
    })();

    var frameBaseD = frameEl.getAttribute('d');
    var bandDeformed = false;

    var drips = Array.prototype.map.call(dripEls, function (el) {
      var x = parseFloat(el.getAttribute('data-x'));
      return {
        x: x,
        final: parseFloat(el.getAttribute('data-final')),
        r: parseFloat(el.getAttribute('data-r')),
        start: parseFloat(el.getAttribute('data-start')),
        end: parseFloat(el.getAttribute('data-end')),
        phase: parseFloat(el.getAttribute('data-phase')),
        stem: el.querySelector('.drip-stem'),
        headEl: el.querySelector('.drip-head'),
        scale: 1,                 // 1 = full size (the trail resting on the frame)
        prev: START_Y,
        vel: 0,
        grow: 1,
        pinch: 0,
        head: START_Y,
        ryBase: 0,
        bx: x,
        rx: 0,
        ry: 0,
        cy: START_Y
      };
    });
    var glosses = Array.prototype.slice.call(glossEls);

    // Round-robin order of the dripping trails: only drips that hang clear of the frame
    // let go of their heads. The one resting on the frame stays in contact for good.
    var releaseOrder = [];
    drips.forEach(function (d, i) {
      if (d.final + d.r * 1.06 < FRAME_TOP - 5) releaseOrder.push(i);
    });
    var orderPos = [];
    releaseOrder.forEach(function (di, pos) {
      orderPos[di] = pos;
      drips[di].scale = 0.5;      // the two dripping trails carry half-size droplets
    });
    var dripClock = 0;
    var nextRelease = -1;
    var nextIdx = 0;
    var lastRelease = drips.map(function () { return -1e9; });

    var ringBlobs = Array.prototype.map.call(ringBlobEls, function (el, i) {
      return {
        el: el,
        f: parseFloat(el.getAttribute('data-f')),
        r: parseFloat(el.getAttribute('data-r')),
        amp: parseFloat(el.getAttribute('data-amp')),
        phase: i * 1.9 + 0.6
      };
    });

    var drops = Array.prototype.map.call(dropEls, function (el) {
      return { el: el, active: false, x: 0, y: 0, vx: 0, vy: 0, base: 0, scale: 1, age: 0 };
    });
    var pools = Array.prototype.map.call(poolEls, function (el) {
      return { el: el, t: -1, x: 0, y: 0, r: 0 };
    });
    var waves = [];
    for (var ws = 0; ws < 3; ws++) waves.push({ active: false, s0: 0, age: 0 });

    function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
    function smooth(v) { return v * v * (3 - 2 * v); }

    function wrapHalf(v) {
      var P = RAIL.total;
      v = v % P;
      if (v > P / 2) v -= P;
      else if (v < -P / 2) v += P;
      return v;
    }

    // Summed swell at arc position s from every live wave front (two per landing,
    // one running each way round the frame).
    function swellAt(s) {
      var sw = 0;
      for (var j = 0; j < waves.length; j++) {
        var w = waves[j];
        if (!w.active) continue;
        var env = Math.pow(1 - w.age / WAVE_LIFE, 1.25);
        var reach = WAVE_SPEED * w.age;
        for (var dir = -1; dir <= 1; dir += 2) {
          var dist = wrapHalf(s - (w.s0 + dir * reach));
          var bell = Math.exp(-(dist * dist) / (WAVE_SPREAD * WAVE_SPREAD));
          sw += WAVE_AMP * env * bell * Math.cos(2 * Math.PI * dist / WAVE_LEN);
        }
      }
      if (sw > WAVE_MAX) sw = WAVE_MAX;
      else if (sw < -WAVE_MAX) sw = -WAVE_MAX;
      return sw;
    }

    // Point and outward normal on the phase-2 ring at fraction f, by walking the
    // analytic segment table. O(1) arithmetic; no DOM reads, no forced layout.
    function ringPoint(f) {
      var s = c01(f) * RING.total;
      for (var i = 0; i < RING.segs.length; i++) {
        var g = RING.segs[i];
        if (s <= g.s0 + g.len || i === RING.segs.length - 1) {
          var u = c01((s - g.s0) / g.len);
          if (g.arc) {
            var a = g.a0 + (g.a1 - g.a0) * u;
            var ca = Math.cos(a), sa = Math.sin(a);
            return { x: g.cx + g.r * ca, y: g.cy + g.r * sa, nx: ca, ny: sa };
          }
          return {
            x: g.x0 + (g.x1 - g.x0) * u,
            y: g.y0 + (g.y1 - g.y0) * u,
            nx: g.nx,
            ny: g.ny
          };
        }
      }
    }

    function applyMediaReveal(rv) {
      media.style.opacity = rv.toFixed(3);
      media.style.transform =
        'translateY(' + ((1 - rv) * 14).toFixed(2) + 'px) scale(' + (0.965 + 0.035 * rv).toFixed(4) + ')';
      // The ink frame settles around the picture in the same breath.
      frameEl.style.opacity = rv.toFixed(3);
    }

    // A falling teardrop: sharp point at the trailing tip, fat round belly below. The
    // body stays thick most of the way up before converging on the point.
    function dropPath(x, y, rx, ry, tail) {
      var tipY = y - ry - tail;
      var c1y = tipY + tail * 0.40;
      var c2y = y - ry * 1.12;
      return 'M ' + x.toFixed(1) + ' ' + tipY.toFixed(1) +
        ' C ' + (x + rx * 0.13).toFixed(1) + ' ' + c1y.toFixed(1) +
        ' ' + (x + rx * 0.97).toFixed(1) + ' ' + c2y.toFixed(1) +
        ' ' + (x + rx).toFixed(1) + ' ' + y.toFixed(1) +
        ' A ' + rx.toFixed(1) + ' ' + ry.toFixed(1) + ' 0 0 1 ' + (x - rx).toFixed(1) + ' ' + y.toFixed(1) +
        ' C ' + (x - rx * 0.97).toFixed(1) + ' ' + c2y.toFixed(1) +
        ' ' + (x - rx * 0.13).toFixed(1) + ' ' + c1y.toFixed(1) +
        ' ' + x.toFixed(1) + ' ' + tipY.toFixed(1) + ' Z';
    }

    // osc is the small oblate/prolate wobble a detached drop carries after pinch-off.
    function dropShape(R, st, x, y, tail, osc) {
      osc = osc || 0;
      var rx = R * (0.86 + 0.10 * st) * (1 - 0.5 * osc);
      var ry = R * (1.37 - 0.22 * st + 0.08 * st * st) * (1 + osc);
      return dropPath(x, y, rx, ry, tail);
    }

    // A hanging head: teardrop with a sharp point at the top and a round belly below.
    function tearPath(x, cy, rx, ry) {
      var tip = cy - ry * 2.45;
      var c1y = tip + ry * 2.45 * 0.38;
      var c2y = cy - ry * 0.92;
      return 'M ' + x.toFixed(1) + ' ' + tip.toFixed(1) +
        ' C ' + (x + rx * 0.10).toFixed(1) + ' ' + c1y.toFixed(1) +
        ' ' + (x + rx * 0.97).toFixed(1) + ' ' + c2y.toFixed(1) +
        ' ' + (x + rx).toFixed(1) + ' ' + cy.toFixed(1) +
        ' A ' + rx.toFixed(1) + ' ' + ry.toFixed(1) + ' 0 0 1 ' + (x - rx).toFixed(1) + ' ' + cy.toFixed(1) +
        ' C ' + (x - rx * 0.97).toFixed(1) + ' ' + c2y.toFixed(1) +
        ' ' + (x - rx * 0.10).toFixed(1) + ' ' + c1y.toFixed(1) +
        ' ' + x.toFixed(1) + ' ' + tip.toFixed(1) + ' Z';
    }

    // Trailing thread length of a falling teardrop (starts long at the pinch so the
    // point begins where it detached, then stretches a little with speed).
    function dropTail(R, st) {
      return R * (2.0 + 1.4 * st);
    }

    // The trail as one filled shape: a funnel that flares wide at the seam and narrows
    // smoothly into the straight 16-wide column, then tapers over its last stretch into
    // the neck the teardrop grows out of (rounded end, hidden inside the teardrop).
    function trailPath(x, yEnd, tl, nw) {
      var yA = Math.max(42, yEnd - tl);
      var c1 = yA + tl * 0.42;
      var c2 = yEnd - tl * 0.35;
      var c2x = nw + 1.0;
      return 'M ' + (x - 28).toFixed(1) + ' 0' +
        ' C ' + (x - 32).toFixed(1) + ' 4 ' + (x - 32).toFixed(1) + ' 8 ' + (x - 29).toFixed(1) + ' 13' +
        ' C ' + (x - 24).toFixed(1) + ' 24 ' + (x - 8).toFixed(1) + ' 26 ' + (x - 8).toFixed(1) + ' 42' +
        ' L ' + (x - 8).toFixed(1) + ' ' + yA.toFixed(1) +
        ' C ' + (x - 8).toFixed(1) + ' ' + c1.toFixed(1) +
        ' ' + (x - c2x).toFixed(1) + ' ' + c2.toFixed(1) +
        ' ' + (x - nw).toFixed(1) + ' ' + yEnd.toFixed(1) +
        ' Q ' + x.toFixed(1) + ' ' + (yEnd + nw * 1.3).toFixed(1) + ' ' +
        (x + nw).toFixed(1) + ' ' + yEnd.toFixed(1) +
        ' C ' + (x + c2x).toFixed(1) + ' ' + c2.toFixed(1) +
        ' ' + (x + 8).toFixed(1) + ' ' + c1.toFixed(1) +
        ' ' + (x + 8).toFixed(1) + ' ' + yA.toFixed(1) +
        ' L ' + (x + 8).toFixed(1) + ' 42' +
        ' C ' + (x + 8).toFixed(1) + ' 26 ' + (x + 24).toFixed(1) + ' 24 ' + (x + 29).toFixed(1) + ' 13' +
        ' C ' + (x + 32).toFixed(1) + ' 8 ' + (x + 32).toFixed(1) + ' 4 ' + (x + 28).toFixed(1) + ' 0 Z';
    }

    function spawnPool(x, y, r) {
      for (var i = 0; i < pools.length; i++) {
        if (pools[i].t < 0) {
          pools[i].t = 0;
          pools[i].x = x;
          pools[i].y = y;
          pools[i].r = r;
          return;
        }
      }
    }

    function launchWave(x) {
      var s0 = Math.max(0, Math.min(RAIL.topLen, x - 96));
      var slot = null;
      for (var i = 0; i < waves.length; i++) {
        if (!waves[i].active) { slot = waves[i]; break; }
        if (!slot || waves[i].age > slot.age) slot = waves[i];
      }
      slot.active = true;
      slot.s0 = s0;
      slot.age = 0;
    }

    function clearWaves() {
      for (var i = 0; i < waves.length; i++) waves[i].active = false;
      if (bandDeformed) {
        frameEl.setAttribute('d', frameBaseD);
        bandDeformed = false;
      }
    }

    // The head has let go: a falling drop starts from the pinched bulb; when it lands it
    // splashes on the rail and launches the frame wave.
    function releaseDrop(d) {
      for (var i = 0; i < drops.length; i++) {
        var dp = drops[i];
        if (dp.active) continue;
        dp.base = d.r * d.scale;
        dp.x = mirror ? 1000 - d.bx : d.bx;
        dp.y = d.cy;
        dp.scale = d.scale;
        dp.age = 0;
        dp.vx = (Math.random() - 0.5) * 2.0;
        dp.vy = 10;
        var st = Math.min(1, dp.vy / ST_SPEED);
        var dry = dp.base * (1.37 - 0.22 * st + 0.08 * st * st);
        if (dp.y + dry >= FRAME_TOP) {
          // The head already rests in the frame rail: it is absorbed at once.
          impact(dp.x, dp.scale);
          return;
        }
        dp.active = true;
        dp.el.setAttribute('d', dropShape(dp.base, st, dp.x, dp.y, dropTail(dp.base, st)));
        return;
      }
    }

    function impact(x, scale) {
      var k = 0.72 + 0.28 * (scale || 1);   // smaller droplets splash a little smaller
      spawnPool(x, FRAME_TOP - 6, (10.4 + Math.random() * 2.8) * k);
      spawnPool(x - 15 - Math.random() * 8, FRAME_TOP - 5.5, (5 + Math.random() * 2.3) * k);
      spawnPool(x + 14 + Math.random() * 9, FRAME_TOP - 5.5, (4.6 + Math.random() * 2.3) * k);
      launchWave(x);
    }

    function resetSplash() {
      for (var i = 0; i < drops.length; i++) {
        drops[i].active = false;
        drops[i].el.setAttribute('d', '');
      }
      for (var j = 0; j < pools.length; j++) {
        pools[j].t = -1;
        pools[j].el.setAttribute('rx', '0');
        pools[j].el.setAttribute('ry', '0');
      }
    }

    function render(time, dt) {
      var arrived = inView && target > 0.998;
      var settled = arrived && shift > 0.998;

      // ---- 0. Release rhythm: the loop starts on arrival (drop 1 at 05s, drop 2 at
      //        10s, drop 1 at 15s, drop 2 at 20s, ...), one drop every five seconds ----
      if (arrived) {
        if (nextRelease < 0) {
          dripClock = 0;
          nextRelease = FIRST_RELEASE;
          nextIdx = 0;
          for (var li = 0; li < lastRelease.length; li++) lastRelease[li] = -1e9;
        }
        dripClock += dt;
        if (dripClock >= nextRelease && settled) {
          var idx = releaseOrder[nextIdx];
          var rel = drips[idx];
          if (rel.final > 0) {
            releaseDrop(rel);
            lastRelease[idx] = dripClock;
          }
          nextIdx = (nextIdx + 1) % releaseOrder.length;
          nextRelease += RELEASE_INTERVAL;
          if (nextRelease < dripClock) nextRelease = dripClock + RELEASE_INTERVAL;
        }
      } else if (nextRelease >= 0) {
        // Left the resting point: stop scheduling releases; any wave already running
        // finishes its lap on its own while the stage is in view.
        nextRelease = -1;
        for (var ui = 0; ui < drips.length; ui++) {
          drips[ui].grow = 1;
          drips[ui].pinch = 0;
        }
      }

      // ---- 1. Waves: each landing sends a swell both ways around the whole frame ----
      var anyWave = false;
      for (var wi = 0; wi < waves.length; wi++) {
        var wv = waves[wi];
        if (!wv.active) continue;
        wv.age += dt;
        if (wv.age >= WAVE_LIFE) { wv.active = false; continue; }
        anyWave = true;
      }

      if (anyWave) {
        var dOut = '', dIn = '';
        for (var fi = 0; fi < RING_PTS.length; fi++) {
          var fp = RING_PTS[fi];
          var sw = swellAt(fp.s);
          var ho = BAND_W + sw * BAND_OUT;
          var hi = BAND_W + sw * BAND_IN;
          dOut += (fi ? 'L' : 'M') + (fp.x + fp.nx * ho).toFixed(1) + ' ' + (fp.y + fp.ny * ho).toFixed(1);
          dIn += (fi ? 'L' : 'M') + (fp.x - fp.nx * hi).toFixed(1) + ' ' + (fp.y - fp.ny * hi).toFixed(1);
        }
        frameEl.setAttribute('d', dOut + 'Z' + dIn + 'Z');
        bandDeformed = true;
      } else if (bandDeformed) {
        frameEl.setAttribute('d', frameBaseD);
        bandDeformed = false;
      }

      // ---- 2. Drips: straight fall from the seam; heads pinch off, detach, re-form ----
      for (var i = 0; i < drips.length; i++) {
        var d = drips[i];
        var local = c01((shift - d.start) / (d.end - d.start));
        var e = smooth(local);
        var head = START_Y + (d.final - START_Y) * e;

        var dy = head - d.prev;
        d.prev = head;
        d.vel += (dy - d.vel) * 0.26;
        var moving = Math.min(1, Math.abs(d.vel) * 0.16);

        if (orderPos[i] === undefined) {
          // The trail resting on the frame keeps continuous contact: it never lets go.
          d.grow = 1;
          d.pinch = 0;
        } else if (settled) {
          var since = dripClock - lastRelease[i];
          d.grow = smooth(since > 0 ? c01(since / GROW_TIME) : 1);
          var due = nextRelease +
            ((orderPos[i] - nextIdx + releaseOrder.length) % releaseOrder.length) * RELEASE_INTERVAL;
          d.pinch = smooth(c01(1 - (due - dripClock) / RELEASE_LEAD));
        }

        // Heavy drop: bulb stretches. No idle breathing here: every write inside
        // the goo filter re-rasterises it, so the head only moves when it has a
        // reason to (swelling, pinching, letting go).
        var rs = d.r * d.scale;
        var ryBase = rs * (1.06 + 0.30 * moving);
        var rxBase = rs * (0.94 - 0.12 * moving);
        d.ryBase = ryBase;

        // Swelling head: s runs 0 (fresh nub at the recoiled trail tip) -> 1 (full drop).
        // Pinch stretches the teardrop downward from its point just before it lets go.
        var s = d.grow;
        var p = d.pinch;
        var swell = 0.38 + 0.62 * s;
        var ry = ryBase * swell * (1 + 0.30 * p);
        var rx = rxBase * (0.50 + 0.50 * s) * (1 - 0.12 * p);

        // Straight, thick trail from a funnel at the seam: no sway, no lumps. It
        // tapers into the neck the teardrop grows out of, recoils upward with a small
        // damped bounce when the head lets go, and keeps a wide neck on the trail
        // that stays in contact with the frame.
        var contact = orderPos[i] === undefined;
        var sinceR = contact ? 99 : (settled ? Math.max(0, dripClock - lastRelease[i]) : 99);
        var bx = d.x;
        var recoil = (1 - s) * ryBase * 0.85;
        var bounce = sinceR < 1.2 ? Math.exp(-sinceR * 4.5) * Math.sin(sinceR * 24) * 2.2 : 0;
        var tipY = head - ryBase * 2.45 - recoil + bounce;
        var bulbCy = tipY + ry * 2.45;
        var endY = tipY + (contact ? 10 : 4);
        var neckW = (contact ? 6.2 : 2.4) * (1 - 0.25 * p);
        var tl = contact ? 30 : 18;

        // Only touch the DOM when a value actually changed. Each write inside a
        // filtered group makes the browser re-rasterise the whole goo pass, so
        // holding still when a drip is at rest keeps the scene cheap.
        var stemD = trailPath(bx, endY, tl, neckW);
        if (d.lastStem !== stemD) {
          d.stem.setAttribute('d', stemD);
          d.lastStem = stemD;
        }

        // The head is a hanging teardrop: sharp point growing straight out of the
        // neck of the trail, round belly below.
        var headD = tearPath(bx, bulbCy, rx, ry);
        if (d.lastHead !== headD) {
          d.headEl.setAttribute('d', headD);
          d.lastHead = headD;
        }

        // Wet gloss crescent and a small specular glint, scaled with the swelling head.
        var g = glosses[i];
        if (g) {
          var gs = d.scale * swell * (1 + 0.28 * p);
          var gy = bulbCy + ry * (contact ? -0.22 : 0.2);
          var glossT = 'translate(' + bx.toFixed(2) + ' ' + gy.toFixed(2) + ') scale(' + gs.toFixed(3) + ')';
          if (d.lastGloss !== glossT) {
            g.setAttribute('transform', glossT);
            d.lastGloss = glossT;
          }
        }
        var sp = spotEls[i];
        if (sp) {
          var scx = (bx - rx * 0.42).toFixed(2);
          var scy = (bulbCy - ry * 0.26).toFixed(2);
          var srx = Math.max(0, rx * 0.11).toFixed(2);
          var sry = Math.max(0, ry * 0.22).toFixed(2);
          var spotKey = scx + ' ' + scy + ' ' + srx + ' ' + sry;
          if (d.lastSpot !== spotKey) {
            sp.setAttribute('cx', scx);
            sp.setAttribute('cy', scy);
            sp.setAttribute('rx', srx);
            sp.setAttribute('ry', sry);
            d.lastSpot = spotKey;
          }
        }

        d.bx = bx;
        d.head = head;
        d.rx = rx;
        d.ry = ry;
        d.cy = bulbCy;
      }

      // ---- 3. Ink runs around the picture frame ----
      var ringP = c01((shift - RING_START) / (RING_END - RING_START));
      var ringDash = (1 - ringP).toFixed(4);
      if (lastRingDash !== ringDash) {
        lastRingDash = ringDash;
        ringPath.style.strokeDasharray = '1 1';
        ringPath.style.strokeDashoffset = ringDash;
      }
      for (var r = 0; r < ringBlobs.length; r++) {
        var rb = ringBlobs[r];
        // The wobble only runs while the ink ring is still being drawn. Once the
        // ring has settled the blobs rest where they are, so the goo filter
        // around them is not re-rastered on idle frames.
        var live = ringP < 0.999;
        var prog = ringP < rb.f ? ringP : rb.f;
        var q = ringPoint(prog);
        var off = live ? Math.sin(time * 0.95 + rb.phase) * rb.amp * (0.35 + 0.65 * ringP) : 0;
        var rr = rb.r * (1 + (live ? 0.08 * Math.sin(time * 1.5 + rb.phase) : 0));
        var bcx = (q.x + q.nx * off).toFixed(2);
        var bcy = (q.y + q.ny * off).toFixed(2);
        var brr = rr.toFixed(2);
        if (rb.lastCx !== bcx) {
          rb.el.setAttribute('cx', bcx);
          rb.lastCx = bcx;
        }
        if (rb.lastCy !== bcy) {
          rb.el.setAttribute('cy', bcy);
          rb.lastCy = bcy;
        }
        if (rb.lastR !== brr) {
          rb.el.setAttribute('r', brr);
          rb.lastR = brr;
        }
      }

      // ---- 4. Frame fills with ink, halfway, before the picture appears ----
      var fillP = c01((shift - FILL_START) / (FILL_END - FILL_START));
      var fill = fillP * 50;
      if (Math.abs(fill - LAST_FILL) > 0.02) {
        LAST_FILL = fill;
        inkEl.style.height = fill.toFixed(2) + '%';
      }
      var rv = smooth(c01((fillP - 0.9) / 0.1));
      if (Math.abs(rv - mediaReveal) > 0.0005 || mediaReveal < 0) {
        mediaReveal = rv;
        applyMediaReveal(rv);
      }

      // ---- 5. Detached heads drift down with a thick trailing thread, then land ----
      for (var k = 0; k < drops.length; k++) {
        var dp = drops[k];
        if (!dp.active) continue;
        dp.vy += GRAVITY * dt;
        dp.vx *= 1 - Math.min(1, dt * 0.9);
        dp.x += dp.vx * dt;
        dp.y += dp.vy * dt;
        dp.age += dt;
        // A fresh drop rings between prolate and oblate shapes as it falls, the ring
        // damping out over the first couple of seconds.
        var osc = Math.exp(-dp.age / 1.2) * Math.sin(dp.age * 10.2) * 0.075;
        var st = Math.min(1, dp.vy / ST_SPEED);
        var dry = dp.base * (1.37 - 0.22 * st + 0.08 * st * st);
        var tail = dropTail(dp.base, st);
        if (dp.y + dry >= FRAME_TOP) {
          dp.active = false;
          dp.el.setAttribute('d', '');
          impact(dp.x, dp.scale);
        } else {
          dp.el.setAttribute('d', dropShape(dp.base, st, dp.x, dp.y, tail, osc));
        }
      }

      // ---- 6. Gooey splash pools spread along the frame edge and melt away ----
      for (var pi = 0; pi < pools.length; pi++) {
        var p = pools[pi];
        if (p.t < 0) continue;
        p.t += dt;
        if (p.t >= 0.72) {
          p.t = -1;
          p.el.setAttribute('rx', '0');
          p.el.setAttribute('ry', '0');
          continue;
        }
        var pq = p.t / 0.72;
        var grow = pq < 0.32 ? pq / 0.32 : 1;
        var fade = pq > 0.5 ? 1 - (pq - 0.5) / 0.5 : 1;
        p.el.setAttribute('cx', p.x.toFixed(2));
        p.el.setAttribute('cy', p.y.toFixed(2));
        p.el.setAttribute('rx', Math.max(0, p.r * (0.7 + 2.3 * grow) * fade).toFixed(2));
        p.el.setAttribute('ry', Math.max(0, p.r * (0.46 + 0.34 * grow) * fade).toFixed(2));
      }
    }

    function tick(time) {
      var dt = Math.min(0.05, Math.max(0.001, time - lastT));
      lastT = time;
      // Ease toward the scroll target so the liquid has weight and takes its time.
      // Lenis already smooths the scroll itself, so the ink follows a little
      // more closely here and settles cleanly without double-lagging.
      var ease = 1 - Math.pow(0.9, dt * 60);
      shift += (target - shift) * ease;
      if (Math.abs(target - shift) < 0.0006) shift = target;
      if (!inView && shift === target) return;
      render(time, dt);
    }
    gsap.ticker.add(tick);

    // The flow runs slowly from just below the seam until the stage centre passes
    // 60% of the viewport, clamped so it always finishes before the page bottom
    // (leaving room for the drops to land while the section rests in view).
    function flowEnd() {
      var maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      var rect = stage.getBoundingClientRect();
      var center = rect.top + window.scrollY + rect.height / 2;
      var byCenter = center - window.innerHeight * 0.60;
      var byBottom = maxScroll - window.innerHeight * 0.16;
      return Math.max(140, Math.min(byCenter, byBottom));
    }

    ScrollTrigger.create({
      trigger: stage,
      start: 'top 92%',
      end: flowEnd,
      onUpdate: function (self) { target = self.progress; },
      onRefresh: function (self) { target = self.progress; if (!inView) shift = target; }
    });
    ScrollTrigger.create({
      trigger: stage,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: function (self) {
        inView = self.isActive;
        if (inView) render(gsap.ticker.time || 0, 0.016);
        else {
          nextRelease = -1;
          for (var i = 0; i < drips.length; i++) { drips[i].grow = 1; drips[i].pinch = 0; }
          resetSplash();
          clearWaves();
        }
      }
    });

    lastT = gsap.ticker.time || 0;
    resetSplash();
    clearWaves();
    shift = target;
    render(0, 0.016);

    // Supporting reveals: title, facts. The picture is revealed by the ink filling.
    gsap.from(section.querySelectorAll('[data-reveal="head"] > *'), {
      y: 46,
      opacity: 0,
      duration: 0.9,
      ease: 'power3.out',
      stagger: 0.1,
      scrollTrigger: { trigger: section.querySelector('.project__head'), start: 'top 84%' }
    });
    gsap.from(section.querySelectorAll('[data-reveal="foot"] > *'), {
      y: 28,
      opacity: 0,
      duration: 0.8,
      ease: 'power3.out',
      stagger: 0.08,
      scrollTrigger: { trigger: section.querySelector('.project__details'), start: 'top 92%' }
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { ScrollTrigger.refresh(); });
    }
  }

  var sections = document.querySelectorAll('.project--synapse, .project--goldbrand, .project--digibrain, .project--kritamcp, .project--forgeledger');
  Array.prototype.forEach.call(sections, initProject);
})();
