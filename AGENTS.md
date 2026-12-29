# AGENTS.md

Guidance for coding agents working in **Littoral** (`littoral-coastal-soundscape`), a procedural real-time coastal soundscape synthesiser built with React, TypeScript, Tailwind CSS, and the Web Audio API.

## Quick Reference Commands

- **Type-check / Lint:** `npm run lint` (`tsc --noEmit`)
- **Unit & DSP Tests:** `npm test` (`vitest run`)
- **Production Build:** `npm run build` (`vite build`)
- **Dev Server:** `npm run dev` (runs Vite on port `3000`, host `0.0.0.0`)

Always run `npm test`, `npm run lint`, and `npm run build` after code changes.

## Tech Stack & Runtime

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), `lucide-react`
- **Audio Synthesis:** 100% procedural Web Audio API with zero external audio samples; dual off-thread `AudioWorkletProcessor` modules (`?worker&url`) plus main-thread fallbacks
- **Offline / Native:** PWA via `vite-plugin-pwa` + Capacitor Android wrapper (`capacitor.config.ts`, `android-native/`, `scripts/configure-android.mjs`)
- **Persistence:** Client-side `localStorage` (`littoral:state:v1`) via `src/hooks/usePersistedSoundscape.ts`

## Repository Layout

- `src/types/soundscape.ts` — Core types (`SoundLayerId`, `LayerVariant`, `LayerConfig`, `LayerMixMap`, `CoastalPreset`, `LayerDescriptor`, `AudioTelemetry`)
- `src/data/presets.ts` — `LAYER_ORDER`, `LAYER_DESCRIPTORS`, `BUILT_IN_PRESETS`, `cloneMix()`, storm index & master intensity sweep helpers
- `src/audio/`
  - `CoastalAudioEngine.ts` — Main Web Audio graph, master bus, reverb, 50 ms scheduler, cross-layer choreography (attention token bucket, thunder/foghorn/gull ducking), and per-layer parameter routing
  - `workletParams.ts` — Canonical AudioParam descriptor lists shared by worklets, `CoastalAudioEngine`, and tests
  - `worklets/liquid.worklet.ts` — `littoral-liquid-processor` (velvet noise foam, wave bubbles, rain sheet/boiling/drops, puddle bubbles)
  - `worklets/coastalActors.worklet.ts` — `littoral-actors-processor` (OU wind + Aeolian wires/foliage/cavity, swash-locked ARMA/PhISM gravel, 24-mode cast-bronze harbour bell buoy, quad-voice Mindlin RK4 gull syrinx)
  - `sporadicSynths.ts` — Transient & event synthesisers (wave crashes, harbour lap slaps, hull chop slaps, rain/puddle impacts, 4-stage thunder, sandpiper peeps, fallback gull/bell, pneumatic foghorns)
  - `gullChoreography.ts` — Multi-gull call phrasing and spatial choreography
  - `buffers.ts` & `dspMath.ts` — Procedural noise/waveshaper/reverb IR buffers and DSP math utilities
- `src/i18n/` — English (`en.ts`, British English with `-ise` endings) and German (`de.ts`) translation catalogues plus `I18nContext.tsx`
- `src/hooks/` — Persisted state, Ornstein-Uhlenbeck `useWeatherDrift`, `useSleepTimer`, `useAdaptiveTheme`, `useMediaSessionAndWakeLock`, `useIsDesktop`, PWA/online hooks
- `src/components/` — `CoastalHorizonCanvas`, `LayerMixerRow`, `PresetsPanel`, `SleepTimerPanel`, `AndroidApkPanel`, `ToggleSwitch`, `ErrorBoundary`
- `src/__tests__/` — Vitest suite covering worklet DSP loops, `CoastalAudioEngine` lifecycle/invariants, presets/persistence recovery, i18n, weather drift, Android script patching, and release versioning
- `docs/research/` — Foundational acoustic synthesis research reports (`Ocean_Waves_and_Rain_Synthesis.md`, `Procedural_Coastal_Soundscape_Synthesis.pdf`, `README.md`) informing all DSP layer designs
- `scripts/` — `configure-android.mjs` (idempotent Capacitor Android patcher) and `resolve-release-version.mjs`

