import {useCallback, useEffect, useState} from 'react';

interface UseSleepTimerOptions {
  isPlaying: boolean;
  onStartPlayback: () => Promise<void> | void;
  onPausePlayback: () => Promise<void>;
  onFadeMultiplierChange: (multiplier01: number) => void;
  onToast: (message: string) => void;
}

export function computeSleepFadeMultiplier(remainingSec: number, totalSec: number): number {
  const fadeWindow = Math.min(60, Math.max(10, totalSec));
  if (remainingSec > fadeWindow) return 1;
  if (remainingSec <= 0) return 0.01;
  const linear = remainingSec / fadeWindow;
  return Math.max(0.01, linear * linear);
}

/**
 * Drift-corrected Sleep Timer with smooth final 60-second exponential fade-out.
 * Coordinates cleanly with manual pause/resume: pausing freezes remaining time,
 * and resuming restores the exact fade multiplier for the remaining time.
 */
export function useSleepTimer({
  isPlaying,
  onStartPlayback,
  onPausePlayback,
  onFadeMultiplierChange,
  onToast,
}: UseSleepTimerOptions) {
  const [timerEndAt, setTimerEndAt] = useState<number | null>(null);
  const [pausedRemainingSec, setPausedRemainingSec] = useState<number | null>(null);
  const [timerTotalSec, setTimerTotalSec] = useState<number>(0);
  const [timerRemainingSec, setTimerRemainingSec] = useState<number | null>(null);

  const isTimerActive = timerEndAt !== null || pausedRemainingSec !== null;
  const isFadingOut =
    timerRemainingSec !== null && timerRemainingSec <= Math.min(60, Math.max(10, timerTotalSec));

  // Freeze/resume timer cleanly when playback toggles
  useEffect(() => {
    if (!isPlaying && timerEndAt !== null) {
      const remaining = Math.max(1, Math.ceil((timerEndAt - Date.now()) / 1000));
      setTimerEndAt(null);
      setPausedRemainingSec(remaining);
      setTimerRemainingSec(remaining);
    } else if (isPlaying && pausedRemainingSec !== null) {
      const nextEnd = Date.now() + pausedRemainingSec * 1000;
      setTimerEndAt(nextEnd);
      setPausedRemainingSec(null);
      onFadeMultiplierChange(computeSleepFadeMultiplier(pausedRemainingSec, timerTotalSec));
    }
  }, [isPlaying, timerEndAt, pausedRemainingSec, timerTotalSec, onFadeMultiplierChange]);

  // Active countdown interval (runs only while playing and timer is armed)
  useEffect(() => {
    if (timerEndAt === null || !isPlaying) {
      if (!isTimerActive) {
        setTimerRemainingSec(null);
        onFadeMultiplierChange(1);
      }
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
      setTimerRemainingSec(remaining);

      if (remaining > 0) {
        onFadeMultiplierChange(computeSleepFadeMultiplier(remaining, timerTotalSec));
        return;
      }

      setTimerEndAt(null);
      setPausedRemainingSec(null);
      setTimerRemainingSec(null);
      void onPausePlayback().then(() => {
        onFadeMultiplierChange(1);
      });
      onToast('Sleep timer finished — soundscape paused');
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [
    timerEndAt,
    isPlaying,
    isTimerActive,
    timerTotalSec,
    onPausePlayback,
    onFadeMultiplierChange,
    onToast,
  ]);

  const startTimer = useCallback(
    (minutes: number) => {
      const total = Math.max(60, Math.round(minutes * 60));
      setTimerTotalSec(total);
      setPausedRemainingSec(null);
      setTimerRemainingSec(total);
      setTimerEndAt(Date.now() + total * 1000);
      onFadeMultiplierChange(1);
      if (!isPlaying) {
        void onStartPlayback();
      }
      onToast(`Sleep timer set for ${minutes} min`);
    },
    [isPlaying, onStartPlayback, onFadeMultiplierChange, onToast],
  );

  const extendTimer = useCallback(
    (extraMinutes: number) => {
      const extraSec = extraMinutes * 60;
      if (timerEndAt !== null) {
        setTimerTotalSec((prev) => prev + extraSec);
        setTimerEndAt((prev) => (prev !== null ? prev + extraSec * 1000 : null));
        onToast(`Extended timer by ${extraMinutes} min`);
      } else if (pausedRemainingSec !== null) {
        setTimerTotalSec((prev) => prev + extraSec);
        setPausedRemainingSec((prev) => (prev !== null ? prev + extraSec : null));
        setTimerRemainingSec((prev) => (prev !== null ? prev + extraSec : null));
        onToast(`Extended timer by ${extraMinutes} min`);
      }
    },
    [timerEndAt, pausedRemainingSec, onToast],
  );

  const cancelTimer = useCallback(() => {
    setTimerEndAt(null);
    setPausedRemainingSec(null);
    setTimerRemainingSec(null);
    onFadeMultiplierChange(1);
    onToast('Sleep timer cancelled');
  }, [onFadeMultiplierChange, onToast]);

  const getResumeFadeMultiplier = useCallback((): number => {
    if (pausedRemainingSec !== null) {
      return computeSleepFadeMultiplier(pausedRemainingSec, timerTotalSec);
    }
    if (timerEndAt !== null) {
      const rem = Math.max(1, Math.ceil((timerEndAt - Date.now()) / 1000));
      return computeSleepFadeMultiplier(rem, timerTotalSec);
    }
    return 1;
  }, [pausedRemainingSec, timerEndAt, timerTotalSec]);

  return {
    timerTotalSec,
    timerRemainingSec,
    isFadingOut,
    startTimer,
    extendTimer,
    cancelTimer,
    getResumeFadeMultiplier,
  };
}
