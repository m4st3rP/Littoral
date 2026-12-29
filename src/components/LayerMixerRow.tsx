import React from 'react';
import {
  Bell,
  Bird,
  CloudLightning,
  CloudRain,
  Droplets,
  Layers,
  Megaphone,
  Volume2,
  Waves,
  Wind,
} from 'lucide-react';
import {LAYER_DESCRIPTORS} from '../data/presets';
import {getLocalizedIntensityLabel, useI18n} from '../i18n/I18nContext';
import {LayerConfig, LayerVariant, SoundLayerId} from '../types/soundscape';
import {ToggleSwitch} from './ToggleSwitch';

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
  foghorn: Megaphone,
  bells: Bell,
};

const SPORADIC_LAYERS: SoundLayerId[] = ['thunder', 'birds', 'foghorn', 'bells'];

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
  const {t} = useI18n();
  const descriptor = LAYER_DESCRIPTORS[id];
  const localizedLayer = t.layers[id];
  const Icon = LAYER_ICONS[id];
  const activeVariant: LayerVariant =
    config.variant && descriptor.variants[config.variant] ? config.variant : 'a';
  const variantMeta =
    localizedLayer.variants[activeVariant] ??
    localizedLayer.variants.a ??
    descriptor.variants[activeVariant] ??
    descriptor.variants.a!;
  const canAudition = SPORADIC_LAYERS.includes(id) && config.enabled && isPlaying && Boolean(onAudition);

  const shownIntensity = Math.round(
    isDrifting && config.enabled && effectiveIntensity !== undefined
      ? effectiveIntensity
      : config.intensity,
  );
  const characterLabel = getLocalizedIntensityLabel(t, id, shownIntensity);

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
          <div
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors"
            style={{
              backgroundColor: config.enabled ? 'var(--accent-soft)' : 'transparent',
              borderColor: config.enabled ? 'var(--accent)' : 'var(--border-subtle)',
              color: config.enabled ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h3 className="text-[15px] font-semibold tracking-tight truncate">
                {localizedLayer.name}
              </h3>
              <span
                className="text-xs font-mono-data whitespace-nowrap"
                style={{color: config.enabled ? 'var(--accent)' : 'var(--text-muted)'}}
              >
                {config.enabled ? `${characterLabel} · ${config.level}%` : t.layerRow.muted}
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
              {t.layerRow.test}
            </button>
          )}

          <ToggleSwitch
            checked={config.enabled}
            onChange={() => onToggle(id)}
            ariaLabel={t.layerRow.toggleAria(localizedLayer.name, config.enabled)}
          />
        </div>
      </div>

      {/* Acoustic Variant Switcher (1x3 for standard layers, 2x3 for Ocean Waves) */}
      <div
        className="mt-3 grid grid-cols-3 gap-1 rounded-xl p-1 bg-black/20"
        role="group"
        aria-label={t.layerRow.soundOptionsAria(localizedLayer.name)}
      >
        {descriptor.variantOrder.map((vKey) => {
          const isSelected = activeVariant === vKey;
          const vLabel =
            localizedLayer.variants[vKey]?.label ??
            descriptor.variants[vKey]?.label ??
            vKey.toUpperCase();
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
              {t.layerRow.level}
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
          <div
            className="flex items-center justify-between text-[11px] -mt-2"
            style={{color: 'var(--text-muted)'}}
          >
            <button
              type="button"
              onClick={() => onLevelChange(id, 0)}
              aria-label={t.layerRow.minimiseLevelAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              {t.layerRow.min}
            </button>
            <button
              type="button"
              onClick={() => onLevelChange(id, 50)}
              aria-label={t.layerRow.midLevelAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              50%
            </button>
            <button
              type="button"
              onClick={() => onLevelChange(id, 100)}
              aria-label={t.layerRow.maximiseLevelAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              {t.layerRow.max}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-0.5">
            <label
              htmlFor={`intensity-${id}`}
              className="font-medium"
              style={{color: 'var(--text-muted)'}}
            >
              {t.layerRow.intensity}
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
            <button
              type="button"
              onClick={() => onIntensityChange(id, 0)}
              aria-label={t.layerRow.minimiseIntensityAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              {t.layerRow.calm}
            </button>
            <button
              type="button"
              onClick={() => onIntensityChange(id, 50)}
              aria-label={t.layerRow.midIntensityAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              {t.layerRow.moderate}
            </button>
            <button
              type="button"
              onClick={() => onIntensityChange(id, 100)}
              aria-label={t.layerRow.maximiseIntensityAria(localizedLayer.name)}
              className="hover:underline cursor-pointer transition-opacity hover:opacity-100 opacity-85"
            >
              {t.layerRow.stormy}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

LayerMixerRow.displayName = 'LayerMixerRow';