## Acoustic Research Sources (`docs/research/`)

Every procedural sound layer in Littoral is physically derived from the two research reports checked into `docs/research/` (indexed in `docs/research/README.md`). Consult these documents before refactoring or replacing DSP algorithms so physical realism and artefact-prevention techniques are preserved:

1. **`docs/research/Ocean_Waves_and_Rain_Synthesis.md`** (*Eliminating the "Windy" Artifact: Physically Grounded Synthesis for Ocean Waves and Rain*):
   - **Ocean Waves:** 6-layer hydro-acoustic wave synthesis (Stokes/bore asymmetry, plunging air-tube organ-pipe resonance, Deane–Stokes Hinze-scale surf wall, Velvet Noise sea foam, ISO 9613-1 air absorption, and van den Doel rising-pitch Minnaert bubbles).
   - **Coastal Rain & Rain Puddles:** 4-layer physical rain & surface material modelling (Marshall–Palmer drop regimes, Hansen sparse grit noise, dipole impact clicks, rising-pitch Minnaert puddle bubbles, and Farnell modal wood deck resonators).
2. **`docs/research/Procedural_Coastal_Soundscape_Synthesis.pdf`** (*Real-Time Procedural Synthesis of Coastal and Maritime Soundscapes*):
   - **Shoreline Wind:** Selfridge piecewise Reynolds–Strouhal vortex shedding (Aeolian rigging wires), constant-peak-gain SVFs, Ornstein–Uhlenbeck multi-timescale gust advection, speed-gated cavity howls, coastal foliage, and uncorrelated TBL buffeting.
   - **Distant Thunder:** 4-stage 3D tortuous lightning channel synthesis (Few weak-shock broadening + Fineberg–Walters–Reiss 2022 model with a 30 Hz Deepener HPF).
   - **Seagulls & Birds:** Mindlin RK4 seagull syrinx + open–open tracheal waveguide + Weibull–Hawkes flocking choreography and Doppler flybys.
   - **Shoreline Gravel:** Swash-locked Conan ARMA rolling shingle, PhISM saltation, and Thorne/Foden modal cobbles.
   - **Foghorn:** Pneumatic Type F2T diaphone, COLREG Supertyfon, and steam chime with Hirschberg/Gilbert bore steepening and multi-km ISO 9613-1 fog propagation.
   - **Harbour Bells:** Float32-safe 24-resonator Gold–Rader coupled-form cast-bronze bell buoys with 4-tapper wave-roll ODEs.
   - **Scene Choreography:** Spectral/spatial anti-fatigue choreography (attention token bucket, thunder/foghorn/gull presence ducking, Dark Velvet Noise reverb).

## Audio Engine & DSP Invariants

1. **Canonical Worklet Params:** Every AudioWorklet parameter read or written in `CoastalAudioEngine.ts` **must** be declared in `src/audio/workletParams.ts` and exported by the corresponding worklet's `parameterDescriptors`. `src/__tests__/audioEngine.test.ts` enforces strict lookups and fails on unknown parameter names.
2. **Stepped Parameter Deduplication:** Discrete worklet switches (`*Enabled`, `*Variant`) must go through `setLiquidParamStepped` / `setActorsParamStepped` so identical values are not re-emitted on every `setMix()` or scheduler tick.
3. **Master Gain Node Order:** `src/__tests__/audioEngine.test.ts` relies on the creation order in `CoastalAudioEngine.buildGraph()`: `gains[0]` = `duckGain`, `gains[1]` = `fadeGain`, `gains[2]` = `masterGain`. Create any new layer/bus `GainNode`s after these three.
4. **Loudness Normalisation Targets:** All layers and variants are calibrated at `level = 70%`, `intensity = 50%` (ITU-R BS.1770-4 K-weighted LUFS):
   - Continuous beds (`waves` A–F, `rain` A–C, `wind` A–C, `gravel` A–C): **~ -28.0 to -28.5 LUFS**
   - Sparse detail bed (`puddles` A–C): **~ -34.0 LUFS** integrated
   - Sporadic events (active): `thunder` **~ -25 LUFS**, `foghorn` **~ -27 LUFS**, `bells` **~ -27.2 LUFS**, `birds` **~ -30.5 LUFS** (400 ms momentary)
   - Keep variants within each layer matched within ~±0.8 dB when modifying DSP or adding variants, and maintain non-worklet fallback gain parity in `sporadicSynths.ts`.
