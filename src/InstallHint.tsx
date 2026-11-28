import { useEffect, useState } from 'react';
import {
  canPromptInstall,
  isAndroid,
  isAndroidChrome,
  isIos,
  isOtherIosBrowser,
  isStandalone,
  justInstalled,
  onInstallChange,
  promptInstall,
} from './install';

const DISMISS_KEY = 'install-hint-dismissed';

function startsHidden() {
  if (isStandalone() || !(isIos() || isAndroid())) return true;
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export default function InstallHint() {
  const [hidden, setHidden] = useState(startsHidden);
  const [copied, setCopied] = useState(false);
  const [, rerender] = useState(0);
  useEffect(() => onInstallChange(() => rerender((n) => n + 1)), []);

  if (hidden || justInstalled()) return null;

  const copyLink = () => {
    const url = window.location.origin + '/';
    const done = () => setCopied(true);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(done, () => window.prompt('Copy this link:', url));
    } else {
      window.prompt('Copy this link:', url);
    }
  };
  const copyButton = (
    <button className="link-btn inline-link" onClick={copyLink}>
      {copied ? 'Copied' : 'Copy the link'}
    </button>
  );
  const pictures = <a href="/setup/">Show me, with pictures</a>;

  let body;
  if (isIos()) {
    body = isOtherIosBrowser() ? (
      <p>
        <strong>Open this in Safari to install the app.</strong> Only Safari can add it to your Home Screen. Copy the
        link, open <strong>Safari</strong>, tap the address bar and paste. {copyButton}
      </p>
    ) : (
      <p>
        <strong>Install the app:</strong> tap the Share button, then <strong>Add to Home Screen</strong>. Then open it
        from your home screen and sign in there. {pictures}
      </p>
    );
  } else if (canPromptInstall()) {
    body = (
      <p>
        <strong>Install the app</strong> so it opens from your home screen like any other app.{' '}
        <button className="link-btn inline-link" onClick={() => promptInstall()}>
          Install
        </button>
      </p>
    );
  } else if (isAndroidChrome()) {
    body = (
      <p>
        <strong>Install the app:</strong> tap the three dots <strong>⋮</strong> at the top right, then{' '}
        <strong>Add to Home screen</strong> (or <strong>Install app</strong>). {pictures}
      </p>
    );
  } else {
    body = (
      <p>
        <strong>Open this in Chrome to install the app.</strong> Copy the link, open <strong>Chrome</strong>, tap the
        address bar and paste. {copyButton}
      </p>
    );
  }

  return (
    <aside className="install-hint" aria-label="Install the app">
      {body}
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
