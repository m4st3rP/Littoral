import React from 'react';
import {
  Bell,
  Bird,
  CloudLightning,
  CloudRain,
  Droplets,
  Layers,
  Volume2,
  Waves,
  Wind,
} from 'lucide-react';
import {getIntensityLabel, LAYER_DESCRIPTORS} from '../data/presets';
import {LayerConfig, LayerVariant, SoundLayerId} from '../types/soundscape';

interface LayerMixerRowProps {
  id: SoundLayerId;
  config: LayerConfig;
  effectiveIntensity?: number;
  isDrifting: boolean;
  isPlaying: boolean;
  onToggle: (id: SoundLayerId) => void;
  onLevelChange: (id: SoundLayerId, level: number) => void;
  onIntensityChange: (id: SoundLayerId, intensity: number) => void;
  onVariantChange: (id: SoundLayerId, variant: LayerVariant) => void;
  onAudition?: (id: SoundLayerId) => void;
}

const LAYER_ICONS: Record<SoundLayerId, React.ComponentType<{className?: string}>> = {
  waves: Waves,
  rain: CloudRain,
  puddles: Droplets,
  wind: Wind,
  thunder: CloudLightning,
  birds: Bird,
  gravel: Layers,
  foghorn: Bell,
};

const VARIANTS: LayerVariant[] = ['a', 'b', 'c'];
const SPORADIC_LAYERS: SoundLayerId[] = ['thunder', 'birds', 'foghorn'];

export const LayerMixerRow: React.FC<LayerMixerRowProps> = React.memo(({
  id,
  config,
  effectiveIntensity,
  isDrifting,
  isPlaying,
  onToggle,
  onLevelChange,
  onIntensityChange,
  onVariantChange,
  onAudition,
}) => {
  const descriptor = LAYER_DESCRIPTORS[id];
  const Icon = LAYER_ICONS[id];
  const activeVariant: LayerVariant = config.variant || 'a';
  const variantMeta = descriptor.variants[activeVariant];
  const canAudition = SPORADIC_LAYERS.includes(id) && config.enabled && isPlaying && Boolean(onAudition);

  const shownIntensity = Math.round(
    isDrifting && config.enabled && effectiveIntensity !== undefined
      ? effectiveIntensity
      : config.intensity,
  );
  const characterLabel = getIntensityLabel(id, shownIntensity);

  return (
    <div
      className="py-5 first:pt-1 last:pb-1 transition-opacity duration-200"
      style={{
        opacity: config.enabled ? 1 : 0.62,
      }}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => onToggle(id)}
            aria-pressed={config.enabled}
            aria-label={`Toggle ${descriptor.name}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors cursor-pointer"
            style={{
              backgroundColor: config.enabled ? 'var(--accent-soft)' : 'transparent',
              borderColor: config.enabled ? 'var(--accent)' : 'var(--border-subtle)',
              color: config.enabled ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Icon className="h-5 w-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h3 className="text-[15px] font-semibold tracking-tight truncate">
                {descriptor.name}
              </h3>
              <span
                className="text-xs font-mono-data whitespace-nowrap"
                style={{color: config.enabled ? 'var(--accent)' : 'var(--text-muted)'}}
              >
                {config.enabled ? `${characterLabel} · ${config.level}%` : 'Muted'}
              </span>
            </div>
            <p className="text-xs mt-0.5 truncate" style={{color: 'var(--text-muted)'}}>
              {variantMeta.character}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canAudition && onAudition && (
            <button
              type="button"
              onClick={() => onAudition(id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              Test
            </button>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            aria-label={`${descriptor.name} ${config.enabled ? 'on' : 'off'}`}
            onClick={() => onToggle(id)}
            className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer"
            style={{
              backgroundColor: config.enabled ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
              borderColor: config.enabled ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <span
              className="inline-block h-5 w-5 rounded-full transition-transform duration-150"
              style={{
                backgroundColor: config.enabled ? 'var(--accent-contrast)' : 'var(--text-muted)',
                transform: config.enabled ? 'translateX(23px)' : 'translateX(3px)',
              }}
            />
          </button>
        </div>
      </div>

      {/* A / B / C Acoustic Variant Switcher */}
      <div
        className="mt-3 grid grid-cols-3 gap-1 rounded-xl p-1 bg-black/20"
        role="group"
        aria-label={`${descriptor.name} sound options`}
      >
        {VARIANTS.map((vKey) => {
          const isSelected = activeVariant === vKey;
          const vLabel = descriptor.variants[vKey].label;
          return (
            <button
              key={vKey}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onVariantChange(id, vKey)}
              className="min-h-[38px] rounded-lg px-2 text-xs font-medium transition-colors truncate whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: isSelected ? 'var(--surface-elevated)' : 'transparent',
                color: isSelected ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {vLabel}
            </button>
          );
        })}
      </div>

      {/* Tactile Dual Regulators: Level + Calm-to-Stormy Intensity */}
      <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between text-xs mb-0.5">
            <label
              htmlFor={`level-${id}`}
              className="font-medium"
              style={{color: 'var(--text-muted)'}}
            >
              Level
            </label>
            <span className="font-mono-data" style={{color: 'var(--text-primary)'}}>
              {config.level}%
            </span>
          </div>
          <input
            id={`level-${id}`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={config.level}
            onChange={(e) => onLevelChange(id, Number(e.target.value))}
            className="coastal-slider"
            style={
              {
                '--slider-pct': `${config.level}%`,
              } as React.CSSProperties
            }
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-0.5">
            <label
              htmlFor={`intensity-${id}`}
              className="font-medium"
              style={{color: 'var(--text-muted)'}}
            >
              Intensity
            </label>
            <span className="font-mono-data" style={{color: 'var(--text-primary)'}}>
              {shownIntensity}%
              {isDrifting && config.enabled && shownIntensity !== config.intensity ? ' ~' : ''}
            </span>
          </div>
          <input
            id={`intensity-${id}`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={config.intensity}
            onChange={(e) => onIntensityChange(id, Number(e.target.value))}
            className="coastal-slider"
            style={
              {
                '--slider-pct': `${config.intensity}%`,
              } as React.CSSProperties
            }
          />
          <div
            className="flex items-center justify-between text-[11px] -mt-2"
            style={{color: 'var(--text-muted)'}}
          >
            <span>Calm</span>
            <span>Moderate</span>
            <span>Stormy</span>
          </div>
        </div>
      </div>
    </div>
  );
});

LayerMixerRow.displayName = 'LayerMixerRow';
