export type SoundLayerId =
  | 'waves'
  | 'rain'
  | 'puddles'
  | 'wind'
  | 'thunder'
  | 'birds'
  | 'gravel'
  | 'foghorn'
  | 'bells';

export type LayerVariant = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

export interface LayerConfig {
  enabled: boolean;
  level: number; // 0 to 100
  intensity: number; // 0 (Calm) to 100 (Stormy)
  variant: LayerVariant;
}

export type LayerMixMap = Record<SoundLayerId, LayerConfig>;

export type DriftSpeed = 'gentle' | 'natural' | 'dramatic';

export interface WeatherDriftState {
  enabled: boolean;
  speed: DriftSpeed;
}

export interface VisualSettings {
  nightMode: boolean;
}

export interface CoastalPreset {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  createdAt: number;
  layers: LayerMixMap;
  drift: WeatherDriftState;
}

export interface VariantMeta {
  label: string;
  character: string;
}

export interface LayerDescriptor {
  id: SoundLayerId;
  name: string;
  subtitle: string;
  calmLabel: string;
  moderateLabel: string;
  stormyLabel: string;
  stormWeight: number;
  variantOrder: LayerVariant[];
  variants: Partial<Record<LayerVariant, VariantMeta>>;
}

export interface AudioTelemetry {
  wavePhase: number; // 0..1 continuous swell cycle
  waveEnergy: number; // 0..1 current crest amplitude
  backwashEnergy: number; // 0..1 receding surf wash
  gustEnergy: number; // 0..1 live wind gust modulation
  lightningFlash: number; // 0..1 decaying visual sheet-lightning flash
  lastThunderAt: number;
}

export type MobileTab = 'mixer' | 'presets' | 'timer' | 'android';
