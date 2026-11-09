// ==UserScript==
// @name         X (Twitter) Server-Side Age-Gate Bypass
// @namespace    https://github.com/Main-66/x-age-gate-bypass
// @version      2.1.1
// @description  Bypass server-stripped EU/UK age-restricted posts and sensitive tombstones on X (Twitter) without a VPN or ID verification using the public FxTwitter API. Default: unlock button below the tweet. Auto-unlock: replaces the tombstone in place.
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
  let autoUnlock = GM_getValue(AUTO_UNLOCK_KEY, false);
  let menuId = null;

  const GATE_REGEX = /age-restricted|verify your age|age verification|adult content|sensitive content|content warning|date of birth|before you view|isn't available|not available in your|age restricted/i;
  const TWEET_URL_REGEX = /\/status\/(\d+)/;
  const ACTION_LABEL_REGEX = /^(reply|like|repost|retweet|bookmark|share|quote|more|view post|copy link)/i;

  // cell -> { tweetId, el (button or card), tombstone (or null) }
  const cellState = new WeakMap();
  const fetchCache = new Map();

  const log = (...a) => console.log('[X-AgeGate]', ...a);

  // ---------- Fetch ----------
  const fetchFxTweetRaw = (tweetId) =>
    new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url: `https://api.fxtwitter.com/status/${tweetId}`,
        headers: { Accept: 'application/json' },
        timeout: 15000,
        onload: (res) => {
          try {
            const data = JSON.parse(res.responseText);
            if (data?.code === 200 && data?.tweet) resolve(data.tweet);
            else reject(new Error(data?.message || 'Post unavailable or private'));
          } catch {
            reject(new Error('Failed to parse API response'));
          }
        },
        onerror: () =>
          reject(new Error('Network request blocked — check @connect and Tampermonkey "Site Access"')),
        ontimeout: () => reject(new Error('Request timed out')),
      });
    });

  const fetchFxTweet = (tweetId) => {
    if (fetchCache.has(tweetId)) return fetchCache.get(tweetId);
    const p = fetchFxTweetRaw(tweetId).finally(() => {
      setTimeout(() => fetchCache.delete(tweetId), 60_000);
    });
    fetchCache.set(tweetId, p);
    return p;
  };

  // ---------- Extract Tweet ID (Aggressive Fallbacks) ----------
  const extractTweetId = (node) => {
    const cell =
      node.closest('[data-testid="cellInnerDiv"]') ||
      node.closest('article') ||
      node;

    // 1. Look for standard links
    for (const a of cell.querySelectorAll('a[href*="/status/"]')) {
      const m = (a.getAttribute('href') || '').match(TWEET_URL_REGEX);
      if (m) return m[1];
    }

    // 2. Check the current URL (if we are on a single post page)
    const urlMatch = location.pathname.match(TWEET_URL_REGEX);
    if (urlMatch) return urlMatch[1];

    // 3. Fallback: Search the cell's outer HTML for any hidden /status/12345 pattern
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
  const renderMediaList = (container, mediaList) => {
    if (!Array.isArray(mediaList) || mediaList.length === 0) return;
    const grid = document.createElement('div');
    grid.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:10px;';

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

    renderMediaList(card, tweet.media?.all);
    if (tweet.quote && !isQuote) card.appendChild(buildTweetCard(tweet.quote, true));

    return card;
  };

  // ---------- Unlock ----------
  const unlockTarget = async (btn, tweetId, cell) => {
    if (!btn.isConnected || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '⏳ Fetching from api.fxtwitter.com…';
    try {
      const tweet = await fetchFxTweet(tweetId);
      const card = buildTweetCard(tweet);
      btn.replaceWith(card);
      const state = cellState.get(cell);
      if (state) state.el = card;
    } catch (err) {
      btn.disabled = false;
      btn.textContent = `❌ ${err.message} — Click to retry`;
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
  const scanDOM = () => {
    if (document.visibilityState === 'hidden') return;

    checkProfileGate();

    // 1. Try standard containers first (fast)
    let cells = Array.from(document.querySelectorAll(
      '[data-testid="cellInnerDiv"], article, [role="alert"], [data-testid="tweet"]'
    ));

    // 2. Fallback: Find the gate by its text, in case X changed the container structure entirely.
    // We only look at elements with very few children to keep this performant.
    const allTextNodes = document.querySelectorAll('div, span');
    for (const el of allTextNodes) {
      if (el.children.length > 3) continue; // Skip large wrappers
      const text = el.textContent || '';
      if (GATE_REGEX.test(text)) {
        // Walk up to find a suitable container
        let container = el;
        while (container.parentElement && container.parentElement.tagName !== 'BODY') {
          if (container.matches('[data-testid="cellInnerDiv"], article, [role="alert"], [data-testid="tweet"]')) {
            break;
          }
          container = container.parentElement;
        }
        // If we couldn't find a structural container, just use the element's grandparent
        if (container === document.body) {
          container = el.parentElement?.parentElement;
        }
        if (container && !cells.includes(container)) {
          cells.push(container);
        }
      }
    }

    for (const cell of cells) {
      const inner = cell.closest('[data-testid="cellInnerDiv"]');
      if (inner && inner !== cell) continue;

      const state = cellState.get(cell);
      if (state) {
        const currentId = extractTweetId(cell);

        // Only cleanup if we definitely found a DIFFERENT tweet ID, or our element is gone.
        if ((currentId && currentId !== state.tweetId) || !cell.contains(state.el)) {
          if (state.el.isConnected) state.el.remove();
          if (state.tombstone && state.tombstone.isConnected) {
            state.tombstone.style.display = '';
          }
          cellState.delete(cell);
        } else {
          // Same tweet, still contains our element
          if (state.tombstone && cell.contains(state.tombstone) && state.tombstone.style.display !== 'none') {
            state.tombstone.style.display = 'none';
          }
          continue;
        }
      }

      if (!GATE_REGEX.test(cell.textContent || '')) continue;

      const tweetId = extractTweetId(cell);
      if (!tweetId) {
        log('Gate detected but no Tweet ID found in:', cell);
        continue;
      }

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

  const setupMenu = () => {
    if (typeof GM_registerMenuCommand === 'undefined') return;
    refreshMenu();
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
    setTimeout(scanDOM, 400);
    setTimeout(scanDOM, 1200);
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
    log('Initializing — mode:', autoUnlock ? 'in-place' : 'below');
    hookHistory();
    setupMenu();

    let timer = null;
    const debouncedScan = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; scanDOM(); }, 250);
    };

    new MutationObserver(debouncedScan).observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scanDOM();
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