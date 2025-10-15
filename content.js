// content.js
(function () {
  // Normalize incoming href-like strings to absolute https://web.facebook.com/... or null
  function normalizeUrl(href) {
    if (!href || typeof href !== 'string') return null;
    href = href.trim();

    // ignore javascript/mailto/tel/fragments
    if (href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('#')) return null;

    // If relative path starting with '/', treat as web.facebook.com path
    if (href.startsWith('/')) {
      // ignore root-only slash
      if (href === '/') return null;
      return 'https://web.facebook.com' + href;
    }

    // If it's already a URL-like string, try to build a URL
    try {
      const u = new URL(href, 'https://web.facebook.com');
      // If facebook domain, convert to web.facebook.com form (preserve path)
      if (u.hostname.endsWith('facebook.com') || u.hostname === 'fb.me' || u.hostname === 'm.facebook.com') {
        return 'https://web.facebook.com' + u.pathname + (u.search || '');
      }
    } catch (e) {
      return null;
    }

    return null;
  }

  // Check whether a normalized URL is ONE of:
  // 1) https://web.facebook.com/<pageName>/  (single path segment only)
  // 2) https://web.facebook.com/profile.php?id=<digits>
  function isAllowedFbPageLink(normalizedUrl) {
    if (!normalizedUrl) return false;
    try {
      const u = new URL(normalizedUrl);
      if (!u.hostname.includes('facebook.com')) return false;

      const pathname = u.pathname || '/';

      // Pattern: profile.php?id=NUMBER
      if (pathname.toLowerCase().endsWith('profile.php')) {
        const id = u.searchParams.get('id');
        if (id && /^\d+$/.test(id)) return true;
        return false;
      }

      // Single-segment page handle only (no additional segments)
      const trimmed = pathname.replace(/^\/+|\/+$/g, ''); // e.g. "SpotlightEventsExhibition"
      if (!trimmed) return false;
      if (trimmed.includes('/')) return false; // extra segments -> reject

      // Extra blacklist entries (case-insensitive) the user requested to always exclude
      const userBlacklist = ['language', 'lighting', 'auto', 'different', 'deep', 'share', 'policies', 'l.php'];
      if (userBlacklist.includes(trimmed.toLowerCase())) return false;

      // General blacklist of common non-page handles
      const blacklist = ['pages', 'groups', 'events', 'watch', 'photos', 'videos', 'posts', 'permalink.php', 'story.php', 'marketplace', 'people', 'help', 'settings', 'terms'];
      if (blacklist.includes(trimmed.toLowerCase())) return false;

      // Accept reasonable handles: letters, numbers, dot, dash, underscore (min length 3)
      if (/^[A-Za-z0-9._\-]{3,}$/.test(trimmed)) return true;

      return false;
    } catch (e) {
      return false;
    }
  }

  function collectFacebookLinks() {
    const urls = new Map();

    const addIfAllowed = (rawHref, text, snippet) => {
      const norm = normalizeUrl(rawHref);
      if (!norm) return;
      const normNoHash = norm.split('#')[0];

      if (!isAllowedFbPageLink(normNoHash)) return;

      try {
        const u = new URL(normNoHash);
        let canonical;
        if (u.pathname.toLowerCase().endsWith('profile.php')) {
          const id = u.searchParams.get('id') || '';
          canonical = `https://web.facebook.com/profile.php?id=${id}`;
        } else {
          const seg = u.pathname.replace(/^\/+|\/+$/g, '');
          canonical = `https://web.facebook.com/${seg}/`;
        }
        if (!urls.has(canonical)) {
          urls.set(canonical, { url: canonical, text: text || '', snippet: snippet || '' });
        }
      } catch (e) {
        if (!urls.has(normNoHash)) urls.set(normNoHash, { url: normNoHash, text: text || '', snippet: snippet || '' });
      }
    };

    // scan anchors
    document.querySelectorAll('a').forEach(a => {
      const href = a.getAttribute('href') || a.href || '';
      addIfAllowed(href, a.innerText || a.getAttribute('aria-label') || '', a.outerHTML.slice(0, 300));
    });

    // scan common data attributes
    const dataAttrs = ['data-href', 'data-lynx-uri', 'data-link-to', 'data-gt'];
    dataAttrs.forEach(attr => {
      document.querySelectorAll(`[${attr}]`).forEach(el => {
        const raw = el.getAttribute(attr);
        if (!raw) return;
        let maybe = null;
        const httpIndex = raw.indexOf('http');
        if (httpIndex !== -1) {
          maybe = raw.slice(httpIndex).split(/["' ]/)[0];
        } else {
          const s = raw.trim();
          if (s.startsWith('/')) maybe = s.split(/["' ]/)[0];
        }
        addIfAllowed(maybe, el.innerText || el.getAttribute('aria-label') || '', el.outerHTML.slice(0, 300));
      });
    });

    // role="link" elements
    document.querySelectorAll('[role="link"]').forEach(el => {
      const href = el.getAttribute('href') || el.getAttribute('data-href') || (el.dataset && (el.dataset.href || el.dataset.linkTo)) || '';
      addIfAllowed(href, el.innerText || el.getAttribute('aria-label') || '', el.outerHTML.slice(0, 300));
    });

    // text-based finds for profile.php?id=... and simple handles (fallback)
    const bodyText = document.body && document.body.innerText;
    if (bodyText) {
      const reProfile = /profile\.php\?id=(\d{4,})/g;
      let m;
      while ((m = reProfile.exec(bodyText)) !== null) {
        addIfAllowed(`https://web.facebook.com/profile.php?id=${m[1]}`, 'found-in-text', 'found-in-text');
      }
      const reHandle = /(?:https?:\/\/(?:www\.)?(?:m\.)?facebook\.com\/|\/)([A-Za-z0-9._\-]{3,})\/?/g;
      while ((m = reHandle.exec(bodyText)) !== null) {
        addIfAllowed('/' + m[1], 'found-in-text', 'found-in-text');
      }
    }

    return Array.from(urls.values()).filter(Boolean);
  }

  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.action === 'GET_FB_LINKS') {
      try {
        const links = collectFacebookLinks();
        sendResponse({ ok: true, links });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
      return true;
    }
  });

  // store last scan for debugging
  try {
    window._fbPageCollectorLastScan = collectFacebookLinks();
  } catch (e) {}
})();
