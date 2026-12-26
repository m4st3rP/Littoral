# Littoral — Coastal Soundscape Studio

An offline-first procedural coastal soundscape generator built as a Progressive Web App (PWA) with React, TypeScript, Tailwind CSS, and the Web Audio API. Littoral synthesizes seven non-repeating coastal sound layers in real time—requiring zero external audio samples—paired with a native-refresh-rate horizon canvas, adaptive weather themes, OLED Night Mode, and Android APK packaging support.

---

## Features

- **Real-Time Procedural Web Audio Engine** — Zero pre-recorded audio loops. Uses prime-length decorrelated stereo noise buffers, stochastic event scheduling, convolution reverb, and physical modeling for continuous, non-repeating ocean acoustics.
- **7 Sound Layers × 3 Variants Each** — Independently toggle each layer, balance its mix level (`0–100%`), adjust its calm-to-stormy intensity (`0–100%`), switch between three distinct acoustic engines (`A`, `B`, `C`), and audition intermittent layers on demand.
- **Master Coast Intensity Sweep** — A single macro slider proportionally guides all active layers from *Calm Shore* to *Heavy Storm*, driving both the DSP engine and the adaptive UI palette.
- **Organic Weather Drift** — Optional slow modulation using incommensurate curves per layer (`Gentle`, `Natural`, or `Dramatic`) so swells, gusts, and showers evolve naturally over time.
- **6 Built-In Presets + Custom Mixes** — Includes *Glass-Calm Dawn*, *Pebble Cove Drizzle*, *Harbor Fog at Dusk*, *North Atlantic Squall*, *Midnight Pier*, and *Headland Gale*. Save and delete custom mixes locally in `localStorage`.
- **Native-Refresh Horizon Canvas** — Runs at your display's native refresh rate (`60Hz`–`144Hz`) using delta-time physics and live audio telemetry (wave crests, receding backwash, wind gusts, rain particles, and sheet lightning). Respects `prefers-reduced-motion`.
- **Adaptive Sky & OLED Night Mode** — Automatically shifts colors with storm intensity, or locks to a true-dark OLED palette with moonlit waves, calm stars, and softened lightning for bedside listening.
- **Sleep Timer & Bedside Controls** — Quick presets (`15m`, `30m`, `45m`, `60m`, `90m`) or custom durations (`1–480 min`), `+10 min` extension, and a smooth 60-second exponential fade-out. Integrates with the Media Session API (lock-screen play/pause and preset cycling) and Screen Wake Lock API.
- **100% Offline PWA & Android Ready** — Pre-cached via `vite-plugin-pwa` (Workbox) with standalone manifest, maskable icons, TWA `assetlinks.json`, and pre-configured Capacitor support for self-contained offline Android APKs.

---

## Sound Layers & Variants

| Layer | Calm → Stormy Range | Variant A | Variant B | Variant C |
| :--- | :--- | :--- | :--- | :--- |
| **Ocean Waves** | Lapping Cove → Atlantic Breakers | Original Surf | Flat-Foam Surf | Crisp Swash |
| **Coastal Rain** | Sea Mist → Squall Downpour | Natural Drops | Velvet Mist | Deck Patter |
| **Shoreline Wind** | Light Breeze → Headland Gale | Open Breeze | Dune Reeds | Deep Draft |
| **Distant Thunder** | Far Rumble → Close Storm | Barometric Roll | Cloud Crack | Sub-Horizon |
| **Seagulls & Birds** | Quiet Calls → Wind-Swept | Herring Gulls | Laughing Gulls | Shore Pipers |
| **Shoreline Gravel & Foam** | Soft Fizz → Heavy Cobbles | Shingle Wash | Wet Sand Fizz | Cove Cobbles |
| **Foghorn & Harbor Bells** | Sparse Buoy → Storm Warning | Diaphone & Buoy | Twin-Horn & Gong | Far Channel |

---

## Tech Stack

- **Framework:** React 19 + TypeScript + Vite 8
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React icons
- **Audio:** Native Web Audio API (`src/audio/CoastalAudioEngine.ts`)
- **Visuals:** HTML5 2D Canvas (`src/components/CoastalHorizonCanvas.tsx`)
- **PWA / Offline:** `vite-plugin-pwa` (Workbox precaching & auto-update service worker)
- **Mobile Packaging:** Capacitor (`capacitor.config.ts`) & Trusted Web Activity (TWA)

---

## Getting Started

### Prerequisites

- Node.js 20+ (Node 22 recommended, matching CI)
- npm (or Bun)

