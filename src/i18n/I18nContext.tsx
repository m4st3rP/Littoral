import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {CoastalPreset, SoundLayerId} from '../types/soundscape';
import {DE_TRANSLATIONS} from './de';
import {EN_TRANSLATIONS} from './en';
import {Locale, TranslationCatalog} from './types';

export const LOCALE_STORAGE_KEY = 'littoral:locale:v1';

const CATALOGS: Record<Locale, TranslationCatalog> = {
  en: EN_TRANSLATIONS,
  de: DE_TRANSLATIONS,
};

export function isSupportedLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'de';
}

export function detectBrowserLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : navigator.language
      ? [navigator.language]
      : [];
  for (const tag of candidates) {
    if (typeof tag === 'string' && tag.toLowerCase().startsWith('de')) {
      return 'de';
    }
  }
  return 'en';
}

export function loadInitialLocale(): Locale {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isSupportedLocale(stored)) {
        return stored;
      }
    } catch {
      // Storage unavailable
    }
  }
  return detectBrowserLocale();
}

export function getTranslations(locale: Locale): TranslationCatalog {
  return CATALOGS[locale] ?? EN_TRANSLATIONS;
}

export function getLocalizedIntensityLabel(
  catalog: TranslationCatalog,
  id: SoundLayerId,
  intensity: number,
): string {
  const layer = catalog.layers[id];
  if (intensity < 34) return layer.calmLabel;
  if (intensity < 67) return layer.moderateLabel;
  return layer.stormyLabel;
}

export function getLocalizedPresetCopy(
  catalog: TranslationCatalog,
  preset: CoastalPreset,
): {name: string; description: string} {
  if (preset.isBuiltIn && catalog.builtInPresets[preset.id]) {
    return catalog.builtInPresets[preset.id];
  }
  return {
    name: preset.name,
    description: preset.description,
  };
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslationCatalog;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: EN_TRANSLATIONS,
});

export const I18nProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [locale, setLocaleState] = useState<Locale>(() => loadInitialLocale());

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Storage unavailable
    }
  }, []);

  const t = useMemo(() => getTranslations(locale), [locale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'en' ? 'en-GB' : locale;
      document.title = t.meta.documentTitle;
    }
  }, [locale, t]);

  const value = useMemo<I18nContextValue>(
    () => ({locale, setLocale, t}),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
