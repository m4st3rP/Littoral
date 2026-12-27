import {CoastalPreset, LayerDescriptor, LayerMixMap, SoundLayerId} from '../types/soundscape';

export const LAYER_ORDER: SoundLayerId[] = [
  'waves',
  'rain',
  'puddles',
  'wind',
  'thunder',
  'birds',
  'gravel',
  'foghorn',
  'bells',
];

export const LAYER_DESCRIPTORS: Record<SoundLayerId, LayerDescriptor> = {
  waves: {
    id: 'waves',
    name: 'Ocean Waves',
    subtitle: '6-layer hydro-acoustic surf swells, plunging air-tube impact, and velvet foam swash',
    calmLabel: 'Lapping Cove',
    moderateLabel: 'Rolling Surf',
    stormyLabel: 'Atlantic Breakers',
    stormWeight: 1.0,
    variants: {
      a: {
        label: 'Hydro-Acoustic',
        character: '6-layer plunging air-tube thump, lateral Hinze surf wall, velvet foam & bubbles',
      },
      b: {
        label: 'Spilling Beach',
        character: 'Gentle sandy-slope spilling breakers with lush phase-lagged velvet foam swash',
      },
      c: {
        label: 'Original Surf',
        character: 'Previous continuous flat-foam ocean swell kept for side-by-side comparison',
      },
    },
  },
  rain: {
    id: 'rain',
    name: 'Coastal Rain',
    subtitle: 'ISO air-absorbed rain sheet, Hansen sparse boiling patter, and surface impacts',
    calmLabel: 'Sea Mist',
    moderateLabel: 'Steady Shower',
    stormyLabel: 'Squall Downpour',
    stormWeight: 0.9,
    variants: {
      a: {
        label: 'Open Shower',
        character: 'ISO air-absorbed coastal rain sheet and Hansen sparse boiling rainfall patter',
      },
      b: {
        label: 'Canopy Foliage',
        character: 'Crisp broadleaf rain patter paired with heavier coalesced runoff drips',
      },
      c: {
        label: 'Wood Deck',
        character: 'Farnell wood modal deck resonators beneath a warm ISO-muffled coastal shower',
      },
    },
  },
  puddles: {
    id: 'puddles',
    name: 'Rain Puddles',
    subtitle: 'Standing water droplet impacts, dipole clicks, and rising-pitch Minnaert bubbles',
    calmLabel: 'Sparse Drips',
    moderateLabel: 'Active Puddles',
    stormyLabel: 'Flooded Pools',
    stormWeight: 0.55,
    variants: {
      a: {
        label: 'Tide Pool',
        character: 'Standing rainwater drops with crisp surface plinks and Minnaert puddle bubbles',
      },
      b: {
        label: 'Deep Puddles',
        character: 'Deeper hollow water blops and larger entrained bubbles in pooled rainwater',
      },
      c: {
        label: 'Eaves & Drips',
        character: 'Distinct heavy runoff drops splashing steadily into a shallow shoreline pool',
      },
    },
  },
  wind: {
    id: 'wind',
    name: 'Shoreline Wind',
    subtitle: 'OU gust advection, Selfridge Aeolian rigging wires, cavity howl, and coastal brush',
    calmLabel: 'Light Breeze',
    moderateLabel: 'Brisk Gusts',
    stormyLabel: 'Headland Gale',
    stormWeight: 0.95,
    variants: {
      a: {
        label: 'Open Breeze',
        character: 'Advected OU gusts, Aeolian rigging whistles, and soft ambient rush',
      },
      b: {
        label: 'Dune Foliage',
        character: 'Marram grass Strouhal bands and 4 kHz coastal brush rustle',
      },
      c: {
        label: 'Headland Draft',
        character: 'Low cliffside draft, speed-gated cavity howl, and subtle TBL buffeting',
      },
    },
  },
  thunder: {
    id: 'thunder',
    name: 'Distant Thunder',
    subtitle: '3D tortuous lightning channels, Fineberg 4-stage rolls, and 30 Hz Deepener',
    calmLabel: 'Far Rumble',
    moderateLabel: 'Rolling Cell',
    stormyLabel: 'Close Storm',
    stormWeight: 1.1,
    variants: {
      a: {
        label: 'Storm Cell',
        character: '4-stage 3D tortuous channel, undulating tail, and 30 Hz Deepener',
      },
      b: {
        label: 'Close Crack',
        character: 'Pre-clap electrical leader crackle, crisp multi-stroke snap, and sky tear',
      },
      c: {
        label: 'Inversion Roll',
        character: 'Distant marine temperature-inversion ducted horizon rumbles',
      },
    },
  },
  birds: {
    id: 'birds',
    name: 'Seagulls & Birds',
    subtitle: 'Mindlin RK4 syrinx gulls, open-open tracheal formants, Doppler flybys, and flocking',
    calmLabel: 'Quiet Calls',
    moderateLabel: 'Open Flock',
    stormyLabel: 'Wind-Swept',
    stormWeight: -0.25,
    variants: {
      a: {
        label: 'Herring Gulls',
        character: 'Bright Mindlin syrinx kyow cries, Long Calls, Doppler flybys, and flock replies',
      },
      b: {
        label: 'Flock & Alarm',
        character: 'Bright staccato kek vigilance bursts and energetic multi-gull responses',
      },
      c: {
        label: 'Distant Shore',
        character: 'Open-sky offshore gull calls paired with clear shoreline sandpiper peeps',
      },
    },
  },
  gravel: {
    id: 'gravel',
    name: 'Shoreline Gravel',
    subtitle: 'Swash-locked Conan ARMA rolling shingle, PhISM saltation, and Thorne modal cobbles',
    calmLabel: 'Fine Shingle',
    moderateLabel: 'Rolling Pebbles',
    stormyLabel: 'Heavy Cobbles',
    stormWeight: 0.5,
    variants: {
      a: {
        label: 'Shingle Wash',
        character: 'Swash-locked Conan ARMA shingle and PhISM saltation in exposed backwash',
      },
      b: {
        label: 'Pebble Beach',
        character: 'Rounded coastal pebbles clicking and tumbling through hydraulic backwash',
      },
      c: {
        label: 'Cove Cobbles',
        character: 'Heavier Thorne-scaled stones rolling and knocking in receding undertow',
      },
    },
  },
  foghorn: {
    id: 'foghorn',
    name: 'Foghorn',
    subtitle: 'Pneumatic lighthouse diaphones, COLREG ship horns, and maritime steam chimes',
    calmLabel: 'Distant Horn',
    moderateLabel: 'Harbor Mist',
    stormyLabel: 'Storm Warning',
    stormWeight: 0.35,
    variants: {
      a: {
        label: 'Type F2T',
        character: 'USCG Group-2 two-tone diaphone with characteristic air-valve drop',
      },
      b: {
        label: 'Supertyfon',
        character: 'COLREG dual-whistle beating ship horn carrying across harbor fog',
      },
      c: {
        label: 'Steam Chime',
        character: '3-bell maritime steam chime and 5 km fog-muffled channel horn',
      },
    },
  },
  bells: {
    id: 'bells',
    name: 'Harbor Bells',
    subtitle: 'Wave-rocked 24-mode cast-bronze bell buoys, heavy gong buoys, and channel bells',
    calmLabel: 'Sparse Buoy',
    moderateLabel: 'Swelling Toll',
    stormyLabel: 'Storm Clatter',
    stormWeight: 0.3,
    variants: {
      a: {
        label: 'Bronze Buoy',
        character: '24-mode cast-bronze harbor bell buoy rocked by incoming sea swell',
      },
      b: {
        label: 'Gong Buoy',
        character: 'Deep heavy maritime gong buoy with slow rolling bronze resonance',
      },
      c: {
        label: 'Channel Bell',
        character: 'Higher-pitched distant fairway buoy bell carried over harbor mist',
      },
    },
  },
};

