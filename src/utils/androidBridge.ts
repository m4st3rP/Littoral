export type NativeMediaAction = 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'duck' | 'unduck';

export interface LittoralAndroidBridge {
  isNativeAndroid: () => boolean;
  updateMediaState: (isPlaying: boolean, title: string, subtitle: string) => void;
  stopMediaSession: () => void;
  setSystemBarColor: (hexColor: string) => void;
}

declare global {
  interface Window {
    LittoralAndroid?: LittoralAndroidBridge;
  }
}

export function getAndroidBridge(): LittoralAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.LittoralAndroid;
  if (!bridge || typeof bridge.updateMediaState !== 'function') return null;
  return bridge;
}
