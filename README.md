# Littoral — Coastal Soundscape Studio

An offline-first procedural coastal soundscape generator built as a Progressive Web App (PWA) with React, TypeScript, Tailwind CSS, and the Web Audio API. Littoral synthesises eight non-repeating coastal sound layers in real time—requiring zero external audio samples or external network requests—paired with a native-refresh-rate horizon canvas, adaptive weather themes, OLED Night Mode, and Android APK packaging support.

---

## Features

- **Real-Time Procedural Web Audio Engine** — Zero pre-recorded audio loops. Uses dual off-thread `AudioWorklet`s, prime-length decorrelated stereo noise buffers, stochastic event scheduling, Dark Velvet Noise convolution reverb, and physical modelling for continuous, non-repeating ocean acoustics.
- **8 Sound Layers × 3 Variants Each** — Independently toggle each layer, balance its mix level (`0–100%`), adjust its calm-to-stormy intensity (`0–100%`), switch between three distinct acoustic engines (`A`, `B`, `C`), and audition intermittent layers on demand.
- **Master Coast Intensity Sweep** — A single macro slider proportionally guides all active layers from *Calm Shore* to *Heavy Storm*, driving both the DSP engine and the adaptive UI palette.
- **Organic Weather Drift** — Optional slow modulation using incommensurate curves per layer (`Gentle`, `Natural`, or `Dramatic`) so swells, gusts, and showers evolve naturally over time.
- **6 Built-In Presets + Custom Mixes** — Includes *Glass-Calm Dawn*, *Pebble Cove Drizzle*, *Harbour Fog at Dusk*, *North Atlantic Squall*, *Midnight Pier*, and *Headland Gale*. Save and delete custom mixes locally in `localStorage`.
- **Native-Refresh Horizon Canvas** — Runs at your display's native refresh rate (`60Hz`–`144Hz`) using delta-time physics, batched canvas rendering, and live audio telemetry (wave crests, receding backwash, wind gusts, rain particles, and sheet lightning). Respects `prefers-reduced-motion`.
- **Adaptive Sky & OLED Night Mode** — Automatically shifts colours with storm intensity, or locks to a true-dark OLED palette with moonlit waves, calm stars, and softened lightning for bedside listening.
- **Sleep Timer & Bedside Controls** — Quick presets (`15m`, `30m`, `45m`, `60m`, `90m`) or custom durations (`1–480 min`), `+10 min` extension, and a smooth 60-second exponential fade-out. Integrates with the Media Session API (lock-screen play/pause and preset cycling) and Screen Wake Lock API.
- **100% Offline PWA & Android Ready** — Self-hosted fonts (`@fontsource/*`) and all web assets pre-cached via `vite-plugin-pwa` (Workbox) with standalone manifest, maskable icons, and pre-configured Capacitor + native Android foreground media service support.

---

## Sound Layers & Variants

| Layer | Calm → Stormy Range | Variant A | Variant B | Variant C |
| :--- | :--- | :--- | :--- | :--- |
| **Ocean Waves** | Lapping Cove → Atlantic Breakers | Hydro-Acoustic | Spilling Beach | Original Surf |
| **Coastal Rain** | Sea Mist → Squall Downpour | Open Shower | Canopy Foliage | Wood Deck |
| **Rain Puddles** | Sparse Drips → Flooded Pools | Tide Pool | Deep Puddles | Eaves & Drips |
| **Shoreline Wind** | Light Breeze → Headland Gale | Open Breeze | Dune Foliage | Headland Draught |
| **Distant Thunder** | Far Rumble → Close Storm | Storm Cell | Close Crack | Inversion Roll |
| **Seagulls & Birds** | Quiet Calls → Wind-Swept | Herring Gulls | Flock & Alarm | Distant Shore |
| **Shoreline Gravel** | Fine Shingle → Heavy Cobbles | Shingle Wash | Pebble Beach | Cove Cobbles |
| **Foghorn & Harbour Bells** | Sparse Buoy → Storm Warning | Type F2T & Buoy | Supertyfon & Gong | Steam & Far Horn |

---

## Tech Stack

- **Framework:** React 19 + TypeScript (`strict: true`) + Vite 8
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`), self-hosted `@fontsource` fonts, Lucide React icons
- **Audio:** Native Web Audio API + dual off-thread typed `AudioWorklet` modules (`src/audio/`)
- **Visuals:** HTML5 2D Canvas (`src/components/CoastalHorizonCanvas.tsx`)
- **PWA / Offline:** `vite-plugin-pwa` (Workbox precaching & auto-update service worker)
- **Testing:** Vitest (`npm test`)
- **Mobile Packaging:** Capacitor (`capacitor.config.ts`) + native Android MediaSession Foreground Service (`android-native/`)

---

## Getting Started

### Prerequisites

- Node.js 22+ or Bun 1.2+

### Installation & Local Development

```bash
# Install dependencies (Bun matches bun.lock)
bun install

