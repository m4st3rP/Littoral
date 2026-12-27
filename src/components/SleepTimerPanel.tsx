import React, {useState} from 'react';
import {Clock, Eye, Moon, Sun, Waves} from 'lucide-react';
import {DriftSpeed, VisualSettings, WeatherDriftState} from '../types/soundscape';
import {getAndroidBridge} from '../utils/androidBridge';

interface SleepTimerPanelProps {
  timerRemainingSec: number | null;
  timerTotalSec: number;
  isFadingOut: boolean;
  onStartTimer: (minutes: number) => void;
  onExtendTimer: (extraMinutes: number) => void;
  onCancelTimer: () => void;
  drift: WeatherDriftState;
  onDriftChange: (next: WeatherDriftState) => void;
  visuals: VisualSettings;
  onVisualsChange: (next: VisualSettings) => void;
  wakeLockEnabled: boolean;
  wakeLockSupported: boolean;
  wakeLockActive: boolean;
  onWakeLockToggle: () => void;
}

const TIMER_PRESETS = [15, 30, 45, 60, 90];
const DRIFT_SPEEDS: {id: DriftSpeed; label: string}[] = [
  {id: 'gentle', label: 'Gentle'},
  {id: 'natural', label: 'Natural'},
  {id: 'dramatic', label: 'Dramatic'},
];

function formatTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SleepTimerPanel: React.FC<SleepTimerPanelProps> = ({
  timerRemainingSec,
  timerTotalSec,
  isFadingOut,
  onStartTimer,
  onExtendTimer,
  onCancelTimer,
  drift,
  onDriftChange,
  visuals,
  onVisualsChange,
  wakeLockEnabled,
  wakeLockSupported,
  wakeLockActive,
  onWakeLockToggle,
}) => {
  const [customMinutesText, setCustomMinutesText] = useState('25');
  const parsedCustomMinutes = Math.max(
    1,
    Math.min(480, Math.round(Number(customMinutesText) || 25)),
  );
  const isNativeAndroid = Boolean(getAndroidBridge()?.isNativeAndroid?.());
  const progressPct =
    timerRemainingSec !== null && timerTotalSec > 0
      ? Math.max(0, Math.min(100, (timerRemainingSec / timerTotalSec) * 100))
      : 0;

  return (
    <div className="space-y-7">
      {/* Sleep Timer with Gradual Fade-Out */}
      <section>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
            <h3 className="text-sm font-semibold">Sleep Timer</h3>
          </div>
          <span className="text-xs font-mono-data" style={{color: 'var(--text-muted)'}}>
            {timerRemainingSec !== null
              ? isFadingOut
                ? 'Fading out'
                : 'Active'
              : '60s gentle fade-out'}
          </span>
        </div>

        {timerRemainingSec !== null ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="font-mono-data text-3xl font-medium tracking-tight">
                {formatTime(timerRemainingSec)}
              </span>
              <span className="text-xs" style={{color: 'var(--text-muted)'}}>
                {isFadingOut ? 'Lowering soundscape softly' : 'Remaining until pause'}
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onExtendTimer(10)}
                className="min-h-[44px] flex-1 rounded-xl border px-3 text-sm font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                style={{borderColor: 'var(--border-subtle)'}}
              >
                +10 min
              </button>
              <button
                type="button"
                onClick={onCancelTimer}
                className="min-h-[44px] flex-1 rounded-xl border px-3 text-sm font-medium transition-colors hover:bg-white/10 whitespace-nowrap cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                Cancel Timer
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-5 gap-2">
              {TIMER_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onStartTimer(mins)}
                  className="min-h-[44px] rounded-xl border text-xs font-mono-data font-medium transition-colors hover:bg-white/10 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'rgba(255,255,255,0.03)',
                  }}
                >
                  {mins}m
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <label
                htmlFor="custom-timer-mins"
                className="text-xs whitespace-nowrap"
                style={{color: 'var(--text-muted)'}}
              >
                Custom minutes
              </label>
              <input
                id="custom-timer-mins"
                type="number"
                inputMode="numeric"
                min={1}
                max={480}
                value={customMinutesText}
                onChange={(e) => setCustomMinutesText(e.target.value)}
                onBlur={() => setCustomMinutesText(String(parsedCustomMinutes))}
                className="min-h-[44px] w-20 rounded-xl border bg-black/20 px-3 text-center text-sm font-mono-data"
                style={{borderColor: 'var(--border-subtle)'}}
              />
              <button
                type="button"
                onClick={() => {
                  setCustomMinutesText(String(parsedCustomMinutes));
                  onStartTimer(parsedCustomMinutes);
                }}
                className="min-h-[44px] flex-1 rounded-xl text-sm font-semibold transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                Start {parsedCustomMinutes}m
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Auto-Evolving Weather Drift */}
      <section className="pt-5 border-t" style={{borderColor: 'var(--border-subtle)'}}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              <h3 className="text-sm font-semibold">Weather Drift</h3>
            </div>
            <p className="text-xs mt-1 leading-relaxed" style={{color: 'var(--text-muted)'}}>
              Slowly wanders wave swells, wind gusts, and rain intensity over minutes so the coast
              feels alive.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={drift.enabled}
            aria-label="Toggle Weather Drift"
            onClick={() => onDriftChange({...drift, enabled: !drift.enabled})}
            className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer"
            style={{
              backgroundColor: drift.enabled ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
              borderColor: drift.enabled ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <span
              className="inline-block h-5 w-5 rounded-full transition-transform duration-150"
              style={{
                backgroundColor: drift.enabled ? 'var(--accent-contrast)' : 'var(--text-muted)',
                transform: drift.enabled ? 'translateX(23px)' : 'translateX(3px)',
              }}
            />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl p-1 bg-black/20">
          {DRIFT_SPEEDS.map((opt) => {
            const active = drift.speed === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onDriftChange({enabled: true, speed: opt.id})}
                className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--surface-elevated)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Visuals & Android Bedside Display */}
      <section className="pt-5 border-t space-y-4" style={{borderColor: 'var(--border-subtle)'}}>
        <h3 className="text-sm font-semibold">Visuals &amp; Display</h3>

        {/* Night Mode */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {visuals.nightMode ? (
                <Moon className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              )}
              <span className="text-sm font-medium">Night Mode Visuals</span>
            </div>
            <p className="text-xs mt-0.5" style={{color: 'var(--text-muted)'}}>
              True-dark OLED sky with moonlit waves and rain, calm stars, and softened lightning.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={visuals.nightMode}
            aria-label="Toggle Night Mode Visuals"
            onClick={() => onVisualsChange({...visuals, nightMode: !visuals.nightMode})}
            className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer"
            style={{
              backgroundColor: visuals.nightMode ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
              borderColor: visuals.nightMode ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <span
              className="inline-block h-5 w-5 rounded-full transition-transform duration-150"
              style={{
                backgroundColor: visuals.nightMode
                  ? 'var(--accent-contrast)'
                  : 'var(--text-muted)',
                transform: visuals.nightMode ? 'translateX(23px)' : 'translateX(3px)',
              }}
            />
          </button>
        </div>

        {/* Screen Wake Lock */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              <span className="text-sm font-medium">Keep Screen Awake</span>
            </div>
            <p className="text-xs mt-0.5" style={{color: 'var(--text-muted)'}}>
              {wakeLockSupported
                ? wakeLockActive
                  ? 'Wake lock active while audio plays.'
                  : 'Prevents screen sleep during bedside listening.'
                : isNativeAndroid
                  ? 'Managed automatically by Android media session on this device.'
                  : 'Screen wake lock is not supported in this browser.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={wakeLockEnabled}
            disabled={!wakeLockSupported}
            aria-label="Toggle Screen Wake Lock"
            onClick={onWakeLockToggle}
            className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor: wakeLockEnabled ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
              borderColor: wakeLockEnabled ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <span
              className="inline-block h-5 w-5 rounded-full transition-transform duration-150"
              style={{
                backgroundColor: wakeLockEnabled ? 'var(--accent-contrast)' : 'var(--text-muted)',
                transform: wakeLockEnabled ? 'translateX(23px)' : 'translateX(3px)',
              }}
            />
          </button>
        </div>
      </section>
    </div>
  );
};
