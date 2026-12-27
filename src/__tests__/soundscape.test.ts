import {afterEach, describe, expect, it} from 'vitest';
import {
  BUILT_IN_PRESETS,
  cloneMix,
  computeMasterIntensityPct,
  computeStormIndex,
  getIntensityLabel,
  getWeatherBand,
  LAYER_ORDER,
} from '../data/presets';
import {loadPersistedState, STORAGE_KEY} from '../hooks/usePersistedSoundscape';
import {computeSleepFadeMultiplier} from '../hooks/useSleepTimer';
import {computeAdaptiveTheme} from '../utils/adaptiveTheme';

describe('soundscape presets and storm index', () => {
  it('computes storm index strictly within [0, 1] for all built-in presets', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const idx = computeStormIndex(preset.layers);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThanOrEqual(1);
    }
    const calm = computeStormIndex(BUILT_IN_PRESETS[0].layers);
    const storm = computeStormIndex(BUILT_IN_PRESETS[BUILT_IN_PRESETS.length - 1].layers);
    expect(storm).toBeGreaterThan(calm);
  });

  it('applies bird calm-pull properly to reduce storm index when gulls are active in calm weather', () => {
    const base = cloneMix(BUILT_IN_PRESETS[0].layers);
    base.birds.enabled = false;
    const withoutBirds = computeStormIndex(base);

    const withCalmBirds = cloneMix(base);
    withCalmBirds.birds.enabled = true;
    withCalmBirds.birds.level = 80;
    withCalmBirds.birds.intensity = 10;
    const withBirds = computeStormIndex(withCalmBirds);

    expect(withBirds).toBeLessThan(withoutBirds);
    expect(withBirds).toBeGreaterThanOrEqual(0);
  });

  it('computes master intensity across enabled layers without bias so 0% and 100% hold cleanly', () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    for (const id of LAYER_ORDER) {
      if (mix[id].enabled) mix[id].intensity = 0;
    }
    expect(computeMasterIntensityPct(mix)).toBe(0);

    for (const id of LAYER_ORDER) {
      if (mix[id].enabled) mix[id].intensity = 100;
    }
    expect(computeMasterIntensityPct(mix)).toBe(100);

    // When all layers are muted, falls back cleanly to waves baseline intensity
    for (const id of LAYER_ORDER) {
      mix[id].enabled = false;
    }
    mix.waves.intensity = 42;
    expect(computeMasterIntensityPct(mix)).toBe(42);
  });

  it('clones partial mixes and fills missing layers with safe defaults', () => {
    const cloned = cloneMix({
      waves: {enabled: true, level: 90, intensity: 70, variant: 'f'},
      rain: {enabled: true, level: 50, intensity: 40, variant: 'd'},
    });
    expect(cloned.waves.level).toBe(90);
    expect(cloned.waves.variant).toBe('f');
    expect(cloned.rain.variant).toBe('a');
    expect(cloned.puddles).toEqual({enabled: false, level: 48, intensity: 35, variant: 'a'});
    expect(cloned.bells).toEqual({enabled: false, level: 38, intensity: 30, variant: 'a'});
    expect(Object.keys(cloned)).toHaveLength(LAYER_ORDER.length);
  });

  it('maps intensity and storm percentages to descriptive weather bands and layer labels', () => {
    expect(getWeatherBand(10)).toBe('Calm');
    expect(getWeatherBand(45)).toBe('Moderate');
    expect(getWeatherBand(80)).toBe('Stormy');

    expect(getIntensityLabel('waves', 15)).toBe('Lapping Cove');
    expect(getIntensityLabel('waves', 90)).toBe('Atlantic Breakers');
    expect(getIntensityLabel('thunder', 50)).toBe('Rolling Cell');
  });
});

describe('adaptive theme and sleep fade curve', () => {
  it('returns valid hex theme colors for day, storm, and night modes', () => {
    const hexRe = /^#[0-9a-f]{6}$/i;
    const calmDay = computeAdaptiveTheme(0.1, false);
    const stormDay = computeAdaptiveTheme(0.95, false);
    const night = computeAdaptiveTheme(0.5, true);

    expect(calmDay.themeColorMeta).toMatch(hexRe);
    expect(stormDay.themeColorMeta).toMatch(hexRe);
    expect(night.themeColorMeta).toBe('#020408');
    expect(calmDay.skyTop).not.toBe(stormDay.skyTop);
  });

  it('computes monotonic exponential sleep timer fade multiplier', () => {
    expect(computeSleepFadeMultiplier(120, 600)).toBe(1);
    expect(computeSleepFadeMultiplier(60, 600)).toBe(1);
    const half = computeSleepFadeMultiplier(30, 600);
    const nearEnd = computeSleepFadeMultiplier(6, 600);
    expect(half).toBeCloseTo(0.25, 4);
    expect(nearEnd).toBeCloseTo(0.01, 4);
    expect(computeSleepFadeMultiplier(0, 600)).toBe(0.01);
  });
});

describe('loadPersistedState recovery', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('recovers gracefully from malformed JSON and clamps out-of-range masterVolume', () => {
    const store = new Map<string, string>();
    const storageStub = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (k: string) => {
        store.delete(k);
      },
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    } satisfies Storage;

    globalThis.window = {localStorage: storageStub} as unknown as Window & typeof globalThis;

    store.set(STORAGE_KEY, '{not valid json');
    const recovered = loadPersistedState();
    expect(recovered.masterVolume).toBe(78);
    expect(recovered.activePresetId).toBe(BUILT_IN_PRESETS[0].id);

    store.set(
      STORAGE_KEY,
      JSON.stringify({
        masterVolume: 250,
        drift: {enabled: true, speed: 'invalid-speed'},
        visuals: {nightMode: true},
        layers: {
          waves: {enabled: true, level: Number.NaN, intensity: 400, variant: 'z'},
          rain: {enabled: true, level: -35, intensity: -10, variant: 'c'},
        },
        customPresets: [
          null,
          {id: 123, name: 'bad-id'},
          {
            id: 'custom-1',
            name: 'Storm Cove',
            isBuiltIn: true,
            drift: {enabled: true, speed: 'bogus'},
            layers: {
              waves: {enabled: true, level: 999, intensity: -5, variant: 'invalid'},
            },
          },
        ],
      }),
    );
    const clamped = loadPersistedState();
    expect(clamped.masterVolume).toBe(100);
    expect(clamped.drift.speed).toBe(BUILT_IN_PRESETS[0].drift.speed);
    expect(clamped.visuals.nightMode).toBe(true);

    // Corrupt layer values are safely clamped and invalid variants reset to 'a'
    expect(clamped.layers.waves.level).toBe(BUILT_IN_PRESETS[0].layers.waves.level);
    expect(clamped.layers.waves.intensity).toBe(100);
    expect(clamped.layers.waves.variant).toBe('a');
    expect(clamped.layers.rain.level).toBe(0);
    expect(clamped.layers.rain.intensity).toBe(0);
    expect(clamped.layers.rain.variant).toBe('c');

    // Malformed customPresets are filtered and surviving entries fully normalized
    expect(clamped.customPresets).toHaveLength(1);
    const saved = clamped.customPresets[0];
    expect(saved.id).toBe('custom-1');
    expect(saved.isBuiltIn).toBe(false);
    expect(saved.description).toBe('');
    expect(saved.createdAt).toBe(0);
    expect(saved.drift).toEqual({enabled: true, speed: BUILT_IN_PRESETS[0].drift.speed});
    expect(saved.layers.waves).toEqual({enabled: true, level: 100, intensity: 0, variant: 'a'});
  });
});
