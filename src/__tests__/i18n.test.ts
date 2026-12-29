import {afterEach, describe, expect, it} from 'vitest';
import {BUILT_IN_PRESETS, LAYER_DESCRIPTORS, LAYER_ORDER} from '../data/presets';
import {DE_TRANSLATIONS} from '../i18n/de';
import {EN_TRANSLATIONS} from '../i18n/en';
import {
  detectBrowserLocale,
  getLocalizedIntensityLabel,
  getLocalizedPresetCopy,
  getTranslations,
  loadInitialLocale,
  LOCALE_STORAGE_KEY,
} from '../i18n/I18nContext';
import {CoastalPreset} from '../types/soundscape';

describe('i18n German and English translation catalogs', () => {
  it('covers every layer and every variant in both English and German catalogs', () => {
    for (const id of LAYER_ORDER) {
      const desc = LAYER_DESCRIPTORS[id];
      const enLayer = EN_TRANSLATIONS.layers[id];
      const deLayer = DE_TRANSLATIONS.layers[id];

      expect(enLayer.name.trim().length).toBeGreaterThan(0);
      expect(deLayer.name.trim().length).toBeGreaterThan(0);
      expect(deLayer.subtitle.trim().length).toBeGreaterThan(0);
      expect(deLayer.calmLabel.trim().length).toBeGreaterThan(0);
      expect(deLayer.moderateLabel.trim().length).toBeGreaterThan(0);
      expect(deLayer.stormyLabel.trim().length).toBeGreaterThan(0);

      for (const variantKey of desc.variantOrder) {
        const enVariant = enLayer.variants[variantKey];
        const deVariant = deLayer.variants[variantKey];
        expect(enVariant?.label.trim().length).toBeGreaterThan(0);
        expect(enVariant?.character.trim().length).toBeGreaterThan(0);
        expect(deVariant?.label.trim().length).toBeGreaterThan(0);
        expect(deVariant?.character.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('covers every built-in preset with localized German name and description', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const enCopy = getLocalizedPresetCopy(EN_TRANSLATIONS, preset);
      const deCopy = getLocalizedPresetCopy(DE_TRANSLATIONS, preset);
      expect(enCopy.name).toBe(preset.name);
      expect(deCopy.name.trim().length).toBeGreaterThan(0);
      expect(deCopy.description.trim().length).toBeGreaterThan(0);
      expect(deCopy.name).not.toBe(enCopy.name);
    }
  });

  it('preserves user-authored names and descriptions for custom presets', () => {
    const custom: CoastalPreset = {
      ...BUILT_IN_PRESETS[0],
      id: 'custom-123',
      name: 'Mein Ostsee-Abend',
      description: 'Eigener Mix.',
      isBuiltIn: false,
    };
    expect(getLocalizedPresetCopy(DE_TRANSLATIONS, custom)).toEqual({
      name: 'Mein Ostsee-Abend',
      description: 'Eigener Mix.',
    });
    expect(getLocalizedPresetCopy(EN_TRANSLATIONS, custom)).toEqual({
      name: 'Mein Ostsee-Abend',
      description: 'Eigener Mix.',
    });
  });

  it('maps localized intensity labels and pluralized strings accurately', () => {
    expect(getLocalizedIntensityLabel(DE_TRANSLATIONS, 'waves', 10)).toBe('Sanfte Bucht');
    expect(getLocalizedIntensityLabel(DE_TRANSLATIONS, 'waves', 50)).toBe('Rollende Brandung');
    expect(getLocalizedIntensityLabel(DE_TRANSLATIONS, 'waves', 90)).toBe('Atlantikbrecher');

    expect(DE_TRANSLATIONS.presetsPanel.activeLayersCount(1)).toBe('1 aktive Ebene');
    expect(DE_TRANSLATIONS.presetsPanel.activeLayersCount(4)).toBe('4 aktive Ebenen');
    expect(EN_TRANSLATIONS.presetsPanel.activeLayersCount(1)).toBe('1 active layer');
    expect(EN_TRANSLATIONS.presetsPanel.activeLayersCount(4)).toBe('4 active layers');
  });

  it('returns the right catalog from getTranslations', () => {
    expect(getTranslations('de')).toBe(DE_TRANSLATIONS);
    expect(getTranslations('en')).toBe(EN_TRANSLATIONS);
  });

  it('uses British English spelling with -ise endings across all English UI texts', () => {
    const collected: string[] = [];
    const visit = (value: unknown): void => {
      if (typeof value === 'string') {
        collected.push(value);
      } else if (typeof value === 'function') {
        // Exercise string-returning template functions with sample inputs
        const fn = value as (...args: unknown[]) => unknown;
        const sample =
          fn.length === 2
            ? fn(3, 9)
            : fn('Ocean Waves');
        if (typeof sample === 'string') {
          collected.push(sample);
        }
      } else if (value && typeof value === 'object') {
        for (const entry of Object.values(value)) {
          visit(entry);
        }
      }
    };
    visit(EN_TRANSLATIONS);

    const usSpellingPattern =
      /\b(harbors?|colors?|modeled|modeling|canceled|canceling|drafts?|artifacts?|grays?|centers?|meters?|synthesiz\w*|minimiz\w*|maximiz\w*|normaliz\w*|optimiz\w*|customiz\w*|localiz\w*|visualiz\w*|initializ\w*|synchroniz\w*|organiz\w*|utiliz\w*)\b/i;

    for (const text of collected) {
      expect(text, `Unexpected US English spelling in "${text}"`).not.toMatch(usSpellingPattern);
    }

    expect(EN_TRANSLATIONS.layers.bells.name).toBe('Harbour Bells');
    expect(EN_TRANSLATIONS.layers.waves.variants.c?.label).toBe('Harbour Lapping');
    expect(EN_TRANSLATIONS.layers.wind.variants.c?.label).toBe('Headland Draught');
    expect(EN_TRANSLATIONS.builtInPresets['harbor-fog'].name).toBe('Harbour Fog at Dusk');
    expect(EN_TRANSLATIONS.toasts.allLevelsMinimised).toContain('minimised');
    expect(EN_TRANSLATIONS.toasts.allLevelsMaximised).toContain('maximised');
  });
});

describe('locale detection and storage recovery', () => {
  const originalWindow = globalThis.window;
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      globalThis.window = originalWindow;
    }
    if (originalNavigator === undefined) {
      Reflect.deleteProperty(globalThis, 'navigator');
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        value: originalNavigator,
        configurable: true,
      });
    }
  });

  it('detects German browser locales and falls back to English otherwise', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {languages: ['de-DE', 'en-US'], language: 'de-DE'},
      configurable: true,
    });
    expect(detectBrowserLocale()).toBe('de');

    Object.defineProperty(globalThis, 'navigator', {
      value: {languages: ['de-CH'], language: 'de-CH'},
      configurable: true,
    });
    expect(detectBrowserLocale()).toBe('de');

    Object.defineProperty(globalThis, 'navigator', {
      value: {languages: ['fr-FR', 'en-US'], language: 'fr-FR'},
      configurable: true,
    });
    expect(detectBrowserLocale()).toBe('en');
  });

  it('prefers valid stored locale over browser locale and ignores corrupt storage values', () => {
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
    Object.defineProperty(globalThis, 'navigator', {
      value: {languages: ['en-US'], language: 'en-US'},
      configurable: true,
    });

    store.set(LOCALE_STORAGE_KEY, 'de');
    expect(loadInitialLocale()).toBe('de');

    store.set(LOCALE_STORAGE_KEY, 'invalid-locale');
    expect(loadInitialLocale()).toBe('en');
  });
});
