import { useEffect, useState, type FormEvent } from 'react';
import { cleanCode, createTable, joinTable, openTableFor, type TableRow } from '../tables';
import { customTags, mealsToRate, TAGS, type MealToRate } from '../feedback';
import { answerTagSuggestion, myTagSuggestions, type TagSuggestion } from '../admin';
import { DeleteMeal } from './Meals';
import { FAVORITES_WARN_AT, FAVORITES_WARNING, hideNudge, knownPlaceCount, KNOWN_PLACES_GOAL, nudgeHidden, preferencesLookBroad, type NudgeKind } from '../nudge';

type Props = {
  userId: string;
  name: string;
  favoriteCount: number;
  skipCount: number;
  joinError?: string | null;
  onOpenTable: (tableId: string) => void;
  onRate: (tableId: string) => void;
  onEditPreferences: () => void;
  onPlaces: () => void;
  onMeals: () => void;
  onSignOut: () => void;
  isAdmin?: boolean;
  onAdmin?: () => void;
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
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace('AM', 'am').replace('PM', 'pm');
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  return d.toLocaleDateString(undefined, { weekday: 'long' });
}

// Tag ids to the words people see, built-in and approved ones.
async function tagLabels() {
  const labels = new Map<string, string>();
  for (const groups of Object.values(TAGS)) for (const g of groups) for (const t of g.tags) labels.set(t.id, t.label);
  for (const c of await customTags()) labels.set(c.tag_id, c.label);
  return labels;
}

function TagAsk({ s, label, onDone }: { s: TagSuggestion; label: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function answer(add: boolean) {
    setBusy(true);
    setError(null);
    try {
      await answerTagSuggestion(s, add);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="card stack-14" aria-label="Add a tag to your meal">
      <p className="card-title card-title-sm">Add “{label}” to your {s.mode === 'takeout' ? 'takeout' : 'meal'} at {s.place_name ?? 'that place'}?</p>
      <p className="muted small">Your note sounded like it. Tags help everyone’s future picks.</p>
      <div className="row-8">
        <button className="btn btn-outline grow" onClick={() => answer(false)} disabled={busy}>No thanks</button>
        <button className="btn btn-primary grow" onClick={() => answer(true)} disabled={busy}>Add it</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

// One card at a time: clearer preferences first, then places you know.
function PrefsNudge({ kind, favoriteCount, skipCount, onGo, onHide }: {
  kind: NudgeKind; favoriteCount: number; skipCount: number; onGo: () => void; onHide: () => void;
}) {
  const prefs = kind === 'preferences';
  const many = favoriteCount >= FAVORITES_WARN_AT;
  const noSkips = skipCount === 0;
  const prefsText = [
    many ? `You have ${favoriteCount} favorites. ${FAVORITES_WARNING}` : '',
    noSkips ? (many ? 'Adding a cuisine you\'d rather skip also helps your table steer away from it.' : 'Add a cuisine you\'d rather skip, so your table can steer away from it.') : '',
  ].filter(Boolean).join(' ');
  return (
    <section className="card stack-14" aria-labelledby="nudge-h">
      <div className="stack-4">
        <h2 id="nudge-h" className="card-title">{prefs ? 'Help your table pick better' : 'Add places you know'}</h2>
        <p className="muted">
          {prefs
            ? prefsText
            : 'Mark a few places you’ve tried and how they were. Your table then leans toward the ones you loved.'}
        </p>
      </div>
      <div className="row-8">
        <button className="btn btn-outline grow" onClick={onHide}>Not now</button>
        <button className="btn btn-primary grow" onClick={onGo}>{prefs ? 'Edit my preferences' : 'Add places'}</button>
      </div>
    </section>
  );
}

export default function Home({ userId, name, favoriteCount, skipCount, joinError, onOpenTable, onRate, onEditPreferences, onPlaces, onMeals, onSignOut, isAdmin, onAdmin }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'start' | 'join' | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(joinError ?? null);
  const [open, setOpen] = useState<TableRow | null>(null);
  const [toRate, setToRate] = useState<MealToRate[]>([]);
  const [asks, setAsks] = useState<{ s: TagSuggestion; label: string }[]>([]);
  const [knownCount, setKnownCount] = useState<number | null>(null);
  const [hidden, setHidden] = useState(() => ({
    preferences: nudgeHidden('preferences', userId),
    places: nudgeHidden('places', userId),
  }));
  const broad = preferencesLookBroad(favoriteCount, skipCount);
  const nudge: NudgeKind | null = broad
    ? (hidden.preferences ? null : 'preferences')
    : (knownCount != null && knownCount < KNOWN_PLACES_GOAL && !hidden.places ? 'places' : null);

  useEffect(() => { if (joinError) setError(joinError); }, [joinError]);

  useEffect(() => {
    let live = true;
    openTableFor(userId).then((t) => { if (live) setOpen(t); }).catch(() => {});
    mealsToRate().then((m) => { if (live) setToRate(m); }).catch(() => {});
    knownPlaceCount(userId).then((n) => { if (live) setKnownCount(n); }).catch(() => {});
    Promise.all([myTagSuggestions(), tagLabels()]).then(([list, labels]) => {
      if (!live) return;
      setAsks(list.filter((x) => labels.has(x.tag_id)).slice(0, 2).map((x) => ({ s: x, label: labels.get(x.tag_id)! })));
    }).catch(() => {});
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
          <DeleteMeal tableId={m.table_id} onDeleted={() => setToRate((list) => list.filter((x) => x.table_id !== m.table_id))} />
        </section>
      ))}

      {asks.map((a) => (
        <TagAsk
          key={`${a.s.feedback_id}-${a.s.tag_id}`}
          s={a.s}
          label={a.label}
          onDone={() => setAsks((list) => list.filter((x) => x !== a))}
        />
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

      {nudge && (
        <PrefsNudge
          kind={nudge}
          favoriteCount={favoriteCount}
          skipCount={skipCount}
          onGo={nudge === 'preferences' ? onEditPreferences : onPlaces}
          onHide={() => { hideNudge(nudge, userId); setHidden((h) => ({ ...h, [nudge]: true })); }}
        />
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
        <button className="link-btn link-strong" onClick={onMeals}>Your meals</button>
        <button className="link-btn link-strong" onClick={onEditPreferences}>Edit my preferences</button>
        <a className="link-btn link-strong" href="/guide/">User guide</a>
        {isAdmin && onAdmin && <button className="link-btn link-strong" onClick={onAdmin}>Admin</button>}
        <button className="link-btn" onClick={onSignOut}>Sign out</button>
      </nav>
    </main>
  );
}
