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
    subtitle: 'Resonant dune breeze and cliffside gust surges',
    calmLabel: 'Light Breeze',
    moderateLabel: 'Brisk Gusts',
    stormyLabel: 'Headland Gale',
    stormWeight: 0.95,
    variants: {
      a: {label: 'Open Breeze', character: 'Wide oceanic air flow and natural gust surges'},
      b: {label: 'Dune Reeds', character: 'Airy textured rustle over coastal grass and sand'},
      c: {label: 'Deep Draft', character: 'Low barometric cliffside air with minimal whistle'},
    },
  },
  thunder: {
    id: 'thunder',
    name: 'Distant Thunder',
    subtitle: 'Non-repeating barometric rumbles and horizon rolls',
    calmLabel: 'Far Rumble',
    moderateLabel: 'Rolling Cell',
    stormyLabel: 'Close Storm',
    stormWeight: 1.1,
    variants: {
      a: {label: 'Barometric Roll', character: 'Deep rolling low-pressure booms across water'},
      b: {label: 'Cloud Crack', character: 'Crisper upper-cloud snap with echoing canyon tail'},
      c: {label: 'Sub-Horizon', character: 'Ultra-deep, soft distant storm tremors'},
    },
  },
  birds: {
    id: 'birds',
    name: 'Seagulls & Birds',
    subtitle: 'Sparse spatialized coastal gull cries and bright shorebird calls',
    calmLabel: 'Quiet Calls',
    moderateLabel: 'Open Flock',
    stormyLabel: 'Wind-Swept',
    stormWeight: -0.25,
    variants: {
      a: {label: 'Herring Gulls', character: 'Brighter, airy coastal gull cries drifting across the bay'},
      b: {label: 'Laughing Gulls', character: 'Crisp descending coastal gull phrases heard offshore'},
      c: {label: 'Shore Pipers', character: 'Bright open-sky gull calls paired with clear shoreline peeps'},
    },
  },
  gravel: {
    id: 'gravel',
    name: 'Shoreline Gravel',
    subtitle: 'Wave-coupled rolling shingle, smooth pebbles, and tumbling cove cobbles',
    calmLabel: 'Fine Shingle',
    moderateLabel: 'Rolling Pebbles',
    stormyLabel: 'Heavy Cobbles',
    stormWeight: 0.5,
    variants: {
      a: {label: 'Shingle Wash', character: 'Fine beach shingle shifting and dragging in the receding tide'},
      b: {label: 'Pebble Beach', character: 'Smooth rounded coastal pebbles clicking and rolling on shore'},
      c: {label: 'Cove Cobbles', character: 'Heavier rounded stones tumbling and knocking in deep undertow'},
    },
  },
  foghorn: {
    id: 'foghorn',
    name: 'Foghorn & Harbor Bells',
    subtitle: 'Compressed-air marine foghorns and cast-bronze buoy bells',
    calmLabel: 'Sparse Buoy',
    moderateLabel: 'Harbor Mist',
    stormyLabel: 'Storm Warning',
    stormWeight: 0.35,
    variants: {
      a: {label: 'Diaphone & Buoy', character: 'Air-driven two-tone diaphone and bronze buoy bell'},
      b: {label: 'Twin-Horn & Gong', character: 'Deep beating lighthouse twin-horn and heavy iron gong'},
      c: {label: 'Far Channel', character: 'Heavily fog-muffled offshore horn and soft brass bell'},
    },
  },
};

