# WebAssembly Audio DSP Feasibility Study for Littoral

**Date:** December 28, 2026  
**Scope:** Evaluating whether moving Littoral's procedural audio synthesis (`CoastalAudioEngine`, `LittoralLiquidProcessor`, `LittoralActorsProcessor`, and `buffers.ts`) into a WebAssembly (WASM) module is warranted, grounded in empirical profiling on this codebase.

---

## 1. Executive Summary

**Recommendation: Do not migrate Littoral's audio engine to WebAssembly right now.**

1. **Much of Littoral already runs in native browser C++.** The 3.6 s stereo Dark Velvet Noise convolution reverb (`ConvolverNode`), master dynamics compressor, ~30 `BiquadFilterNode`s, stereo panners, continuous noise beds, and sporadic event graphs (`sporadicSynths.ts`: thunder, foghorns, wave crashes) execute inside Chromium/WebKit's native C++ audio engine.
2. **Pure TypeScript worklet optimisations recover substantial headroom with zero toolchain cost.** Applying targeted TS/DSP optimisations (bell idle sleep below -120 dB, normalised half-turn parabolic sine/cosine in bubble and gravel oscillators, Padé rational `fastTanh`, RK4 common-subexpression elimination, and lazy fallback buffers with `xorshift32` synthesis) reduced **worst-case 9-layer peak CPU by 27.4%** (20.1% → 14.6% of the 2.67 ms quantum budget) and cut **cold startup buffer generation by 43.7%** (459 ms → 259 ms).
3. **Revisit a Hybrid Rust + WASM SIMD128 worklet core only if** field profiling on budget Android devices (screen-off Capacitor WebView playback) still shows audio underruns or unacceptable overnight battery draw, **or** if Littoral expands to share one native DSP core across Web, native Android (Oboe/JNI), and iOS (AVAudioEngine), or adds much heavier per-sample DSP (binaural HRTF, FDN reverb, physical waveguide surf).

---

## 2. Current Audio Architecture Split

Littoral's audio pipeline divides cleanly into three execution tiers:

| Tier | Modules | Runtime | Role |
|---|---|---|---|
| **Native Web Audio Graph** | `CoastalAudioEngine.ts`, `sporadicSynths.ts` | Browser C++ (SIMD FFT & biquads) | Master HPF, `DynamicsCompressorNode`, 3.6 s stereo `ConvolverNode` reverb, wave/rain/puddle filter banks, Farnell 5-band wood deck resonators, 4-stage thunder, pneumatic foghorns, wave crash bursts |
| **Off-Thread Custom DSP** | `liquid.worklet.ts`, `coastalActors.worklet.ts` | AudioWorklet (V8 / JSC JIT) | Velvet noise foam, 20 wave + 48 puddle Minnaert bubbles, 16 rain impacts + 16 puddle drops, OU wind + Aeolian wires/foliage/TBL, Conan ARMA + PhISM gravel, 24-mode Gold–Rader bronze bell buoy + 4-tapper ODE, 4-voice Mindlin RK4 gull syrinx + Doppler |
| **Control & Startup** | `CoastalAudioEngine.ts` (50 ms tick), `buffers.ts` | Main Thread JS | Stochastic event scheduling, attention token bucket, ducking choreography, cold-start procedural noise & DVN reverb IR generation |

Because the custom DSP is already isolated inside two zero-allocation, Structure-of-Arrays (`Float32Array`) `AudioWorkletProcessor` classes, only the **Off-Thread Custom DSP** tier is a plausible WASM target.

---

## 3. Empirical Benchmarks (Before vs. After TypeScript Optimisations)

All measurements were taken on Node 22 (V8) at **48 kHz** with a **128-sample render quantum** (**2,666.7 µs** real-time budget per quantum), running 3,750 quanta (10 s of continuous audio) after JIT warmup. Post-optimisation timings were measured on Rolldown-bundled ESM modules matching Vite's `?worker&url` production worklet output.

### Real-Time Quantum Render Cost (48 kHz, 128 samples)