const DEFAULT_PUDDLES_LAYER = {enabled: false, level: 48, intensity: 35, variant: 'a' as const};
const DEFAULT_BELLS_LAYER = {enabled: false, level: 38, intensity: 30, variant: 'a' as const};

export const BUILT_IN_PRESETS: CoastalPreset[] = [
  {
    id: 'calm-cove',
    name: 'Glass-Calm Dawn',
    description: 'Slow translucent cove swells, velvety wave foam, and distant morning gulls.',
    isBuiltIn: true,
    createdAt: 1,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 74, intensity: 18, variant: 'a'},
      rain: {enabled: false, level: 22, intensity: 15, variant: 'a'},
      puddles: {enabled: false, level: 36, intensity: 20, variant: 'a'},
      wind: {enabled: true, level: 34, intensity: 16, variant: 'a'},
      thunder: {enabled: false, level: 25, intensity: 20, variant: 'a'},
      birds: {enabled: true, level: 40, intensity: 26, variant: 'a'},
      gravel: {enabled: true, level: 44, intensity: 20, variant: 'a'},
      foghorn: {enabled: false, level: 26, intensity: 18, variant: 'a'},
      bells: {enabled: false, level: 26, intensity: 18, variant: 'a'},
    },
  },
  {
    id: 'pebble-drizzle',
    name: 'Pebble Cove Drizzle',
    description: 'Gentle rainfall over wet shingle stones and bubbling shoreline puddles.',
    isBuiltIn: true,
    createdAt: 2,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 68, intensity: 36, variant: 'b'},
      rain: {enabled: true, level: 56, intensity: 32, variant: 'a'},
      puddles: {enabled: true, level: 48, intensity: 38, variant: 'a'},
      wind: {enabled: true, level: 38, intensity: 34, variant: 'a'},
      thunder: {enabled: false, level: 28, intensity: 25, variant: 'a'},
      birds: {enabled: false, level: 24, intensity: 20, variant: 'a'},
      gravel: {enabled: true, level: 54, intensity: 46, variant: 'b'},
      foghorn: {enabled: false, level: 26, intensity: 20, variant: 'a'},
      bells: {enabled: false, level: 26, intensity: 20, variant: 'a'},
    },
  },
  {
    id: 'harbor-fog',
    name: 'Harbor Fog at Dusk',
    description: 'Low visibility channel swells with realistic diaphone foghorn and bronze buoy.',
    isBuiltIn: true,
    createdAt: 3,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 64, intensity: 30, variant: 'c'},
      rain: {enabled: true, level: 32, intensity: 22, variant: 'b'},
      puddles: {enabled: true, level: 34, intensity: 24, variant: 'c'},
      wind: {enabled: true, level: 42, intensity: 38, variant: 'c'},
      thunder: {enabled: false, level: 20, intensity: 18, variant: 'a'},
      birds: {enabled: true, level: 30, intensity: 18, variant: 'c'},
      gravel: {enabled: true, level: 38, intensity: 28, variant: 'a'},
      foghorn: {enabled: true, level: 52, intensity: 42, variant: 'a'},
      bells: {enabled: true, level: 46, intensity: 40, variant: 'a'},
    },
  },
  {
    id: 'atlantic-squall',
    name: 'North Atlantic Squall',
    description: 'Heavy ocean breakers, driving rain sheets, cliffside gusts, and rolling thunder.',
    isBuiltIn: true,
    createdAt: 4,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 84, intensity: 84, variant: 'a'},
      rain: {enabled: true, level: 74, intensity: 82, variant: 'a'},
      puddles: {enabled: true, level: 46, intensity: 76, variant: 'a'},
      wind: {enabled: true, level: 72, intensity: 80, variant: 'a'},
      thunder: {enabled: true, level: 70, intensity: 76, variant: 'a'},
      birds: {enabled: false, level: 16, intensity: 80, variant: 'a'},
      gravel: {enabled: true, level: 56, intensity: 74, variant: 'c'},
      foghorn: {enabled: true, level: 42, intensity: 72, variant: 'b'},
      bells: {enabled: true, level: 38, intensity: 72, variant: 'b'},
    },
  },
  {
    id: 'midnight-pier',
    name: 'Midnight Pier',
    description: 'Deep sleep-friendly low surf, soft pier drips, distant thunder, and muted buoy.',
    isBuiltIn: true,
    createdAt: 5,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 72, intensity: 42, variant: 'c'},
      rain: {enabled: true, level: 40, intensity: 30, variant: 'c'},
      puddles: {enabled: true, level: 38, intensity: 26, variant: 'b'},
      wind: {enabled: true, level: 34, intensity: 28, variant: 'c'},
      thunder: {enabled: true, level: 42, intensity: 24, variant: 'c'},
      birds: {enabled: false, level: 18, intensity: 15, variant: 'c'},
      gravel: {enabled: true, level: 32, intensity: 32, variant: 'b'},
      foghorn: {enabled: true, level: 36, intensity: 22, variant: 'c'},
      bells: {enabled: true, level: 32, intensity: 24, variant: 'c'},
    },
  },
  {
    id: 'headland-gale',
    name: 'Headland Gale',
    description: 'Exposed rocky promontory lashed by howling wind, crashing surf, and storm bells.',
    isBuiltIn: true,
    createdAt: 6,
    drift: {enabled: true, speed: 'dramatic'},
    layers: {
      waves: {enabled: true, level: 90, intensity: 94, variant: 'b'},
      rain: {enabled: true, level: 66, intensity: 88, variant: 'c'},
      puddles: {enabled: false, level: 38, intensity: 75, variant: 'b'},
      wind: {enabled: true, level: 82, intensity: 92, variant: 'a'},
      thunder: {enabled: true, level: 78, intensity: 86, variant: 'b'},
      birds: {enabled: false, level: 14, intensity: 90, variant: 'a'},
      gravel: {enabled: true, level: 64, intensity: 90, variant: 'c'},
      foghorn: {enabled: true, level: 48, intensity: 85, variant: 'b'},
      bells: {enabled: true, level: 50, intensity: 86, variant: 'b'},
    },
  },
];

