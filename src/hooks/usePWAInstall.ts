import {useSyncExternalStore} from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

interface PWAInstallSnapshot {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let isInstalled = false;
let isIOS = false;
let initialized = false;
const listeners = new Set<() => void>();

let cachedSnapshot: PWAInstallSnapshot = {
  isInstallable: false,
  isInstalled: false,
  isIOS: false,
};

function notifyListeners() {
  cachedSnapshot = {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
  };
  for (const listener of listeners) {
    listener();
  }
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  isInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true;

  const userAgent = window.navigator.userAgent.toLowerCase();
  isIOS =
    /iphone|ipad|ipod/.test(userAgent) ||
    (/macintosh/.test(userAgent) && window.navigator.maxTouchPoints > 1);

  cachedSnapshot = {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
  };

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    isInstalled = true;
    deferredPrompt = null;
    notifyListeners();
  });
}

// Register immediately at module evaluation so early beforeinstallprompt events are never missed
ensureInitialized();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PWAInstallSnapshot {
  return cachedSnapshot;
}

async function triggerInstall(): Promise<boolean> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) return false;
  // A BeforeInstallPromptEvent can only be prompted once; clear regardless of outcome
  deferredPrompt = null;
  notifyListeners();

  try {
    await promptEvent.prompt();
    const {outcome} = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      isInstalled = true;
      notifyListeners();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function usePWAInstall() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    ...snapshot,
    install: triggerInstall,
  };
}
