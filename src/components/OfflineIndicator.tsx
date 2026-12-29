import React from 'react';
import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import {useI18n} from '../i18n/I18nContext';

export const OfflineIndicator: React.FC = () => {
  const {t} = useI18n();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 z-40 flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur-md lg:bottom-5"
      style={{
        backgroundColor: 'var(--surface-elevated)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" style={{color: 'var(--accent)'}} aria-hidden="true" />
      <span>{t.offline.banner}</span>
    </div>
  );
};