# Start the development server on http://localhost:3000
npm run dev
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Vite dev server on port `3000` (`0.0.0.0`). |
| `npm run build` | Builds the production bundle and PWA service worker into `dist/`. |
| `npm run preview` | Locally previews the production build from `dist/`. |
| `npm run lint` | Runs strict TypeScript type-checking (`tsc --noEmit`). |
| `npm test` | Runs Vitest unit tests (`vitest run`). |
| `npm run clean` | Removes build artefacts (`dist/`). |

### Subpath Deployments

No environment variables are required to run or build Littoral. To build for a subpath (such as GitHub Pages), pass Vite's `--base` flag (defaults to `/`):

```bash
npm run build -- --base=/your-subpath/
```

---

## Project Structure

```text
├── .github/workflows/
│   ├── build-apk.yml              # CI workflow to compile Release APKs & publish GitHub Releases
│   └── deploy-pages.yml           # CI workflow to deploy the PWA to GitHub Pages
├── android-native/                # Native Android foreground media service & bridge classes
├── public/
│   ├── .well-known/assetlinks.json # Digital Asset Links for Android TWA verification
│   ├── apple-touch-icon.png
│   ├── icon.svg
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   └── pwa-maskable-512x512.png
├── scripts/
│   ├── configure-android.mjs      # Copies native Android classes & patches Gradle/Manifest/versioning
│   └── resolve-release-version.mjs # Computes SemVer release tags and monotonic Android versionCode
├── src/
│   ├── __tests__/                 # Vitest unit tests (state, theme, presets, DSP math)
│   ├── audio/
│   │   ├── CoastalAudioEngine.ts  # Orchestrator, continuous graph & stochastic scheduler
│   │   ├── buffers.ts             # Decorrelated noise buffers, curves & DVN reverb impulse
│   │   ├── sporadicSynths.ts      # Discrete event synthesisers (thunder, foghorns, drops, crashes)
│   │   └── worklets/
│   │       ├── coastalActors.worklet.ts # Typed AudioWorklet: wind, gravel, bell buoy, gull syrinx
│   │       ├── liquid.worklet.ts        # Typed AudioWorklet: velvet foam, sparse rain, bubbles
│   │       └── worklet-globals.d.ts     # Ambient AudioWorkletGlobalScope TypeScript definitions
│   ├── components/
│   │   ├── AndroidApkPanel.tsx
│   │   ├── CoastalHorizonCanvas.tsx
│   │   ├── ErrorBoundary.tsx
│   │   ├── LayerMixerRow.tsx
│   │   ├── OfflineIndicator.tsx
│   │   ├── PWAInstallButton.tsx
│   │   ├── PresetsPanel.tsx
│   │   └── SleepTimerPanel.tsx
│   ├── data/
│   │   └── presets.ts             # 8-layer metadata, 6 built-in presets & storm index math
│   ├── hooks/
│   │   ├── useAdaptiveTheme.ts
│   │   ├── useIsDesktop.ts
│   │   ├── useMediaSessionAndWakeLock.ts
│   │   ├── useOnlineStatus.ts
│   │   ├── usePWAInstall.ts
│   │   ├── usePersistedSoundscape.ts
│   │   ├── useSleepTimer.ts
│   │   └── useWeatherDrift.ts
│   ├── types/
│   │   └── soundscape.ts
│   ├── utils/
│   │   ├── adaptiveTheme.ts
│   │   └── androidBridge.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── capacitor.config.ts
├── index.html
├── package.json
└── vite.config.ts
```

---

## Android Packaging & TWA

### 1. Automatic GitHub Releases with Release-Compiled Android APKs
`.github/workflows/build-apk.yml` automatically compiles a self-contained Capacitor **Release APK** (`./gradlew assembleRelease`, zipaligned and `apksigner`-verified) and publishes a GitHub Release with the APK (`Littoral-vX.Y.Z-release.apk`) and its `.sha256` checksum on:

- Every push to `main` / `master` (automatically increments the SemVer patch tag based on `package.json` and existing `v*` tags, plus a monotonically increasing Android `versionCode`).
- Any pushed `v*` tag (e.g., `v1.2.0` or `v1.2.0-rc.1`).
- Manual **Actions → Build & Release Android APK → Run workflow** dispatch (with optional custom `release_tag`, `prerelease`, and `create_release` inputs).

For persistent in-place Android upgrades across releases (and Play Store signing), add these repository secrets in **Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64` — Base64-encoded `.jks` / `.p12` keystore (`base64 -w 0 release-keystore.jks`)
- `ANDROID_KEYSTORE_PASSWORD` — Keystore password
- `ANDROID_KEY_ALIAS` — Key alias
- `ANDROID_KEY_PASSWORD` — Key password

If those secrets are not yet configured, the workflow automatically signs the release-compiled APK with an ad-hoc release key so every published Release APK is immediately installable on Android devices.

### 2. Trusted Web Activity (TWA)
Replace `public/.well-known/assetlinks.json` with your release keystore's SHA-256 certificate fingerprint before publishing a TWA:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "app.littoral.coast",
      "sha256_cert_fingerprints": ["AA:BB:CC:..."]
    }
  }
]
```
