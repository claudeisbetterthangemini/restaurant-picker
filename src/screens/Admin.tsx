import { useCallback, useEffect, useRef, useState } from 'react';
import {
  decideTag, loadOverview, runCheck, runTagJob, sendTestAlert, type IdeaItem, type Overview, type QualityMonth,
} from '../admin';
import { pushState, turnOnPush, type PushState } from '../push';

type Props = { onBack: () => void };

const GROUP_WHERE: Record<IdeaItem['modes'], string> = { dine_in: 'Dine-in', takeout: 'Takeout', both: 'Dine-in and takeout' };

function monthName(iso: string, withYear = false) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', {
    month: 'long', timeZone: 'UTC', ...(withYear ? { year: 'numeric' } : {}),
  });
}

function dayName(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

function when(iso: string) {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    .replace('AM', 'am').replace('PM', 'pm');
}

function cost(input: number | null, output: number | null) {
  if (input == null && output == null) return null;
  const dollars = ((input ?? 0) * 4 + (output ?? 0) * 20) / 1e6;
  return dollars < 0.01 ? 'less than 1 cent' : `about $${dollars.toFixed(2)}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function IdeaCard({ item, onChange }: { item: IdeaItem; onChange: () => void }) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `idea-${item.id}`;

  async function act(decision: 'approve' | 'reject' | 'undo') {
    setBusy(true);
    setError(null);
    try {
      await decideTag(item.id, decision, decision === 'approve' ? name : undefined);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const meta = `${item.grp} · ${GROUP_WHERE[item.modes]} · ${plural(item.people, 'person', 'people')} so far${item.people_latest ? `, ${item.people_latest} this month` : ''}`;

  if (item.status !== 'suggested') {
    return (
      <section className="card stack-10">
        <h3 className="card-title card-title-sm">{item.label}</h3>
        <p className="muted small">{meta}</p>
        <p className={item.status === 'approved' ? 'status-box' : 'note-box'}>
          {item.status === 'approved'
            ? `Approved. It now appears in the ${item.grp} tags.`
            : 'Rejected. It will not be suggested again.'}
        </p>
        <button className="link-btn link-strong back" onClick={() => act('undo')} disabled={busy}>
          {busy ? 'Undoing…' : 'Undo'}
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <section className="card stack-10">
      <div className="stack-6">
        <label htmlFor={inputId} className="label">Tag name, as people will see it</label>
        <input id={inputId} className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </div>
      <p className="muted small">{meta}</p>
      {item.why && <p className="small">{item.why}</p>}
      <div className="row-8">
        <button className="btn btn-outline grow" onClick={() => act('reject')} disabled={busy}>Reject</button>
        <button className="btn btn-primary grow" onClick={() => act('approve')} disabled={busy || name.trim().length < 2}>
          Approve
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function QualityRow({ m }: { m: QualityMonth }) {
  const total = m.yes + m.mixed + m.no;
  const pct = total ? Math.round((m.yes / total) * 100) : 0;
  return (
    <div className="stack-4">
      <div className="row-between">
        <span className="label">{monthName(m.month, true)}</span>
        <span className="small">{pct}% said yes</span>
      </div>
      <div className="bar" role="img" aria-label={`${m.yes} yes, ${m.mixed} mixed, ${m.no} no`}>
        {m.yes > 0 && <span className="bar-yes" style={{ flexGrow: m.yes }} />}
        {m.mixed > 0 && <span className="bar-mixed" style={{ flexGrow: m.mixed }} />}
        {m.no > 0 && <span className="bar-no" style={{ flexGrow: m.no }} />}
      </div>
      <p className="muted small">
        {m.yes} yes, {m.mixed} mixed, {m.no} no, from {plural(m.tables, 'table')}
      </p>
    </div>
  );
}

export default function Admin({ onBack }: Props) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'tags' | 'check' | 'alert' | 'push' | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [actionNote, setActionNote] = useState<{ where: 'tags' | 'check'; text: string; bad?: boolean } | null>(null);
  const poll = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const o = await loadOverview();
      setData(o);
      setError(null);
      return o;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    return () => { if (poll.current) window.clearTimeout(poll.current); };
  }, [refresh]);

  useEffect(() => {
    let live = true;
    pushState().then((st) => { if (live) setPush(st); });
    return () => { live = false; };
  }, []);

  // While the tag job runs, look again every few seconds.
  useEffect(() => {
    if (!data?.tags.running) return;
    poll.current = window.setTimeout(refresh, 4000);
    return () => { if (poll.current) window.clearTimeout(poll.current); };
  }, [data, refresh]);

  async function startTags() {
    setBusy('tags');
    setActionNote(null);
    try {
      await runTagJob();
      await refresh();
    } catch (e) {
      setActionNote({ where: 'tags', text: (e as Error).message, bad: true });
    } finally {
      setBusy(null);
    }
  }

  async function checkNow() {
    setBusy('check');
    setActionNote(null);
    try {
      await runCheck();
      await refresh();
    } catch (e) {
      setActionNote({ where: 'check', text: (e as Error).message, bad: true });
    } finally {
      setBusy(null);
    }
  }

  async function turnOnAlerts() {
    setBusy('push');
    setActionNote(null);
    try {
      const s = await turnOnPush();
      setPush(s);
      if (s === 'on') {
        setActionNote({ where: 'check', text: 'Alerts are on for this phone. Send yourself a test to check.', bad: false });
      }
    } catch (e) {
      setActionNote({ where: 'check', text: (e as Error).message, bad: true });
    } finally {
      setBusy(null);
    }
  }

  async function testAlert() {
    setBusy('alert');
    setActionNote(null);
    try {
      const r = await sendTestAlert();
      const parts = [];
      if (r.pushed) parts.push(`${plural(r.pushed, 'phone')}`);
      if (r.mailed) parts.push('your email');
      setActionNote({
        where: 'check',
        text: parts.length
          ? `Test alert sent to ${parts.join(' and ')}.`
          : 'No phone got the test. Tap Turn on alerts for this phone, then try again.',
        bad: !parts.length,
      });
    } catch (e) {
      setActionNote({ where: 'check', text: (e as Error).message, bad: true });
    } finally {
      setBusy(null);
    }
  }

  if (!data) {
    return (
      <main className="screen" aria-busy={!error}>
        <button className="link-btn back" onClick={onBack}>Back</button>
        {error && (
          <>
            <p className="error" role="alert">{error}</p>
            <button className="btn btn-primary" onClick={refresh}>Try again</button>
          </>
        )}
      </main>
    );
  }

  const { tags, quality, health } = data;
  const run = tags.last_run;
  const items = tags.items;
  const left = items.filter((i) => i.status === 'suggested').length;
  const claudeKey = health?.info?.claude_key;
  const runCost = run ? cost(run.input_tokens, run.output_tokens) : null;
  const allAnswers = quality.all.yes + quality.all.mixed + quality.all.no;

  return (
    <main className="screen">
      <button className="link-btn back" onClick={onBack}>Back</button>

      <header className="stack-8">
        <span className="pill">Only you see this</span>
        <h1 className="title">New tag suggestions</h1>
        <p className="muted">
          {run && run.status === 'ok'
            ? `New ideas from ${monthName(run.period)}'s notes, read without names.`
            : 'Once a month, new ideas from people’s notes, read without names.'}
          {' '}A tag is suggested once at least 3 different people have mentioned it, counting all past months.
        </p>
      </header>

      {claudeKey === false && (
        <p className="note-box">
          The Claude API key isn’t in Supabase yet, so the tag job can’t run. Add it in Supabase under Edge Functions, Secrets, with the name ANTHROPIC_API_KEY.
        </p>
      )}

      {run && run.status === 'ok' && (
        <div className="stats">
          <div className="stat"><span className="stat-num">{run.notes_read}</span><span className="stat-label">notes read</span></div>
          <div className="stat"><span className="stat-num">{run.newly_suggested}</span><span className="stat-label">new tags suggested</span></div>
          <div className="stat"><span className="stat-num">{run.matched}</span><span className="stat-label">matched existing tags</span></div>
        </div>
      )}

      {run && run.status !== 'ok' && (
        <p className="note-box">
          The last run, {run.finished_at ? when(run.finished_at) : 'recently'}, didn’t finish. {run.error}
        </p>
      )}

      {tags.running && <p className="status-box" role="status">The tag job is reading the notes. This page updates when it’s done.</p>}

      {items.length > 0 && <p className="label" role="status">{left ? `${left} left to review.` : 'All done for this month.'}</p>}
      {items.map((i) => <IdeaCard key={`${i.id}-${i.status}`} item={i} onChange={refresh} />)}
      {!items.length && run?.status === 'ok' && !tags.running && (
        <p className="muted">No new tags to review this month.</p>
      )}

      <div className="stack-8">
        {tags.collecting > 0 && (
          <p className="muted small">
            {plural(tags.collecting, 'other idea')} {tags.collecting === 1 ? 'has' : 'have'} fewer than 3 people so far. They carry over and keep counting until they reach 3.
          </p>
        )}
        <p className="muted small">
          People whose notes matched an existing tag will be asked whether to add it to that meal. Next run: {dayName(tags.next_run)}.
          {run?.status === 'ok' && runCost ? ` The last run used ${runCost} of Claude credit.` : ''}
        </p>
        <button className="btn btn-outline" onClick={startTags} disabled={busy !== null || tags.running}>
          {busy === 'tags' ? 'Starting…' : 'Run the tag job now'}
        </button>
        {actionNote?.where === 'tags' && <p className={actionNote.bad ? 'error' : 'status-box'} role="alert">{actionNote.text}</p>}
      </div>

      <section className="stack-14" aria-labelledby="quality-h">
        <h2 id="quality-h" className="card-title">Were the options good ones?</h2>
        {allAnswers === 0 ? (
          <p className="muted">No answers yet. People answer this when they rate a meal.</p>
        ) : (
          <div className="card stack-14">
            {quality.months.map((m) => <QualityRow key={m.month} m={m} />)}
          </div>
        )}
        {quality.samples_left_out > 0 && (
          <p className="muted small">
            {plural(quality.samples_left_out, 'answer')} from tables that used sample places {quality.samples_left_out === 1 ? 'is' : 'are'} left out.
          </p>
        )}
      </section>

      <section className="stack-14" aria-labelledby="check-h">
        <h2 id="check-h" className="card-title">Daily check</h2>
        {health ? (
          health.ok ? (
            <p className="status-box">Everything looked fine at {when(health.ran_at)}.</p>
          ) : (
            <div className="note-box stack-6">
              <p className="label">Found at {when(health.ran_at)}:</p>
              <ul className="problem-list">
                {health.problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          )
        ) : (
          <p className="muted">The first check runs tomorrow morning.</p>
        )}
        <p className="muted small">
          It runs every morning and keeps the free Supabase project from going to sleep. If something fails, you get a phone notification{health?.info?.email ? ' and an email' : ''}.
        </p>
        {push === 'on' && <p className="status-box">This phone gets alerts.</p>}
        {push === 'off' && (
          <button className="btn btn-primary" onClick={turnOnAlerts} disabled={busy !== null}>
            {busy === 'push' ? 'Turning on…' : 'Turn on alerts for this phone'}
          </button>
        )}
        {push === 'blocked' && (
          <p className="error">Notifications are off for Restaurant Picker in this phone's Settings, so alerts can't reach it. Turn them on there, then come back.</p>
        )}
        {push === 'needs-install' && (
          <p className="muted small">To get alerts on this iPhone, open Restaurant Picker from your Home Screen.</p>
        )}
        <div className="row-8">
          <button className="btn btn-outline grow" onClick={checkNow} disabled={busy !== null}>
            {busy === 'check' ? 'Checking…' : 'Check now'}
          </button>
          <button className="btn btn-outline grow" onClick={testAlert} disabled={busy !== null}>
            {busy === 'alert' ? 'Sending…' : 'Send me a test alert'}
          </button>
        </div>
        {actionNote?.where === 'check' && <p className={actionNote.bad ? 'error' : 'status-box'} role="alert">{actionNote.text}</p>}
      </section>
    </main>
  );
}
