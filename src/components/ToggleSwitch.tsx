import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'rgba(255,255,255,0.08)',
        borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
      }}
    >
      <span
        className="inline-block h-5 w-5 rounded-full transition-transform duration-150"
        style={{
          backgroundColor: checked ? 'var(--accent-contrast)' : 'var(--text-muted)',
          transform: checked ? 'translateX(23px)' : 'translateX(3px)',
        }}
      />
    </button>
  );
};
