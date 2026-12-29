import {DriftSpeed, LayerVariant, SoundLayerId, VariantMeta} from '../types/soundscape';

export type Locale = 'en' | 'de';

export type WeatherBandKey = 'Calm' | 'Moderate' | 'Stormy';

export interface LocalizedLayerText {
  name: string;
  subtitle: string;
  calmLabel: string;
  moderateLabel: string;
  stormyLabel: string;
  variants: Partial<Record<LayerVariant, VariantMeta>>;
}

export interface LocalizedPresetText {
  name: string;
  description: string;
}

export interface TranslationCatalog {
  meta: {
    documentTitle: string;
    mediaArtist: string;
    languageName: string;
    switchLanguageAria: string;
  };
  nav: {
    primaryAria: string;
    mobileAria: string;
    studioToolsAria: string;
    soundDeck: string;
    mixer: string;
    presets: string;
    sleepAndDisplay: string;
    timer: string;
    androidApk: string;
    android: string;
    listen: string;
    pause: string;
    playSoundscapeAria: string;
    pauseSoundscapeAria: string;
  };
  weather: {
    bands: Record<WeatherBandKey, string>;
    coastLabels: Record<WeatherBandKey, string>;
  };
  horizon: {
    canvasAria: string;
    customShoreline: string;
    modeNight: string;
    modeAdaptive: string;
    drifting: string;
    sleepTimerLabel: string;
    paused: string;
    fadingOut: string;
    nightMode: string;
    adaptiveSky: string;
    weatherDrift: string;
    coastIntensityLabel: string;
    calmShore: string;
    overcastSurf: string;
    heavyStorm: string;
    masterOutput: string;
  };
  deck: {
    title: string;
    activeSummary: (active: number, total: number) => string;
    reset: string;
    resetToPresetTitle: (presetName: string) => string;
    batchControlsAria: string;
    layersLabel: string;
    allOff: string;
    allOn: string;
    levelsLabel: string;
    intensityLabel: string;
    min: string;
    med: string;
    max: string;
    allLevelsMediumAria: string;
    allIntensitiesMediumAria: string;
  };
  layerRow: {
    muted: string;
    test: string;
    level: string;
    intensity: string;
    min: string;
    max: string;
    calm: string;
    moderate: string;
    stormy: string;
    toggleAria: (layerName: string, enabled: boolean) => string;
    soundOptionsAria: (layerName: string) => string;
    minimiseLevelAria: (layerName: string) => string;
    midLevelAria: (layerName: string) => string;
    maximiseLevelAria: (layerName: string) => string;
    minimiseIntensityAria: (layerName: string) => string;
    midIntensityAria: (layerName: string) => string;
    maximiseIntensityAria: (layerName: string) => string;
  };
  presetsPanel: {
    saveCurrentMix: string;
    placeholder: string;
    save: string;
    emptyNameError: string;
    yourSavedMixes: string;
    activeLayersCount: (count: number) => string;
    deletePresetAria: (name: string) => string;
    curatedCoastalScenes: string;
    customMixDescription: (bandKey: WeatherBandKey) => string;
  };
  sleepPanel: {
    sleepTimer: string;
    statusFadingOut: string;
    statusActive: string;
    statusIdle: string;
    loweringSoftly: string;
    remainingUntilPause: string;
    extendTenMin: string;
    cancelTimer: string;
    minutesShort: (mins: number) => string;
    customMinutes: string;
    startMinutes: (mins: number) => string;
    weatherDrift: string;
    weatherDriftDesc: string;
    toggleDriftAria: string;
    driftSpeedAria: string;
    driftSpeeds: Record<DriftSpeed, string>;
    visualsAndDisplay: string;
    nightModeVisuals: string;
    nightModeDesc: string;
    toggleNightModeAria: string;
    keepScreenAwake: string;
    wakeLockActive: string;
    wakeLockSupported: string;
    wakeLockNativeAndroid: string;
    wakeLockUnsupported: string;
    toggleWakeLockAria: string;
    language: string;
    languageDesc: string;
    languageGroupAria: string;
  };
  androidPanel: {
    title: string;
    subtitle: string;
    webAppManifest: string;
    manifestReady: string;
    adaptiveIcons: string;
    offlineServiceWorker: string;
    swActive: string;
    swConfigured: string;
    twaAndCapacitorConfigs: string;
    included: string;
    tabTwa: string;
    tabCapacitor: string;
    twaIntroBeforeFile: string;
    twaIntroAfterFile: string;
    copyTwaAria: string;
    twaNoCliBeforeSite: string;
    twaNoCliAfterSite: string;
    capacitorIntroPart1: string;
    capacitorIntroPart2: string;
    capacitorIntroPart3: string;
    copyCapacitorAria: string;
    outputApkLocation: string;
  };
  pwa: {
    installApp: string;
    installShort: string;
    installOnIos: string;
    iosModalTitle: string;
    closeInstructionsAria: string;
    iosStep1Before: string;
    iosStep1Highlight: string;
    iosStep1After: string;
    iosStep2Before: string;
    iosStep2Highlight: string;
    iosStep2After: string;
    iosStep3: string;
    done: string;
  };
  offline: {
    banner: string;
  };
  errorBoundary: {
    title: string;
    description: string;
    reloadButton: string;
  };
  toasts: {
    audioStartFailed: string;
    allLayersEnabled: string;
    allLayersDisabled: string;
    allLevelsMinimised: string;
    allLevelsMedium: string;
    allLevelsMaximised: string;
    allIntensitiesMinimised: string;
    allIntensitiesMedium: string;
    allIntensitiesMaximised: string;
    loadedPreset: (name: string) => string;
    savedPreset: (name: string) => string;
    deletedCustomMix: string;
    nightModeEnabled: string;
    adaptiveSkyEnabled: string;
    weatherDriftEnabled: string;
    weatherDriftPaused: string;
    sleepTimerFinished: string;
    sleepTimerSet: (mins: number) => string;
    sleepTimerExtended: (mins: number) => string;
    sleepTimerCancelled: string;
    languageSwitched: string;
  };
  layers: Record<SoundLayerId, LocalizedLayerText>;
  builtInPresets: Record<string, LocalizedPresetText>;
}
