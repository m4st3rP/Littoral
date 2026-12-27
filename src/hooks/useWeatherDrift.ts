import {useEffect, useMemo, useRef, useState} from 'react';
import {cloneMix, LAYER_ORDER} from '../data/presets';
import {LayerMixMap, SoundLayerId, WeatherDriftState} from '../types/soundscape';

const ZERO_OFFSETS: Record<SoundLayerId, number> = {
  waves: 0,
  rain: 0,
  puddles: 0,
  wind: 0,
  thunder: 0,
  birds: 0,
  gravel: 0,
  foghorn: 0,
  bells: 0,
};

export const DRIFT_RAMP_SEC = 20;

export interface DriftSpeedParams {
  amplitude: number;
  rate: number;
  /** Mean-reversion correlation time in seconds (macro-weather timescale). */
  tauSec: number;
  /** Diffusion coefficient for the normalized OU process. */
  sigma: number;
}

export interface OuDriftState {
  synoptic: number;
  layers: Record<SoundLayerId, number>;
}

const LAYER_DRIFT_PROFILE: Record<
  SoundLayerId,
  {scale: number; tauMult: number; synopticCoupling: number}
> = {
  waves: {scale: 0.9, tauMult: 1.15, synopticCoupling: 0.35},
  rain: {scale: 1.0, tauMult: 0.85, synopticCoupling: 0.52},
  puddles: {scale: 0.9, tauMult: 0.9, synopticCoupling: 0.48},
  wind: {scale: 1.0, tauMult: 0.75, synopticCoupling: 0.55},
  thunder: {scale: 0.85, tauMult: 1.25, synopticCoupling: 0.42},
  birds: {scale: 0.65, tauMult: 1.05, synopticCoupling: -0.22},
  gravel: {scale: 0.8, tauMult: 1.1, synopticCoupling: 0.32},
  foghorn: {scale: 0.7, tauMult: 1.35, synopticCoupling: 0.12},
  bells: {scale: 0.72, tauMult: 1.25, synopticCoupling: 0.25},
};

export function getDriftSpeedParams(speed: WeatherDriftState['speed']): DriftSpeedParams {
  if (speed === 'gentle') return {amplitude: 9, rate: 0.011, tauSec: 1800, sigma: 0.032};
  if (speed === 'natural') return {amplitude: 16, rate: 0.021, tauSec: 960, sigma: 0.052};
  return {amplitude: 25, rate: 0.036, tauSec: 480, sigma: 0.082};
}

export function createOuDriftState(): OuDriftState {
  return {
    synoptic: 0,
    layers: {...ZERO_OFFSETS},
  };
}

/** Unit-variance, finite-support Gaussian approximation (Irwin-Hall N=3). */
function sampleUnitNormal(rng: () => number): number {
  return (rng() + rng() + rng() - 1.5) * 2;
}

/** Exact discrete-time Ornstein-Uhlenbeck step: dX = -(X / tau) dt + sigma dW. */
function stepOuScalar(
  current: number,
  dtSec: number,
  tauSec: number,
  sigma: number,
  rng: () => number,
): number {
  if (dtSec <= 0) return current;
  const phi = Math.exp(-dtSec / Math.max(1, tauSec));
  const noiseStd = sigma * Math.sqrt(Math.max(0, (tauSec * 0.5) * (1 - phi * phi)));
  const next = current * phi + noiseStd * sampleUnitNormal(rng);
  return Math.max(-4, Math.min(4, next));
}

export function stepOuDriftState(
  state: OuDriftState,
  dtSec: number,
  params: Pick<DriftSpeedParams, 'tauSec' | 'sigma'>,
  rng: () => number = Math.random,
): OuDriftState {
  const nextSynoptic = stepOuScalar(
    state.synoptic,
    dtSec,
    params.tauSec * 1.4,
    params.sigma * 0.85,
    rng,
  );
  const nextLayers = {...state.layers};
  for (const id of LAYER_ORDER) {
    const profile = LAYER_DRIFT_PROFILE[id];
    nextLayers[id] = stepOuScalar(
      state.layers[id],
      dtSec,
      params.tauSec * profile.tauMult,
      params.sigma,
      rng,
    );
  }
  return {synoptic: nextSynoptic, layers: nextLayers};
}

