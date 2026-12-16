<p align="center">
  <img src="assets/banner.png" alt="X Age-Gate Bypass" width="100%">
</p>

# 🔓 X (Twitter) Age-Gate & Tombstone Bypass

<p align="center">
  <a href="https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js">Install Script</a> | <a href="https://github.com/Main-66">Main-66</a>
</p>
<p align="center">
  <a href="https://github.com/Main-66/x-age-gate-bypass/tags"><img src="https://img.shields.io/github/v/tag/Main-66/x-age-gate-bypass?sort=semver&style=for-the-badge&color=FFD700" alt="Version"></a>
  <a href="https://github.com/Main-66/x-age-gate-bypass/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License: MIT"></a>
  <a href="https://github.com/Main-66"><img src="https://img.shields.io/badge/Built%20by-Main--66-blueviolet?style=for-the-badge" alt="Built by Main-66"></a>
  <a href="#-privacy--security"><img src="https://img.shields.io/badge/dependencies-zero-green?style=for-the-badge" alt="Zero dependencies"></a>
</p>

**The server-side age-gate bypass for X (Twitter), built by [Main-66](https://github.com/Main-66).** A lightweight, dependency-free userscript that recovers EU/UK **server-stripped** age-restricted posts and sensitive tombstones **without a VPN or ID upload**. It detects restricted posts in your feed and renders the stripped photos, videos, GIFs, text, and quoted posts directly inside X — using the public **FxTwitter API**, with a **VxTwitter** mirror fallback when FxTwitter returns `NOT_FOUND` for a post that exists.

Use any userscript manager you want — **Violentmonkey** (free and open-source, recommended) or **Tampermonkey**. Default unlocked cards are **media-only**; toggle modes anytime from the userscript manager menu — no VPN, no ID verification, no code changes.

### 👉 [**Click Here to Install (`x-age-gate-bypass.user.js`)**](https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js)
*(Requires [Violentmonkey](https://violentmonkey.github.io/) or Tampermonkey)*

<table>
<tr><td><b>True server-side bypass</b></td><td>Recovers posts X strips at the server for unverified EU/UK accounts — no VPN, selfie, or government ID.</td></tr>
<tr><td><b>Media-only cards (default)</b></td><td>Unlocked cards show only photos, videos, and GIFs — author header and post text hidden. Toggle <code>Media Only (hide text)</code> in the menu to restore full text; text-only posts still fall back to text so a card is never blank.</td></tr>
<tr><td><b>Dual-API resilience</b></td><td>FxTwitter first, VxTwitter mirror on failure, one delayed retry with a visible countdown — and failed fetches are never cached for 60s, so “Click to retry” always re-checks the network.</td></tr>
<tr><td><b>Two unlock modes</b></td><td>An <code>🔓 Unlock Tweet</code> button below the post (default), or Auto-Unlock in-place replacement that hides the tombstone and swaps in the content.</td></tr>
<tr><td><b>Preserves native X</b></td><td>The original author header and reply / repost / like / bookmark / share / menu buttons are never hidden or replaced.</td></tr>
<tr><td><b>Fast, SPA-aware scanning</b></td><td>Re-scans on X navigation and DOM mutations (throttled, with the fallback text search scoped to the primary column) and caps concurrent fetches at 3, so auto-unlock bursts don’t flood the APIs or slow the timeline.</td></tr>
</table>

---

## Quick Install

### Violentmonkey (Firefox, LibreWolf, Floorp, Zen) ✅

**Recommended — free and open-source.** Requires [Violentmonkey](https://violentmonkey.github.io/). X’s strict Content Security Policy (CSP) can block userscripts on Gecko-based browsers under default settings. If tombstones aren't detected or the unlock button never appears:

1. Open **Violentmonkey Dashboard -> Settings -> Advanced**.
2. Under `Injection mode: auto`, check:
   * `☑ Synchronous <page> mode`
   * `☑ Alternative <page> mode`
   * `☑ Bypass CSP in Firefox`
3. Hard-refresh X (`Ctrl + Shift + R`).

### Tampermonkey (Chrome, Edge, Brave, and other Chromium-based browsers)

Click [**Install (`x-age-gate-bypass.user.js`)**](https://github.com/Main-66/x-age-gate-bypass/raw/main/x-age-gate-bypass.user.js) — requires [Tampermonkey](https://www.tampermonkey.net/).

If the unlock button never appears or nothing happens when you click it, make sure the **“Allow User Scripts”** toggle is enabled. This is required for userscript injection on modern Chrome-based browsers; the extension can show as enabled while this separate permission is turned off.

1. Right-click the **Tampermonkey** icon in your browser toolbar and select **“Manage Extension”**. *(Alternatively, go to `chrome://extensions/` and click **Details** on Tampermonkey.)*
2. Find the **“Allow User Scripts”** toggle and turn it **ON**.
3. Reload the X tab and try again.

After installation:

1. Open X and hard-refresh (`Ctrl + Shift + R` on Violentmonkey setups).
2. Find an age-restricted or sensitive (“tombstone”) post.
3. Click **`🔓 Unlock Tweet`** and the content renders in place — media-only by default.

---

## How It Works

### Why standard age-bypass scripts fail in the EU & UK

Most X age-bypass userscripts work by hooking `window.fetch` or `XMLHttpRequest` to unwrap client-side GraphQL visibility containers (`TweetWithVisibilityResults`).

However, under **EU Digital Services Act (DSA)** and **UK Online Safety Act** enforcement, X applies **server-side payload stripping**. When X detects an EU/UK IP address on an unverified account, its backend deletes the `tweet` object, text, and media URLs from the GraphQL JSON response before sending it to your browser, returning an empty `TweetTombstone` banner instead. No client-side GraphQL hook can recover data that X's server refused to send.

**How this script solves it:** When it detects a restricted tombstone banner on your timeline or post page, it queries the public, non-EU **FxTwitter API** (`api.fxtwitter.com`) using the Tweet ID — falling back to the **VxTwitter mirror** (`api.vxtwitter.com`, normalized into the same card format) when FxTwitter returns `NOT_FOUND` for a post that exists — and renders the stripped photos, videos, GIFs, text, and quoted posts directly inside your X feed.

---

## Getting Started

| Action | How |
| ------ | --- |
| Unlock a post | Click **`🔓 Unlock Tweet`** below the restricted post; the button shows fetching / retry-countdown progress, then swaps in the (media-only) card. |
| Auto-unlock tombstones | Toggle **`✅ Auto-Unlock Tombstones`** in your userscript manager menu — the tombstone is hidden and content is fetched and swapped in automatically. |
| Show full text again | Toggle **`✅ Media Only (hide text)`** off in the menu (on by default; text-only posts always fall back to text). Applies to newly unlocked posts. |
| Force-unlock the current post URL | Open the post’s own URL (`x.com/user/status/…`), then run **`🔓 Force-Unlock Current Post URL`** from the menu. |
| Re-scan the page | Run **`🔍 Scan Now`** from the menu, or just scroll — scanning is SPA-aware. |

---

## Documentation

| Section | What's Covered |
| ------- | -------------- |
| [Quick Install](#quick-install) | Violentmonkey (recommended, open-source) and Tampermonkey setup, including the Firefox CSP and “Allow User Scripts” fixes. |
| [How It Works](#how-it-works) | Why client-side GraphQL hooks fail under server-side stripping, and how the FxTwitter/VxTwitter fetch works. |
| [Getting Started](#getting-started) | Unlock modes, menu toggles, media-only mode, and the force-unlock fallback. |
| [Privacy & Security](#-privacy--security) | Zero dependencies, zero credential access, XSS-hardened DOM construction, and scoped `@connect` network access. |
| [Disclaimer](#disclaimer) | Independence from X/Tampermonkey/Violentmonkey, “as is” terms, and user responsibility. |

---

## 🔒 Privacy & Security

* **Zero External Dependencies:** No `@require` or third-party scripts.
* **Zero Credential Access:** Never reads `document.cookie`, `auth_token`, `ct0`, or your X session data.
* **XSS-Hardened DOM Construction:** Uses strict `document.createElement` and `textContent` assignments with zero `innerHTML` calls.
* **Scoped Network Access:** Strictly limited via `@connect api.fxtwitter.com` and `@connect api.vxtwitter.com` (fallback only) to fetch public post metadata by ID when triggered.

---

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/Main-66/x-age-gate-bypass) — especially reports of X DOM changes that break detection, with the affected post URL and browser/userscript-manager you’re using.

---

## Disclaimer

This is an independent open-source project and is not affiliated with X Corp., Twitter, Tampermonkey, or Violentmonkey.

The script modifies your local browser view only and relies on public third-party APIs to fetch restricted data. X may change its platform or server-side rules at any time, which may cause this script to break.

This software is provided "as is" without warranties. By using it, you are responsible for ensuring your usage complies with X's Terms of Service, local laws, and age requirements. Use at your own risk.

---

## License

MIT — see [LICENSE](LICENSE).

Built by [Main-66](https://github.com/Main-66).
