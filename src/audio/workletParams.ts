/**
 * Canonical AudioWorklet parameter descriptors shared across worklets,
 * CoastalAudioEngine (for compile-time typed param writes), and test mocks.
 */

export interface WorkletParamDescriptor {
  readonly name: string;
  readonly defaultValue: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly automationRate: 'k-rate' | 'a-rate';
}

export const LIQUID_WORKLET_PARAM_DESCRIPTORS = [
  {name: 'foamEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'foamDensity', defaultValue: 620, minValue: 280, maxValue: 1600, automationRate: 'k-rate'},
  {name: 'waveBubbleRate', defaultValue: 0, minValue: 0, maxValue: 90, automationRate: 'k-rate'},
  {name: 'waveBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate'},
  {name: 'rainEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'rainVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate'},
  {name: 'rainSparseRate', defaultValue: 220, minValue: 40, maxValue: 1200, automationRate: 'k-rate'},
  {name: 'rainGrit', defaultValue: 0.58, minValue: 0.35, maxValue: 0.9, automationRate: 'k-rate'},
  {name: 'rainDropRate', defaultValue: 0, minValue: 0, maxValue: 45, automationRate: 'k-rate'},
  {name: 'rainDropIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'rainBubbleRate', defaultValue: 0, minValue: 0, maxValue: 120, automationRate: 'k-rate'},
  {name: 'rainBubbleGain', defaultValue: 0, minValue: 0, maxValue: 1.5, automationRate: 'k-rate'},
  {name: 'rainIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'puddleDropRate', defaultValue: 0, minValue: 0, maxValue: 40, automationRate: 'k-rate'},
  {name: 'puddleVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate'},
  {name: 'puddleIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'windSuppress', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
] as const satisfies readonly WorkletParamDescriptor[];

export const ACTORS_WORKLET_PARAM_DESCRIPTORS = [
  {name: 'windEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'windIntensity', defaultValue: 0.25, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'windVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate'},
  {name: 'windDuck', defaultValue: 1, minValue: 0.25, maxValue: 1, automationRate: 'k-rate'},
  {name: 'gullPresenceDuck', defaultValue: 1, minValue: 0.65, maxValue: 1, automationRate: 'k-rate'},

  {name: 'gravelEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'gravelIntensity', defaultValue: 0.3, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'gravelVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate'},
  {name: 'swashVel', defaultValue: 0, minValue: -1, maxValue: 1, automationRate: 'k-rate'},
  {name: 'swashDepth', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'swashPhase', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},

  {name: 'bellEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'bellIntensity', defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
  {name: 'bellVariant', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate'},
  {name: 'seaSwell', defaultValue: 0.3, minValue: 0, maxValue: 1, automationRate: 'k-rate'},

  {name: 'birdsEnabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate'},
] as const satisfies readonly WorkletParamDescriptor[];

export type LiquidWorkletParamName = (typeof LIQUID_WORKLET_PARAM_DESCRIPTORS)[number]['name'];
export type ActorsWorkletParamName = (typeof ACTORS_WORKLET_PARAM_DESCRIPTORS)[number]['name'];
