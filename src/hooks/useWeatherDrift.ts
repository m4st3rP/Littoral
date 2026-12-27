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
  const lastSigRef = useRef<string>('');

  useEffect(() => {
    if (!isPlaying || !drift.enabled) {
      lastSigRef.current = '';
      setDriftOffsets((prev) => (prev === ZERO_OFFSETS ? prev : ZERO_OFFSETS));
      return;
    }

    const startMs = performance.now();
    const amplitude = drift.speed === 'gentle' ? 9 : drift.speed === 'natural' ? 16 : 25;
    const rate = drift.speed === 'gentle' ? 0.011 : drift.speed === 'natural' ? 0.021 : 0.036;
    lastSigRef.current = computeQuantizedSignature(layersRef.current, ZERO_OFFSETS);

    const id = window.setInterval(() => {
      const elapsed = (performance.now() - startMs) / 1000;
      const nextOffsets: Record<SoundLayerId, number> = {
        waves: Math.sin(elapsed * rate * 1.0) * amplitude * 0.9,
        rain: Math.sin(elapsed * rate * 1.37 + 1.2) * amplitude,
        puddles: Math.sin(elapsed * rate * 1.29 + 1.9) * amplitude * 0.9,
        wind: Math.sin(elapsed * rate * 1.63 + 2.5) * amplitude,
        thunder: Math.sin(elapsed * rate * 0.79 + 0.7) * amplitude * 0.85,
        birds: Math.sin(elapsed * rate * 1.13 + 3.8) * amplitude * 0.65,
        gravel: Math.sin(elapsed * rate * 1.04 + 0.3) * amplitude * 0.8,
        foghorn: Math.sin(elapsed * rate * 0.67 + 4.4) * amplitude * 0.7,
      };
      const sig = computeQuantizedSignature(layersRef.current, nextOffsets);
      if (sig !== lastSigRef.current) {
        lastSigRef.current = sig;
        setDriftOffsets(nextOffsets);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [isPlaying, drift.enabled, drift.speed]);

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
