/* Site chrome: adaptive fixed navigation, mobile menu, FAQ accordion and
   quiet scroll reveals for the About, FAQ and contact sections. */
(function () {
  var doc = document;
  var root = doc.documentElement;
  var nav = doc.querySelector('.site-nav');
  var toggle = doc.querySelector('.site-nav__toggle');
  var toggleLabel = doc.querySelector('.site-nav__toggle-label');
  var menu = doc.querySelector('.site-nav__menu');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Mobile menu -------------------------------------------------------
  function setMenu(open) {
    if (!nav || !toggle) return;
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (toggleLabel) toggleLabel.textContent = open ? 'Close' : 'Menu';
  }

  if (nav && toggle && menu) {
    toggle.addEventListener('click', function () {
      setMenu(!nav.classList.contains('is-open'));
    });

    nav.addEventListener('click', function (e) {
      var link = e.target.closest ? e.target.closest('a') : null;
      if (link && nav.classList.contains('is-open')) setMenu(false);
    });

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        setMenu(false);
        toggle.focus();
      }
    });

    doc.addEventListener('click', function (e) {
      if (nav.classList.contains('is-open') && !nav.contains(e.target)) setMenu(false);
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 639 && nav.classList.contains('is-open')) setMenu(false);
    });
  }

  // ---- Smooth scrolling (Lenis) + smooth in-page anchors -----------------
  var lenis = null;
  if (window.Lenis && !reduce) {
    lenis = new window.Lenis({
      lerp: 0.09,
      wheelMultiplier: 0.95,
      smoothWheel: true,
      smoothKeyboard: true,
      syncTouch: false,
      autoRaf: false,
      autoResize: true
    });

    window.__lenis = lenis;

    lenis.on('scroll', function () {
      if (window.ScrollTrigger) window.ScrollTrigger.update();
      requestNav();
    });

    if (window.gsap && window.gsap.ticker) {
      window.gsap.ticker.add(function (time) {
        lenis.raf(time * 1000);
      });
      window.gsap.ticker.lagSmoothing(0);
    } else {
      var lenisFrame = function (time) {
        lenis.raf(time);
        window.requestAnimationFrame(lenisFrame);
      };
      window.requestAnimationFrame(lenisFrame);
    }
  }

  function easeOutExpo(t) {
    return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
  }

  // Gentle in-and-out curve for long returns up the page.
  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  doc.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (root.classList.contains('intro-active') || root.classList.contains('intro-arming')) return;
    var link = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!link) return;
    var hash = link.getAttribute('href');
    if (!hash || hash === '#') return;

    var target = null;
    try {
      target = doc.getElementById(decodeURIComponent(hash.slice(1)));
    } catch (err) {
      target = null;
    }
    if (!target) return;

    e.preventDefault();
    var isSkip = link.classList.contains('skip-link');
    var margin = parseFloat(window.getComputedStyle(target).scrollMarginTop) || 0;
    var top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - margin);

    if (lenis) {
      if (isSkip) {
        lenis.scrollTo(target, { immediate: true });
      } else {
        var limit = Math.max(0, doc.documentElement.scrollHeight - window.innerHeight);
        var destY = Math.min(top, limit);
        var dist = Math.abs(destY - window.scrollY);
        var goingUp = destY < window.scrollY - 4;
        var isProject = !!(target.classList && target.classList.contains('project'));
        if (isProject && goingUp) {
          // Footer project links: return up the page slowly with a soft start and finish.
          var upDuration = Math.min(4.2, Math.max(2.7, 2.1 + dist / 4500));
          lenis.scrollTo(target, { duration: upDuration, easing: easeInOutCubic });
        } else {
          var duration = Math.min(1.5, Math.max(0.65, 0.55 + dist / 6000));
          lenis.scrollTo(target, { duration: duration, easing: easeOutExpo });
        }
      }
    } else {
      window.scrollTo({ top: top, behavior: (reduce || isSkip) ? 'auto' : 'smooth' });
    }

    try {
      window.history.replaceState(null, '', hash);
    } catch (err) {}

    if (isSkip) {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  });

  // ---- Nav tone and active section --------------------------------------
  var zones = Array.prototype.slice.call(doc.querySelectorAll('[data-nav-tone]'));
  var links = Array.prototype.slice.call(doc.querySelectorAll('.site-nav__link'));
  var hero = doc.querySelector('.hero');
  var paper = doc.querySelector('.hero__paper');
  var ticking = false;

  function updateNav() {
    ticking = false;
    if (!nav) return;

    var probe = nav.offsetHeight * 0.5;
    var activeProbe = nav.offsetHeight + window.innerHeight * 0.25;
    var tone = 'light';
    var active = '';

    // The hero split decides the tone for the first screen: light over paper,
    // dark once the slate lower half or a dark section scrolls under the bar.
    if (hero && paper) {
      var pr = paper.getBoundingClientRect();
      var hr = hero.getBoundingClientRect();
      if (hr.top <= probe && hr.bottom > probe) {
        tone = pr.bottom > probe ? 'light' : 'dark';
      }
    }

    // Tone follows whatever sits directly behind the bar.
    for (var i = 0; i < zones.length; i++) {
      var r = zones[i].getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) {
        tone = zones[i].getAttribute('data-nav-tone') || 'light';
      }
    }

    // The active link follows the section leading the viewport, so an anchor
    // jump marks its target even when the bar still overlaps the section above.
    for (var k = 0; k < zones.length; k++) {
      var ar = zones[k].getBoundingClientRect();
      if (ar.top <= activeProbe && ar.bottom > activeProbe) {
        active = zones[k].getAttribute('data-nav-section') || '';
      }
    }

    nav.setAttribute('data-tone', tone);
    nav.classList.toggle('is-scrolled', window.scrollY > 24);

    for (var j = 0; j < links.length; j++) {
      if (links[j].getAttribute('data-nav') === active) {
        links[j].setAttribute('aria-current', 'location');
      } else {
        links[j].removeAttribute('aria-current');
      }
    }
  }

  function requestNav() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(updateNav);
  }

  if (nav) {
    window.addEventListener('scroll', requestNav, { passive: true });
    window.addEventListener('resize', requestNav);
    updateNav();
    if (window.ScrollTrigger && window.ScrollTrigger.addEventListener) {
      window.ScrollTrigger.addEventListener('refresh', updateNav);
    }
  }

  // ---- FAQ accordion: one answer open at a time --------------------------
  var faqItems = Array.prototype.slice.call(doc.querySelectorAll('.faq__item'));
  faqItems.forEach(function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      faqItems.forEach(function (other) {
        if (other !== item && other.open) other.open = false;
      });
    });
  });

  // ---- Quiet reveals for the lower sections ------------------------------
  var reveals = Array.prototype.slice.call(doc.querySelectorAll('.reveal-up'));
  if (reveals.length && !reduce && 'IntersectionObserver' in window) {
    root.classList.add('reveal-ready');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-inview');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  }
})();
