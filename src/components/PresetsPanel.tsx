import React, {useState} from 'react';
import {Check, Plus, Trash2} from 'lucide-react';
import {computeStormIndex, getWeatherBand} from '../data/presets';
import {getLocalizedPresetCopy, useI18n} from '../i18n/I18nContext';
import {CoastalPreset} from '../types/soundscape';

interface PresetsPanelProps {
  builtInPresets: CoastalPreset[];
  customPresets: CoastalPreset[];
  activePresetId: string | null;
  onSelectPreset: (preset: CoastalPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
}

export const PresetsPanel: React.FC<PresetsPanelProps> = ({
  builtInPresets,
  customPresets,
  activePresetId,
  onSelectPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
}) => {
  const {t} = useI18n();
  const [newName, setNewName] = useState('');
  const [hasEmptyError, setHasEmptyError] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setHasEmptyError(true);
      return;
    }
    onSaveCustomPreset(trimmed);
    setNewName('');
    setHasEmptyError(false);
  };

  return (
    <div className="space-y-6">
      {/* Save Current Mix */}
      <form onSubmit={handleSave} className="space-y-2">
        <label
          htmlFor="preset-name-input"
          className="block text-sm font-semibold"
          style={{color: 'var(--text-primary)'}}
        >
          {t.presetsPanel.saveCurrentMix}
        </label>
        <div className="flex gap-2">
          <input
            id="preset-name-input"
            type="text"
            maxLength={36}
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              if (hasEmptyError) setHasEmptyError(false);
            }}
            placeholder={t.presetsPanel.placeholder}
            className="min-h-[44px] flex-1 rounded-xl border bg-black/20 px-3.5 text-sm placeholder:opacity-50 focus:outline-none focus-visible:ring-2"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t.presetsPanel.save}
          </button>
        </div>
        {hasEmptyError && (
          <p className="text-xs" style={{color: '#f59e0b'}}>
            {t.presetsPanel.emptyNameError}
          </p>
        )}
      </form>

      {/* Custom Saved Mixes */}
      {customPresets.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2">{t.presetsPanel.yourSavedMixes}</h3>
          <div
            className="divide-y"
            style={{borderColor: 'var(--border-subtle)'}}
          >
            {customPresets.map((preset) => {
              const isActive = preset.id === activePresetId;
              const band = getWeatherBand(Math.round(computeStormIndex(preset.layers) * 100));
              const bandLabel = t.weather.bands[band];
              const activeCount = Object.values(preset.layers).filter((l) => l.enabled).length;
              return (
                <div
                  key={preset.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1"
                  style={{borderColor: 'var(--border-subtle)'}}
                >
                  <button
                    type="button"
                    onClick={() => onSelectPreset(preset)}
                    className="min-h-[44px] flex-1 text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="text-sm font-semibold transition-colors"
                        style={{color: isActive ? 'var(--accent)' : 'var(--text-primary)'}}
                      >
                        {preset.name}
                      </span>
                      {isActive && (
                        <Check className="h-4 w-4 shrink-0" style={{color: 'var(--accent)'}} />
                      )}
                    </div>
                    <p className="text-xs mt-0.5 font-mono-data" style={{color: 'var(--text-muted)'}}>
                      {bandLabel} · {t.presetsPanel.activeLayersCount(activeCount)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomPreset(preset.id)}
                    aria-label={t.presetsPanel.deletePresetAria(preset.name)}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors hover:bg-white/10 cursor-pointer"
                    style={{color: 'var(--text-muted)'}}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Curated Coastal Scenes */}
      <div>
        <h3 className="text-sm font-semibold mb-2">{t.presetsPanel.curatedCoastalScenes}</h3>
        <div
          className="divide-y"
          style={{borderColor: 'var(--border-subtle)'}}
        >
          {builtInPresets.map((preset) => {
            const isActive = preset.id === activePresetId;
            const stormPct = Math.round(computeStormIndex(preset.layers) * 100);
            const band = getWeatherBand(stormPct);
            const bandLabel = t.weather.bands[band];
            const activeCount = Object.values(preset.layers).filter((l) => l.enabled).length;
            const localized = getLocalizedPresetCopy(t, preset);

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className="flex w-full min-h-[56px] items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-white/[0.03] cursor-pointer"
                style={{borderColor: 'var(--border-subtle)'}}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-sm font-semibold"
                      style={{color: isActive ? 'var(--accent)' : 'var(--text-primary)'}}
                    >
                      {localized.name}
                    </span>
                    {isActive && (
                      <Check className="h-4 w-4 shrink-0" style={{color: 'var(--accent)'}} />
                    )}
                  </div>
                  <p className="text-xs mt-0.5 leading-relaxed" style={{color: 'var(--text-muted)'}}>
                    {localized.description}
                  </p>
                </div>
                <span
                  className="text-xs font-mono-data shrink-0 whitespace-nowrap"
                  style={{color: 'var(--text-muted)'}}
                >
                  {bandLabel} · {activeCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
