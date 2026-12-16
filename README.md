# 🔓 X (Twitter) Server-Side Age-Gate & Tombstone Bypass

<p align="center">
  <a href="https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js">Install Script</a> | <a href="https://github.com/Main-66">Main-66</a>
</p>
<p align="center">
  <a href="https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js"><img src="https://img.shields.io/badge/INSTALL-FFD700?style=for-the-badge" alt="Install"></a>
  <a href="https://github.com/Main-66/x-age-gate-bypass/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License: MIT"></a>
  <a href="https://github.com/Main-66"><img src="https://img.shields.io/badge/Built%20by-Main--66-blueviolet?style=for-the-badge" alt="Built by Main-66"></a>
  <a href="#privacy--security"><img src="https://img.shields.io/badge/dependencies-zero-green?style=for-the-badge" alt="Zero dependencies"></a>
</p>

A lightweight, dependency-free userscript that bypasses **server-stripped EU/UK age-restricted posts** and sensitive media tombstones on X (Twitter) **without a VPN or ID upload**.

### 👉 [**Click Here to Install (`x-age-gate-bypass.user.js`)**](https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js)
*(Requires [Violentmonkey](https://violentmonkey.github.io/) or Tampermonkey)*

---

## Why Standard Age-Bypass Scripts Fail in the EU & UK

Most X age-bypass userscripts work by hooking `window.fetch` or `XMLHttpRequest` to unwrap client-side GraphQL visibility containers (`TweetWithVisibilityResults`).

However, under **EU Digital Services Act (DSA)** and **UK Online Safety Act** enforcement, X applies **server-side payload stripping**. When X detects an EU/UK IP address on an unverified account, its backend deletes the `tweet` object, text, and media URLs from the GraphQL JSON response before sending it to your browser, returning an empty `TweetTombstone` banner instead. No client-side GraphQL hook can recover data that X's server refused to send.

**How this script solves it:** When it detects a restricted tombstone banner on your timeline or post page, it queries the public, non-EU **FxTwitter API** (`api.fxtwitter.com`) using the Tweet ID — falling back to the **VxTwitter mirror** (`api.vxtwitter.com`) when FxTwitter returns `NOT_FOUND` for a post that exists — and renders the stripped text, photos, videos, GIFs, and quoted posts directly inside your X feed.

---

## 🎯 Features

* **True Server-Side Bypass (No VPN Required):** Recovers posts stripped at the server level in EU/UK/regulated regions without submitting a selfie or government ID.
* **Two Unlock Modes** (toggle from your userscript manager menu):
  * **Default — button below the post:** Injects a `🔓 Unlock Tweet` button at the bottom of the restricted post (below the reply / repost / like / bookmark / share bar). Clicking it fetches and renders the unlocked content in place of the button.
  * **Auto-Unlock — in-place replacement:** Hides the tombstone message, inserts the unlock button where the restricted block was, then auto-fetches and replaces it with the rendered content.
* **Preserves Native Actions:** In both modes, the original post's author header and the reply / repost / like / bookmark / share / menu buttons are never hidden or replaced.
* **Force-Unlock Menu Command:** Adds a `🔓 Force-Unlock Current Post URL` command to the userscript manager menu as a manual fallback if X updates its DOM structure.
* **Full Media & Quote Support:** Renders multi-photo grids, native HTML5 video/GIF players, post text, and nested quoted tweets in native X dark-mode styling.
* **Media-Only Mode (on by default):** Unlocked cards show only the photos/videos/GIFs — author header and post text are hidden. Toggle `✅ Media Only (hide text)` from your userscript manager menu to restore full text; text-only posts (no media) still show their text so a card is never blank.
* **SPA-Aware Scanning:** Re-scans on X's internal navigation (`pushState` / `popstate`), on DOM mutations (throttled to at most one scan per 600ms, with the full text-search fallback scoped to the primary column), and on a 3-second safety interval, so tombstones are detected wherever you scroll without slowing the timeline. Concurrent unlock fetches are capped at 3 so auto-unlock bursts don't flood the APIs.

---

## 🔒 Privacy & Security

* **Zero External Dependencies:** No `@require` or third-party scripts.
* **Zero Credential Access:** Never reads `document.cookie`, `auth_token`, `ct0`, or your X session data.
* **XSS-Hardened DOM Construction:** Uses strict `document.createElement` and `textContent` assignments with zero `innerHTML` calls.
* **Scoped Network Access:** Strictly limited via `@connect api.fxtwitter.com` and `@connect api.vxtwitter.com` (fallback only) to fetch public post metadata by ID when triggered.

---

## 🚀 Violentmonkey Setup ✅

If you use **Violentmonkey** on a Gecko-based browser (**Firefox, LibreWolf, Floorp, Zen**), X's strict Content Security Policy (CSP) can block userscripts under default settings. If tombstones aren't detected or the unlock button never appears:

1. Open **Violentmonkey Dashboard -> Settings -> Advanced**.
2. Under `Injection mode: auto`, check:
   * `☑ Synchronous <page> mode`
   * `☑ Alternative <page> mode`
   * `☑ Bypass CSP in Firefox`
3. Hard-refresh X (`Ctrl + Shift + R`).

---

## 🚀 Tampermonkey Setup

If you have Tampermonkey installed but the unlock button never appears, or nothing happens when you click it, make sure the **"Allow User Scripts"** toggle is enabled.

This is required for userscript injection on modern Chrome-based browsers. The extension can show as enabled while this separate permission is turned off.

1. Right-click the **Tampermonkey** icon in your browser toolbar and select **"Manage Extension"**.
   *(Alternatively, go to `chrome://extensions/` and click **Details** on Tampermonkey.)*
2. Find the **"Allow User Scripts"** toggle and turn it **ON**.
3. Reload the X tab and try again.

---

## ⚠️ Disclaimer

This is an independent open-source project and is not affiliated with X Corp., Twitter, Tampermonkey, or Violentmonkey. 

The script modifies your local browser view only and relies on public third-party APIs to fetch restricted data. X may change its platform or server-side rules at any time, which may cause this script to break. 

This software is provided "as is" without warranties. By using it, you are responsible for ensuring your usage complies with X's Terms of Service, local laws, and age requirements. Use at your own risk.

---

## License

Published under the [MIT License](LICENSE).