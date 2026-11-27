import { useEffect, useState, type FormEvent } from 'react';
import { cleanCode, createTable, joinTable, openTableFor, type TableRow } from '../tables';
import { mealsToRate, type MealToRate } from '../feedback';

type Props = {
  userId: string;
  name: string;
  joinError?: string | null;
  onOpenTable: (tableId: string) => void;
  onRate: (tableId: string) => void;
  onEditPreferences: () => void;
  onPlaces: () => void;
  onSignOut: () => void;
};

const STATUS_TEXT: Record<TableRow['status'], string> = {
  gathering: 'Waiting to search',
  searching: 'Finding places',
  picking: 'Picking',
  decided: 'Chosen',
};

function whenText(iso: string) {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace('AM', 'am').replace('PM', 'pm');
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return d.toLocaleDateString('en-US', { weekday: 'long' });
}

export default function Home({ userId, name, joinError, onOpenTable, onRate, onEditPreferences, onPlaces, onSignOut }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'start' | 'join' | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(joinError ?? null);
  const [open, setOpen] = useState<TableRow | null>(null);
  const [toRate, setToRate] = useState<MealToRate[]>([]);

  useEffect(() => { if (joinError) setError(joinError); }, [joinError]);

  useEffect(() => {
    let live = true;
    openTableFor(userId).then((t) => { if (live) setOpen(t); }).catch(() => {});
    mealsToRate().then((m) => { if (live) setToRate(m); }).catch(() => {});
    return () => { live = false; };
  }, [userId]);

  async function start() {
    setBusy('start');
    setStartError(null);
    try {
      const t = await createTable();
      onOpenTable(t.id);
    } catch (e) {
      setStartError((e as Error).message);
      setBusy(null);
    }
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    const c = cleanCode(code);
    if (c.length !== 4) {
      setError('Table codes are 4 letters.');
      document.getElementById('table-code')?.focus();
      return;
    }
    setBusy('join');
    setError(null);
    try {
      onOpenTable(await joinTable(c));
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  return (
    <main className="screen">
      <header className="stack-8">
        {name && <p className="muted">Hi, {name}</p>}
        <h1 className="title title-lg">Who's eating?</h1>
      </header>

      {toRate.map((m) => (
        <section key={m.table_id} className="card stack-14" aria-labelledby={`rate-${m.table_id}`}>
          <div className="stack-4">
            <h2 id={`rate-${m.table_id}`} className="card-title">Rate your meal</h2>
            <p className="muted">{m.mode === 'takeout' ? 'Takeout' : 'Dine-in'} at {m.place_name ?? 'the place your table chose'}, {whenText(m.decided_at)}</p>
          </div>
          <button className="btn btn-primary" onClick={() => onRate(m.table_id)}>Rate it now</button>
        </section>
      ))}

      {open && (
        <section className="card stack-14" aria-labelledby="open-h">
          <div className="row-between">
            <h2 id="open-h" className="card-title">Table {open.code}</h2>
            <span className="badge">{STATUS_TEXT[open.status]}</span>
          </div>
          <button className="btn btn-dark" onClick={() => onOpenTable(open.id)}>Back to this table</button>
        </section>
      )}

      <section className="card card-green stack-14" aria-labelledby="start-h">
        <h2 id="start-h" className="card-title">Start a table</h2>
        <p className="on-green">You pick the area, then share a code so the others can sit down.</p>
        <button className="btn btn-primary" onClick={start} disabled={busy !== null}>
          {busy === 'start' ? 'Starting…' : 'Start a table'}
        </button>
        {startError && <p className="error-on-green" role="alert">{startError}</p>}
      </section>

      <section className="card stack-14" aria-labelledby="join-h">
        <h2 id="join-h" className="card-title">Join a table</h2>
        <form className="stack-6" onSubmit={join} noValidate>
          <label htmlFor="table-code" className="label">Table code</label>
          <div className="row-8">
            <input
              id="table-code"
              className="input input-code grow"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={4}
              value={code}
              onChange={(e) => setCode(cleanCode(e.target.value))}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'join-error' : undefined}
            />
            <button className="btn btn-dark" type="submit" disabled={busy !== null}>
              {busy === 'join' ? 'Joining…' : 'Join'}
            </button>
          </div>
        </form>
        {error && <p id="join-error" className="error" role="alert">{error}</p>}
        <p className="muted">Or tap the link someone sent you.</p>
      </section>

      <nav className="footer-links" aria-label="More">
        <button className="link-btn link-strong" onClick={onPlaces}>Places you know</button>
        <button className="link-btn link-strong" onClick={onEditPreferences}>Edit my preferences</button>
        <button className="link-btn" onClick={onSignOut}>Sign out</button>
      </nav>
    </main>
  );
}
