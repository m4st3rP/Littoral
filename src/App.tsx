import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bookmark,
  Clock,
  Globe,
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
  applyMasterStormSweep,
  BUILT_IN_PRESETS,
  cloneMix,
  computeMasterIntensityPct,
  computeStormIndex,
  getWeatherBand,
  LAYER_DESCRIPTORS,
  LAYER_ORDER,
} from './data/presets';
import {useAdaptiveTheme} from './hooks/useAdaptiveTheme';
import {useIsDesktop} from './hooks/useIsDesktop';
import {useMediaSessionAndWakeLock} from './hooks/useMediaSessionAndWakeLock';
import {usePersistedSoundscape} from './hooks/usePersistedSoundscape';
import {useSleepTimer} from './hooks/useSleepTimer';
import {useWeatherDrift} from './hooks/useWeatherDrift';
import {getLocalizedPresetCopy, getTranslations, useI18n} from './i18n/I18nContext';
import {CoastalPreset, LayerVariant, MobileTab, SoundLayerId} from './types/soundscape';
import {getAndroidBridge} from './utils/androidBridge';

function formatShortClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const {locale, setLocale, t} = useI18n();
  const {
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
  } = usePersistedSoundscape();

  const [isPlaying, setIsPlaying] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('mixer');
  const [desktopUtilityTab, setDesktopUtilityTab] = useState<'presets' | 'timer' | 'android'>(
    'presets',
  );
  const [toast, setToast] = useState<string | null>(null);

  const isDesktop = useIsDesktop();
  const isNativeAndroid = useMemo(
    () => Boolean(getAndroidBridge()?.isNativeAndroid?.()),
    [],
  );

  // Persistent procedural Web Audio engine instance (StrictMode-safe via generation counter)
  const [engine] = useState(() => new CoastalAudioEngine(initial.layers));
  const nextMixTauRef = useRef<number>(0.25);

  const toastTimeoutRef = useRef<number | null>(null);
  const auditionTimeoutRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      toastTimeoutRef.current = null;
      setToast(null);
    }, 2600);
  }, []);

  // Cleanup Web Audio context and pending timeouts on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = null;
      }
      if (auditionTimeoutRef.current !== null) {
        window.clearTimeout(auditionTimeoutRef.current);
        auditionTimeoutRef.current = null;
      }
      engine.dispose();
    };
  }, [engine]);

  const effectiveLayers = useWeatherDrift(layers, drift, isPlaying);

  const stormIndex = useMemo(() => computeStormIndex(effectiveLayers), [effectiveLayers]);
  const stormPct = Math.round(stormIndex * 100);
  const baseMasterIntensityPct = useMemo(() => computeMasterIntensityPct(layers), [layers]);
  const effectiveMasterIntensityPct = useMemo(
    () => computeMasterIntensityPct(effectiveLayers),
    [effectiveLayers],
  );
  const weatherBand = getWeatherBand(stormPct);
  const masterIntensityBand = getWeatherBand(effectiveMasterIntensityPct);
  const weatherBandLabel = t.weather.bands[weatherBand];
  const masterIntensityBandLabel = t.weather.bands[masterIntensityBand];

  const allPresets = useMemo(
    () => [...customPresets, ...BUILT_IN_PRESETS],
    [customPresets],
  );

  const activePresetName = useMemo(() => {
    const found = allPresets.find((p) => p.id === activePresetId);
    return found ? getLocalizedPresetCopy(t, found).name : t.horizon.customShoreline;
  }, [allPresets, activePresetId, t]);

  const handleToggleLanguage = useCallback(() => {
    const nextLocale = locale === 'de' ? 'en' : 'de';
    setLocale(nextLocale);
    showToast(getTranslations(nextLocale).toasts.languageSwitched);
  }, [locale, setLocale, showToast]);

  // Sync adaptive sky & OLED Night Mode CSS variables + deduplicated Android bar tint
  useAdaptiveTheme(stormIndex, visuals.nightMode);

  // Push mix & master volume updates smoothly into procedural DSP engine (single authoritative path)
  useEffect(() => {
    const tau = nextMixTauRef.current;
    nextMixTauRef.current = 0.25;
    engine.setMix(effectiveLayers, tau);
  }, [engine, effectiveLayers]);

  useEffect(() => {
    engine.setMasterVolume(masterVolume / 100);
  }, [engine, masterVolume]);

  const handleFadeMultiplierChange = useCallback(
    (multiplier01: number) => {
      engine.setFadeMultiplier(multiplier01);
    },
    [engine],
  );

  const resumeFadeRef = useRef<() => number>(() => 1);
  const primeSilentAudioRef = useRef<() => void>(() => undefined);

  const handlePlay = useCallback(async (): Promise<boolean> => {
    primeSilentAudioRef.current();
    engine.setMasterVolume(masterVolume / 100);
    engine.setFadeMultiplier(resumeFadeRef.current());
    try {
      const started = await engine.start();
      if (started) {
        setIsPlaying(true);
        return true;
      }
      return false;
    } catch {
      setIsPlaying(false);
      showToast(t.toasts.audioStartFailed);
      return false;
    }
  }, [engine, masterVolume, showToast, t]);

  const handlePause = useCallback(async () => {
    setIsPlaying(false);
    await engine.pause();
  }, [engine]);

  const sleepTimerMessages = useMemo(
    () => ({
      finished: t.toasts.sleepTimerFinished,
      setForMinutes: t.toasts.sleepTimerSet,
      extendedByMinutes: t.toasts.sleepTimerExtended,
      cancelled: t.toasts.sleepTimerCancelled,
    }),
    [t],
  );

  const {
    timerTotalSec,
    timerRemainingSec,
    isFadingOut,
    startTimer: handleStartTimer,
    extendTimer: handleExtendTimer,
    cancelTimer: handleCancelTimer,
    getResumeFadeMultiplier,
  } = useSleepTimer({
    isPlaying,
    onStartPlayback: handlePlay,
    onPausePlayback: handlePause,
    onFadeMultiplierChange: handleFadeMultiplierChange,
    onToast: showToast,
    messages: sleepTimerMessages,
  });

  resumeFadeRef.current = getResumeFadeMultiplier;

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      void handlePause();
    } else {
      void handlePlay();
    }
  }, [isPlaying, handlePause, handlePlay]);

  // Layer control handlers
  const handleToggleLayer = useCallback(
    (id: SoundLayerId) => {
      setActivePresetId(null);
      setLayers((prev) => {
        const next = cloneMix(prev);
        next[id].enabled = !next[id].enabled;
        if (next[id].enabled && next[id].level === 0) {
          next[id].level = 45;
        }
        return next;
      });
    },
    [setActivePresetId, setLayers],
  );

  const handleLevelChange = useCallback(
    (id: SoundLayerId, level: number) => {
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
    },
    [setActivePresetId, setLayers],
  );

  const handleIntensityChange = useCallback(
    (id: SoundLayerId, intensity: number) => {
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
    },
    [setActivePresetId, setLayers],
  );

  const handleVariantChange = useCallback(
    (id: SoundLayerId, variant: LayerVariant) => {
      setActivePresetId(null);
      nextMixTauRef.current = 0.16;
      setLayers((prev) => {
        const next = cloneMix(prev);
        next[id].variant = variant;
        if (!next[id].enabled) {
          next[id].enabled = true;
          if (next[id].level === 0) next[id].level = 55;
        }
        return next;
      });

      const localizedLayer = t.layers[id];
      const label =
        localizedLayer.variants[variant]?.label ??
        LAYER_DESCRIPTORS[id].variants[variant]?.label ??
        variant.toUpperCase();
      showToast(`${localizedLayer.name}: ${label}`);

      if (isPlaying && (id === 'thunder' || id === 'birds' || id === 'foghorn' || id === 'bells')) {
        if (auditionTimeoutRef.current !== null) {
          window.clearTimeout(auditionTimeoutRef.current);
        }
        auditionTimeoutRef.current = window.setTimeout(() => {
          auditionTimeoutRef.current = null;
          engine.auditionLayer(id);
        }, 80);
      }
    },
    [engine, isPlaying, setActivePresetId, setLayers, showToast, t],
  );

  const handleAuditionLayer = useCallback(
    (layerId: SoundLayerId) => {
      engine.auditionLayer(layerId);
    },
    [engine],
  );

  // Master Coast Intensity sweep (guides all active layers cleanly from 0% to 100%)
  const handleMasterStormSweep = useCallback(
    (targetIntensity: number) => {
      setActivePresetId(null);
      setLayers((prev) => applyMasterStormSweep(prev, targetIntensity));
    },
    [setActivePresetId, setLayers],
  );

  const handleSetAllEnabled = useCallback(
    (enabled: boolean) => {
      setActivePresetId(null);
      nextMixTauRef.current = 0.28;
      setLayers((prev) => {
        const next = cloneMix(prev);
        for (const id of LAYER_ORDER) {
          next[id].enabled = enabled;
          if (enabled && next[id].level === 0) {
            next[id].level = 45;
          }
        }
        return next;
      });
      showToast(enabled ? t.toasts.allLayersEnabled : t.toasts.allLayersDisabled);
    },
    [setActivePresetId, setLayers, showToast, t],
  );

  const handleSetAllLevels = useCallback(
    (level: 0 | 50 | 100) => {
      setActivePresetId(null);
      nextMixTauRef.current = 0.25;
      setLayers((prev) => {
        const next = cloneMix(prev);
        for (const id of LAYER_ORDER) {
          next[id].level = level;
        }
        return next;
      });
      showToast(
        level === 0
          ? t.toasts.allLevelsMinimised
          : level === 50
            ? t.toasts.allLevelsMedium
            : t.toasts.allLevelsMaximised,
      );
    },
    [setActivePresetId, setLayers, showToast, t],
  );

  const handleSetAllIntensities = useCallback(
    (intensity: 0 | 50 | 100) => {
      setActivePresetId(null);
      nextMixTauRef.current = 0.25;
      setLayers((prev) => {
        const next = cloneMix(prev);
        for (const id of LAYER_ORDER) {
          next[id].intensity = intensity;
        }
        return next;
      });
      showToast(
        intensity === 0
          ? t.toasts.allIntensitiesMinimised
          : intensity === 50
            ? t.toasts.allIntensitiesMedium
            : t.toasts.allIntensitiesMaximised,
      );
    },
    [setActivePresetId, setLayers, showToast, t],
  );

  const handleSelectPreset = useCallback(
    (preset: CoastalPreset) => {
      const cloned = cloneMix(preset.layers);
      nextMixTauRef.current = 0.55;
      setLayers(cloned);
      setDrift({...preset.drift});
      setActivePresetId(preset.id);
      const presetName = getLocalizedPresetCopy(t, preset).name;
      showToast(t.toasts.loadedPreset(presetName));
    },
    [setActivePresetId, setDrift, setLayers, showToast, t],
  );

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const created: CoastalPreset = {
        id: `custom-${Date.now()}`,
        name,
        description: t.presetsPanel.customMixDescription(weatherBand),
        isBuiltIn: false,
        createdAt: Date.now(),
        layers: cloneMix(layers),
        drift: {...drift},
      };
      setCustomPresets((prev) => [created, ...prev]);
      setActivePresetId(created.id);
      showToast(t.toasts.savedPreset(name));
    },
    [layers, drift, weatherBand, setActivePresetId, setCustomPresets, showToast, t],
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      setCustomPresets((prev) => prev.filter((p) => p.id !== id));
      if (activePresetId === id) {
        setActivePresetId(null);
      }
      showToast(t.toasts.deletedCustomMix);
    },
    [activePresetId, setActivePresetId, setCustomPresets, showToast, t],
  );

  const cyclePreset = useCallback(
    (direction: 1 | -1) => {
      const idx = allPresets.findIndex((p) => p.id === activePresetId);
      const nextIdx =
        idx === -1 ? 0 : (idx + direction + allPresets.length) % allPresets.length;
      handleSelectPreset(allPresets[nextIdx]);
    },
    [allPresets, activePresetId, handleSelectPreset],
  );

  const handleResetToCalm = useCallback(() => {
    handleSelectPreset(BUILT_IN_PRESETS[0]);
  }, [handleSelectPreset]);

  // Wire Android Lock-Screen MediaSession & Screen Wake Lock
  const {wakeLockSupported, wakeLockActive, primeSilentAudio} = useMediaSessionAndWakeLock({
    isPlaying,
    presetName: activePresetName,
    weatherLabel: t.weather.coastLabels[weatherBand],
    artistLabel: t.meta.mediaArtist,
    onPlay: () => void handlePlay(),
    onPause: () => void handlePause(),
    onNextPreset: () => cyclePreset(1),
    onPreviousPreset: () => cyclePreset(-1),
    onDuck: (ducked) => engine.setAudioFocusDuck(ducked ? 0.35 : 1.0),
    wakeLockEnabled,
  });

  primeSilentAudioRef.current = primeSilentAudio;

  const activeLayerCount = LAYER_ORDER.filter((id) => layers[id].enabled).length;

  const navigateDesktopSection = (tab: 'presets' | 'timer' | 'android' | 'mixer') => {
    if (tab === 'mixer') {
      document.getElementById('sound-deck')?.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    setDesktopUtilityTab(tab);
    document.getElementById('utility-deck')?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  };

  const renderUtilityPanel = (
    tab: 'presets' | 'timer' | 'android',
    closeMobileOnPresetSelect = false,
  ) => {
    if (tab === 'presets') {
      return (
        <PresetsPanel
          builtInPresets={BUILT_IN_PRESETS}
          customPresets={customPresets}
          activePresetId={activePresetId}
          onSelectPreset={(preset) => {
            handleSelectPreset(preset);
            if (closeMobileOnPresetSelect) setMobileTab('mixer');
          }}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
        />
      );
    }
    if (tab === 'timer') {
      return (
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
      );
    }
    if (!isNativeAndroid && tab === 'android') {
      return <AndroidApkPanel />;
    }
    return null;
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
            aria-label={t.nav.primaryAria}
            className="hidden lg:flex items-center gap-7 text-sm font-medium"
            style={{color: 'var(--text-muted)'}}
          >
            <button
              type="button"
              onClick={() => navigateDesktopSection('mixer')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{color: 'var(--text-primary)'}}
            >
              {t.nav.soundDeck}
            </button>
            <button
              type="button"
              onClick={() => navigateDesktopSection('presets')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                color: desktopUtilityTab === 'presets' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {t.nav.presets}
            </button>
            <button
              type="button"
              onClick={() => navigateDesktopSection('timer')}
              className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                color: desktopUtilityTab === 'timer' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {t.nav.sleepAndDisplay}
            </button>
            {!isNativeAndroid && (
              <button
                type="button"
                onClick={() => navigateDesktopSection('android')}
                className="hover:opacity-100 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  color: desktopUtilityTab === 'android' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {t.nav.androidApk}
              </button>
            )}
          </nav>

          {/* Zone 3: Language toggle + optional PWA install + Persistent Play/Pause primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleLanguage}
              aria-label={t.meta.switchLanguageAria}
              title={t.meta.switchLanguageAria}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-mono-data font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
                backgroundColor: 'var(--surface-elevated)',
              }}
            >
              <Globe className="h-3.5 w-3.5" style={{color: 'var(--accent)'}} aria-hidden="true" />
              <span>{locale.toUpperCase()}</span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? t.nav.pauseSoundscapeAria : t.nav.playSoundscapeAria}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {t.nav.pause}
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {t.nav.listen}
                </>
              )}
            </button>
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
                  telemetry={engine.telemetry}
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
                      {weatherBandLabel} · {stormPct}%
                      {visuals.nightMode ? ` · ${t.horizon.modeNight}` : ` · ${t.horizon.modeAdaptive}`}
                      {drift.enabled && isPlaying ? ` · ${t.horizon.drifting}` : ''}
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
                        {t.horizon.sleepTimerLabel} · {formatShortClock(timerRemainingSec)}
                        {!isPlaying
                          ? ` · ${t.horizon.paused}`
                          : isFadingOut
                            ? ` · ${t.horizon.fadingOut}`
                            : ''}
                      </p>
                    )}
                  </div>

                  {/* Primary Master Play / Pause Anchor */}
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? t.nav.pauseSoundscapeAria : t.nav.playSoundscapeAria}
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
                      showToast(
                        nextNight ? t.toasts.nightModeEnabled : t.toasts.adaptiveSkyEnabled,
                      );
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
                    <span>{visuals.nightMode ? t.horizon.nightMode : t.horizon.adaptiveSky}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextDrift = !drift.enabled;
                      setDrift((d) => ({...d, enabled: nextDrift}));
                      showToast(
                        nextDrift ? t.toasts.weatherDriftEnabled : t.toasts.weatherDriftPaused,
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
                    <span>{t.horizon.weatherDrift}</span>
                  </button>
                </div>

                {/* Master Coast Intensity & Master Volume Sliders */}
                <div className="space-y-2.5 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <label
                        htmlFor="master-storminess"
                        className="font-medium"
                        style={{color: 'var(--text-muted)'}}
                      >
                        {t.horizon.coastIntensityLabel}
                      </label>
                      <span className="font-mono-data" style={{color: 'var(--accent)'}}>
                        {masterIntensityBandLabel} · {effectiveMasterIntensityPct}%
                        {drift.enabled &&
                        isPlaying &&
                        effectiveMasterIntensityPct !== baseMasterIntensityPct
                          ? ' ~'
                          : ''}
                      </span>
                    </div>
                    <input
                      id="master-storminess"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={baseMasterIntensityPct}
                      onChange={(e) => handleMasterStormSweep(Number(e.target.value))}
                      className="coastal-slider"
                      style={{'--slider-pct': `${baseMasterIntensityPct}%`} as React.CSSProperties}
                    />
                    <div
                      className="flex items-center justify-between text-[11px] -mt-2"
                      style={{color: 'var(--text-muted)'}}
                    >
                      <span>{t.horizon.calmShore}</span>
                      <span>{t.horizon.overcastSurf}</span>
                      <span>{t.horizon.heavyStorm}</span>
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
                        {t.horizon.masterOutput}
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

            {/* Desktop Utility Panel (mounted only on lg+ viewports to prevent duplicate DOM IDs) */}
            {isDesktop && (
              <section id="utility-deck" className="surface-panel rounded-3xl p-6">
                <div
                  role="tablist"
                  aria-label={t.nav.studioToolsAria}
                  className={`grid ${isNativeAndroid ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 rounded-xl p-1 bg-black/20 mb-6`}
                >
                  <button
                    type="button"
                    role="tab"
                    id="utility-tab-presets"
                    aria-selected={desktopUtilityTab === 'presets'}
                    aria-controls="utility-tabpanel"
                    onClick={() => setDesktopUtilityTab('presets')}
                    className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor:
                        desktopUtilityTab === 'presets' ? 'var(--surface-elevated)' : 'transparent',
                      color:
                        desktopUtilityTab === 'presets' ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {t.nav.presets}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="utility-tab-timer"
                    aria-selected={desktopUtilityTab === 'timer'}
                    aria-controls="utility-tabpanel"
                    onClick={() => setDesktopUtilityTab('timer')}
                    className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor:
                        desktopUtilityTab === 'timer' ? 'var(--surface-elevated)' : 'transparent',
                      color:
                        desktopUtilityTab === 'timer' ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {t.nav.sleepAndDisplay}
                  </button>
                  {!isNativeAndroid && (
                    <button
                      type="button"
                      role="tab"
                      id="utility-tab-android"
                      aria-selected={desktopUtilityTab === 'android'}
                      aria-controls="utility-tabpanel"
                      onClick={() => setDesktopUtilityTab('android')}
                      className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                      style={{
                        backgroundColor:
                          desktopUtilityTab === 'android'
                            ? 'var(--surface-elevated)'
                            : 'transparent',
                        color:
                          desktopUtilityTab === 'android' ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {t.nav.androidApk}
                    </button>
                  )}
                </div>

                <div
                  id="utility-tabpanel"
                  role="tabpanel"
                  aria-labelledby={`utility-tab-${desktopUtilityTab}`}
                >
                  {renderUtilityPanel(desktopUtilityTab)}
                </div>
              </section>
            )}
          </div>

          {/* RIGHT COLUMN: 8-Layer Coastal Sound Console (always visible on desktop; tab-switched on mobile) */}
          <div className="lg:col-span-7">
            {/* Mixer View */}
            <section
              id="sound-deck"
              className={`surface-panel rounded-3xl p-5 sm:p-6 ${
                mobileTab === 'mixer' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div
                className="pb-4 border-b space-y-3.5"
                style={{borderColor: 'var(--border-subtle)'}}
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-medium tracking-tight">
                      {t.deck.title}
                    </h2>
                    <p
                      className="text-xs font-mono-data mt-0.5"
                      style={{color: 'var(--text-muted)'}}
                    >
                      {t.deck.activeSummary(activeLayerCount, LAYER_ORDER.length)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetToCalm}
                    title={t.deck.resetToPresetTitle(
                      getLocalizedPresetCopy(t, BUILT_IN_PRESETS[0]).name,
                    )}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.deck.reset}
                  </button>
                </div>

                {/* All-Layers Quick Batch Controls */}
                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                  role="group"
                  aria-label={t.deck.batchControlsAria}
                >
                  <div className="rounded-xl bg-black/20 p-1.5 flex items-center justify-between gap-1.5 sm:flex-col sm:items-stretch sm:gap-1">
                    <span
                      className="text-[11px] font-medium pl-1.5 shrink-0 sm:pl-1"
                      style={{color: 'var(--text-muted)'}}
                    >
                      {t.deck.layersLabel}
                    </span>
                    <div className="grid grid-cols-2 gap-1 flex-1 max-w-[180px] sm:max-w-none">
                      <button
                        type="button"
                        onClick={() => handleSetAllEnabled(false)}
                        disabled={activeLayerCount === 0}
                        className="min-h-[32px] rounded-lg px-2 text-xs font-medium transition-colors hover:bg-white/10 disabled:opacity-40 disabled:cursor-default whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t.deck.allOff}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllEnabled(true)}
                        disabled={activeLayerCount === LAYER_ORDER.length}
                        className="min-h-[32px] rounded-lg px-2 text-xs font-medium transition-colors hover:bg-white/10 disabled:opacity-40 disabled:cursor-default whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t.deck.allOn}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-black/20 p-1.5 flex items-center justify-between gap-1.5 sm:flex-col sm:items-stretch sm:gap-1">
                    <span
                      className="text-[11px] font-medium pl-1.5 shrink-0 sm:pl-1"
                      style={{color: 'var(--text-muted)'}}
                    >
                      {t.deck.levelsLabel}
                    </span>
                    <div className="grid grid-cols-3 gap-1 flex-1 max-w-[180px] sm:max-w-none">
                      <button
                        type="button"
                        onClick={() => handleSetAllLevels(0)}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t.deck.min}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllLevels(50)}
                        title={t.deck.allLevelsMediumAria}
                        aria-label={t.deck.allLevelsMediumAria}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t.deck.med}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllLevels(100)}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t.deck.max}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-black/20 p-1.5 flex items-center justify-between gap-1.5 sm:flex-col sm:items-stretch sm:gap-1">
                    <span
                      className="text-[11px] font-medium pl-1.5 shrink-0 sm:pl-1"
                      style={{color: 'var(--text-muted)'}}
                    >
                      {t.deck.intensityLabel}
                    </span>
                    <div className="grid grid-cols-3 gap-1 flex-1 max-w-[180px] sm:max-w-none">
                      <button
                        type="button"
                        onClick={() => handleSetAllIntensities(0)}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {t.deck.min}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllIntensities(50)}
                        title={t.deck.allIntensitiesMediumAria}
                        aria-label={t.deck.allIntensitiesMediumAria}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t.deck.med}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllIntensities(100)}
                        className="min-h-[32px] rounded-lg px-1.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                        style={{
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {t.deck.max}
                      </button>
                    </div>
                  </div>
                </div>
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
                    onAudition={handleAuditionLayer}
                  />
                ))}
              </div>
            </section>

            {/* Mobile-Only Tab Panels (mounted only on < lg viewports) */}
            {!isDesktop && mobileTab !== 'mixer' && (
              <section className="surface-panel rounded-3xl p-5">
                {renderUtilityPanel(mobileTab, true)}
              </section>
            )}
          </div>
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label={t.nav.mobileAria}
        className="fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md lg:hidden pb-safe"
        style={{
          backgroundColor: 'var(--surface-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className={`grid ${isNativeAndroid ? 'grid-cols-3' : 'grid-cols-4'} h-14 items-center`}>
          {(
            [
              {id: 'mixer', label: t.nav.mixer, icon: SlidersHorizontal},
              {id: 'presets', label: t.nav.presets, icon: Bookmark},
              {id: 'timer', label: t.nav.timer, icon: Clock},
              ...(!isNativeAndroid
                ? [{id: 'android' as const, label: t.nav.android, icon: Smartphone}]
                : []),
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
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
