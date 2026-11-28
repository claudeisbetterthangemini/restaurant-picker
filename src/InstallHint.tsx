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

// Chrome, Firefox, Edge and in-app browsers on iPhone can't add web apps to the Home Screen the way Safari does.
function isOtherIosBrowser() {
  return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter|LinkedInApp|Pinterest/.test(
    navigator.userAgent,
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
  const [copied, setCopied] = useState(false);
  if (hidden) return null;
  const otherBrowser = isOtherIosBrowser();
  const copyLink = () => {
    const url = window.location.origin + '/';
    const done = () => setCopied(true);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(done, () => window.prompt('Copy this link:', url));
    } else {
      window.prompt('Copy this link:', url);
    }
  };
  return (
    <aside className="install-hint" aria-label="Add to Home Screen">
      {otherBrowser ? (
        <p>
          <strong>Open this in Safari to install the app.</strong> Only Safari can add it to your Home Screen. Copy the
          link, open <strong>Safari</strong>, tap the address bar and paste.{' '}
          <button className="link-btn inline-link" onClick={copyLink}>
            {copied ? 'Copied' : 'Copy the link'}
          </button>
        </p>
      ) : (
        <p>
          <strong>Install the app:</strong> tap the Share button, then <strong>Add to Home Screen</strong>. Then open it
          from your home screen and sign in there. <a href="/setup/">Show me, with pictures</a>
        </p>
      )}
      <button
        className="link-btn"
        onClick={() => {
          try {
            localStorage.setItem(DISMISS_KEY, '1');
          } catch {
            /* ignore */
          }
          setHidden(true);
        }}
      >
        Got it
      </button>
    </aside>
  );
}
