# JellyWrap Web

A 100% client-side, privacy-first **Jellyfin Music Analytics & "Wrapped"** web app. Point it at your Jellyfin server URL, sign in directly from your browser, and explore your listening history, heatmaps, and an interactive, shareable Wrapped story deck—with zero backend server and zero third-party data storage.

> [!NOTE]
> **AI-Built Project Disclaimer:** This project was almost entirely created using **Google Antigravity** agents, with only the ideas and high-level direction coming from [@holdenstill](https://github.com/holdenstill).

> **Looking for multi-user Partner Blend, Last.fm CSV import, background syncing, or HTTP-only LAN Docker hosting?**  
> Check out the full self-hosted edition: **[HoldenStill/JellyWrap](https://github.com/HoldenStill/JellyWrap)**.

---

## Features

- **Interactive Wrapped Story Deck:** Animated, swipeable recap of your Top 5 Artists, Top 5 Tracks (with live audio previews), Top 5 Albums, Listening Persona, 24×7 Listening Clock, Discovery Rate, Biggest Day, Longest Binge, and PNG card export.
- **Music Analytics Dashboard:** Filter by `7D`, `30D`, `6M`, `YTD`, `All Time`, or custom date ranges; inspect artist deep-dives, mood distributions, and device/client breakdowns.
- **100% Client-Side & Auditable:** All requests go directly from your browser to your Jellyfin server. Tokens live in `sessionStorage` by default (with an opt-in *"Remember on this device"* toggle) and are never sent anywhere else.
- **Dual-Tier Jellyfin Support:**
  - **Full Analytics (Recommended):** Uses Jellyfin's **Playback Reporting** plugin (requires an Admin login or revocable Admin API key) for timestamped plays, 24×7 heatmaps, streaks, binges, and discovery rates.
  - **Native Fallback:** Works for *any* standard non-admin Jellyfin user via native `/Users/{id}/Items` play counts and metadata.
- **Local Persistence & JSON Backups:** Caches synced data in `IndexedDB` and lets you export/import `.json` snapshots so your history is preserved even if Playback Reporting prunes older plays.
- **Optional AI Vibe Tagging:** Works offline out of the box using genre/metadata mapping, with an optional **"AI options for tagging"** dropdown in Settings supporting:
  - **OpenRouter (OAuth PKCE)** — sign in with your own OpenRouter account (supports `:free` models).
  - **Custom OpenAI-Compatible Endpoint** — e.g., local Ollama (`http://localhost:11434/v1`).
  - **Chrome Built-in AI** — `window.LanguageModel` (Gemini Nano) when available.
  - **WebLLM (WebGPU)** — runs open-weight models directly in your browser.

---

## Quickstart

### Option 1: Use the Hosted GitHub Pages App (HTTPS Servers)

1. Open **[https://holdenstill.github.io/JellyWrap-Web/](https://holdenstill.github.io/JellyWrap-Web/)**.
2. Enter your **`https://`** Jellyfin server URL and sign in with your Jellyfin username/password (or expand **"Use API key instead"** to paste a revocable API key).
3. *(Recommended)* For the most accurate timestamps, heatmaps, streaks, and discovery stats:
   - Install the **Playback Reporting** plugin on your Jellyfin server.
   - In Jellyfin **Dashboard → Plugins → Playback Reporting → Settings**, increase data retention from the 3-month default to **at least 1 year (or Forever)**.
   - Sign in with an Admin account or an Admin API key.

> **Using an `http://` local LAN Jellyfin URL?**  
> Modern browsers block requests from `https://` pages (like GitHub Pages) to `http://` LAN IPs (Mixed Content). Use Option 2 below (the one-click portable binary), or self-host [HoldenStill/JellyWrap](https://github.com/HoldenStill/JellyWrap) via Docker.

*(Tip: On Chromium/Edge, you can also click **Install JellyWrap** in the address bar on the hosted site to use it as a standalone **PWA** window.)*

---

### Option 2: One-Click Portable Launcher (Supports `http://` Local LAN Servers)

Download a single portable executable for your OS from **[GitHub Releases](https://github.com/HoldenStill/JellyWrap-Web/releases/latest)** (`jellywrap-web-windows-amd64.exe`, `jellywrap-web-linux-amd64`, `jellywrap-web-darwin-arm64`, or `jellywrap-web-darwin-amd64`):

1. Run the downloaded executable (no Node.js, Python, or Docker required—everything is embedded).
2. It starts a local server on `http://127.0.0.1:5173` and automatically opens your default browser.
3. Connect to any `http://` or `https://` Jellyfin server on your network.

<details>
<summary>Or run from source with Node.js 20+</summary>

```bash
git clone https://github.com/HoldenStill/JellyWrap-Web.git
cd JellyWrap-Web/frontend
npm install
npm run dev
```

</details>

---

## Reverse Proxy & CORS Notes

Jellyfin's built-in server sends permissive CORS headers by default. If you run Jellyfin behind a reverse proxy (Nginx, Caddy, Traefik, Cloudflare) and encounter network/CORS errors in the browser console, ensure `OPTIONS` preflight requests and the `Authorization`, `X-Emby-Authorization`, and `X-Emby-Token` headers are allowed:

```nginx
add_header 'Access-Control-Allow-Origin' '*' always;
add_header 'Access-Control-Allow-Methods' 'GET, POST, OPTIONS' always;
add_header 'Access-Control-Allow-Headers' 'Accept, Authorization, Content-Type, Origin, X-Emby-Authorization, X-Emby-Token' always;
```

---

## Development

All frontend source lives in `frontend/`:

```bash
cd frontend
npm run typecheck   # TypeScript check (tsc --noEmit)
npm run test        # Vitest unit tests
npm run build       # Production Vite build (outputs to frontend/dist)
```

### Upstream Syncing

`JellyWrap-Web` preserves the `frontend/` directory layout of [HoldenStill/JellyWrap](https://github.com/HoldenStill/JellyWrap) so UI and `WrappedDeck` updates can be merged from `upstream`:

```bash
git remote add upstream https://github.com/HoldenStill/JellyWrap.git
git fetch upstream
git merge upstream/main
```

---

## License

See [LICENSE](LICENSE).
