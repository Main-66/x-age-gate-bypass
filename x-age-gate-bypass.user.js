// ==UserScript==
// @name         X (Twitter) Server-Side Age-Gate Bypass
// @namespace    https://github.com/Main-66/x-age-gate-bypass
// @version      2.1.6
// @description  Bypass server-stripped EU/UK age-restricted posts and sensitive tombstones on X (Twitter) without a VPN or ID verification using the public FxTwitter API (with VxTwitter fallback on NOT_FOUND). Default: unlock button below the tweet. Auto-unlock: replaces the tombstone in place. Unlocked cards are media-only by default (toggle from the userscript menu).
// @author       Main-66
// @license      MIT
// @homepageURL  https://github.com/Main-66/x-age-gate-bypass
// @supportURL   https://github.com/Main-66/x-age-gate-bypass/issues
// @downloadURL  https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js
// @updateURL    https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @icon         https://abs.twimg.com/responsive-web/client-web/icon-ios.77d25eba.png
// @connect      api.fxtwitter.com
// @connect      api.vxtwitter.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const AUTO_UNLOCK_KEY = 'xfx_auto_unlock';
  const MEDIA_ONLY_KEY = 'xfx_media_only';
  let autoUnlock = GM_getValue(AUTO_UNLOCK_KEY, false);
  let mediaOnly = GM_getValue(MEDIA_ONLY_KEY, true);
  let menuId = null;
  let mediaMenuId = null;

  const GATE_REGEX = /age-restricted|verify your age|age verification|adult content|sensitive content|content warning|date of birth|before you view|isn't available|not available in your|age restricted/i;
  const TWEET_URL_REGEX = /\/status\/(\d+)/;
  const ACTION_LABEL_REGEX = /^(reply|like|repost|retweet|bookmark|share|quote|more|view post|copy link)/i;

  // cell -> { tweetId, el (button or card), tombstone (or null) }
  const cellState = new WeakMap();
  const fetchCache = new Map();

  const log = (...a) => console.log('[X-AgeGate]', ...a);

  // ---------- Fetch ----------
  const makeFetchError = (message, status) => {
    const err = new Error(message);
    err.status = status;
    return err;
  };

  const fetchJson = (url) =>
    new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers: { Accept: 'application/json' },
        timeout: 15000,
        onload: (res) => {
          try {
            resolve({ status: res.status, data: JSON.parse(res.responseText) });
          } catch {
            reject(makeFetchError('Failed to parse API response', res.status));
          }
        },
        onerror: () =>
          reject(makeFetchError('Network request blocked — check @connect and Tampermonkey "Site Access"', 0)),
        ontimeout: () => reject(makeFetchError('Request timed out', 'TIMEOUT')),
      });
    });

  const fetchFxTweetRaw = async (tweetId) => {
    const { status, data } = await fetchJson(`https://api.fxtwitter.com/status/${tweetId}`);
    if (data?.code === 200 && data?.tweet) return data.tweet;
    throw makeFetchError(data?.message || `HTTP ${status}`, status || data?.code);
  };

  // VxTwitter uses a different JSON shape; normalize it to the FxTwitter
  // shape buildTweetCard expects so the mirror can act as a fallback.
  const normalizeVxTweet = (data) => {
    if (!data || typeof data !== 'object') return null;
    if (data.tweet) return data.tweet;
    if (!data.tweetID && !data.user_screen_name) return null;
    const mediaAll =
      Array.isArray(data.media_extended) && data.media_extended.length
        ? data.media_extended
            .map((m) => ({
              type: m.type === 'image' ? 'photo' : m.type === 'animated_gif' ? 'gif' : m.type,
              url: m.url,
            }))
            .filter((m) => m.url)
        : (data.mediaURLs || []).map((url) => ({
            type: /\.mp4(\?|$)/i.test(url) ? 'video' : 'photo',
            url,
          }));
    return {
      id: String(data.tweetID || data.id || ''),
      text: data.text || '',
      author: {
        name: data.user_name || 'User',
        screen_name: data.user_screen_name || 'unknown',
        avatar_url: data.user_profile_image_url || '',
      },
      media: { all: mediaAll },
      quote: data.qrt ? normalizeVxTweet(data.qrt) : null,
    };
  };

  const fetchVxTweetRaw = async (tweetId) => {
    const { status, data } = await fetchJson(`https://api.vxtwitter.com/status/${tweetId}`);
    const tweet = normalizeVxTweet(data);
    if (tweet?.id) return tweet;
    throw makeFetchError(data?.message || data?.error || 'NOT_FOUND', status === 200 ? 404 : status);
  };

  const waitWithCountdown = async (ms, onWait) => {
    const deadline = Date.now() + ms;
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      if (onWait) onWait(Math.ceil(remaining / 1000));
      await new Promise((r) => setTimeout(r, Math.min(250, remaining)));
    }
    if (onWait) onWait(0);
  };

  const fetchFxTweetWithRetry = async (tweetId, onRetryWait) => {
    try {
      return await fetchFxTweetRaw(tweetId);
    } catch (err) {
      // Some tweets FxTwitter consistently NOT_FOUNDs while the VxTwitter
      // mirror resolves them right away (FxTwitter can also 401/403/5xx
      // depending on client). Try the mirror before waiting.
      try {
        const tweet = await fetchVxTweetRaw(tweetId);
        log('FxTwitter failed, using VxTwitter fallback', tweetId, err.status, err.message);
        return tweet;
      } catch {
        // Fall through to the delayed FxTwitter retry below.
      }
      // Cold FxTwitter IDs can also succeed once FxTwitter caches the tweet.
      await waitWithCountdown(2500, onRetryWait);
      try {
        return await fetchFxTweetRaw(tweetId);
      } catch (secondErr) {
        try {
          return await fetchVxTweetRaw(tweetId);
        } catch {
          throw secondErr;
        }
      }
    }
  };

  // Cap concurrent Fx/Vx fetch sequences so auto-unlock bursts don't flood
  // the APIs (which can slow or rate-limit every request).
  const MAX_CONCURRENT_FETCHES = 3;
  let activeFetches = 0;
  const fetchWaiters = [];
  const acquireFetchSlot = () => {
    if (activeFetches < MAX_CONCURRENT_FETCHES) {
      activeFetches++;
      return Promise.resolve();
    }
    return new Promise((resolve) => fetchWaiters.push(resolve));
  };
  const releaseFetchSlot = () => {
    const next = fetchWaiters.shift();
    if (next) next(); // slot transfers to the waiter, count unchanged
    else activeFetches--;
  };

  // Cache in-flight/successful fetches only. Failures are evicted at once so
  // "Click to retry" makes a fresh request instead of replaying the error for 60s.
  const fetchFxTweet = (tweetId, onRetryWait) => {
    if (fetchCache.has(tweetId)) return fetchCache.get(tweetId);
    let p;
    p = (async () => {
      await acquireFetchSlot();
      try {
        const tweet = await fetchFxTweetWithRetry(tweetId, onRetryWait);
        setTimeout(() => {
          if (fetchCache.get(tweetId) === p) fetchCache.delete(tweetId);
        }, 60_000);
        return tweet;
      } catch (err) {
        if (fetchCache.get(tweetId) === p) fetchCache.delete(tweetId);
        throw err;
      } finally {
        releaseFetchSlot();
      }
    })();
    fetchCache.set(tweetId, p);
    return p;
  };

  const formatFetchError = (err, tweetId) => {
    if (err.status === 404) {
      return `NOT_FOUND (404) · id ${tweetId} — deleted, protected, or not cached yet`;
    }
    return err.message || 'Fetch failed';
  };

  // ---------- Extract Tweet ID (Aggressive Fallbacks) ----------
  const extractTweetId = (node) => {
    const cell =
      node.closest('[data-testid="cellInnerDiv"]') ||
      node.closest('article') ||
      node;

    // 1. Timestamp link first: the main tweet's <time> sits in its own status
    //    link and comes before quoted/reply embeds, so they can't steal the ID.
    const timeLink = cell.querySelector('time')?.closest('a[href*="/status/"]');
    const timeMatch = (timeLink?.getAttribute('href') || '').match(TWEET_URL_REGEX);
    if (timeMatch) return timeMatch[1];

    // 2. Look for standard links
    for (const a of cell.querySelectorAll('a[href*="/status/"]')) {
      const m = (a.getAttribute('href') || '').match(TWEET_URL_REGEX);
      if (m) return m[1];
    }

    // 3. Check the current URL (if we are on a single post page)
    const urlMatch = location.pathname.match(TWEET_URL_REGEX);
    if (urlMatch) return urlMatch[1];

    // 4. Fallback: Search the cell's outer HTML for any hidden /status/12345 pattern
    const htmlMatch = cell.outerHTML.match(TWEET_URL_REGEX);
    if (htmlMatch) return htmlMatch[1];

    return null;
  };

  // ---------- Structural detector (never hide these) ----------
  const hasStructural = (el) => {
    for (const b of el.querySelectorAll('button[aria-label], [role="button"][aria-label]')) {
      if (ACTION_LABEL_REGEX.test(b.getAttribute('aria-label') || '')) return true;
    }
    if (el.querySelector('[data-testid="User-Name"]')) return true;
    if (el.querySelector('[data-testid^="UserAvatar-Container"]')) return true;
    return false;
  };

  const findTombstoneContainer = (cell) => {
    const candidates = [];
    for (const el of cell.querySelectorAll('*')) {
      if (GATE_REGEX.test(el.textContent || '')) candidates.push(el);
    }
    if (candidates.length === 0) return null;

    const deepest = candidates[candidates.length - 1];
    const boundary = cell.closest('article') || cell;
    let el = deepest;

    while (el.parentElement && el.parentElement !== boundary && el.parentElement !== cell) {
      const parent = el.parentElement;
      if (parent === boundary || parent === cell) break;
      if (hasStructural(parent) && !hasStructural(el)) break;
      el = parent;
    }

    if (el === boundary || el === cell) return null;
    return el;
  };

  // ---------- Rendering ----------
  const hasRenderableMedia = (tweet) =>
    Array.isArray(tweet?.media?.all) &&
    tweet.media.all.some(
      (m) => m?.url && (m.type === 'photo' || m.type === 'video' || m.type === 'gif'),
    );

  const renderMediaList = (container, mediaList, compact = false) => {
    if (!Array.isArray(mediaList) || mediaList.length === 0) return;
    const grid = document.createElement('div');
    grid.style.cssText =
      `display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:${compact ? 0 : 10}px;`;

    for (const m of mediaList) {
      if (m.type === 'photo') {
        const link = document.createElement('a');
        link.href = m.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';

        const img = document.createElement('img');
        img.src = m.url;
        img.loading = 'lazy';
        img.style.cssText =
          'width:100%;max-height:550px;object-fit:contain;border-radius:10px;background:#000;display:block;';
        link.appendChild(img);
        grid.appendChild(link);
      } else if (m.type === 'video' || m.type === 'gif') {
        const vid = document.createElement('video');
        vid.src = m.url;
        vid.controls = true;
        vid.preload = 'metadata';
        vid.loop = m.type === 'gif';
        vid.style.cssText =
          'width:100%;max-height:550px;border-radius:10px;background:#000;display:block;';
        grid.appendChild(vid);
      }
    }
    if (grid.children.length) container.appendChild(grid);
  };

  const buildTweetCard = (tweet, isQuote = false) => {
    const card = document.createElement('div');
    card.dataset.xAgegate = '1';
    card.dataset.tweetId = String(tweet.id);
    card.style.cssText = isQuote
      ? 'padding:12px;border:1px solid #2f3336;border-radius:10px;background:#000;color:#e7e9ea;margin-top:10px;'
      : 'padding:14px;border:1px solid #1d9bf0;border-radius:12px;background:#16181c;color:#e7e9ea;font-family:system-ui,-apple-system,BlinkMacSystemFont,sans-serif;margin:10px 0;';

    const hasMedia = hasRenderableMedia(tweet);
    const quoteHasMedia = !isQuote && tweet.quote ? hasRenderableMedia(tweet.quote) : false;
    // Media-only hides author/text when this post (or its quote) has media to
    // show; text-only posts fall back to text so the card is never blank.
    const showTextHeader = !mediaOnly || (!hasMedia && !quoteHasMedia);

    if (showTextHeader) {
      const header = document.createElement('div');
      header.style.cssText = 'font-size:13px;color:#71767b;margin-bottom:8px;';

      const authorStrong = document.createElement('strong');
      authorStrong.style.color = '#e7e9ea';
      authorStrong.textContent = `${tweet.author?.name || 'User'} (@${tweet.author?.screen_name || 'unknown'})`;

      header.textContent = isQuote ? '💬 Quoted: ' : '🔓 ';
      header.appendChild(authorStrong);
      card.appendChild(header);

      if (tweet.text) {
        const textEl = document.createElement('div');
        textEl.style.cssText =
          'white-space:pre-wrap;font-size:15px;line-height:1.45;color:#e7e9ea;word-break:break-word;';
        textEl.textContent = tweet.text;
        card.appendChild(textEl);
      }
    }

    renderMediaList(card, tweet.media?.all, mediaOnly && hasMedia);
    if (tweet.quote && !isQuote) {
      // In media-only mode, skip a text-only quote when media already shown.
      if (!(mediaOnly && hasMedia && !quoteHasMedia)) {
        card.appendChild(buildTweetCard(tweet.quote, true));
      }
    }

    return card;
  };

  // ---------- Unlock ----------
  const unlockTarget = async (btn, tweetId, cell) => {
    if (!btn.isConnected || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '⏳ Fetching from api.fxtwitter.com…';
    try {
      const tweet = await fetchFxTweet(tweetId, (seconds) => {
        if (!btn.isConnected) return;
        btn.textContent =
          seconds > 0
            ? `⏳ Not cached yet — retrying in ${seconds}s…`
            : '⏳ Fetching from api.fxtwitter.com…';
      });
      const card = buildTweetCard(tweet);
      btn.replaceWith(card);
      const state = cellState.get(cell);
      if (state) state.el = card;
    } catch (err) {
      btn.disabled = false;
      btn.textContent = `❌ ${formatFetchError(err, tweetId)} — Click to retry`;
      log('Unlock failed', tweetId, err.status, err.message);
    }
  };

  const createUnlockButton = (tweetId, cell) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.xAgegate = '1';
    btn.dataset.tweetId = tweetId;
    btn.textContent = `🔓 Unlock Tweet`;
    btn.style.cssText =
      'display:block;margin:10px auto;padding:8px 16px;border-radius:999px;border:1px solid #1d9bf0;background:#1d9bf0;color:#fff;cursor:pointer;font-weight:700;font-size:13px;z-index:9999;max-width:100%;';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      unlockTarget(btn, tweetId, cell);
    });
    return btn;
  };

  // ---------- Injection (mode-dependent) ----------
  const injectUnlock = (cell, tweetId) => {
    // FINAL SAFEGUARD: If this container or any child already has our button, abort.
    if (cell.querySelector('[data-x-agegate="1"]')) return;

    const btn = createUnlockButton(tweetId, cell);

    if (autoUnlock) {
      const tombstone = findTombstoneContainer(cell);
      if (tombstone && tombstone.parentElement) {
        tombstone.parentElement.insertBefore(btn, tombstone);
        tombstone.style.display = 'none';
      } else {
        cell.appendChild(btn);
      }
      cellState.set(cell, { tweetId, el: btn, tombstone: tombstone || null });
      setTimeout(() => unlockTarget(btn, tweetId, cell), 150);
    } else {
      cell.appendChild(btn);
      cellState.set(cell, { tweetId, el: btn, tombstone: null });
    }
  };

  // ---------- Profile Age-Gate Handler ----------
  const checkProfileGate = () => {
    const pathParts = location.pathname.split('/').filter(Boolean);
    if (pathParts.length !== 1) return; 
    const username = pathParts[0];
    
    if (['home', 'explore', 'notifications', 'messages', 'settings', 'i'].includes(username)) return;

    const primaryCol = document.querySelector('[data-testid="primaryColumn"]');
    if (!primaryCol) return;

    const isProfileGate = Array.from(primaryCol.querySelectorAll('h1, h2, div')).some(
      (el) => el.textContent.trim() === 'Age-restricted account'
    );
    if (!isProfileGate) return;

    if (primaryCol.querySelector('[data-x-agegate-profile="1"]')) return;

    const btn = document.createElement('a');
    btn.href = `https://fixupx.com/${username}`;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';
    btn.dataset.xAgegateProfile = '1';
    btn.textContent = `🔓 View Profile on FixupX`;
    btn.style.cssText = 'display:inline-block;margin:20px auto;padding:10px 20px;border-radius:999px;border:1px solid #1d9bf0;background:#1d9bf0;color:#fff;text-decoration:none;cursor:pointer;font-weight:700;font-size:15px;text-align:center;';

    const wrapper = document.createElement('div');
    wrapper.style.textAlign = 'center';
    wrapper.appendChild(btn);
    
    const heading = Array.from(primaryCol.querySelectorAll('h1, h2, span')).find(el => el.textContent === 'Age-restricted account');
    if (heading) {
        const container = heading.closest('div[dir="ltr"]')?.parentElement || heading.parentElement;
        container.appendChild(wrapper);
    } else {
        primaryCol.appendChild(wrapper);
    }
  };

  // ---------- Ultimate Robust Scanner ----------
  // Throttle observer-driven scans: X mutates constantly while scrolling, so
  // coalesce bursts into at most one scan per 600ms (direct calls such as the
  // 3s safety interval and the Scan Now menu command bypass the throttle).
  let lastScanAt = 0;
  let scanTimer = null;
  const requestScan = () => {
    if (scanTimer) return;
    const wait = Math.max(0, 600 - (Date.now() - lastScanAt));
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanDOM();
    }, wait);
  };

  // Keep only innermost candidates: a candidate is outer iff it is an
  // ancestor of another candidate. Walking parent chains is O(depth) per
  // cell, unlike the old O(n^2) pairwise contains() filter.
  const dedupeInnermost = (cells) => {
    const unique = [...new Set(cells)];
    const candidateSet = new Set(unique);
    const outer = new Set();
    for (const cell of unique) {
      let p = cell.parentElement;
      while (p) {
        if (candidateSet.has(p)) outer.add(p);
        p = p.parentElement;
      }
    }
    return unique.filter((c) => !outer.has(c));
  };

  const scanDOM = () => {
    if (document.visibilityState === 'hidden') return;
    lastScanAt = Date.now();

    checkProfileGate();

    // 1. Gather standard containers
    let cells = Array.from(document.querySelectorAll(
      '[data-testid="cellInnerDiv"], article, [role="alert"], [data-testid="tweet"]'
    ));

    // 2. Fallback text search, scoped to the primary column (tweets live
    //    there; this skips the sidebar/nav subtrees entirely).
    const sweepRoot = document.querySelector('[data-testid="primaryColumn"]') || document.body;
    const allTextNodes = sweepRoot.querySelectorAll('div, span');
    const fallbackContainers = new Set();
    for (const el of allTextNodes) {
      if (el.children.length > 3) continue;
      const text = el.textContent || '';
      if (GATE_REGEX.test(text)) {
        if (el.closest('[data-x-agegate="1"]')) continue; // already our UI
        let container = el;
        while (container.parentElement && container.parentElement.tagName !== 'BODY') {
          if (container.matches('[data-testid="cellInnerDiv"], article, [role="alert"], [data-testid="tweet"]')) {
            break;
          }
          container = container.parentElement;
        }
        if (container === document.body) {
          container = el.parentElement?.parentElement;
        }
        if (container && !fallbackContainers.has(container)) {
          fallbackContainers.add(container);
          cells.push(container);
        }
      }
    }

    // 3. Deduplicate nested containers (keep only the innermost specific container)
    cells = dedupeInnermost(cells);

    for (const cell of cells) {
      const state = cellState.get(cell);
      if (state) {
        const currentId = extractTweetId(cell);
        
        // Cleanup logic
        if ((currentId && currentId !== state.tweetId) || !cell.contains(state.el)) {
          if (state.el.isConnected) state.el.remove();
          if (state.tombstone && state.tombstone.isConnected) {
            state.tombstone.style.display = '';
          }
          cellState.delete(cell);
        } else {
          if (state.tombstone && cell.contains(state.tombstone) && state.tombstone.style.display !== 'none') {
            state.tombstone.style.display = 'none';
          }
          continue;
        }
      }

      // Safeguard: skip if this cell or any child already has our UI
      if (cell.querySelector('[data-x-agegate="1"]')) continue;

      if (!GATE_REGEX.test(cell.textContent || '')) continue;
      
      const tweetId = extractTweetId(cell);
      if (!tweetId) continue;

      injectUnlock(cell, tweetId);
    }
  };

  // ---------- Menu ----------
  const refreshMenu = () => {
    if (typeof GM_registerMenuCommand === 'undefined') return;
    if (menuId !== null && typeof GM_unregisterMenuCommand !== 'undefined') {
      try { GM_unregisterMenuCommand(menuId); } catch {}
    }
    menuId = GM_registerMenuCommand(
      `${autoUnlock ? '✅' : '❌'} Auto-Unlock Tombstones`,
      () => {
        autoUnlock = !autoUnlock;
        GM_setValue(AUTO_UNLOCK_KEY, autoUnlock);
        refreshMenu();
        log('autoUnlock =', autoUnlock, '→ placement:', autoUnlock ? 'in-place' : 'below');
      }
    );
  };

  const refreshMediaMenu = () => {
    if (typeof GM_registerMenuCommand === 'undefined') return;
    if (mediaMenuId !== null && typeof GM_unregisterMenuCommand !== 'undefined') {
      try { GM_unregisterMenuCommand(mediaMenuId); } catch {}
    }
    mediaMenuId = GM_registerMenuCommand(
      `${mediaOnly ? '✅' : '❌'} Media Only (hide text)`,
      () => {
        mediaOnly = !mediaOnly;
        GM_setValue(MEDIA_ONLY_KEY, mediaOnly);
        refreshMediaMenu();
        log('mediaOnly =', mediaOnly, '— applies to newly unlocked posts');
      }
    );
  };

  const setupMenu = () => {
    if (typeof GM_registerMenuCommand === 'undefined') return;
    refreshMenu();
    refreshMediaMenu();
    GM_registerMenuCommand('🔓 Force-Unlock Current Post URL', async () => {
      const m = location.pathname.match(TWEET_URL_REGEX);
      if (!m) {
        alert('Navigate to a specific post URL (x.com/user/status/12345…) first.');
        return;
      }
      try {
        const tweet = await fetchFxTweet(m[1]);
        const target =
          document.querySelector('[data-testid="primaryColumn"]') || document.body;
        target.prepend(buildTweetCard(tweet));
      } catch (err) {
        alert('FxTwitter could not load this post: ' + err.message);
      }
    });
    GM_registerMenuCommand('🔍 Scan Now', scanDOM);
  };

  // ---------- SPA navigation ----------
  let lastUrl = location.href;
  const onNav = () => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    log('Navigation →', lastUrl);
    setTimeout(requestScan, 400);
    setTimeout(requestScan, 1200);
  };

  const hookHistory = () => {
    for (const name of ['pushState', 'replaceState']) {
      const orig = history[name];
      history[name] = function (...args) {
        const ret = orig.apply(this, args);
        onNav();
        return ret;
      };
    }
    window.addEventListener('popstate', onNav);
  };

  // ---------- Init ----------
  const init = () => {
    log('Initializing — mode:', autoUnlock ? 'in-place' : 'below', '| mediaOnly:', mediaOnly);
    hookHistory();
    setupMenu();

    new MutationObserver(requestScan).observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') requestScan();
    });

    setInterval(scanDOM, 3000);
    scanDOM();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();