import React, {useEffect, useRef, useState} from 'react';
import {Check, Copy, Smartphone} from 'lucide-react';
import {useI18n} from '../i18n/I18nContext';
import {PWAInstallButton} from './PWAInstallButton';

type ApkWorkflow = 'twa' | 'capacitor';

export const AndroidApkPanel: React.FC = () => {
  const {t} = useI18n();
  const [workflow, setWorkflow] = useState<ApkWorkflow>('twa');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [swReady, setSwReady] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => setSwReady(regs.length > 0))
        .catch(() => setSwReady(false));
    }
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.app';
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  const twaCommand = `npm i -g @bubblewrap/cli
bubblewrap init --manifest="${currentOrigin}${normalizedBase}manifest.webmanifest"
bubblewrap build`;

  const capacitorCommand = `npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/splash-screen @capacitor/status-bar
npm run build
npx cap add android
npx cap sync android
node scripts/configure-android.mjs
cd android && ./gradlew assembleRelease`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId(null);
      }, 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4" style={{color: 'var(--accent)'}} aria-hidden="true" />
            <h3 className="text-sm font-semibold">{t.androidPanel.title}</h3>
          </div>
          <p className="text-xs mt-1 leading-relaxed" style={{color: 'var(--text-muted)'}}>
            {t.androidPanel.subtitle}
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Readiness Summary (Clean unboxed rows) */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 py-3 border-y text-xs"
        style={{borderColor: 'var(--border-subtle)'}}
      >
        <div className="flex items-center justify-between">
          <span style={{color: 'var(--text-muted)'}}>{t.androidPanel.webAppManifest}</span>
          <span className="font-mono-data" style={{color: 'var(--accent)'}}>
            {t.androidPanel.manifestReady}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{color: 'var(--text-muted)'}}>{t.androidPanel.adaptiveIcons}</span>
          <span className="font-mono-data" style={{color: 'var(--accent)'}}>
            192 / 512 PNG
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{color: 'var(--text-muted)'}}>{t.androidPanel.offlineServiceWorker}</span>
          <span className="font-mono-data" style={{color: 'var(--accent)'}}>
            {swReady ? t.androidPanel.swActive : t.androidPanel.swConfigured}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{color: 'var(--text-muted)'}}>{t.androidPanel.twaAndCapacitorConfigs}</span>
          <span className="font-mono-data" style={{color: 'var(--accent)'}}>
            {t.androidPanel.included}
          </span>
        </div>
      </div>

      {/* Workflow Switcher */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl p-1 bg-black/20">
        <button
          type="button"
          onClick={() => setWorkflow('twa')}
          className="min-h-[42px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          style={{
            backgroundColor: workflow === 'twa' ? 'var(--surface-elevated)' : 'transparent',
            color: workflow === 'twa' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {t.androidPanel.tabTwa}
        </button>
        <button
          type="button"
          onClick={() => setWorkflow('capacitor')}
          className="min-h-[42px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          style={{
            backgroundColor: workflow === 'capacitor' ? 'var(--surface-elevated)' : 'transparent',
            color: workflow === 'capacitor' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {t.androidPanel.tabCapacitor}
        </button>
      </div>

      {workflow === 'twa' ? (
        <div className="space-y-3 text-xs leading-relaxed">
          <p style={{color: 'var(--text-muted)'}}>
            {t.androidPanel.twaIntroBeforeFile}
            <span className="font-mono-data">.well-known/assetlinks.json</span>
            {t.androidPanel.twaIntroAfterFile}
          </p>
          <div className="relative rounded-xl border bg-black/35 p-3.5" style={{borderColor: 'var(--border-subtle)'}}>
            <pre className="font-mono-data text-[11px] overflow-x-auto leading-5 pr-10">
              {twaCommand}
            </pre>
            <button
              type="button"
              onClick={() => copyText('twa', twaCommand)}
              aria-label={t.androidPanel.copyTwaAria}
              className="absolute right-2 top-2 flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              style={{color: 'var(--accent)'}}
            >
              {copiedId === 'twa' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <p style={{color: 'var(--text-muted)'}}>
            {t.androidPanel.twaNoCliBeforeSite}
            <strong style={{color: 'var(--text-primary)'}}>pwabuilder.com</strong>
            {t.androidPanel.twaNoCliAfterSite}
          </p>
        </div>
      ) : (
        <div className="space-y-3 text-xs leading-relaxed">
          <p style={{color: 'var(--text-muted)'}}>
            {t.androidPanel.capacitorIntroPart1}
            <span className="font-mono-data">dist/</span>
            {t.androidPanel.capacitorIntroPart2}
            <span className="font-mono-data">capacitor.config.ts</span>
            {t.androidPanel.capacitorIntroPart3}
            <span className="font-mono-data">app.littoral.coast</span>.
          </p>
          <div className="relative rounded-xl border bg-black/35 p-3.5" style={{borderColor: 'var(--border-subtle)'}}>
            <pre className="font-mono-data text-[11px] overflow-x-auto leading-5 pr-10">
              {capacitorCommand}
            </pre>
            <button
              type="button"
              onClick={() => copyText('cap', capacitorCommand)}
              aria-label={t.androidPanel.copyCapacitorAria}
              className="absolute right-2 top-2 flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              style={{color: 'var(--accent)'}}
            >
              {copiedId === 'cap' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <p style={{color: 'var(--text-muted)'}}>
            {t.androidPanel.outputApkLocation}{' '}
            <span className="font-mono-data" style={{color: 'var(--text-primary)'}}>
              android/app/build/outputs/apk/release/
            </span>
          </p>
        </div>
      )}
    </div>
  );
};