### Installation & Local Development

```bash
# Install dependencies
npm install

# Start the development server on http://localhost:3000
npm run dev
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Vite dev server on port `3000` (`0.0.0.0`). |
| `npm run build` | Builds the production bundle and PWA service worker into `dist/`. |
| `npm run preview` | Locally previews the production build from `dist/`. |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npm run clean` | Removes build artifacts (`dist/`). |

### Environment Variables

- `VITE_BASE_PATH` *(optional)* — Sets Vite's public base path (defaults to `/`). Used automatically by the GitHub Pages workflow when deploying to a repository subpath.

---

## Project Structure

```text
├── .github/workflows/
│   ├── build-apk.yml              # CI workflow to build Capacitor Android APKs
│   └── deploy-pages.yml           # CI workflow to deploy the PWA to GitHub Pages
├── public/
│   ├── .well-known/assetlinks.json # Digital Asset Links for Android TWA verification
│   ├── apple-touch-icon.png
│   ├── icon.svg
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   └── pwa-maskable-512x512.png
├── src/
│   ├── audio/
│   │   └── CoastalAudioEngine.ts  # Procedural Web Audio synthesizer & telemetry
│   ├── components/
│   │   ├── AndroidApkPanel.tsx    # In-app PWA / TWA / Capacitor build guide
│   │   ├── CoastalHorizonCanvas.tsx # Native-refresh 2D canvas horizon visuals
│   │   ├── LayerMixerRow.tsx      # Per-layer toggle, level, intensity & A/B/C selector
│   │   ├── OfflineIndicator.tsx   # Offline status banner
│   │   ├── PWAInstallButton.tsx   # Install prompt trigger (Android/Desktop/iOS)
│   │   ├── PresetsPanel.tsx       # Built-in & custom localStorage presets
│   │   └── SleepTimerPanel.tsx    # Sleep timer, Weather Drift, Night Mode & Wake Lock
│   ├── data/
│   │   └── presets.ts             # Layer metadata, 6 built-in presets & storm index math
│   ├── hooks/
│   │   ├── useMediaSessionAndWakeLock.ts
│   │   ├── useOnlineStatus.ts
│   │   └── usePWAInstall.ts
│   ├── types/
│   │   └── soundscape.ts
│   ├── utils/
│   │   └── adaptiveTheme.ts       # Storm-reactive & OLED Night Mode CSS variables
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── capacitor.config.ts            # Pre-configured Capacitor app settings (app.littoral.coast)
├── index.html
├── package.json
└── vite.config.ts
```

---

## Deployment

### GitHub Pages

The included `.github/workflows/deploy-pages.yml` workflow automatically builds and deploys the PWA to GitHub Pages on pushes to `main`/`master` (or via manual `workflow_dispatch`). It configures `VITE_BASE_PATH` from the repository's Pages URL and generates `dist/404.html` and `dist/.nojekyll`.

---

## Android Packaging

Littoral supports three ways to install or package on Android:

### 1. Direct PWA Install
Visit the deployed HTTPS site in Chrome on Android and tap **Install** (or use the in-app install button). All assets are cached by the service worker for offline playback.

### 2. Automated Offline Android APK (GitHub Actions)
The `.github/workflows/build-apk.yml` workflow compiles a self-contained Capacitor Android APK on every push to `main`/`master`, manual dispatch, or `v*` tag:
- Without signing secrets, it builds an installable **Debug APK** and uploads it as a workflow artifact.
- With the following repository secrets configured, it builds, zipaligns, and signs a **Release APK** (and attaches it to the GitHub Release on `v*` tags):
  - `ANDROID_KEYSTORE_BASE64`
  - `ANDROID_KEYSTORE_PASSWORD`
  - `ANDROID_KEY_ALIAS`
  - `ANDROID_KEY_PASSWORD`

### 3. Local Capacitor Build
`capacitor.config.ts` is pre-configured with package ID `app.littoral.coast`:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
node scripts/configure-android.mjs
cd android && ./gradlew assembleRelease
```

### 4. Trusted Web Activity (TWA)
To wrap your deployed HTTPS URL into a lightweight APK via Bubblewrap (or [PWABuilder](https://www.pwabuilder.com/)):

```bash
npm i -g @bubblewrap/cli
bubblewrap init --manifest="https://your-domain.app/manifest.webmanifest"
bubblewrap build
```

Update the SHA-256 certificate fingerprint in `public/.well-known/assetlinks.json` to enable full-screen TWA mode without a browser address bar.
