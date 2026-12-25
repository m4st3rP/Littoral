interface RGB {
  r: number;
  g: number;
  b: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(c1: RGB, c2: RGB, t: number): RGB {
  return {
    r: Math.round(lerp(c1.r, c2.r, t)),
    g: Math.round(lerp(c1.g, c2.g, t)),
    b: Math.round(lerp(c1.b, c2.b, t)),
  };
}

function rgbToHex({r, g, b}: RGB): string {
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function rgbToRgba({r, g, b}: RGB, alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function sampleTriGradient(calm: RGB, moderate: RGB, stormy: RGB, t: number): RGB {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.5) {
    return lerpRgb(calm, moderate, clamped * 2);
  }
  return lerpRgb(moderate, stormy, (clamped - 0.5) * 2);
}

export interface ComputedSkyTheme {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  surface: string;
  surfaceElevated: string;
  borderSubtle: string;
  accent: string;
  accentSoft: string;
  accentContrast: string;
  textPrimary: string;
  textMuted: string;
  themeColorMeta: string;
}

export function computeAdaptiveTheme(stormIndex: number, nightMode: boolean): ComputedSkyTheme {
  if (nightMode) {
    const s = Math.max(0, Math.min(1, stormIndex));
    const top = lerpRgb({r: 2, g: 5, b: 10}, {r: 1, g: 3, b: 6}, s);
    const mid = lerpRgb({r: 7, g: 13, b: 22}, {r: 5, g: 8, b: 14}, s);
    const horizon = lerpRgb({r: 13, g: 22, b: 34}, {r: 10, g: 14, b: 21}, s);
    const accent = lerpRgb({r: 196, g: 126, b: 77}, {r: 214, g: 130, b: 70}, s);

    return {
      skyTop: rgbToHex(top),
      skyMid: rgbToHex(mid),
      skyHorizon: rgbToHex(horizon),
      surface: 'rgba(8, 12, 18, 0.86)',
      surfaceElevated: 'rgba(13, 19, 28, 0.92)',
      borderSubtle: 'rgba(148, 163, 184, 0.12)',
      accent: rgbToHex(accent),
      accentSoft: rgbToRgba(accent, 0.17),
      accentContrast: '#120904',
      textPrimary: '#d8dee6',
      textMuted: '#8694a5',
      themeColorMeta: rgbToHex(top),
    };
  }

  const skyTop = sampleTriGradient(
    {r: 12, g: 34, b: 49},
    {r: 17, g: 29, b: 40},
    {r: 8, g: 13, b: 20},
    stormIndex,
  );
  const skyMid = sampleTriGradient(
    {r: 23, g: 60, b: 79},
    {r: 28, g: 45, b: 59},
    {r: 17, g: 25, b: 36},
    stormIndex,
  );
  const skyHorizon = sampleTriGradient(
    {r: 36, g: 85, b: 106},
    {r: 44, g: 65, b: 82},
    {r: 28, g: 38, b: 51},
    stormIndex,
  );
  const accent = sampleTriGradient(
    {r: 111, g: 209, b: 196},
    {r: 139, g: 184, b: 212},
    {r: 224, g: 164, b: 88},
    stormIndex,
  );
  const surfaceRgb = sampleTriGradient(
    {r: 10, g: 25, b: 36},
    {r: 14, g: 23, b: 32},
    {r: 9, g: 13, b: 19},
    stormIndex,
  );
  const elevatedRgb = sampleTriGradient(
    {r: 17, g: 39, b: 53},
    {r: 22, g: 34, b: 46},
    {r: 16, g: 22, b: 31},
    stormIndex,
  );

  return {
    skyTop: rgbToHex(skyTop),
    skyMid: rgbToHex(skyMid),
    skyHorizon: rgbToHex(skyHorizon),
    surface: rgbToRgba(surfaceRgb, 0.74),
    surfaceElevated: rgbToRgba(elevatedRgb, 0.84),
    borderSubtle: 'rgba(188, 220, 232, 0.14)',
    accent: rgbToHex(accent),
    accentSoft: rgbToRgba(accent, 0.18),
    accentContrast: '#071c22',
    textPrimary: '#eef6f8',
    textMuted: '#9fb8c5',
    themeColorMeta: rgbToHex(skyTop),
  };
}