5. **Resource & Lifecycle Hygiene:**
   - Every scheduled sporadic node should register cleanup with `bindScheduledCleanup` / `SporadicTracker` so nodes disconnect on completion and stop cleanly on `pause()` or `dispose()`.
   - `CoastalAudioEngine.dispose()` must remain idempotent and stop all looping sources.
   - Do not use `Math.random()` or unbounded filters inside worklets without verifying finite, bounded output in `src/__tests__/worklets.test.ts`.

## Layers, Variants & Persistence

- **9 Layers (`LAYER_ORDER`):** `waves`, `rain`, `puddles`, `wind`, `thunder`, `birds`, `gravel`, `foghorn`, `bells`.
  - `foghorn` and `bells` are fully independent layers with separate output gains (`foghornOutGain`, `bellsOutGain`) and audition paths.
- **Per-Layer Variants:**
  - `waves` has 6 variants (`'a'`..`'f'`): Plunging Surf, Spilling Beach, Harbour Lapping, Rocky Surge, Distant Swell, Open Sea.
  - All other layers have 3 variants (`'a'`..`'c'`).
  - `LAYER_DESCRIPTORS[id].variantOrder` is the source of truth for UI rendering (`LayerMixerRow` renders `grid-cols-3`, forming 1×3 or 2×3 grids) and `cloneMix()` validation.
- **Adding or Modifying a Layer:** Update all of the following together:
  1. `SoundLayerId` in `src/types/soundscape.ts`
  2. `LAYER_ORDER`, `LAYER_DESCRIPTORS`, `BUILT_IN_PRESETS`, `cloneMix()`, and `applyMasterStormSweep()` in `src/data/presets.ts`
  3. `ZERO_OFFSETS` and `LAYER_DRIFT_PROFILE` in `src/hooks/useWeatherDrift.ts`
  4. `LAYER_ICONS` (and `SPORADIC_LAYERS` if auditionable) in `src/components/LayerMixerRow.tsx`
  5. `CoastalAudioEngine.ts` (graph routing, `applyAllParameters`, `schedulerTick`, `auditionLayer`, `dispose`)
  6. Auto-audition layer list in `src/App.tsx` (if sporadic)
- **Backwards-Compatible Persistence:** `loadPersistedState()` and `cloneMix()` must safely hydrate older/partial/corrupt JSON from `localStorage`, filling missing layers with defaults, clamping numbers to `[0, 100]`, and resetting invalid variant keys to `'a'`.

## UI & Styling Guidelines

- **Theme Tokens:** Use CSS custom properties set by `useAdaptiveTheme` (`--accent`, `--accent-soft`, `--accent-contrast`, `--surface-elevated`, `--border-subtle`, `--text-primary`, `--text-muted`) together with Tailwind v4 utilities (`src/index.css`).
- **Responsive Mounting:** Desktop (`#utility-deck`) and mobile utility tabs are mutually exclusively mounted via `useIsDesktop()` so form controls never create duplicate DOM IDs.
- **Browser Safety:** Never use `window.alert`, `window.confirm`, or `window.open` (the app runs inside iframes and Android WebViews).
- **English Spelling Standard:** All English user-facing texts and documentation (including `src/i18n/en.ts`, `src/data/presets.ts`, HTML/PWA metadata, Android notification copy, `README.md`, and `AGENTS.md`) must use **British English spelling with `-ise` endings** (e.g. `minimise`, `maximise`, `normalise`, `synthesiser`, `harbour`, `colour`, `draught`, `modelled`, `cancelled`, `artefact`). Keep code identifiers, CSS/Web API names, and persisted IDs (such as preset ID `'harbor-fog'`) unchanged.

## Android & Release Tooling

- Changes to `scripts/configure-android.mjs` or `android-native/` must remain idempotent across repeated runs (verified by `src/__tests__/hooksAndLogic.test.ts`).
- Changes to `scripts/resolve-release-version.mjs` must pass `src/__tests__/releaseVersion.test.mjs`.