export function scaleOuDriftOffsets(
  state: OuDriftState,
  amplitude: number,
  envelope01 = 1,
): Record<SoundLayerId, number> {
  const amp = amplitude * Math.max(0, Math.min(1, envelope01));
  const offsets = {...ZERO_OFFSETS};
  if (amp === 0) return offsets;
  for (const id of LAYER_ORDER) {
    const profile = LAYER_DRIFT_PROFILE[id];
    const combined =
      state.layers[id] * (1 - Math.abs(profile.synopticCoupling) * 0.45) +
      state.synoptic * profile.synopticCoupling;
    offsets[id] = Math.tanh(combined * 0.75) * amp * profile.scale;
  }
  return offsets;
}

function computeQuantizedSignature(
  layers: LayerMixMap,
  offsets: Record<SoundLayerId, number>,
): string {
  let sig = '';
  for (const id of LAYER_ORDER) {
    const layer = layers[id];
    if (!layer.enabled) continue;
    const clamped = Math.max(0, Math.min(100, Math.round(layer.intensity + offsets[id])));
    sig += `${id}:${clamped};`;
  }
  return sig;
}

/**
 * Computes slowly evolving, non-periodic per-layer intensity modulation via a bounded
 * Ornstein-Uhlenbeck stochastic weather process when Weather Drift is active.
 * Smoothly ramps in from zero over 20 seconds and preserves continuity across speed changes.
 * Only commits state updates when at least one enabled layer's rounded integer intensity changes.
 */
export function useWeatherDrift(
  layers: LayerMixMap,
  drift: WeatherDriftState,
  isPlaying: boolean,
): LayerMixMap {
  const [driftOffsets, setDriftOffsets] = useState<Record<SoundLayerId, number>>(ZERO_OFFSETS);
  const layersRef = useRef<LayerMixMap>(layers);
  layersRef.current = layers;
  const speedRef = useRef<WeatherDriftState['speed']>(drift.speed);
  speedRef.current = drift.speed;

  const lastSigRef = useRef<string>('');
  const ouStateRef = useRef<OuDriftState>(createOuDriftState());
  const activeSecRef = useRef<number>(0);
  const currentAmpRef = useRef<number>(getDriftSpeedParams(drift.speed).amplitude);

  useEffect(() => {
    if (!isPlaying || !drift.enabled) {
      lastSigRef.current = '';
      ouStateRef.current = createOuDriftState();
      activeSecRef.current = 0;
      currentAmpRef.current = getDriftSpeedParams(speedRef.current).amplitude;
      setDriftOffsets((prev) => (prev === ZERO_OFFSETS ? prev : ZERO_OFFSETS));
      return;
    }

    let lastTickMs = performance.now();
    currentAmpRef.current = getDriftSpeedParams(speedRef.current).amplitude;
    lastSigRef.current = computeQuantizedSignature(layersRef.current, ZERO_OFFSETS);

    const id = window.setInterval(() => {
      const nowMs = performance.now();
      const dt = Math.max(0, Math.min(5, (nowMs - lastTickMs) / 1000));
      lastTickMs = nowMs;

      const params = getDriftSpeedParams(speedRef.current);
      ouStateRef.current = stepOuDriftState(ouStateRef.current, dt, params);
      activeSecRef.current += dt;
      // Smooth amplitude transition when changing drift speed without jumping
      const ampBlend = Math.min(1, dt * 0.25);
      currentAmpRef.current += (params.amplitude - currentAmpRef.current) * ampBlend;

      // Smoothstep ramp-in from 0 -> 1 over DRIFT_RAMP_SEC so enabling drift never causes an initial jump
      const t = Math.min(1, activeSecRef.current / DRIFT_RAMP_SEC);
      const envelope = t * t * (3 - 2 * t);

      const nextOffsets = scaleOuDriftOffsets(ouStateRef.current, currentAmpRef.current, envelope);
      const sig = computeQuantizedSignature(layersRef.current, nextOffsets);
      if (sig !== lastSigRef.current) {
        lastSigRef.current = sig;
        setDriftOffsets(nextOffsets);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [isPlaying, drift.enabled]);

  return useMemo<LayerMixMap>(() => {
    if (!drift.enabled || !isPlaying) return layers;
    const next = cloneMix(layers);
    for (const id of LAYER_ORDER) {
      if (next[id].enabled) {
        next[id].intensity = Math.max(
          0,
          Math.min(100, Math.round(next[id].intensity + driftOffsets[id])),
        );
      }
    }
    return next;
  }, [layers, drift.enabled, isPlaying, driftOffsets]);
}