function clampPct(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, value));
}

function isLayerVariant(value: unknown): value is 'a' | 'b' | 'c' {
  return value === 'a' || value === 'b' || value === 'c';
}

export function cloneMix(mix: Partial<LayerMixMap> | null | undefined): LayerMixMap {
  const base = BUILT_IN_PRESETS[0].layers;
  const sourceMap = mix && typeof mix === 'object' ? mix : {};
  const pick = (id: SoundLayerId, fallback = base[id]) => {
    const raw = sourceMap[id];
    const src = raw && typeof raw === 'object' ? raw : fallback;
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : fallback.enabled,
      level: clampPct(src.level, fallback.level),
      intensity: clampPct(src.intensity, fallback.intensity),
      variant: isLayerVariant(src.variant) ? src.variant : fallback.variant,
    };
  };
  return {
    waves: pick('waves'),
    rain: pick('rain'),
    puddles: pick('puddles', DEFAULT_PUDDLES_LAYER),
    wind: pick('wind'),
    thunder: pick('thunder'),
    birds: pick('birds'),
    gravel: pick('gravel'),
    foghorn: pick('foghorn'),
    bells: pick('bells', DEFAULT_BELLS_LAYER),
  };
}

export function getIntensityLabel(id: SoundLayerId, intensity: number): string {
  const desc = LAYER_DESCRIPTORS[id];
  if (intensity < 34) return desc.calmLabel;
  if (intensity < 67) return desc.moderateLabel;
  return desc.stormyLabel;
}

