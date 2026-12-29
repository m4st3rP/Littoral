import React, {useState} from 'react';
import {Clock, Eye, Globe, Moon, Sun, Waves} from 'lucide-react';
import {useI18n} from '../i18n/I18nContext';
import {Locale} from '../i18n/types';
import {DriftSpeed, VisualSettings, WeatherDriftState} from '../types/soundscape';
import {getAndroidBridge} from '../utils/androidBridge';
import {ToggleSwitch} from './ToggleSwitch';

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
const DRIFT_SPEED_IDS: DriftSpeed[] = ['gentle', 'natural', 'dramatic'];
const LANGUAGE_OPTIONS: {id: Locale; label: string}[] = [
  {id: 'en', label: 'English'},
  {id: 'de', label: 'Deutsch'},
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
  const {locale, setLocale, t} = useI18n();
  const [customMinutesText, setCustomMinutesText] = useState('25');
  const trimmedCustom = customMinutesText.trim();
  const rawCustomNum = trimmedCustom === '' ? Number.NaN : Number(trimmedCustom);
  const parsedCustomMinutes = Number.isFinite(rawCustomNum)
    ? Math.max(1, Math.min(480, Math.round(rawCustomNum)))
    : 25;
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
            <h3 className="text-sm font-semibold">{t.sleepPanel.sleepTimer}</h3>
          </div>
          <span className="text-xs font-mono-data" style={{color: 'var(--text-muted)'}}>
            {timerRemainingSec !== null
              ? isFadingOut
                ? t.sleepPanel.statusFadingOut
                : t.sleepPanel.statusActive
              : t.sleepPanel.statusIdle}
          </span>
        </div>

        {timerRemainingSec !== null ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="font-mono-data text-3xl font-medium tracking-tight">
                {formatTime(timerRemainingSec)}
              </span>
              <span className="text-xs" style={{color: 'var(--text-muted)'}}>
                {isFadingOut ? t.sleepPanel.loweringSoftly : t.sleepPanel.remainingUntilPause}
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
                {t.sleepPanel.extendTenMin}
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
                {t.sleepPanel.cancelTimer}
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
                  {t.sleepPanel.minutesShort(mins)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <label
                htmlFor="custom-timer-mins"
                className="text-xs whitespace-nowrap"
                style={{color: 'var(--text-muted)'}}
              >
                {t.sleepPanel.customMinutes}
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
                {t.sleepPanel.startMinutes(parsedCustomMinutes)}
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
              <h3 className="text-sm font-semibold">{t.sleepPanel.weatherDrift}</h3>
            </div>
            <p className="text-xs mt-1 leading-relaxed" style={{color: 'var(--text-muted)'}}>
              {t.sleepPanel.weatherDriftDesc}
            </p>
          </div>
          <ToggleSwitch
            checked={drift.enabled}
            onChange={() => onDriftChange({...drift, enabled: !drift.enabled})}
            ariaLabel={t.sleepPanel.toggleDriftAria}
          />
        </div>

        <div
          className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl p-1 bg-black/20"
          role="group"
          aria-label={t.sleepPanel.driftSpeedAria}
        >
          {DRIFT_SPEED_IDS.map((speedId) => {
            const active = drift.speed === speedId;
            return (
              <button
                key={speedId}
                type="button"
                aria-pressed={active}
                onClick={() => onDriftChange({enabled: true, speed: speedId})}
                className="min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--surface-elevated)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {t.sleepPanel.driftSpeeds[speedId]}
              </button>
            );
          })}
        </div>
      </section>

      {/* Visuals, Language & Android Bedside Display */}
      <section className="pt-5 border-t space-y-4" style={{borderColor: 'var(--border-subtle)'}}>
        <h3 className="text-sm font-semibold">{t.sleepPanel.visualsAndDisplay}</h3>

        {/* Night Mode */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {visuals.nightMode ? (
                <Moon className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              )}
              <span className="text-sm font-medium">{t.sleepPanel.nightModeVisuals}</span>
            </div>
            <p className="text-xs mt-0.5" style={{color: 'var(--text-muted)'}}>
              {t.sleepPanel.nightModeDesc}
            </p>
          </div>
          <ToggleSwitch
            checked={visuals.nightMode}
            onChange={() => onVisualsChange({...visuals, nightMode: !visuals.nightMode})}
            ariaLabel={t.sleepPanel.toggleNightModeAria}
          />
        </div>

        {/* Screen Wake Lock */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              <span className="text-sm font-medium">{t.sleepPanel.keepScreenAwake}</span>
            </div>
            <p className="text-xs mt-0.5" style={{color: 'var(--text-muted)'}}>
              {wakeLockSupported
                ? wakeLockActive
                  ? t.sleepPanel.wakeLockActive
                  : t.sleepPanel.wakeLockSupported
                : isNativeAndroid
                  ? t.sleepPanel.wakeLockNativeAndroid
                  : t.sleepPanel.wakeLockUnsupported}
            </p>
          </div>
          <ToggleSwitch
            checked={wakeLockEnabled}
            onChange={onWakeLockToggle}
            disabled={!wakeLockSupported}
            ariaLabel={t.sleepPanel.toggleWakeLockAria}
          />
        </div>

        {/* Language Selector */}
        <div className="pt-1 space-y-2.5">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
              <span className="text-sm font-medium">{t.sleepPanel.language}</span>
            </div>
            <p className="text-xs mt-0.5" style={{color: 'var(--text-muted)'}}>
              {t.sleepPanel.languageDesc}
            </p>
          </div>
          <div
            className="grid grid-cols-2 gap-1.5 rounded-xl p-1 bg-black/20"
            role="group"
            aria-label={t.sleepPanel.languageGroupAria}
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = locale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLocale(opt.id)}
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
        </div>
      </section>
    </div>
  );
};
