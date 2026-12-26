import {useEffect, useMemo, useRef} from 'react';
import {computeAdaptiveTheme} from '../utils/adaptiveTheme';
import {getAndroidBridge} from '../utils/androidBridge';

/**
 * Syncs adaptive coastal sky & OLED Night Mode CSS custom properties,
 * mobile browser <meta name="theme-color">, and deduplicated Android system bar tint.
 */
export function useAdaptiveTheme(stormIndex: number, nightMode: boolean) {
  const theme = useMemo(
    () => computeAdaptiveTheme(stormIndex, nightMode),
    [stormIndex, nightMode],
  );
  const lastBarColorRef = useRef<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.visualMode = nightMode ? 'night' : 'adaptive';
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
    if (metaTheme && metaTheme.getAttribute('content') !== theme.themeColorMeta) {
      metaTheme.setAttribute('content', theme.themeColorMeta);
    }

    if (lastBarColorRef.current !== theme.themeColorMeta) {
      lastBarColorRef.current = theme.themeColorMeta;
      try {
        getAndroidBridge()?.setSystemBarColor(theme.themeColorMeta);
      } catch {
        // Ignore native bridge color update failure
      }
    }
  }, [theme, nightMode]);

  return theme;
}
