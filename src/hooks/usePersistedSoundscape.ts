import {useEffect, useMemo, useRef, useState} from 'react';
import {BUILT_IN_PRESETS, cloneMix} from '../data/presets';
import {
  CoastalPreset,
  LayerMixMap,
  VisualSettings,
  WeatherDriftState,
} from '../types/soundscape';

export const STORAGE_KEY = 'littoral:state:v1';

export interface PersistedState {
  layers: LayerMixMap;
  activePresetId: string | null;
  customPresets: CoastalPreset[];
  masterVolume: number;
  drift: WeatherDriftState;
  visuals: VisualSettings;
  wakeLockEnabled: boolean;
}

export function loadPersistedState(): PersistedState {
  const fallback: PersistedState = {
    layers: cloneMix(BUILT_IN_PRESETS[0].layers),
    activePresetId: BUILT_IN_PRESETS[0].id,
    customPresets: [],
    masterVolume: 78,
    drift: {...BUILT_IN_PRESETS[0].drift},
    visuals: {nightMode: false},
    wakeLockEnabled: false,
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const mergedLayers = parsed.layers
      ? cloneMix({...fallback.layers, ...parsed.layers})
      : fallback.layers;
    const validSpeed =
      parsed.drift?.speed === 'gentle' ||
      parsed.drift?.speed === 'natural' ||
      parsed.drift?.speed === 'dramatic'
        ? parsed.drift.speed
        : fallback.drift.speed;

    return {
      layers: mergedLayers,
      activePresetId:
        parsed.activePresetId !== undefined ? parsed.activePresetId : fallback.activePresetId,
      customPresets: Array.isArray(parsed.customPresets)
        ? parsed.customPresets
            .filter((p): p is CoastalPreset => Boolean(p && typeof p.id === 'string' && typeof p.name === 'string'))
            .map((p) => ({
              ...p,
              layers: cloneMix(p.layers || {}),
            }))
        : [],
      masterVolume:
        typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)
          ? Math.max(0, Math.min(100, parsed.masterVolume))
          : fallback.masterVolume,
      drift: parsed.drift
        ? {enabled: Boolean(parsed.drift.enabled), speed: validSpeed}
        : fallback.drift,
      visuals: {nightMode: Boolean(parsed.visuals?.nightMode)},
      wakeLockEnabled: Boolean(parsed.wakeLockEnabled),
    };
  } catch {
    return fallback;
  }
}

export function usePersistedSoundscape() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [layers, setLayers] = useState<LayerMixMap>(initial.layers);
  const [customPresets, setCustomPresets] = useState<CoastalPreset[]>(initial.customPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(initial.activePresetId);
  const [masterVolume, setMasterVolume] = useState<number>(initial.masterVolume);
  const [drift, setDrift] = useState<WeatherDriftState>(initial.drift);
  const [visuals, setVisuals] = useState<VisualSettings>(initial.visuals);
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(initial.wakeLockEnabled);

  const latestPayloadRef = useRef<PersistedState>(initial);
  latestPayloadRef.current = {
    layers,
    activePresetId,
    customPresets,
    masterVolume,
    drift,
    visuals,
    wakeLockEnabled,
  };

  // Debounce localStorage writes during continuous slider drags + flush on pagehide
  useEffect(() => {
    const save = () => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(latestPayloadRef.current));
      } catch {
        // Storage unavailable
      }
    };

    const timerId = window.setTimeout(save, 350);
    return () => window.clearTimeout(timerId);
  }, [layers, activePresetId, customPresets, masterVolume, drift, visuals, wakeLockEnabled]);

  useEffect(() => {
    const flush = () => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(latestPayloadRef.current));
      } catch {
        // Storage unavailable
      }
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  return {
    initial,
    layers,
    setLayers,
    customPresets,
    setCustomPresets,
    activePresetId,
    setActivePresetId,
    masterVolume,
    setMasterVolume,
    drift,
    setDrift,
    visuals,
    setVisuals,
    wakeLockEnabled,
    setWakeLockEnabled,
  };
}
