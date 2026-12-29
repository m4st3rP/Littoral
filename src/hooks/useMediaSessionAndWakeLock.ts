import {useCallback, useEffect, useRef, useState} from 'react';
import {getAndroidBridge, NativeMediaAction} from '../utils/androidBridge';

interface MediaSessionOptions {
  isPlaying: boolean;
  presetName: string;
  weatherLabel: string;
  artistLabel?: string;
  onPlay: () => void;
  onPause: () => void;
  onNextPreset: () => void;
  onPreviousPreset: () => void;
  onDuck?: (ducked: boolean) => void;
  wakeLockEnabled: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
}

// 1-second 8kHz mono silent PCM WAV used on web/PWA browsers so Chrome/Safari attach
// lock-screen MediaSession controls to a Web Audio API soundscape.
function createSilentLoopDataUri(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate;
  const byteRate = sampleRate * 2;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

export function useMediaSessionAndWakeLock({
  isPlaying,
  presetName,
  weatherLabel,
  artistLabel = 'Littoral Coastal Soundscape',
  onPlay,
  onPause,
  onNextPreset,
  onPreviousPreset,
  onDuck,
  wakeLockEnabled,
}: MediaSessionOptions) {
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  // Track whether playback has started at least once so we don't post a notification on cold launch
  const hasPlayedRef = useRef(false);
  const silentAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastNativeStateRef = useRef<string | null>(null);
  const lastWebMetadataRef = useRef<string | null>(null);

  // Keep latest callbacks in refs so native/MediaSession listeners never go stale or miss events
  const handlersRef = useRef({onPlay, onPause, onNextPreset, onPreviousPreset, onDuck});
  handlersRef.current = {onPlay, onPause, onNextPreset, onPreviousPreset, onDuck};

  /** Call synchronously inside a Play button click so Safari/iOS activates the silent MediaSession anchor. */
  const primeSilentAudio = useCallback(() => {
    if (getAndroidBridge() || typeof Audio === 'undefined') return;
    if (!silentAudioRef.current) {
      const audio = new Audio(createSilentLoopDataUri());
      audio.loop = true;
      audio.volume = 0.01;
      silentAudioRef.current = audio;
    }
    if (silentAudioRef.current.paused) {
      silentAudioRef.current.play().catch(() => undefined);
    }
  }, []);

  // 1. Native Android APK MediaSession & Foreground Service bridge
  useEffect(() => {
    const androidBridge = getAndroidBridge();
    if (!androidBridge) return;

    const handleNativeAction = (event: Event) => {
      const detail = (event as CustomEvent<{action?: NativeMediaAction}>).detail;
      const action = detail?.action;
      if (!action) return;

      if (action === 'play') {
        handlersRef.current.onPlay();
      } else if (action === 'pause' || action === 'stop') {
        handlersRef.current.onPause();
      } else if (action === 'next') {
        handlersRef.current.onNextPreset();
      } else if (action === 'previous') {
        handlersRef.current.onPreviousPreset();
      } else if (action === 'duck') {
        handlersRef.current.onDuck?.(true);
      } else if (action === 'unduck') {
        handlersRef.current.onDuck?.(false);
      }
    };

    window.addEventListener('littoral:mediaAction', handleNativeAction);
    return () => {
      window.removeEventListener('littoral:mediaAction', handleNativeAction);
      try {
        androidBridge.stopMediaSession();
      } catch {
        // Ignore bridge cleanup error
      }
    };
  }, []);

  useEffect(() => {
    const androidBridge = getAndroidBridge();
    if (!androidBridge) return;

    if (isPlaying) {
      hasPlayedRef.current = true;
    }
    if (!hasPlayedRef.current) return;

    const key = `${isPlaying ? 1 : 0}|${presetName}|${weatherLabel}`;
    if (lastNativeStateRef.current === key) return;
    lastNativeStateRef.current = key;

    try {
      androidBridge.updateMediaState(isPlaying, presetName, weatherLabel);
    } catch {
      // Ignore bridge error
    }
  }, [isPlaying, presetName, weatherLabel]);

  // 2. Web / PWA MediaSession lock-screen metadata & transport controls (+ silent <audio> anchor)
  useEffect(() => {
    const androidBridge = getAndroidBridge();
    if (androidBridge) return;

    if (isPlaying) {
      hasPlayedRef.current = true;
      if (!silentAudioRef.current && typeof Audio !== 'undefined') {
        const audio = new Audio(createSilentLoopDataUri());
        audio.loop = true;
        audio.volume = 0.01;
        silentAudioRef.current = audio;
      }
      silentAudioRef.current?.play().catch(() => undefined);
    } else if (silentAudioRef.current) {
      silentAudioRef.current.pause();
    }
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      if (silentAudioRef.current) {
        silentAudioRef.current.pause();
        silentAudioRef.current.src = '';
        silentAudioRef.current = null;
      }
    };
  }, []);

  // Register MediaSession action handlers ONCE on mount so drift/metadata updates never churn handlers
  useEffect(() => {
    if (getAndroidBridge()) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.setActionHandler('play', () => handlersRef.current.onPlay());
      navigator.mediaSession.setActionHandler('pause', () => handlersRef.current.onPause());
      navigator.mediaSession.setActionHandler('stop', () => handlersRef.current.onPause());
      navigator.mediaSession.setActionHandler('nexttrack', () => handlersRef.current.onNextPreset());
      navigator.mediaSession.setActionHandler('previoustrack', () =>
        handlersRef.current.onPreviousPreset(),
      );
    } catch {
      // Some embedded browsers restrict mediaSession handlers
    }

    return () => {
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.setActionHandler('play', null);
          navigator.mediaSession.setActionHandler('pause', null);
          navigator.mediaSession.setActionHandler('stop', null);
          navigator.mediaSession.setActionHandler('nexttrack', null);
          navigator.mediaSession.setActionHandler('previoustrack', null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  // Lightweight metadata + playbackState updates (deduplicate MediaMetadata allocation)
  useEffect(() => {
    if (getAndroidBridge()) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const metaKey = `${presetName}|${weatherLabel}|${artistLabel}`;
    try {
      if (lastWebMetadataRef.current !== metaKey) {
        lastWebMetadataRef.current = metaKey;
        const baseUrl = import.meta.env.BASE_URL || '/';
        const icon192 = `${baseUrl}pwa-192x192.png`;
        const icon512 = `${baseUrl}pwa-512x512.png`;
        navigator.mediaSession.metadata = new MediaMetadata({
          title: presetName,
          artist: artistLabel,
          album: weatherLabel,
          artwork: [
            {src: icon192, sizes: '192x192', type: 'image/png'},
            {src: icon512, sizes: '512x512', type: 'image/png'},
          ],
        });
      }
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // Some embedded browsers restrict mediaSession metadata
    }
  }, [isPlaying, presetName, weatherLabel, artistLabel]);

  // 3. Manage Screen Wake Lock for bedside listening (auto-reacquires on tab visibility, no sentinel leaks)
  useEffect(() => {
    const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    setWakeLockSupported(supported);
    if (!supported) return;

    let cancelled = false;

    const release = async () => {
      const existing = wakeLockRef.current;
      wakeLockRef.current = null;
      if (existing && !existing.released) {
        try {
          await existing.release();
        } catch {
          // Already released
        }
      }
      setWakeLockActive(false);
    };

    const acquire = async () => {
      if (!wakeLockEnabled || !isPlaying || document.visibilityState !== 'visible') {
        await release();
        return;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        setWakeLockActive(true);
        return;
      }
      try {
        const nav = navigator as unknown as {
          wakeLock: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
        };
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release().catch(() => undefined);
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    void acquire();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      void release();
    };
  }, [wakeLockEnabled, isPlaying]);

  return {
    wakeLockSupported,
    wakeLockActive,
    primeSilentAudio,
  };
}
