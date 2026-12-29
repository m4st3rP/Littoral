import {
  CoastalPreset,
  LayerDescriptor,
  LayerMixMap,
  LayerVariant,
  SoundLayerId,
} from '../types/soundscape';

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
    subtitle: 'Physically modelled surf, harbour lapping, cliff surges, far-field swells, and hull wake',
    calmLabel: 'Lapping Cove',
    moderateLabel: 'Rolling Surf',
    stormyLabel: 'Atlantic Breakers',
    stormWeight: 1.0,
    variantOrder: ['a', 'b', 'c', 'd', 'e', 'f'],
    variants: {
      a: {
        label: 'Plunging Surf',
        character: '6-layer plunging air-tube thump, lateral Hinze surf wall, velvet foam & bubbles',
      },
      b: {
        label: 'Spilling Beach',
        character: 'Gentle sandy-slope spilling breakers with lush phase-lagged velvet foam swash',
      },
      c: {
        label: 'Harbour Lapping',
        character: 'Sheltered pier & cove water slapping pilings with lively Minnaert bubbles, no roar',
      },
      d: {
        label: 'Rocky Surge',
        character: 'Heavy hydraulic cliff slams, hollow stone rebound, and upward spray plumes',
      },
      e: {
        label: 'Distant Swell',
        character: 'Far-field air-absorbed horizon breath—slow, warm, zero crashes or bright hiss',
      },
      f: {
        label: 'Open Sea',
        character: 'Offshore vessel hull-passing wake, deep rolling port/starboard swell & waterline chop',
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
    variantOrder: ['a', 'b', 'c'],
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
    variantOrder: ['a', 'b', 'c'],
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
    variantOrder: ['a', 'b', 'c'],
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
        label: 'Headland Draught',
        character: 'Low cliffside draught, speed-gated cavity howl, and subtle TBL buffeting',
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
    variantOrder: ['a', 'b', 'c'],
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
    variantOrder: ['a', 'b', 'c'],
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
    variantOrder: ['a', 'b', 'c'],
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
    moderateLabel: 'Harbour Mist',
    stormyLabel: 'Storm Warning',
    stormWeight: 0.35,
    variantOrder: ['a', 'b', 'c'],
    variants: {
      a: {
        label: 'Type F2T',
        character: 'USCG Group-2 two-tone diaphone with characteristic air-valve drop',
      },
      b: {
        label: 'Supertyfon',
        character: 'COLREG dual-whistle beating ship horn carrying across harbour fog',
      },
      c: {
        label: 'Steam Chime',
        character: '3-bell maritime steam chime and 5 km fog-muffled channel horn',
      },
    },
  },
  bells: {
    id: 'bells',
    name: 'Harbour Bells',
    subtitle: 'Wave-rocked 24-mode cast-bronze bell buoys, heavy gong buoys, and channel bells',
    calmLabel: 'Sparse Buoy',
    moderateLabel: 'Swelling Toll',
    stormyLabel: 'Storm Clatter',
    stormWeight: 0.3,
    variantOrder: ['a', 'b', 'c'],
    variants: {
      a: {
        label: 'Bronze Buoy',
        character: '24-mode cast-bronze harbour bell buoy rocked by incoming sea swell',
      },
      b: {
        label: 'Gong Buoy',
        character: 'Deep heavy maritime gong buoy with slow rolling bronze resonance',
      },
      c: {
        label: 'Channel Bell',
        character: 'Higher-pitched distant fairway buoy bell carried over harbour mist',
      },
    },
  },
};

const DEFAULT_PUDDLES_LAYER = {enabled: false, level: 48, intensity: 35, variant: 'a' as const};
const DEFAULT_BELLS_LAYER = {enabled: false, level: 38, intensity: 30, variant: 'a' as const};

