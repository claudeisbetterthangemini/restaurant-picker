// Which phone and browser this is, and Chrome's own "Install app" prompt on
// Android. Chrome fires beforeinstallprompt once, often before the app has
// drawn anything, so it's caught here as soon as the app loads.

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;

export function isIos() {
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && typeof document !== 'undefined' && 'ontouchend' in document);
}

export function isAndroid() {
  return /Android/i.test(ua);
}

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

// Chrome, Firefox, Edge and in-app browsers on iPhone can't add web apps to
// the Home Screen the way Safari does.
export function isOtherIosBrowser() {
  return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter|LinkedInApp|Pinterest/.test(ua);
}

// Chrome itself on Android, not another browser or an app's built-in browser.
export function isAndroidChrome() {
  return (
    isAndroid() &&
    /Chrome\/\d/.test(ua) &&
    !/; wv\)|SamsungBrowser|EdgA|OPR|Firefox|YaBrowser|UCBrowser|MiuiBrowser|HuaweiBrowser|DuckDuckGo|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter|LinkedInApp|Pinterest/.test(ua)
  );
}

let deferred: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of Chrome's bar
    deferred = e as InstallPrompt;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    notify();
  });
}

export function canPromptInstall() {
  return deferred !== null;
}

export function justInstalled() {
  return installed;
}

export function onInstallChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Must be called from a tap. Resolves true if the person chose Install.
export async function promptInstall() {
  const p = deferred;
  if (!p) return false;
  deferred = null;
  await p.prompt();
  const choice = await p.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  if (choice.outcome === 'accepted') installed = true;
  notify();
  return choice.outcome === 'accepted';
}
