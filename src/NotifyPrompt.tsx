import { useState } from 'react';
import { supabase } from './supabase';
import { turnOnPush, type PushState } from './push';
import { isAndroid, isIos, isOtherIosBrowser, isStandalone } from './install';

// The app asks people to turn on notifications every time it opens and every
// time one of their tables chooses a restaurant, until they tick "Never ask
// me again". Preferences has a switch to turn them on later.

export type AskReason = 'open' | 'decided';

const EVENT = 'rp-ask-notify';
const ASKED_TABLES = 'notify-asked-tables';

export function askForNotifications(reason: AskReason) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: reason }));
}

export function onAskForNotifications(cb: (reason: AskReason) => void) {
  const handler = (e: Event) => cb((e as CustomEvent<AskReason>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

// Each chosen table asks once on this phone, the first time its decision shows.
export function askOnceForTable(tableId: string) {
  let asked: string[] = [];
  try { asked = JSON.parse(localStorage.getItem(ASKED_TABLES) ?? '[]'); } catch { /* ignore */ }
  if (!Array.isArray(asked)) asked = [];
  if (asked.includes(tableId)) return;
  try { localStorage.setItem(ASKED_TABLES, JSON.stringify([...asked, tableId].slice(-100))); } catch { /* ignore */ }
  askForNotifications('decided');
}

export async function setNeverNotify(userId: string, never: boolean) {
  const { error } = await supabase
    .from('profiles')
    .update({ never_notify: never, never_notify_at: never ? new Date().toISOString() : null })
    .eq('id', userId);
  if (error) throw new Error("We couldn't save that. Check your connection and try again.");
}

// What to do on this phone when notifications can't be turned on with a tap.
export function NotifyHelp({ state }: { state: PushState }) {
  if (state === 'blocked') {
    return (
      <p className="hint">
        {!isAndroid()
          ? isIos()
            ? `Notifications are turned off for this app, and the phone won't let the app ask again. To turn them on, open your iPhone's Settings, tap Notifications, find ${__APP_NAME__} and turn on Allow Notifications.`
            : 'Notifications are turned off for this site, and the browser won\'t let the app ask again. To turn them on, click the icon just left of the web address and allow Notifications.'
          : isStandalone()
            ? `Notifications are turned off for this app, and the phone won't let the app ask again. To turn them on, open your phone's Settings, tap Apps, find ${__APP_NAME__} and turn on Notifications.`
            : "Notifications are turned off for this site, and Chrome won't let the app ask again. To turn them on, tap the icon just left of the web address, then turn on Notifications."}
      </p>
    );
  }
  if (state === 'needs-install') {
    return isOtherIosBrowser() ? (
      <p className="hint">
        On iPhone, notifications only work in the app added to your Home Screen, and only Safari can add it. Open this
        page in <strong>Safari</strong>, tap the Share button, then <strong>Add to Home Screen</strong>. Open the app from
        your Home Screen, sign in there and turn notifications on. <a href="/setup/">Show me, with pictures</a>
      </p>
    ) : (
      <p className="hint">
        On iPhone, notifications only work in the app added to your Home Screen. Tap the Share button, then{' '}
        <strong>Add to Home Screen</strong>. Open the app from your Home Screen, sign in there and turn notifications on.{' '}
        <a href="/setup/">Show me, with pictures</a>
      </p>
    );
  }
  if (state === 'unsupported') {
    return (
      <p className="hint">
        This browser can't get notifications from the app. They work in the app added to an iPhone's Home Screen from
        Safari, and in Chrome on Android or on a computer.
      </p>
    );
  }
  return null;
}

type Props = {
  reason: AskReason;
  state: PushState;
  userId: string;
  onState: (s: PushState) => void;
  onNever: () => void;
  onClose: () => void;
};

export default function NotifyPrompt({ reason, state, userId, onState, onNever, onClose }: Props) {
  const [never, setNever] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triedOnce, setTriedOnce] = useState(false);

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      const s = await turnOnPush(); // starts inside the tap, as iPhones need
      setTriedOnce(true);
      onState(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    if (!never) { onClose(); return; }
    setBusy(true);
    setError(null);
    try {
      await setNeverNotify(userId, true);
      onNever();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const on = state === 'on';
  const why = reason === 'decided'
    ? "Your table has chosen. Turn on notifications and we'll remind you to rate the meal while it's fresh."
    : "Turn on notifications so we can remind you to rate your meal after your table chooses a place.";

  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="notify-h">
        <h2 id="notify-h" className="section-title">{on ? 'Notifications are on' : 'Turn on notifications?'}</h2>
        {on ? (
          <p className="status-box" role="status">This phone will get your reminders.</p>
        ) : (
          <>
            <p className="small">{why}</p>
            {state === 'off' && (
              <>
                <button className="btn btn-primary" onClick={turnOn} disabled={busy}>
                  {busy ? 'Asking…' : 'Turn on notifications'}
                </button>
                {triedOnce && <p className="hint">Your phone didn't turn them on. Tap again and choose Allow.</p>}
              </>
            )}
            <NotifyHelp state={state} />
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!on && (
          <div className="check-row">
            <input id="never-notify" type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
            <label htmlFor="never-notify">Never ask me again. I don't want notifications.</label>
          </div>
        )}
        <button className="btn btn-outline" onClick={on ? onClose : close} disabled={busy}>
          {on ? 'Done' : never ? 'Save and close' : 'Not now'}
        </button>
        {!on && <p className="hint">You can turn notifications on any time in Preferences.</p>}
      </div>
    </div>
  );
}
