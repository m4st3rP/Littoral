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
};

export const DRIFT_RAMP_SEC = 20;

export function getDriftSpeedParams(speed: WeatherDriftState['speed']): {
  amplitude: number;
  rate: number;
} {
  if (speed === 'gentle') return {amplitude: 9, rate: 0.011};
  if (speed === 'natural') return {amplitude: 16, rate: 0.021};
  return {amplitude: 25, rate: 0.036};
}

export function computeDriftOffsets(
  phase: number,
  amplitude: number,
  envelope01 = 1,
): Record<SoundLayerId, number> {
  const amp = amplitude * Math.max(0, Math.min(1, envelope01));
  return {
    waves: Math.sin(phase * 1.0) * amp * 0.9,
    rain: Math.sin(phase * 1.37 + 1.2) * amp,
    puddles: Math.sin(phase * 1.29 + 1.9) * amp * 0.9,
    wind: Math.sin(phase * 1.63 + 2.5) * amp,
    thunder: Math.sin(phase * 0.79 + 0.7) * amp * 0.85,
    birds: Math.sin(phase * 1.13 + 3.8) * amp * 0.65,
    gravel: Math.sin(phase * 1.04 + 0.3) * amp * 0.8,
    foghorn: Math.sin(phase * 0.67 + 4.4) * amp * 0.7,
  };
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
 * Computes slowly evolving, incommensurate per-layer intensity modulation when Weather Drift is active.
 * Smoothly ramps in from zero over 20 seconds and preserves phase continuity across speed changes.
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
  const phaseRef = useRef<number>(0);
  const activeSecRef = useRef<number>(0);
  const currentAmpRef = useRef<number>(getDriftSpeedParams(drift.speed).amplitude);

  useEffect(() => {
    if (!isPlaying || !drift.enabled) {
      lastSigRef.current = '';
      phaseRef.current = 0;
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

      const {amplitude: targetAmp, rate} = getDriftSpeedParams(speedRef.current);
      phaseRef.current += dt * rate;
      activeSecRef.current += dt;
      // Smooth amplitude transition when changing drift speed without jumping
      const ampBlend = Math.min(1, dt * 0.25);
      currentAmpRef.current += (targetAmp - currentAmpRef.current) * ampBlend;

      // Smoothstep ramp-in from 0 -> 1 over DRIFT_RAMP_SEC so enabling drift never causes an initial jump
      const t = Math.min(1, activeSecRef.current / DRIFT_RAMP_SEC);
      const envelope = t * t * (3 - 2 * t);

      const nextOffsets = computeDriftOffsets(phaseRef.current, currentAmpRef.current, envelope);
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