export const BUILT_IN_PRESETS: CoastalPreset[] = [
  {
    id: 'dune-morning',
    name: 'Dune Grass Morning',
    description: 'Sunlit sandy beach with gentle spilling surf, breezy marram grass, and distant shorebirds.',
    isBuiltIn: true,
    createdAt: 1,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 68, intensity: 22, variant: 'b'},
      rain: {enabled: false, level: 24, intensity: 18, variant: 'a'},
      puddles: {enabled: false, level: 36, intensity: 20, variant: 'a'},
      wind: {enabled: true, level: 46, intensity: 24, variant: 'b'},
      thunder: {enabled: false, level: 25, intensity: 18, variant: 'c'},
      birds: {enabled: true, level: 44, intensity: 26, variant: 'c'},
      gravel: {enabled: true, level: 32, intensity: 18, variant: 'a'},
      foghorn: {enabled: false, level: 28, intensity: 20, variant: 'a'},
      bells: {enabled: false, level: 28, intensity: 20, variant: 'a'},
    },
  },
  {
    id: 'midnight-sleep',
    name: 'Midnight Tide Sleep',
    description: 'Far-field distant ocean breath, warm muffled deck rain, hollow puddles, and soft horizon warmth.',
    isBuiltIn: true,
    createdAt: 2,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 70, intensity: 26, variant: 'e'},
      rain: {enabled: true, level: 42, intensity: 24, variant: 'c'},
      puddles: {enabled: true, level: 36, intensity: 22, variant: 'b'},
      wind: {enabled: false, level: 28, intensity: 20, variant: 'c'},
      thunder: {enabled: true, level: 34, intensity: 18, variant: 'c'},
      birds: {enabled: false, level: 16, intensity: 15, variant: 'c'},
      gravel: {enabled: false, level: 28, intensity: 20, variant: 'b'},
      foghorn: {enabled: true, level: 24, intensity: 16, variant: 'c'},
      bells: {enabled: false, level: 26, intensity: 18, variant: 'c'},
    },
  },
  {
    id: 'boathouse-deck',
    name: 'Boathouse Rain Deck',
    description: 'Sheltered water lapping against dock pilings beneath timber rain, eaves drips, and a lone channel bell.',
    isBuiltIn: true,
    createdAt: 3,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 54, intensity: 28, variant: 'c'},
      rain: {enabled: true, level: 66, intensity: 46, variant: 'c'},
      puddles: {enabled: true, level: 54, intensity: 44, variant: 'c'},
      wind: {enabled: false, level: 30, intensity: 24, variant: 'c'},
      thunder: {enabled: false, level: 26, intensity: 20, variant: 'c'},
      birds: {enabled: false, level: 20, intensity: 18, variant: 'c'},
      gravel: {enabled: false, level: 28, intensity: 24, variant: 'a'},
      foghorn: {enabled: false, level: 26, intensity: 20, variant: 'a'},
      bells: {enabled: true, level: 34, intensity: 26, variant: 'c'},
    },
  },
  {
    id: 'shingle-drizzle',
    name: 'Shingle Cove Drizzle',
    description: 'Wet coastal pebbles rolling in plunging surf backwash beneath an open shower and tide pools.',
    isBuiltIn: true,
    createdAt: 4,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 66, intensity: 38, variant: 'a'},
      rain: {enabled: true, level: 58, intensity: 38, variant: 'a'},
      puddles: {enabled: true, level: 52, intensity: 42, variant: 'a'},
      wind: {enabled: true, level: 36, intensity: 30, variant: 'a'},
      thunder: {enabled: false, level: 28, intensity: 24, variant: 'a'},
      birds: {enabled: false, level: 22, intensity: 20, variant: 'a'},
      gravel: {enabled: true, level: 60, intensity: 48, variant: 'b'},
      foghorn: {enabled: false, level: 26, intensity: 20, variant: 'a'},
      bells: {enabled: false, level: 28, intensity: 22, variant: 'a'},
    },
  },
  {
    id: 'harbor-fog',
    name: 'Harbour Fog at Dusk',
    description: 'Calm harbour water lapping the seawall in cool channel mist with diaphone foghorn and bronze buoy.',
    isBuiltIn: true,
    createdAt: 5,
    drift: {enabled: true, speed: 'gentle'},
    layers: {
      waves: {enabled: true, level: 58, intensity: 32, variant: 'c'},
      rain: {enabled: true, level: 32, intensity: 22, variant: 'b'},
      puddles: {enabled: false, level: 34, intensity: 24, variant: 'a'},
      wind: {enabled: true, level: 44, intensity: 34, variant: 'c'},
      thunder: {enabled: false, level: 22, intensity: 18, variant: 'c'},
      birds: {enabled: false, level: 26, intensity: 18, variant: 'c'},
      gravel: {enabled: false, level: 32, intensity: 24, variant: 'a'},
      foghorn: {enabled: true, level: 58, intensity: 44, variant: 'a'},
      bells: {enabled: true, level: 46, intensity: 38, variant: 'a'},
    },
  },
  {
    id: 'gull-pier',
    name: 'Sunlit Gull Pier',
    description: 'Bright open-air seaside jetty with lively gull calls, rigging breeze, and rocking bronze buoy.',
    isBuiltIn: true,
    createdAt: 6,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 66, intensity: 42, variant: 'a'},
      rain: {enabled: false, level: 20, intensity: 18, variant: 'a'},
      puddles: {enabled: false, level: 32, intensity: 22, variant: 'a'},
      wind: {enabled: true, level: 50, intensity: 44, variant: 'a'},
      thunder: {enabled: false, level: 20, intensity: 18, variant: 'a'},
      birds: {enabled: true, level: 56, intensity: 54, variant: 'b'},
      gravel: {enabled: false, level: 34, intensity: 28, variant: 'a'},
      foghorn: {enabled: false, level: 28, intensity: 22, variant: 'a'},
      bells: {enabled: true, level: 42, intensity: 40, variant: 'a'},
    },
  },
  {
    id: 'offshore-watch',
    name: 'Offshore Night Watch',
    description: 'Underway at sea—steady hull-passing wake, rigging wind, timber deck shower, and distant ship horn.',
    isBuiltIn: true,
    createdAt: 7,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 74, intensity: 48, variant: 'f'},
      rain: {enabled: true, level: 40, intensity: 34, variant: 'c'},
      puddles: {enabled: false, level: 30, intensity: 24, variant: 'a'},
      wind: {enabled: true, level: 54, intensity: 46, variant: 'a'},
      thunder: {enabled: false, level: 28, intensity: 22, variant: 'c'},
      birds: {enabled: false, level: 20, intensity: 20, variant: 'c'},
      gravel: {enabled: false, level: 24, intensity: 20, variant: 'a'},
      foghorn: {enabled: true, level: 42, intensity: 36, variant: 'b'},
      bells: {enabled: false, level: 28, intensity: 24, variant: 'b'},
    },
  },
  {
    id: 'cliffside-gale',
    name: 'Cliffside Gale',
    description: 'Exposed rocky headland lashed by heavy cliff surges, spray plumes, howling gusts, cobbles, and gong buoy.',
    isBuiltIn: true,
    createdAt: 8,
    drift: {enabled: true, speed: 'dramatic'},
    layers: {
      waves: {enabled: true, level: 86, intensity: 88, variant: 'd'},
      rain: {enabled: false, level: 48, intensity: 68, variant: 'a'},
      puddles: {enabled: false, level: 38, intensity: 60, variant: 'a'},
      wind: {enabled: true, level: 82, intensity: 90, variant: 'c'},
      thunder: {enabled: false, level: 52, intensity: 65, variant: 'a'},
      birds: {enabled: false, level: 14, intensity: 80, variant: 'a'},
      gravel: {enabled: true, level: 62, intensity: 84, variant: 'c'},
      foghorn: {enabled: true, level: 48, intensity: 76, variant: 'b'},
      bells: {enabled: true, level: 50, intensity: 82, variant: 'b'},
    },
  },
  {
    id: 'atlantic-squall',
    name: 'North Atlantic Squall',
    description: 'Full coastal thunderstorm with driving downpour, sharp lightning cracks, gale gusts, and breakers.',
    isBuiltIn: true,
    createdAt: 9,
    drift: {enabled: true, speed: 'natural'},
    layers: {
      waves: {enabled: true, level: 84, intensity: 84, variant: 'a'},
      rain: {enabled: true, level: 78, intensity: 86, variant: 'a'},
      puddles: {enabled: true, level: 48, intensity: 78, variant: 'a'},
      wind: {enabled: true, level: 72, intensity: 82, variant: 'a'},
      thunder: {enabled: true, level: 76, intensity: 82, variant: 'b'},
      birds: {enabled: false, level: 14, intensity: 80, variant: 'a'},
      gravel: {enabled: true, level: 50, intensity: 72, variant: 'c'},
      foghorn: {enabled: false, level: 40, intensity: 70, variant: 'b'},
      bells: {enabled: false, level: 36, intensity: 70, variant: 'b'},
    },
  },
];

function clampPct(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, value));
}

function isLayerVariantFor(id: SoundLayerId, value: unknown): value is LayerVariant {
  return (
    typeof value === 'string' &&
    LAYER_DESCRIPTORS[id].variantOrder.includes(value as LayerVariant)
  );
}

export function cloneMix(mix: Partial<LayerMixMap> | null | undefined): LayerMixMap {
  const base = BUILT_IN_PRESETS[0].layers;
  const sourceMap = mix && typeof mix === 'object' ? mix : {};
  const pick = (id: SoundLayerId, fallback = base[id]) => {
    const raw = sourceMap[id];
    const hasRawObj = Boolean(raw && typeof raw === 'object');
    const src = hasRawObj ? (raw as Partial<LayerMixMap[SoundLayerId]>) : fallback;
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : fallback.enabled,
      level: clampPct(src.level, fallback.level),
      intensity: clampPct(src.intensity, fallback.intensity),
      variant: isLayerVariantFor(id, src.variant) ? src.variant : hasRawObj ? 'a' : fallback.variant,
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