| Workload | Baseline TS (µs / % RT) | Optimised Bundled TS (µs / % RT) | Delta |
|---|---:|---:|---:|
| **Typical preset** (waves + rain + wind) | 116.9 µs (4.38%) | **92.3 µs (3.46%)** | **-21.0%** |
| **`liquid.worklet.ts` (100% stress)** | 149.1 µs (5.59%) | **110.7 µs (4.15%)** | **-25.8%** |
| ↳ Wave Minnaert bubbles (20 voices max) | 49.6 µs (1.86%) | **26.2 µs (0.98%)** | **-47.2% (1.89×)** |
| ↳ Rain sheet + sparse grit + 16 impacts | 40.2 µs (1.51%) | **37.3 µs (1.40%)** | -7.2% |
| ↳ Puddles (48 bubbles + 16 drops) | 99.1 µs (3.72%) | **61.9 µs (2.32%)** | **-37.5% (1.60×)** |
| **`coastalActors.worklet.ts` steady** (wind + gravel + bell) | 219.5 µs (8.23%) | **173.5 µs (6.51%)** | **-21.0%** |
| ↳ Wind (100% intensity, all sub-layers) | 69.3 µs (2.60%) | **63.5 µs (2.38%)** | -8.4% |
| ↳ Gravel (100% exposed backwash drag) | 82.3 µs (3.08%) | **55.0 µs (2.06%)** | **-33.2% (1.50×)** |
| ↳ Harbour bell ringing (24 Gold–Rader modes) | 89.0 µs (3.34%) | **32.8 µs (1.23%)** | **-63.1% (2.71×)** |
| ↳ Harbour bell idle (enabled, between strikes) | 89.0 µs (3.34%) | **20.6 µs (0.77%)** | **-76.9% (4.32×)** |
| ↳ 4× simultaneous Mindlin RK4 gulls | 153.6 µs (5.76%) | **136.6 µs (5.12%)** | -11.1% |
| **`coastalActors.worklet.ts` peak** (+4 gulls) | 386.6 µs (14.50%) | **278.4 µs (10.44%)** | **-28.0%** |
| **Combined 100% worst-case peak** | **535.8 µs (20.09%)** | **389.0 µs (14.59%)** | **-27.4% (1.38×)** |

### Cold Startup Buffer Synthesis (`buildAudioBuffers()` at 48 kHz)

| Path | Baseline TS | Optimised TS | Delta |
|---|---:|---:|---:|
| Standard AudioWorklet startup (fallbacks deferred) | 459.3 ms | **258.7 ms** | **-43.7% (-200.6 ms)** |
| Fallback path (`velvetFoam` + `sparseRain` accessed) | 459.3 ms | **349.6 ms** | **-23.9% (-109.7 ms)** |

### Mobile / Throttled-Core Headroom Note

On budget/mid-range Android devices running Capacitor WebView with the screen off (OS power-saving LITTLE cores), single-thread JS execution is typically **3×–5× slower** than desktop V8:
- **Typical preset** (~3.5% desktop) scales to **~10%–17% mobile RT budget** — comfortable for overnight sleep-timer playback.
- **Worst-case 9-layer storm + 4-gull chorus** (~14.6% desktop, down from 20.1%) scales to **~44%–73% mobile RT budget** — well within safe bounds on modern phones, though still the scenario to watch on low-end hardware.

---

## 4. Technical Analysis of a WASM Migration

### Where WASM + SIMD128 Would Deliver Real Gains (~2×–4× on Remaining Worklet Cost)

