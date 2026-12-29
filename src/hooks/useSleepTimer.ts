import {useCallback, useEffect, useRef, useState} from 'react';

export interface SleepTimerMessages {
  finished: string;
  setForMinutes: (mins: number) => string;
  extendedByMinutes: (mins: number) => string;
  cancelled: string;
}

const DEFAULT_SLEEP_TIMER_MESSAGES: SleepTimerMessages = {
  finished: 'Sleep timer finished — soundscape paused',
  setForMinutes: (mins) => `Sleep timer set for ${mins} min`,
  extendedByMinutes: (mins) => `Extended timer by ${mins} min`,
  cancelled: 'Sleep timer cancelled',
};

interface UseSleepTimerOptions {
  isPlaying: boolean;
  onStartPlayback: () => Promise<boolean | void> | boolean | void;
  onPausePlayback: () => Promise<void>;
  onFadeMultiplierChange: (multiplier01: number) => void;
  onToast: (message: string) => void;
  messages?: SleepTimerMessages;
}

export function computeSleepFadeMultiplier(remainingSec: number, totalSec: number): number {
  const fadeWindow = Math.min(60, Math.max(10, totalSec));
  if (remainingSec > fadeWindow) return 1;
  if (remainingSec <= 0) return 0.01;
  const linear = remainingSec / fadeWindow;
  return Math.max(0.01, linear * linear);
}

/**
 * Drift-corrected Sleep Timer with smooth final 60-second quadratic fade-out.
 * Coordinates cleanly with manual pause/resume: pausing freezes remaining time,
 * and resuming restores the exact fade multiplier for the remaining time.
 */
export function useSleepTimer({
  isPlaying,
  onStartPlayback,
  onPausePlayback,
  onFadeMultiplierChange,
  onToast,
  messages = DEFAULT_SLEEP_TIMER_MESSAGES,
}: UseSleepTimerOptions) {
  const messagesRef = useRef<SleepTimerMessages>(messages);
  messagesRef.current = messages;
  const [timerEndAt, setTimerEndAt] = useState<number | null>(null);
  const [pausedRemainingSec, setPausedRemainingSec] = useState<number | null>(null);
  const [timerTotalSec, setTimerTotalSec] = useState<number>(0);
  const [timerRemainingSec, setTimerRemainingSec] = useState<number | null>(null);
  const pendingStartRef = useRef(false);
  const startRequestIdRef = useRef(0);

  const isTimerActive = timerEndAt !== null || pausedRemainingSec !== null;
  const isFadingOut =
    timerRemainingSec !== null && timerRemainingSec <= Math.min(60, Math.max(10, timerTotalSec));

  // Freeze/resume timer cleanly when playback toggles
  useEffect(() => {
    if (!isPlaying && timerEndAt !== null) {
      if (pendingStartRef.current) return;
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

      // Keep fade multiplier at floor (0.01) until pause completes so audio never blasts back to 1.0
      onFadeMultiplierChange(0.01);
      setTimerEndAt(null);
      setPausedRemainingSec(null);
      setTimerRemainingSec(null);
      void onPausePlayback().finally(() => {
        onFadeMultiplierChange(1);
      });
      onToast(messagesRef.current.finished);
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
      const normalizedMin = Math.max(1, Math.round(minutes));
      const total = normalizedMin * 60;
      const reqId = ++startRequestIdRef.current;

      setTimerTotalSec(total);
      setPausedRemainingSec(null);
      setTimerRemainingSec(total);
      setTimerEndAt(Date.now() + total * 1000);
      onFadeMultiplierChange(1);

      if (isPlaying) {
        pendingStartRef.current = false;
        onToast(messagesRef.current.setForMinutes(normalizedMin));
        return;
      }

      pendingStartRef.current = true;
      Promise.resolve(onStartPlayback())
        .then((started) => {
          if (reqId !== startRequestIdRef.current) {
            // Cancelled or superseded while starting: pause if playback actually started
            if (started !== false) {
              void onPausePlayback();
            }
            return;
          }
          pendingStartRef.current = false;
          if (started === false) {
            setTimerEndAt(null);
            setPausedRemainingSec(null);
            setTimerRemainingSec(null);
            return;
          }
          setTimerEndAt(Date.now() + total * 1000);
          onToast(messagesRef.current.setForMinutes(normalizedMin));
        })
        .catch(() => {
          if (reqId !== startRequestIdRef.current) return;
          pendingStartRef.current = false;
          setTimerEndAt(null);
          setPausedRemainingSec(null);
          setTimerRemainingSec(null);
        });
    },
    [isPlaying, onStartPlayback, onPausePlayback, onFadeMultiplierChange, onToast],
  );

  const extendTimer = useCallback(
    (extraMinutes: number) => {
      const extraSec = extraMinutes * 60;
      if (timerEndAt !== null) {
        setTimerTotalSec((prev) => prev + extraSec);
        setTimerEndAt((prev) => (prev !== null ? prev + extraSec * 1000 : null));
        onToast(messagesRef.current.extendedByMinutes(extraMinutes));
      } else if (pausedRemainingSec !== null) {
        setTimerTotalSec((prev) => prev + extraSec);
        setPausedRemainingSec((prev) => (prev !== null ? prev + extraSec : null));
        setTimerRemainingSec((prev) => (prev !== null ? prev + extraSec : null));
        onToast(messagesRef.current.extendedByMinutes(extraMinutes));
      }
    },
    [timerEndAt, pausedRemainingSec, onToast],
  );

  const cancelTimer = useCallback(() => {
    startRequestIdRef.current += 1;
    pendingStartRef.current = false;
    setTimerEndAt(null);
    setPausedRemainingSec(null);
    setTimerRemainingSec(null);
    onFadeMultiplierChange(1);
    onToast(messagesRef.current.cancelled);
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
