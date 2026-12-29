import React, {useEffect, useRef, useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useI18n} from '../i18n/I18nContext';

export const PWAInstallButton: React.FC = () => {
  const {t} = useI18n();
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!showIOSGuide) return;
    closeButtonRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowIOSGuide(false);
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [closeButtonRef.current, doneButtonRef.current].filter(
          (el): el is HTMLButtonElement => Boolean(el),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !focusables.includes(document.activeElement as HTMLButtonElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !focusables.includes(document.activeElement as HTMLButtonElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      triggerButtonRef.current?.focus();
    };
  }, [showIOSGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
          backgroundColor: 'var(--surface-elevated)',
        }}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">{t.pwa.installApp}</span>
        <span className="sm:hidden">{t.pwa.installShort}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          ref={triggerButtonRef}
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
            backgroundColor: 'var(--surface-elevated)',
          }}
        >
          <Share className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{t.pwa.installOnIos}</span>
          <span className="sm:hidden">{t.pwa.installShort}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowIOSGuide(false);
              }
            }}
          >
            <div className="surface-elevated w-full max-w-sm rounded-2xl p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 id="ios-install-title" className="font-display text-lg font-medium">
                  {t.pwa.iosModalTitle}
                </h3>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={t.pwa.closeInstructionsAria}
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl transition-colors hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol
                className="mt-4 space-y-2.5 text-sm leading-relaxed"
                style={{color: 'var(--text-muted)'}}
              >
                <li>
                  {t.pwa.iosStep1Before}
                  <strong style={{color: 'var(--text-primary)'}}>{t.pwa.iosStep1Highlight}</strong>
                  {t.pwa.iosStep1After}
                </li>
                <li>
                  {t.pwa.iosStep2Before}
                  <strong style={{color: 'var(--text-primary)'}}>{t.pwa.iosStep2Highlight}</strong>
                  {t.pwa.iosStep2After}
                </li>
                <li>{t.pwa.iosStep3}</li>
              </ol>
              <button
                ref={doneButtonRef}
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl text-sm font-semibold transition-transform active:scale-[0.98] cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                {t.pwa.done}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
