/* Applies window.PORTFOLIO_CONTENT (generated from content.json at build time)
   to the static homepage before the scroll scenes initialise. Without content
   data, or without JS, the hand-authored HTML remains untouched. */
(function () {
  var data = window.PORTFOLIO_CONTENT;
  var Icons = window.PortfolioIcons;
  if (!data || !document.querySelector) return;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isExternal(href) {
    return /^(https?:)?\/\//i.test(String(href || '').trim());
  }

  function linkOpen(href) {
    return isExternal(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
  }

  function extSr(href) {
    return isExternal(href) ? '<span class="sr-only"> (opens in a new tab)</span>' : '';
  }

  function linkify(text) {
    var s = esc(text);
    s = s.replace(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, function (m) {
      return '<a href="mailto:' + m + '?subject=Hello%20Dr.%20Hassan">' + m + '</a>';
    });
    s = s.replace(/\b(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, function (m) {
      return '<a href="' + m + '" target="_blank" rel="noopener noreferrer">' + m + '</a>';
    });
    s = s.replace(/(^|[\s(])((?:github\.com|synapseems\.com\.ng|goldbrand\.com\.ng)\/[^\s<]*[^\s<.,;:!?)])/g, function (_, pre, url) {
      return pre + '<a href="https://' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>';
    });
    return s;
  }

  function setText(sel, value) {
    var el = document.querySelector(sel);
    if (el && value != null) el.textContent = value;
  }

  function icon(name, cls) {
    return Icons ? Icons.svg(name || 'globe', cls) : '';
  }

  /* ---- Projects ---------------------------------------------------------- */
  (data.projects || []).forEach(function (p) {
    var sec = document.querySelector('.project--' + p.id);
    if (!sec) return;

    var eyebrow = sec.querySelector('.project__eyebrow span');
    if (eyebrow && p.index) eyebrow.textContent = p.index;

    var title = sec.querySelector('.project__title');
    if (title) title.textContent = p.title || '';

    var lede = sec.querySelector('.project__lede');
    if (lede) lede.textContent = p.lede || '';

    var dds = sec.querySelectorAll('.project__facts dd');
    if (dds.length >= 3) {
      dds[0].textContent = p.role || '';
      dds[1].textContent = p.field || '';
      dds[2].textContent = p.year || '';
    }

    var link = sec.querySelector('.project__link');
    if (link) {
      var href = p.linkHref || '#';
      link.setAttribute('href', href);
      if (isExternal(href)) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      } else {
        link.removeAttribute('target');
        link.removeAttribute('rel');
      }
      var label = link.querySelector('.project__link-label');
      if (label) {
        var full = p.linkLabel || href;
        if (p.shortLabel) {
          label.innerHTML = '<span class="project__link-full">' + esc(full) +
            '</span><span class="project__link-short">' + esc(p.shortLabel) + '</span>';
        } else {
          label.textContent = full;
        }
      }
      var extHint = link.querySelector('.project__link-ext');
      if (isExternal(href)) {
        if (!extHint) {
          extHint = document.createElement('span');
          extHint.className = 'project__link-ext sr-only';
          link.appendChild(extHint);
        }
        extHint.textContent = ' (opens in a new tab)';
      } else if (extHint) {
        extHint.parentNode.removeChild(extHint);
      }
    }

    if (p.coverImage) {
      var media = sec.querySelector('.project__media');
      if (media) {
        media.innerHTML = '<img class="project__plate-img" src="' + esc(p.coverImage) + '" alt="' + esc((p.title || 'Project') + ' plate') + '" loading="lazy" decoding="async">';
      }
    }
  });

  /* ---- About ------------------------------------------------------------- */
  var about = data.about || {};
  setText('#about-title', about.title);
  var copy = document.querySelector('.about__copy');
  if (copy && Array.isArray(about.paragraphs)) {
    copy.innerHTML = about.paragraphs
      .filter(function (t) { return String(t || '').trim(); })
      .map(function (t) { return '<p>' + esc(t) + '</p>'; })
      .join('');
  }
  var portrait = document.querySelector('.about__portrait');
  if (portrait) {
    if (about.portrait) portrait.setAttribute('src', about.portrait);
    if (about.portraitAlt) portrait.setAttribute('alt', about.portraitAlt);
  }
  setText('.about__name', about.name);
  setText('.about__role', about.role);
  setText('.about__stamp', about.stamp);

  var facts = document.querySelector('.about__facts');
  if (facts && Array.isArray(about.facts)) {
    facts.innerHTML = about.facts.map(function (f) {
      var val = f.href
        ? '<a class="about__fact-link" href="' + esc(f.href) + '"' + linkOpen(f.href) + '>' + esc(f.value) + extSr(f.href) + '</a>'
        : esc(f.value);
      return '<div><dt>' + esc(f.label) + '</dt><dd>' + val + '</dd></div>';
    }).join('');
  }

  /* ---- FAQ --------------------------------------------------------------- */
  var faq = data.faq || {};
  setText('#faq-title', faq.title);
  setText('.faq__lede', faq.lede);
  var faqCta = document.querySelector('.faq__cta');
  if (faqCta && faq.ctaHref) {
    faqCta.setAttribute('href', faq.ctaHref);
    var faqCtaLabel = faqCta.querySelector('span');
    if (faqCtaLabel && faq.ctaLabel) faqCtaLabel.textContent = faq.ctaLabel;
  }
  var faqList = document.querySelector('.faq__list');
  if (faqList && Array.isArray(faq.items)) {
    faqList.innerHTML = faq.items.map(function (item, i) {
      return '<details class="faq__item" name="faq"' + (i === 0 ? ' open' : '') + '>' +
        '<summary class="faq__summary">' +
          '<span class="faq__q">' + esc(item.q) + '</span>' +
          '<span class="faq__icon" aria-hidden="true"></span>' +
        '</summary>' +
        '<div class="faq__answer"><p>' + linkify(item.a) + '</p></div>' +
      '</details>';
    }).join('');
  }

  /* ---- Links: About pills, footer socials, contact/footer copy ----------- */
  var links = data.links || {};
  var socials = Array.isArray(links.socials) ? links.socials : [];

  var aboutElsewhere = document.querySelector('.about__elsewhere');
  if (aboutElsewhere) {
    aboutElsewhere.innerHTML = '<span class="about__elsewhere-label">Elsewhere</span>' + socials.map(function (s) {
      return '<a class="social-link" href="' + esc(s.href) + '"' + linkOpen(s.href) + '>' +
        icon(s.icon, 'social-link__icon') +
        '<span>' + esc(s.label) + '</span>' + extSr(s.href) +
        '</a>';
    }).join('');
  }

  var footerSocial = document.querySelector('.site-footer__list--social');
  if (footerSocial) {
    var socialHtml = socials.map(function (s) {
      return '<li><a class="site-footer__link" href="' + esc(s.href) + '"' + linkOpen(s.href) + '>' +
        icon(s.icon, 'site-footer__icon') +
        '<span>' + esc(s.label) + '</span>' + extSr(s.href) +
        '</a></li>';
    }).join('');
    if (links.synapse && links.synapse.href) {
      var syn = links.synapse;
      socialHtml += '<li><a class="site-footer__link" href="' + esc(syn.href) + '"' + linkOpen(syn.href) + '>' +
        icon('globe', 'site-footer__icon') +
        '<span>' + esc(syn.label || 'Synapse EMS') + '</span>' +
        icon('ext', 'site-footer__ext') + extSr(syn.href) +
        '</a></li>';
    }
    footerSocial.innerHTML = socialHtml;
  }

  var contact = links.contact || {};
  setText('.site-footer__title', contact.title);
  setText('.site-footer__blurb', contact.blurb);
  setText('.site-footer__brand p', contact.tagline);

  var ctaPill = document.querySelector('.site-footer .cta-pill');
  if (ctaPill) {
    if (contact.buttonHref) ctaPill.setAttribute('href', contact.buttonHref);
    var ctaSpan = ctaPill.querySelector('span');
    if (ctaSpan && contact.buttonLabel) ctaSpan.textContent = contact.buttonLabel;
  }

  /* ---- Structured data: keep Person + FAQPage in step with the CMS ------ */
  var faqSchema = (faq.items || []).map(function (item) {
    return {
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a }
    };
  });
  var socialUrls = socials.map(function (s) { return s.href; }).filter(isExternal);

  Array.prototype.forEach.call(document.querySelectorAll('script[type="application/ld+json"]'), function (el) {
    try {
      var obj = JSON.parse(el.textContent);
      var graph = Array.isArray(obj['@graph']) ? obj['@graph'] : [obj];
      graph.forEach(function (node) {
        if (node && node['@type'] === 'FAQPage') node.mainEntity = faqSchema;
        if (node && node['@type'] === 'Person') {
          if (socialUrls.length) node.sameAs = socialUrls;
          if (contact.email) node.email = contact.email;
        }
      });
      el.textContent = JSON.stringify(obj, null, 2);
    } catch (err) {
      /* leave malformed schema untouched */
    }
  });
})();