export function getWeatherBand(value: number): 'Calm' | 'Moderate' | 'Stormy' {
  if (value < 34) return 'Calm';
  if (value < 67) return 'Moderate';
  return 'Stormy';
}

export function computeStormIndex(layers: LayerMixMap): number {
  let weightedSum = 0;
  let totalWeight = 0;
  let calmPull = 0;

  for (const id of LAYER_ORDER) {
    const layer = layers[id];
    if (!layer.enabled || layer.level <= 0) continue;
    const desc = LAYER_DESCRIPTORS[id];
    const levelFactor = layer.level / 100;
    const intensityNorm = layer.intensity / 100;

    if (desc.stormWeight < 0) {
      // Calm birds gently pull perceived storminess lower
      calmPull += (1 - intensityNorm) * Math.abs(desc.stormWeight) * 0.6 * levelFactor;
      continue;
    }

    const contributionWeight = desc.stormWeight * (0.35 + 0.65 * levelFactor);
    const energy = intensityNorm * 0.78 + levelFactor * 0.22;
    weightedSum += energy * contributionWeight;
    totalWeight += contributionWeight;
  }

  if (totalWeight <= 0.001) {
    return Math.max(0.05, Math.min(1, 0.15 - calmPull * 0.5));
  }
  return Math.max(0, Math.min(1, weightedSum / totalWeight - calmPull));
}

export function computeMasterIntensityPct(layers: LayerMixMap): number {
  let sum = 0;
  let count = 0;
  for (const id of LAYER_ORDER) {
    const layer = layers[id];
    if (!layer.enabled) continue;
    sum += layer.intensity;
    count++;
  }
  if (count === 0) return Math.round(layers.waves.intensity);
  return Math.max(0, Math.min(100, Math.round(sum / count)));
}

export function applyMasterStormSweep(prev: LayerMixMap, targetIntensity: number): LayerMixMap {
  const clampedTarget = Math.max(0, Math.min(100, Math.round(targetIntensity)));
  const next = cloneMix(prev);
  const enabledIds = LAYER_ORDER.filter((id) => next[id].enabled);
  if (enabledIds.length === 0) {
    next.waves.enabled = true;
    if (next.waves.level === 0) {
      next.waves.level = 55;
    }
    next.waves.intensity = clampedTarget;
    return next;
  }
  // Taper subtle per-layer spread smoothly to 0 near 0% and 100% endpoints
  const spreadScale = Math.min(clampedTarget / 15, (100 - clampedTarget) / 15, 1);
  for (const id of enabledIds) {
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
                  : id === 'bells'
                    ? -4
                    : -6;
    next[id].intensity = Math.max(
      0,
      Math.min(100, Math.round(clampedTarget + offset * spreadScale)),
    );
  }
  return next;
}
