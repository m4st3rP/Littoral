// Ambient AudioWorkletGlobalScope declarations for typed .worklet.ts modules

interface AudioParamDescriptor {
  name: string;
  automationRate?: 'a-rate' | 'k-rate';
  defaultValue?: number;
  minValue?: number;
  maxValue?: number;
}

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

declare const sampleRate: number;
declare const currentFrame: number;
declare const currentTime: number;

declare function registerProcessor(
  name: string,
  processorCtor: {
    new (options?: AudioWorkletNodeOptions): AudioWorkletProcessor;
    parameterDescriptors?: AudioParamDescriptor[];
  },
): void;
