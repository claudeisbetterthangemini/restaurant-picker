import { useState } from 'react';

function isIos() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
}

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

const DISMISS_KEY = 'install-hint-dismissed';

export default function InstallHint() {
  const [hidden, setHidden] = useState(() => {
    try {
      return isStandalone() || !isIos() || localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return isStandalone() || !isIos();
    }
  });
  if (hidden) return null;
  return (
    <aside className="install-hint" aria-label="Add to Home Screen">
      <p>
        <strong>Install the app:</strong> tap the Share button, then <strong>Add to Home Screen</strong>. Then open it
        from your home screen and sign in there.{' '}
        <a href="/setup/">Show me, with pictures</a>
      </p>
      <button
        className="link-btn"
        onClick={() => {
          try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
          setHidden(true);
        }}
      >
        Got it
      </button>
    </aside>
  );
}