const DEFAULT_PUDDLES_LAYER = {enabled: false, level: 48, intensity: 35, variant: 'a' as const};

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
      wind: {enabled: true, level: 30, intensity: 16, variant: 'a'},
      thunder: {enabled: false, level: 25, intensity: 20, variant: 'a'},
      birds: {enabled: true, level: 34, intensity: 26, variant: 'a'},
      gravel: {enabled: true, level: 40, intensity: 20, variant: 'a'},
      foghorn: {enabled: false, level: 22, intensity: 18, variant: 'a'},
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
      rain: {enabled: true, level: 58, intensity: 32, variant: 'a'},
      puddles: {enabled: true, level: 54, intensity: 38, variant: 'a'},
      wind: {enabled: true, level: 36, intensity: 34, variant: 'a'},
      thunder: {enabled: false, level: 28, intensity: 25, variant: 'a'},
      birds: {enabled: false, level: 20, intensity: 20, variant: 'a'},
      gravel: {enabled: true, level: 60, intensity: 46, variant: 'b'},
      foghorn: {enabled: false, level: 24, intensity: 20, variant: 'a'},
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
      waves: {enabled: true, level: 62, intensity: 30, variant: 'c'},
      rain: {enabled: true, level: 32, intensity: 22, variant: 'b'},
      puddles: {enabled: true, level: 36, intensity: 24, variant: 'c'},
      wind: {enabled: true, level: 42, intensity: 38, variant: 'c'},
      thunder: {enabled: false, level: 20, intensity: 18, variant: 'a'},
      birds: {enabled: true, level: 22, intensity: 18, variant: 'c'},
      gravel: {enabled: true, level: 34, intensity: 28, variant: 'a'},
      foghorn: {enabled: true, level: 54, intensity: 42, variant: 'a'},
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
      waves: {enabled: true, level: 86, intensity: 84, variant: 'a'},
      rain: {enabled: true, level: 78, intensity: 82, variant: 'a'},
      puddles: {enabled: true, level: 56, intensity: 76, variant: 'a'},
      wind: {enabled: true, level: 74, intensity: 80, variant: 'a'},
      thunder: {enabled: true, level: 70, intensity: 76, variant: 'a'},
      birds: {enabled: false, level: 12, intensity: 80, variant: 'a'},
      gravel: {enabled: true, level: 52, intensity: 74, variant: 'c'},
      foghorn: {enabled: true, level: 30, intensity: 72, variant: 'b'},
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
      puddles: {enabled: true, level: 44, intensity: 26, variant: 'b'},
      wind: {enabled: true, level: 32, intensity: 28, variant: 'c'},
      thunder: {enabled: true, level: 42, intensity: 24, variant: 'c'},
      birds: {enabled: false, level: 15, intensity: 15, variant: 'c'},
      gravel: {enabled: true, level: 28, intensity: 32, variant: 'b'},
      foghorn: {enabled: true, level: 34, intensity: 22, variant: 'c'},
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
      waves: {enabled: true, level: 92, intensity: 94, variant: 'b'},
      rain: {enabled: true, level: 68, intensity: 88, variant: 'c'},
      puddles: {enabled: false, level: 42, intensity: 75, variant: 'b'},
      wind: {enabled: true, level: 88, intensity: 92, variant: 'a'},
      thunder: {enabled: true, level: 78, intensity: 86, variant: 'b'},
      birds: {enabled: false, level: 10, intensity: 90, variant: 'a'},
      gravel: {enabled: true, level: 66, intensity: 90, variant: 'c'},
      foghorn: {enabled: true, level: 48, intensity: 85, variant: 'b'},
    },
  },
];

export function cloneMix(mix: Partial<LayerMixMap>): LayerMixMap {
  const base = BUILT_IN_PRESETS[0].layers;
  const pick = (id: SoundLayerId, fallback = base[id]) => {
    const src = mix[id] ?? fallback;
    return {...src, variant: src.variant ?? 'a'};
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

  for (const id of LAYER_ORDER) {
    const layer = layers[id];
    if (!layer.enabled || layer.level <= 0) continue;
    const desc = LAYER_DESCRIPTORS[id];
    const levelFactor = layer.level / 100;
    const intensityNorm = layer.intensity / 100;

    if (desc.stormWeight < 0) {
      weightedSum += Math.max(0, (1 - intensityNorm) * -0.15 * levelFactor);
      continue;
    }

    const contributionWeight = desc.stormWeight * (0.35 + 0.65 * levelFactor);
    const energy = intensityNorm * 0.78 + levelFactor * 0.22;
    weightedSum += energy * contributionWeight;
    totalWeight += contributionWeight;
  }

  if (totalWeight <= 0.001) return 0.15;
  return Math.max(0, Math.min(1, weightedSum / totalWeight));
}
