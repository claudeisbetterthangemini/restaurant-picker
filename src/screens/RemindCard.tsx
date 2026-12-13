import { useEffect, useState } from 'react';
import { myReminder, setReminder, type Reminder } from '../feedback';
import { onPushChange, pushState, sendTestNotification, turnOnPush, type PushState } from '../push';
import type { TableRow } from '../tables';
import { isAndroid, isStandalone } from '../install';

const OPTIONS = [
  { minutes: 60, label: 'In 1 hour' },
  { minutes: 90, label: 'In 1½ hours' },
  { minutes: 120, label: 'In 2 hours' },
  { minutes: 0, label: 'No reminder' },
];

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace('AM', 'am').replace('PM', 'pm');
}

type Props = { table: TableRow; userId: string; onRate: () => void };

export default function RemindCard({ table, userId, onRate }: Props) {
  const [reminder, setRem] = useState<Reminder | null | undefined>(undefined);
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<number | 'push' | 'test' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState(false);

  useEffect(() => {
    let live = true;
    myReminder(table.id, userId).then((r) => { if (live) setRem(r); }).catch(() => { if (live) setRem(null); });
    pushState().then((s) => { if (live) setPush(s); });
    return () => { live = false; };
  }, [table.id, userId]);
  useEffect(() => onPushChange(setPush), []);

  async function enablePush() {
    setBusy('push');
    setError(null);
    try {
      setPush(await turnOnPush());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function choose(minutes: number) {
    // Asking for permission has to start inside the tap on an iPhone.
    const asking = minutes > 0 && push === 'off' ? turnOnPush().then(setPush).catch(() => {}) : null;
    setBusy(minutes);
    setError(null);
    try {
      const at = await setReminder(table.id, minutes);
      setRem({ minutes, remind_at: at, sent_at: null, sent_by: null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await asking;
      setBusy(null);
    }
  }

  async function test() {
    setBusy('test');
    setError(null);
    try {
      await sendTestNotification();
      setTested(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const rated = reminder?.sent_by === 'rated';
  const sent = Boolean(reminder?.sent_at) && !rated;
  const current = reminder?.minutes ?? (table.mode === 'takeout' ? 60 : 90);

  let status: string | null = null;
  if (reminder === undefined) status = null;
  else if (rated) status = "Thanks, you've rated this meal. You can change your rating any time.";
  else if (sent) status = reminder?.sent_by === 'push' ? 'Your reminder was sent to this phone.' : 'Your reminder time has passed.';
  else if (!reminder || reminder.minutes === 0 || !reminder.remind_at) status = 'No reminder. You can still rate it any time from the home screen.';
  else status = `We will remind you at about ${clock(reminder.remind_at)}.`;

  return (
    <section className="card stack-14" aria-labelledby="remind-h">
      <h2 id="remind-h" className="section-title">Remind me to rate it</h2>
      {!rated && (
        <>
          <p className="small">Ratings are best while the meal is fresh. We'll nudge you around when you should be finishing.</p>
          <div className="segmented segmented-2" role="group" aria-label="When to remind you">
            {OPTIONS.map((o) => (
              <button
                key={o.minutes}
                className={`seg${!sent && current === o.minutes ? ' seg-on' : ''}`}
                aria-pressed={!sent && current === o.minutes}
                onClick={() => choose(o.minutes)}
                disabled={busy !== null || reminder === undefined}
              >
                {busy === o.minutes ? 'Saving…' : o.label}
              </button>
            ))}
          </div>
        </>
      )}
      {status && <p className="status-box" role="status">{status}</p>}

      {!rated && push === 'off' && (
        <button className="btn btn-dark" onClick={enablePush} disabled={busy !== null}>
          {busy === 'push' ? 'Asking…' : 'Turn on notifications'}
        </button>
      )}
      {!rated && push === 'on' && (
        <p className="hint">
          Sent as a notification on this phone.{' '}
          <button className="link-btn link-strong" onClick={test} disabled={busy !== null}>
            {busy === 'test' ? 'Sending…' : tested ? 'Test sent. Send another' : 'Send a test'}
          </button>
        </p>
      )}
      {!rated && push === 'blocked' && (
        <p className="hint">
          {!isAndroid()
            ? "Notifications are turned off for this app. To get the reminder on this phone, allow them in your phone's Settings under Notifications."
            : isStandalone()
              ? `Notifications are turned off for this app. To get the reminder, open your phone's Settings, tap Apps, find ${__APP_NAME__} and turn on Notifications.`
              : 'Notifications are turned off for this site. To get the reminder, tap the icon just left of the web address, then turn on Notifications.'}
        </p>
      )}
      {!rated && push === 'needs-install' && (
        <p className="hint">To get the reminder as a notification, add this app to your Home Screen and open it from there.</p>
      )}
      {!rated && push === 'unsupported' && (
        <p className="hint">This browser can't show notifications from the app.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <button className="link-btn link-strong" onClick={onRate}>
        {rated ? 'Change my rating' : 'Done eating already? Rate it now'}
      </button>
    </section>
  );
}
