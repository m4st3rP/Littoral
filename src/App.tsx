import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
  Clock,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import {CoastalAudioEngine} from './audio/CoastalAudioEngine';
import {AndroidApkPanel} from './components/AndroidApkPanel';
import {CoastalHorizonCanvas} from './components/CoastalHorizonCanvas';
import {LayerMixerRow} from './components/LayerMixerRow';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PresetsPanel} from './components/PresetsPanel';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SleepTimerPanel} from './components/SleepTimerPanel';
import {
  BUILT_IN_PRESETS,
  cloneMix,
  computeStormIndex,
  getWeatherBand,
  LAYER_DESCRIPTORS,
  LAYER_ORDER,
} from './data/presets';
import {useMediaSessionAndWakeLock} from './hooks/useMediaSessionAndWakeLock';
import {usePWAInstall} from './hooks/usePWAInstall';
import {
  CoastalPreset,
  LayerMixMap,
  LayerVariant,
  MobileTab,
  SoundLayerId,
  VisualSettings,
  WeatherDriftState,
} from './types/soundscape';
import {computeAdaptiveTheme} from './utils/adaptiveTheme';
import {getAndroidBridge} from './utils/androidBridge';

const STORAGE_KEY = 'littoral:state:v1';

interface PersistedState {
  layers: LayerMixMap;
  activePresetId: string | null;
  customPresets: CoastalPreset[];
  masterVolume: number;
  drift: WeatherDriftState;
  visuals: VisualSettings;
  wakeLockEnabled: boolean;
}

function loadPersistedState(): PersistedState {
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
    return {
      layers: mergedLayers,
      activePresetId:
        parsed.activePresetId !== undefined ? parsed.activePresetId : fallback.activePresetId,
      customPresets: Array.isArray(parsed.customPresets)
        ? parsed.customPresets.map((p) => ({
            ...p,
            layers: cloneMix(p.layers || {}),
          }))
        : [],
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? Math.max(0, Math.min(100, parsed.masterVolume))
          : fallback.masterVolume,
      drift: parsed.drift ? {...fallback.drift, ...parsed.drift} : fallback.drift,
      visuals: {nightMode: Boolean(parsed.visuals?.nightMode)},
      wakeLockEnabled: Boolean(parsed.wakeLockEnabled),
    };
  } catch {
    return fallback;
  }
}

function formatShortClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [layers, setLayers] = useState<LayerMixMap>(initial.layers);
  const [customPresets, setCustomPresets] = useState<CoastalPreset[]>(initial.customPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(initial.activePresetId);
  const [masterVolume, setMasterVolume] = useState<number>(initial.masterVolume);
  const [drift, setDrift] = useState<WeatherDriftState>(initial.drift);
  const [visuals, setVisuals] = useState<VisualSettings>(initial.visuals);
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(initial.wakeLockEnabled);

  const [isPlaying, setIsPlaying] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('mixer');
  const [desktopUtilityTab, setDesktopUtilityTab] = useState<'presets' | 'timer' | 'android'>(
    'presets',
  );
  const [toast, setToast] = useState<string | null>(null);

  // Weather drift offsets per layer (-28..+28)
  const [driftOffsets, setDriftOffsets] = useState<Record<SoundLayerId, number>>({
    waves: 0,
    rain: 0,
    puddles: 0,
    wind: 0,
    thunder: 0,
    birds: 0,
    gravel: 0,
    foghorn: 0,
  });

  // Sleep timer state
  const [timerEndAt, setTimerEndAt] = useState<number | null>(null);
  const [timerTotalSec, setTimerTotalSec] = useState<number>(0);
  const [timerRemainingSec, setTimerRemainingSec] = useState<number | null>(null);

  // Persistent procedural Web Audio engine instance
  const engineRef = useRef<CoastalAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new CoastalAudioEngine(initial.layers);
  }

  const toastTimeoutRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Compute effective mix combining user baselines + organic weather drift
  const effectiveLayers = useMemo<LayerMixMap>(() => {
    if (!drift.enabled) return layers;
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
  }, [layers, drift.enabled, driftOffsets]);

  const stormIndex = useMemo(() => computeStormIndex(effectiveLayers), [effectiveLayers]);
  const stormPct = Math.round(stormIndex * 100);
  const weatherBand = getWeatherBand(stormPct);

  const allPresets = useMemo(
    () => [...customPresets, ...BUILT_IN_PRESETS],
    [customPresets],
  );

  const activePresetName = useMemo(() => {
    const found = allPresets.find((p) => p.id === activePresetId);
    return found ? found.name : 'Custom Shoreline';
  }, [allPresets, activePresetId]);

  const {isInstallable, isInstalled, isIOS} = usePWAInstall();
  const hasNativeInstallButton = !isInstalled && (isInstallable || isIOS);

  // Sync adaptive sky & OLED Night Mode CSS variables + mobile browser theme-color
  const theme = useMemo(
    () => computeAdaptiveTheme(stormIndex, visuals.nightMode),
    [stormIndex, visuals.nightMode],
  );

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.visualMode = visuals.nightMode ? 'night' : 'adaptive';
    root.style.setProperty('--sky-top', theme.skyTop);
    root.style.setProperty('--sky-mid', theme.skyMid);
    root.style.setProperty('--sky-horizon', theme.skyHorizon);
    root.style.setProperty('--surface', theme.surface);
    root.style.setProperty('--surface-elevated', theme.surfaceElevated);
    root.style.setProperty('--border-subtle', theme.borderSubtle);
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--accent-soft', theme.accentSoft);
    root.style.setProperty('--accent-contrast', theme.accentContrast);
    root.style.setProperty('--text-primary', theme.textPrimary);
    root.style.setProperty('--text-muted', theme.textMuted);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme.themeColorMeta);
    }
    try {
      getAndroidBridge()?.setSystemBarColor(theme.themeColorMeta);
    } catch {
      // Ignore native bridge color update failure
    }
  }, [theme, visuals.nightMode]);

  // Persist user settings & mixes offline in localStorage
  useEffect(() => {
    const payload: PersistedState = {
      layers,
      activePresetId,
      customPresets,
      masterVolume,
      drift,
      visuals,
      wakeLockEnabled,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage unavailable
    }
  }, [layers, activePresetId, customPresets, masterVolume, drift, visuals, wakeLockEnabled]);

  // Push mix & master volume updates smoothly into procedural DSP engine
  useEffect(() => {
    engineRef.current?.setMix(effectiveLayers, 0.25);
  }, [effectiveLayers]);

  useEffect(() => {
    engineRef.current?.setMasterVolume(masterVolume / 100);
  }, [masterVolume]);

  // Cleanup Web Audio context on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  // Organic Weather Drift modulation loop (incommensurate slow curves per layer)
  useEffect(() => {
    if (!isPlaying || !drift.enabled) {
      setDriftOffsets({
        waves: 0,
        rain: 0,
        puddles: 0,
        wind: 0,
        thunder: 0,
        birds: 0,
        gravel: 0,
        foghorn: 0,
      });
      return;
    }

    const startMs = performance.now();
    const amplitude = drift.speed === 'gentle' ? 9 : drift.speed === 'natural' ? 16 : 25;
    const rate = drift.speed === 'gentle' ? 0.011 : drift.speed === 'natural' ? 0.021 : 0.036;

    const id = window.setInterval(() => {
      const elapsed = (performance.now() - startMs) / 1000;
      setDriftOffsets({
        waves: Math.sin(elapsed * rate * 1.0) * amplitude * 0.9,
        rain: Math.sin(elapsed * rate * 1.37 + 1.2) * amplitude,
        puddles: Math.sin(elapsed * rate * 1.29 + 1.9) * amplitude * 0.9,
        wind: Math.sin(elapsed * rate * 1.63 + 2.5) * amplitude,
        thunder: Math.sin(elapsed * rate * 0.79 + 0.7) * amplitude * 0.85,
        birds: Math.sin(elapsed * rate * 1.13 + 3.8) * amplitude * 0.65,
        gravel: Math.sin(elapsed * rate * 1.04 + 0.3) * amplitude * 0.8,
        foghorn: Math.sin(elapsed * rate * 0.67 + 4.4) * amplitude * 0.7,
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [isPlaying, drift.enabled, drift.speed]);

  const handlePlay = useCallback(async () => {
    if (!engineRef.current) return;
    engineRef.current.setMasterVolume(masterVolume / 100);
    engineRef.current.setFadeMultiplier(1);
    await engineRef.current.start();
    setIsPlaying(true);
  }, [masterVolume]);

  const handlePause = useCallback(async () => {
    if (!engineRef.current) return;
    setIsPlaying(false);
    await engineRef.current.pause();
  }, []);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      void handlePause();
    } else {
      void handlePlay();
    }
  }, [isPlaying, handlePause, handlePlay]);

  // Drift-corrected Sleep Timer with smooth final 60-second fade-out
  const isFadingOut =
    timerRemainingSec !== null && timerRemainingSec <= Math.min(60, timerTotalSec);

  useEffect(() => {
    if (timerEndAt === null) {
      setTimerRemainingSec(null);
      engineRef.current?.setFadeMultiplier(1);
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
      setTimerRemainingSec(remaining);

      const fadeWindow = Math.min(60, Math.max(10, timerTotalSec));
      if (remaining <= fadeWindow && remaining > 0) {
        const linear = remaining / fadeWindow;
        // Logarithmic-feeling exponential fade curve for natural sleep transition
        engineRef.current?.setFadeMultiplier(Math.max(0.01, linear * linear));
      } else if (remaining > fadeWindow) {
        engineRef.current?.setFadeMultiplier(1);
      }

      if (remaining <= 0) {
        setTimerEndAt(null);
        setTimerRemainingSec(null);
        void handlePause().then(() => {
          engineRef.current?.setFadeMultiplier(1);
        });
        showToast('Sleep timer finished — soundscape paused');
      }
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [timerEndAt, timerTotalSec, handlePause, showToast]);

  const handleStartTimer = useCallback(
    (minutes: number) => {
      const total = Math.max(60, Math.round(minutes * 60));
      setTimerTotalSec(total);
      setTimerEndAt(Date.now() + total * 1000);
      if (!isPlaying) {
        void handlePlay();
      }
      showToast(`Sleep timer set for ${minutes} min`);
    },
    [isPlaying, handlePlay, showToast],
  );

  const handleExtendTimer = useCallback(
    (extraMinutes: number) => {
      if (timerEndAt === null) return;
      const extraMs = extraMinutes * 60 * 1000;
      setTimerTotalSec((prev) => prev + extraMinutes * 60);
      setTimerEndAt((prev) => (prev !== null ? prev + extraMs : null));
      showToast(`Extended timer by ${extraMinutes} min`);
    },
    [timerEndAt, showToast],
  );

  const handleCancelTimer = useCallback(() => {
    setTimerEndAt(null);
    setTimerRemainingSec(null);
    engineRef.current?.setFadeMultiplier(1);
    showToast('Sleep timer cancelled');
  }, [showToast]);

  // Layer control handlers
  const handleToggleLayer = useCallback((id: SoundLayerId) => {
    setActivePresetId(null);
    setLayers((prev) => {
      const next = cloneMix(prev);
      next[id].enabled = !next[id].enabled;
      if (next[id].enabled && next[id].level === 0) {
        next[id].level = 45;
      }
      return next;
    });
  }, []);

  const handleLevelChange = useCallback((id: SoundLayerId, level: number) => {
    setActivePresetId(null);
    setLayers((prev) => {
      const next = cloneMix(prev);
      next[id].level = level;
      if (level > 0 && !next[id].enabled) {
        next[id].enabled = true;
      } else if (level === 0 && next[id].enabled) {
        next[id].enabled = false;
      }
      return next;
    });
  }, []);

  const handleIntensityChange = useCallback((id: SoundLayerId, intensity: number) => {
    setActivePresetId(null);
    setLayers((prev) => {
      const next = cloneMix(prev);
      next[id].intensity = intensity;
      if (!next[id].enabled) {
        next[id].enabled = true;
        if (next[id].level === 0) next[id].level = 50;
      }
      return next;
    });
  }, []);

  const handleVariantChange = useCallback(
    (id: SoundLayerId, variant: LayerVariant) => {
      setActivePresetId(null);
      setLayers((prev) => {
        const next = cloneMix(prev);
        next[id].variant = variant;
        if (!next[id].enabled) {
          next[id].enabled = true;
          if (next[id].level === 0) next[id].level = 55;
        }
        // Push immediately to audio engine so audition reflects the newly picked variant right away
        engineRef.current?.setMix(next, 0.16);
        return next;
      });
      const label = LAYER_DESCRIPTORS[id].variants[variant].label;
      showToast(`${LAYER_DESCRIPTORS[id].name}: ${label}`);

      if (isPlaying && (id === 'thunder' || id === 'birds' || id === 'foghorn')) {
        window.setTimeout(() => engineRef.current?.auditionLayer(id), 80);
      }
    },
    [isPlaying, showToast],
  );

  // Master Storminess macro sweep (proportionally guides all enabled layers from Calm to Stormy)
  const handleMasterStormSweep = useCallback((targetStorm: number) => {
    setActivePresetId(null);
    setLayers((prev) => {
      const next = cloneMix(prev);
      const enabledIds = LAYER_ORDER.filter((id) => next[id].enabled);
      if (enabledIds.length === 0) {
        next.waves.enabled = true;
        next.waves.intensity = targetStorm;
        return next;
      }
      for (const id of enabledIds) {
        // Subtle organic spread around macro target so layers retain natural texture
        const offset =
          id === 'waves'
            ? 2
            : id === 'wind'
              ? 4
              : id === 'rain'
                ? 0
                : id === 'puddles'
                  ? -2
                  : id === 'thunder'
                    ? -4
                    : id === 'gravel'
                      ? -2
                      : -6;
        next[id].intensity = Math.max(0, Math.min(100, targetStorm + offset));
      }
      return next;
    });
  }, []);

  const handleSelectPreset = useCallback(
    (preset: CoastalPreset) => {
      const cloned = cloneMix(preset.layers);
      setLayers(cloned);
      setDrift({...preset.drift});
      setActivePresetId(preset.id);
      engineRef.current?.setMix(cloned, 0.55);
      showToast(`Loaded ${preset.name}`);
    },
    [showToast],
  );

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const created: CoastalPreset = {
        id: `custom-${Date.now()}`,
        name,
        description: `Custom ${weatherBand.toLowerCase()} coastal mix.`,
        isBuiltIn: false,
        createdAt: Date.now(),
        layers: cloneMix(layers),
        drift: {...drift},
      };
      setCustomPresets((prev) => [created, ...prev]);
      setActivePresetId(created.id);
      showToast(`Saved "${name}"`);
    },
    [layers, drift, weatherBand, showToast],
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      setCustomPresets((prev) => prev.filter((p) => p.id !== id));
      if (activePresetId === id) {
        setActivePresetId(null);
      }
      showToast('Deleted custom mix');
    },
    [activePresetId, showToast],
  );

  const cyclePreset = useCallback(
    (direction: 1 | -1) => {
      const idx = allPresets.findIndex((p) => p.id === activePresetId);
      const nextIdx =
        idx === -1
          ? 0
          : (idx + direction + allPresets.length) % allPresets.length;
      handleSelectPreset(allPresets[nextIdx]);
    },
    [allPresets, activePresetId, handleSelectPreset],
  );

  const handleResetToCalm = useCallback(() => {
    handleSelectPreset(BUILT_IN_PRESETS[0]);
  }, [handleSelectPreset]);

  // Wire Android Lock-Screen MediaSession & Screen Wake Lock
  const {wakeLockSupported, wakeLockActive} = useMediaSessionAndWakeLock({
    isPlaying,
    presetName: activePresetName,
    weatherLabel: `${weatherBand} Coast · ${stormPct}%`,
    onPlay: () => void handlePlay(),
    onPause: () => void handlePause(),
    onNextPreset: () => cyclePreset(1),
    onPreviousPreset: () => cyclePreset(-1),
    wakeLockEnabled,
  });

  const activeLayerCount = LAYER_ORDER.filter((id) => layers[id].enabled).length;

  const navigateDesktopSection = (tab: 'presets' | 'timer' | 'android' | 'mixer') => {
    if (tab === 'mixer') {
      document.getElementById('sound-deck')?.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    setDesktopUtilityTab(tab);
    document.getElementById('utility-deck')?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  };

  return (
    <div className="coastal-backdrop min-h-screen flex flex-col">
      {/* Top Bar: strict 3-zone single-row contract */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md pt-safe"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className="font-display text-xl font-medium tracking-tight whitespace-nowrap shrink-0"
            style={{color: 'var(--text-primary)'}}
          >
            Littoral
          </a>

          {/* Zone 2: Clean single-line text navigation links */}
          <nav
            aria-label="Primary sections"
            className="hidden lg:flex items-center gap-7 text-sm font-medium"
            style={{color: 'var(--text-muted)'}}
          >
            <button
              type="button"
              onClick={() => navigateDesktopSection('mixer')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{color: 'var(--text-primary)'}}
            >
              Sound Deck
            </button>
            <button
              type="button"
              onClick={() => navigateDesktopSection('presets')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                color: desktopUtilityTab === 'presets' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              Presets
            </button>
            <button
              type="button"
              onClick={() => navigateDesktopSection('timer')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                color: desktopUtilityTab === 'timer' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              Sleep &amp; Display
            </button>
            <button
              type="button"
              onClick={() => navigateDesktopSection('android')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                color: desktopUtilityTab === 'android' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              Android APK
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {hasNativeInstallButton ? (
              <PWAInstallButton />
            ) : (
              <button
                type="button"
                onClick={togglePlay}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Listen
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main
        id="top"
        className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:py-8 lg:pb-12"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8 lg:items-start">
          {/* LEFT COLUMN: Living Adaptive / Night Horizon + Transport + Desktop Utility Deck */}
          <div className="lg:col-span-5 space-y-6">
            {/* Horizon Stage Card */}
            <section className="surface-panel overflow-hidden rounded-3xl">
              {/* Live Native-Refresh Coastal Horizon Canvas */}
              <div className="relative h-[220px] sm:h-[260px] w-full overflow-hidden">
                <CoastalHorizonCanvas
                  stormIndex={stormIndex}
                  nightMode={visuals.nightMode}
                  isPlaying={isPlaying}
                  layers={effectiveLayers}
                  telemetry={engineRef.current.telemetry}
                />

                {/* Measured contrast scrim for legible overlay text */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/15" />

                {/* Horizon Overlay Content */}
                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 flex items-end justify-between gap-4">
                  <div className="min-w-0">
                    <p
                      className="text-xs font-mono-data truncate"
                      style={{color: 'var(--text-muted)'}}
                    >
                      {weatherBand} · {stormPct}%
                      {visuals.nightMode ? ' · Night' : ' · Adaptive'}
                      {drift.enabled && isPlaying ? ' · Drifting' : ''}
                    </p>
                    <h1
                      className="font-display text-2xl sm:text-3xl font-medium tracking-tight mt-1 text-balance"
                      style={{color: '#f4f8fa'}}
                    >
                      {activePresetName}
                    </h1>
                    {timerRemainingSec !== null && (
                      <p
                        className="text-xs font-mono-data mt-1"
                        style={{color: 'var(--accent)'}}
                      >
                        Sleep timer · {formatShortClock(timerRemainingSec)}
                        {isFadingOut ? ' · Fading out' : ''}
                      </p>
                    )}
                  </div>

                  {/* Primary Master Play / Pause Anchor */}
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause coastal soundscape' : 'Play coastal soundscape'}
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-lg transition-transform active:scale-95 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    {isPlaying ? (
                      <Pause className="h-6 w-6 fill-current" />
                    ) : (
                      <Play className="h-6 w-6 fill-current translate-x-0.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Master Transport & Visual Atmosphere Toolbar */}
              <div className="p-5 sm:p-6 space-y-5">
                {/* Quick Display & Drift Controls */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nextNight = !visuals.nightMode;
                      setVisuals({nightMode: nextNight});
                      showToast(nextNight ? 'Night Mode visuals enabled' : 'Adaptive Sky enabled');
                    }}
                    aria-pressed={visuals.nightMode}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: visuals.nightMode
                        ? 'var(--accent-soft)'
                        : 'rgba(255,255,255,0.03)',
                      borderColor: visuals.nightMode ? 'var(--accent)' : 'var(--border-subtle)',
                      color: visuals.nightMode ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    {visuals.nightMode ? (
                      <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{visuals.nightMode ? 'Night Mode' : 'Adaptive Sky'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextDrift = !drift.enabled;
                      setDrift((d) => ({...d, enabled: nextDrift}));
                      showToast(
                        nextDrift ? 'Weather Drift evolving slowly' : 'Weather Drift paused',
                      );
                    }}
                    aria-pressed={drift.enabled}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: drift.enabled
                        ? 'var(--accent-soft)'
                        : 'rgba(255,255,255,0.03)',
                      borderColor: drift.enabled ? 'var(--accent)' : 'var(--border-subtle)',
                      color: drift.enabled ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <Wind className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Weather Drift</span>
                  </button>
                </div>

                {/* Master Storminess & Master Volume Sliders */}
                <div className="space-y-2.5 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <label
                        htmlFor="master-storminess"
                        className="font-medium"
                        style={{color: 'var(--text-muted)'}}
                      >
                        Coast Intensity (All Active Layers)
                      </label>
                      <span className="font-mono-data" style={{color: 'var(--accent)'}}>
                        {weatherBand} · {stormPct}%
                      </span>
                    </div>
                    <input
                      id="master-storminess"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={stormPct}
                      onChange={(e) => handleMasterStormSweep(Number(e.target.value))}
                      className="coastal-slider"
                      style={{'--slider-pct': `${stormPct}%`} as React.CSSProperties}
                    />
                    <div
                      className="flex items-center justify-between text-[11px] -mt-2"
                      style={{color: 'var(--text-muted)'}}
                    >
                      <span>Calm Shore</span>
                      <span>Overcast Surf</span>
                      <span>Heavy Storm</span>
                    </div>
                  </div>

                  <div className="pt-2">
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <label
                        htmlFor="master-volume"
                        className="inline-flex items-center gap-1.5 font-medium"
                        style={{color: 'var(--text-muted)'}}
                      >
                        {masterVolume === 0 ? (
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Master Output
                      </label>
                      <span className="font-mono-data">{masterVolume}%</span>
                    </div>
                    <input
                      id="master-volume"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={masterVolume}
                      onChange={(e) => setMasterVolume(Number(e.target.value))}
                      className="coastal-slider"
                      style={{'--slider-pct': `${masterVolume}%`} as React.CSSProperties}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Desktop Utility Panel (Presets / Sleep & Display / Android APK) */}
            <section
              id="utility-deck"
              className="hidden lg:block surface-panel rounded-3xl p-6"
            >
              <div className="grid grid-cols-3 gap-1.5 rounded-xl p-1 bg-black/20 mb-6">
                <button
                  type="button"
                  onClick={() => setDesktopUtilityTab('presets')}
                  className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor:
                      desktopUtilityTab === 'presets' ? 'var(--surface-elevated)' : 'transparent',
                    color:
                      desktopUtilityTab === 'presets' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  Presets
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopUtilityTab('timer')}
                  className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor:
                      desktopUtilityTab === 'timer' ? 'var(--surface-elevated)' : 'transparent',
                    color: desktopUtilityTab === 'timer' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  Sleep &amp; Display
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopUtilityTab('android')}
                  className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor:
                      desktopUtilityTab === 'android' ? 'var(--surface-elevated)' : 'transparent',
                    color:
                      desktopUtilityTab === 'android' ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  Android APK
                </button>
              </div>

              {desktopUtilityTab === 'presets' && (
                <PresetsPanel
                  builtInPresets={BUILT_IN_PRESETS}
                  customPresets={customPresets}
                  activePresetId={activePresetId}
                  onSelectPreset={handleSelectPreset}
                  onSaveCustomPreset={handleSaveCustomPreset}
                  onDeleteCustomPreset={handleDeleteCustomPreset}
                />
              )}

              {desktopUtilityTab === 'timer' && (
                <SleepTimerPanel
                  timerRemainingSec={timerRemainingSec}
                  timerTotalSec={timerTotalSec}
                  isFadingOut={isFadingOut}
                  onStartTimer={handleStartTimer}
                  onExtendTimer={handleExtendTimer}
                  onCancelTimer={handleCancelTimer}
                  drift={drift}
                  onDriftChange={setDrift}
                  visuals={visuals}
                  onVisualsChange={setVisuals}
                  wakeLockEnabled={wakeLockEnabled}
                  wakeLockSupported={wakeLockSupported}
                  wakeLockActive={wakeLockActive}
                  onWakeLockToggle={() => setWakeLockEnabled((v) => !v)}
                />
              )}

              {desktopUtilityTab === 'android' && <AndroidApkPanel />}
            </section>
          </div>

          {/* RIGHT COLUMN: 7-Layer Coastal Sound Console (always visible on desktop; tab-switched on mobile) */}
          <div className="lg:col-span-7">
            {/* Mixer View */}
            <section
              id="sound-deck"
              className={`surface-panel rounded-3xl p-5 sm:p-6 ${
                mobileTab === 'mixer' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="flex items-center justify-between gap-4 pb-4 border-b" style={{borderColor: 'var(--border-subtle)'}}>
                <div>
                  <h2 className="font-display text-xl font-medium tracking-tight">
                    Coastal Sound Layers
                  </h2>
                  <p className="text-xs font-mono-data mt-0.5" style={{color: 'var(--text-muted)'}}>
                    {activeLayerCount} of {LAYER_ORDER.length} active · Procedural non-repeating synthesis
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetToCalm}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Calm Cove
                </button>
              </div>

              <div className="divide-y mt-2" style={{borderColor: 'var(--border-subtle)'}}>
                {LAYER_ORDER.map((id) => (
                  <LayerMixerRow
                    key={id}
                    id={id}
                    config={layers[id]}
                    effectiveIntensity={effectiveLayers[id].intensity}
                    isDrifting={drift.enabled && isPlaying}
                    isPlaying={isPlaying}
                    onToggle={handleToggleLayer}
                    onLevelChange={handleLevelChange}
                    onIntensityChange={handleIntensityChange}
                    onVariantChange={handleVariantChange}
                    onAudition={(layerId) => engineRef.current?.auditionLayer(layerId)}
                  />
                ))}
              </div>
            </section>

            {/* Mobile-Only Tab Panels (Presets, Sleep & Display, Android APK) */}
            {mobileTab === 'presets' && (
              <section className="lg:hidden surface-panel rounded-3xl p-5">
                <PresetsPanel
                  builtInPresets={BUILT_IN_PRESETS}
                  customPresets={customPresets}
                  activePresetId={activePresetId}
                  onSelectPreset={(preset) => {
                    handleSelectPreset(preset);
                    setMobileTab('mixer');
                  }}
                  onSaveCustomPreset={handleSaveCustomPreset}
                  onDeleteCustomPreset={handleDeleteCustomPreset}
                />
              </section>
            )}

            {mobileTab === 'timer' && (
              <section className="lg:hidden surface-panel rounded-3xl p-5">
                <SleepTimerPanel
                  timerRemainingSec={timerRemainingSec}
                  timerTotalSec={timerTotalSec}
                  isFadingOut={isFadingOut}
                  onStartTimer={handleStartTimer}
                  onExtendTimer={handleExtendTimer}
                  onCancelTimer={handleCancelTimer}
                  drift={drift}
                  onDriftChange={setDrift}
                  visuals={visuals}
                  onVisualsChange={setVisuals}
                  wakeLockEnabled={wakeLockEnabled}
                  wakeLockSupported={wakeLockSupported}
                  wakeLockActive={wakeLockActive}
                  onWakeLockToggle={() => setWakeLockEnabled((v) => !v)}
                />
              </section>
            )}

            {mobileTab === 'android' && (
              <section className="lg:hidden surface-panel rounded-3xl p-5">
                <AndroidApkPanel />
              </section>
            )}
          </div>
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (keeps aggregate sticky chrome <= 15% of viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md lg:hidden pb-safe"
        style={{
          backgroundColor: 'var(--surface-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="grid grid-cols-4 h-14 items-center">
          {(
            [
              {id: 'mixer', label: 'Mixer', icon: SlidersHorizontal},
              {id: 'presets', label: 'Presets', icon: Bookmark},
              {id: 'timer', label: 'Timer', icon: Clock},
              {id: 'android', label: 'Android', icon: Smartphone},
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMobileTab(item.id)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
                style={{color: active ? 'var(--accent)' : 'var(--text-muted)'}}
              >
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-intrusive Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 right-4 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md lg:bottom-6 lg:right-6"
          style={{
            backgroundColor: 'var(--surface-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {toast}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