1. **4× Mindlin RK4 Gull Syrinx (currently 136.6 µs — now the #1 hotspot):** Tight 4-stage × 3–5 substep ODE loops with Hermite Doppler interpolation. Rust/C++ `f32`/`f64` code with hardware FMA, zero bounds checks, and zero JIT warmup/deopt jitter on the first gull call of a session would cut this roughly 2.5×–3.5×.
2. **24-Mode Bronze Bell Buoy (currently 32.8 µs ringing):** 24 independent coupled-form resonators map cleanly onto 6 `f32x4` WASM SIMD128 lanes (~2.5×–3× faster when actively ringing).
3. **Wind & Gravel SVF Banks (currently 118.5 µs combined):** Replacing JS `SvfState` objects with flat SoA linear memory and processing stereo L/R filter pairs in SIMD lanes gives ~2×–3× speedup.
4. **Minnaert Bubble Pools (currently 88.1 µs combined max):** Vectorising 4 bubble voices per SIMD128 lane eliminates scalar loop overhead.

### Where WASM Is Counterproductive

- **`ConvolverNode` (3.6 s stereo DVN reverb):** Replacing browser-native SIMD partitioned FFT convolution with custom WASM FFT code increases bundle size and engineering complexity with no performance advantage.
- **Standard Web Audio filtering/routing (`CoastalAudioEngine.ts`, `sporadicSynths.ts`):** Rewriting ~30 native biquads, panners, compressor, and sporadic envelopes into a monolithic WASM engine duplicates battle-tested native C++ code.

### Repo-Specific Integration & Operational Costs

1. **AudioWorklet Instantiation Boilerplate:** `AudioWorkletGlobalScope` has no `fetch()`. The `.wasm` binary must be fetched/compiled on the main thread (or inlined) and transferred via `processorOptions` or `port.postMessage`. (Note: `SharedArrayBuffer` and COOP/COEP headers are *not* required if control remains on `AudioParam` + `MessagePort`.)
2. **Per-Quantum Memory Copy:** `process()` still runs in JS and copies 10 stereo buses (`20 × 128` floats = 10 KB/quantum) out of WASM linear memory into Web Audio's output `Float32Array`s (~1–2 µs, minor but extra glue).
3. **PWA & Capacitor Android Packaging:**
   - `vite.config.ts` Workbox `globPatterns` (`**/*.{js,css,html,ico,png,svg,woff,woff2,json}`) must add `wasm`.
   - Any future CSP must allow `'wasm-unsafe-eval'`.
   - Older Android WebViews without WASM SIMD128 require dual-build detection or a scalar fallback alongside the existing non-worklet fallbacks.
4. **Dual-Language Toolchain & Test Ergonomics:** Today `npm test` (`vitest`), `npm run lint` (`tsc --noEmit`), and `npm run build` (`vite build`) require only Node/TypeScript, and `src/audio/dspMath.ts` + `src/audio/workletParams.ts` are shared directly across engine, worklets, and tests. Adding Rust (`cargo` / `wasm-pack`) or C++ (`emscripten`) complicates CI, Capacitor builds, and cross-boundary parameter invariants.

---

## 5. Architecture Options & Decision Criteria

| Option | Real-Time CPU | Startup / Bundle | Build & Test Complexity | Verdict |
|---|---|---|---|---|
| **A. Optimised TypeScript AudioWorklets *(Implemented)*** | **~1.4× faster peak; 2.7×–4.3× faster bell; 1.6×–1.9× faster bubbles** | **-201 ms faster cold start**, +0 KB | None (100% TS + Vitest) | **Chosen now** |
| **B. Hybrid WASM (Rust + SIMD128 for the 2 worklets only)** | Additional ~2×–3× on worklets; zero JIT deopt jitter | +25–60 KB `.wasm` | Medium (Rust toolchain + JS glue + SIMD fallback + PWA glob) | **Trigger only on mobile evidence or heavier DSP** |
| **C. Monolithic WASM Engine (replace Web Audio graph)** | Mixed (worse/heavier for 3.6 s convolution reverb) | +150–400 KB `.wasm` | High (rebuilds Web Audio nodes) | **Only if building a shared native Android Oboe / iOS engine or offline WAV export** |

### Concrete Triggers to Revisit Option B (Hybrid WASM)

1. Real-device profiling on a low-end Android phone (Capacitor APK, screen off, sleep timer active) records Web Audio underruns or >5%/hr audio-attributed battery drain under the optimised TS engine.
2. Future roadmap adds CPU-heavy per-sample DSP that cannot leverage native Web Audio nodes (e.g., head-tracked binaural HRTF, physical FDTD/waveguide surf, or >8 simultaneous RK4 physical bird/animal voices).
3. Littoral moves off WebView audio on mobile to a shared native Rust/C++ core (Android Oboe / iOS AVAudioEngine) where WASM becomes a free compilation target for the web build.

---

## 6. Summary of Applied TypeScript Optimisations

Implemented in this study:

- **`src/audio/dspMath.ts`:** Added `fastTanh` (Padé (5,4) rational approximation clamped to `[-1, 1]`, max error < 0.002 across the real line and < 0.00003 for `|x| <= 2`) and `fastSinHalfTurn` / `fastCosHalfTurn` (refined parabolic trig on `[-1, 1]` half-turns, max error < 0.0012 / ~-59 dB THD).
- **`src/audio/worklets/liquid.worklet.ts`:** Replaced per-sample `Math.sin()` across the 20-voice wave bubble pool, 48-voice puddle bubble + click pool, and 16-voice puddle drop pool with `fastSinHalfTurn`, compacted phase accumulators to `Float32Array`, added pool-cleared early exits, and hoisted hot typed arrays out of the 128-sample loop.
- **`src/audio/worklets/coastalActors.worklet.ts`:** Added automatic **-120 dB idle sleep** for the 24-mode harbour bell bank (while keeping the 200 Hz wave-roll ODE running to wake immediately on strikes), hoisted bell modal arrays and split the non-impulse fast path, replaced `Math.tanh` and gravel `Math.cos` calls with `fastTanh` / `fastCosHalfTurn`, and applied common-subexpression elimination inside the 4-stage RK4 Mindlin gull syrinx substep loop.
- **`src/audio/buffers.ts` & `src/audio/CoastalAudioEngine.ts`:** Replaced ~8M per-sample `Math.random()` calls in buffer builders with a session-seeded local `xorshift32` PRNG, converted `velvetFoam` and `sparseRain` fallback buffers into lazy memoised getters so they are never allocated when `liquidWorklet` loads, and reordered startup so worklet loading completes (and checks cancellation) before synchronous buffer synthesis.
