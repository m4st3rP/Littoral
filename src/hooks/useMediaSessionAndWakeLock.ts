import {useEffect, useRef, useState} from 'react';

interface MediaSessionOptions {
  isPlaying: boolean;
  presetName: string;
  weatherLabel: string;
  onPlay: () => void;
  onPause: () => void;
  onNextPreset: () => void;
  onPreviousPreset: () => void;
  wakeLockEnabled: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
}

export function useMediaSessionAndWakeLock({
  isPlaying,
  presetName,
  weatherLabel,
  onPlay,
  onPause,
  onNextPreset,
  onPreviousPreset,
  wakeLockEnabled,
}: MediaSessionOptions) {
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const [wakeLockSupported, setWakeLockSupported] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  // Sync Android / Desktop MediaSession lock-screen metadata & transport controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: presetName,
        artist: 'Littoral Coastal Soundscape',
        album: weatherLabel,
        artwork: [
          {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'},
          {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png'},
        ],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', onPlay);
      navigator.mediaSession.setActionHandler('pause', onPause);
      navigator.mediaSession.setActionHandler('nexttrack', onNextPreset);
      navigator.mediaSession.setActionHandler('previoustrack', onPreviousPreset);
    } catch {
      // Some embedded browsers restrict mediaSession handlers
    }

    return () => {
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.setActionHandler('play', null);
          navigator.mediaSession.setActionHandler('pause', null);
          navigator.mediaSession.setActionHandler('nexttrack', null);
          navigator.mediaSession.setActionHandler('previoustrack', null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [isPlaying, presetName, weatherLabel, onPlay, onPause, onNextPreset, onPreviousPreset]);

  // Manage Screen Wake Lock for bedside listening (auto-reacquires on tab visibility)
  useEffect(() => {
    const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    setWakeLockSupported(supported);
    if (!supported) return;

    let cancelled = false;

    const acquire = async () => {
      if (!wakeLockEnabled || !isPlaying || document.visibilityState !== 'visible') {
        await release();
        return;
      }
      try {
        const nav = navigator as unknown as {
          wakeLock: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
        };
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release();
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    const release = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // Already released
        }
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };

    acquire();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      release();
    };
  }, [wakeLockEnabled, isPlaying]);

  return {
    wakeLockSupported,
    wakeLockActive,
  };
}
