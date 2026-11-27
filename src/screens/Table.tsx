import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  decideNow, displayOrder, findPlaces, joinLink, listNames, loadTable, memberPicks, metaLine, numberWord,
  ORDINAL, ratingLine, resetSearch, setPicks, setSetup, tally, watchTable, type Match, type Member, type Mode, type TableRow,
} from '../tables';
import RemindCard from './RemindCard';

type Props = { tableId: string; userId: string; onHome: () => void; onRate: (tableId: string) => void };

const AVATAR = [
  { bg: '#0E5A47', fg: '#FFFFFF' },
  { bg: '#17211C', fg: '#FFFFFF' },
  { bg: '#F4C152', fg: '#17211C' },
  { bg: '#8C4A1E', fg: '#FFFFFF' },
  { bg: '#36558F', fg: '#FFFFFF' },
  { bg: '#CDD3D6', fg: '#17211C' },
];

export default function TableScreen({ tableId, userId, onHome, onRate }: Props) {
  const [table, setTable] = useState<TableRow | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const data = await loadTable(tableId);
      if (mine !== seq.current) return; // a newer load is on its way
      if (!data) { setState('missing'); return; }
      setTable(data.table);
      setMembers(data.members);
      setState('ready');
    } catch {
      if (mine === seq.current) setState((s) => (s === 'ready' ? s : 'error'));
    }
  }, [tableId]);

  useEffect(() => {
    reload();
    return watchTable(tableId, reload);
  }, [tableId, reload]);

  if (state === 'loading') return <main className="screen" aria-busy="true" />;
  if (state === 'missing' || state === 'error' || !table) {
    return (
      <main className="screen">
        <h1 className="title">{state === 'missing' ? "That table isn't available" : 'Something went wrong'}</h1>
        <p className="muted">
          {state === 'missing'
            ? "It may have closed, or you aren't at it."
            : "We couldn't load the table. Check your connection and try again."}
        </p>
        {state === 'error' && <button className="btn btn-primary" onClick={reload}>Try again</button>}
        <button className="link-btn link-strong" onClick={onHome}>Back to home</button>
      </main>
    );
  }

  const isHost = table.host_id === userId;
  const props = { table, members, userId, isHost, onHome, reload };
  if (table.status === 'gathering') return <Lobby {...props} />;
  if (table.status === 'searching') return <Searching {...props} />;
  if (table.status === 'picking') return <Matches {...props} />;
  return <Decision {...props} onRate={() => onRate(table.id)} />;
}

type ViewProps = {
  table: TableRow;
  members: Member[];
  userId: string;
  isHost: boolean;
  onHome: () => void;
  reload: () => Promise<void>;
};

function Avatar({ name, index }: { name: string; index: number }) {
  const c = AVATAR[index % AVATAR.length];
  return (
    <span className="avatar" aria-hidden="true" style={{ background: c.bg, color: c.fg }}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

function ShareButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = joinLink(code);
    const text = `Join my table to pick where we eat. Code ${code}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Join my table', text, url }); return; } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}: ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copy this link', url);
    }
  }
  return (
    <button className="btn-outline" onClick={share}>
      {copied ? 'Link copied' : 'Share invite'}
    </button>
  );
}

function MemberList({ members, table, userId }: { members: Member[]; table: TableRow; userId: string }) {
  return (
    <ul className="member-list" aria-label="People at the table">
      {members.map((m, i) => (
        <li key={m.user_id} className="member-row">
          <Avatar name={m.display_name} index={i} />
          <span className="grow member-name">
            {m.display_name}{m.user_id === userId ? ' (you)' : ''}
          </span>
          {m.user_id === table.host_id && <span className="badge">Host</span>}
        </li>
      ))}
    </ul>
  );
}

function BackHome({ onHome, light }: { onHome: () => void; light?: boolean }) {
  return (
    <button className={`link-btn link-strong back${light ? ' link-light' : ''}`} onClick={onHome}>
      Back to home
    </button>
  );
}

function Lobby({ table, members, userId, isHost, onHome, reload }: ViewProps) {
  const [zip, setZip] = useState(table.zip_code ?? '');
  const [mode, setMode] = useState<Mode>(table.mode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const host = members.find((m) => m.user_id === table.host_id);

  // Non-hosts follow the host's choices as they change.
  useEffect(() => {
    if (!isHost) { setZip(table.zip_code ?? ''); setMode(table.mode); }
  }, [isHost, table.zip_code, table.mode]);

  async function chooseMode(m: Mode) {
    setMode(m);
    try { await setSetup(table.id, /^\d{5}$/.test(zip) ? zip : '', m); } catch { /* saved again on search */ }
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{5}$/.test(zip)) {
      setError('Enter a 5-digit ZIP code.');
      document.getElementById('zip')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setSetup(table.id, zip, mode);
      await findPlaces(table.id);
      await reload();
    } catch (err) {
      setError((err as Error).message);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const shownError = error ?? (isHost ? table.search_error : null);
  const others = members.length - 1;

  return (
    <main className="screen screen-tight">
      <BackHome onHome={onHome} />
      <div className="code-head">
        <div className="stack-4">
          <p className="label muted-strong">Table code</p>
          <h1 className="table-code" aria-label={`Table code ${table.code.split('').join(' ')}`}>{table.code}</h1>
        </div>
        <ShareButton code={table.code} />
      </div>

      <section className="stack-10" aria-labelledby="at-h">
        <h2 id="at-h" className="section-title">At the table</h2>
        <MemberList members={members} table={table} userId={userId} />
        <p className="muted" aria-live="polite">
          {others === 0 ? 'Waiting for others to join. Share the invite or read them the code.' : 'Waiting for anyone else to join.'}
        </p>
      </section>

      {isHost ? (
        <form className="stack-24" onSubmit={search} noValidate>
          <div className="stack-6">
            <label htmlFor="zip" className="label">Where are you eating?</label>
            <input
              id="zip"
              className="input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="postal-code"
              placeholder="ZIP code"
              maxLength={5}
              value={zip}
              onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
              onBlur={() => { if (/^\d{5}$/.test(zip)) setSetup(table.id, zip, mode).catch(() => {}); }}
              aria-invalid={shownError ? true : undefined}
              aria-describedby={shownError ? 'search-error' : undefined}
            />
          </div>
          <fieldset className="section">
            <legend className="section-title">Tonight is</legend>
            <div className="segmented segmented-2">
              {(['dine_in', 'takeout'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  className={`seg seg-tall${mode === m ? ' seg-on' : ''}`}
                  onClick={() => chooseMode(m)}
                >
                  {m === 'dine_in' ? 'Dine-in' : 'Takeout'}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="stack-10">
            {shownError && <p id="search-error" className="error" role="alert">{shownError}</p>}
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Finding places…' : `Find places for ${members.length}`}
            </button>
            <p className="hint center">Only the host sets the area and starts the search.</p>
          </div>
        </form>
      ) : (
        <section className="stack-14">
          <div className="facts">
            <p><span className="label">Where</span> {table.zip_code ? `ZIP code ${table.zip_code}` : 'Not set yet'}</p>
            <p><span className="label">Tonight is</span> {table.mode === 'takeout' ? 'Takeout' : 'Dine-in'}</p>
          </div>
          <p className="muted" aria-live="polite">
            Waiting for {host?.display_name ?? 'the host'} to start the search. Your matches will show up here.
          </p>
        </section>
      )}
    </main>
  );
}

function Searching({ table, isHost, onHome, reload }: ViewProps) {
  const stale = Date.now() - Date.parse(table.updated_at) > 60_000;
  const [error, setError] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <main className="screen">
      <BackHome onHome={onHome} />
      <div className="stack-8" aria-live="polite">
        <h1 className="title">Finding places…</h1>
        <p className="muted">Looking for open restaurants near ZIP code {table.zip_code} that suit everyone.</p>
      </div>
      {isHost && stale && (
        <div className="stack-10">
          <p className="muted">This is taking longer than it should.</p>
          <button
            className="btn btn-dark"
            onClick={async () => {
              try { await resetSearch(table.id); await reload(); } catch (e) { setError((e as Error).message); }
            }}
          >
            Start the search again
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </main>
  );
}

const CHECK = (
  <svg aria-hidden="true" width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="#0E5A47" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="icon">
    <path d="M3 10l3.5 3.5L13 7" />
  </svg>
);
const DASH = (
  <svg aria-hidden="true" width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="#17211C" strokeWidth="2" strokeLinecap="round" className="icon">
    <path d="M3 10h10" />
  </svg>
);
const EXTERNAL = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 3H3v8h8V9M8 2h4v4M12 2L6.5 7.5" />
  </svg>
);

const FIT_WORD = { great: 'great', okay: 'okay', stretch: 'a stretch' } as const;

function Matches({ table, members, userId, isHost, onHome, reload }: ViewProps) {
  const me = members.find((m) => m.user_id === userId);
  const matches = displayOrder(table.id, table.matches ?? []);
  const maxPicks = Math.min(table.pick_count ?? 2, matches.length);
  const solo = maxPicks <= 1;
  const mine = memberPicks(me).join('|');
  const [picks, setLocal] = useState<string[]>(() => memberPicks(me));
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const saving = useRef(false);

  // Follow the server when we're not mid-save (another device, a reset).
  useEffect(() => {
    if (!saving.current) setLocal(mine ? mine.split('|') : []);
  }, [mine]);

  async function toggle(id: string) {
    const at = picks.indexOf(id);
    let next: string[];
    // Undoing a pick also undoes the ones after it, so they stay in order.
    if (at >= 0) next = picks.slice(0, at);
    else if (picks.length < maxPicks) next = [...picks, id];
    else return;
    setLocal(next);
    setError(null);
    saving.current = true;
    try {
      await setPicks(table.id, next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      reload();
    }
  }

  const done = (m: Member) => memberPicks(m).length >= Math.max(maxPicks, 1);
  const waiting = members.filter((m) => !done(m)).map((m) => (m.user_id === userId ? 'you' : m.display_name));
  const someonePicked = members.some((m) => m.first_pick != null);
  const names = members.map((m) => m.display_name);

  let status = solo
    ? 'Choose the place you want.'
    : `Choose your 1st pick. You get ${numberWord(maxPicks).toLowerCase()} picks.`;
  if (!solo && picks.length > 0 && picks.length < maxPicks) {
    status = `Now choose your ${ORDINAL[picks.length]} pick. Tap a pick again to undo it.`;
  }
  if (!solo && picks.length === maxPicks) {
    status = waiting.length
      ? `Your picks are in. Waiting for ${listNames(waiting)} to pick.`
      : 'Everyone has picked.';
  }

  const title = table.pick_count === 1
    ? `${numberWord(matches.length)} ${matches.length === 1 ? 'match' : 'matches'} for you`
    : `${numberWord(matches.length)} ${matches.length === 1 ? 'match' : 'matches'} for your table`;

  return (
    <main className="screen screen-tight">
      <BackHome onHome={onHome} />
      <div className="stack-6">
        <h1 className="title">{title}</h1>
        <p className="muted">{table.mode === 'takeout' ? 'Takeout' : 'Dine-in'} · {listNames(names)}</p>
        <p className="muted">Shown in no particular order.</p>
      </div>

      {table.sample && (
        <p className="note-box">
          These are made-up sample restaurants while real search is being set up. Everything else works for real.
        </p>
      )}

      <p role="status" className="status-box">{status}</p>
      {error && <p className="error" role="alert">{error}</p>}

      {matches.map((m) => (
        <MatchCard key={m.place_id} match={m} picks={picks} maxPicks={maxPicks} onToggle={() => toggle(m.place_id)} sample={table.sample} />
      ))}

      {isHost && someonePicked && waiting.length > 0 && (
        <div className="stack-6">
          <button
            className="btn btn-dark"
            onClick={async () => {
              setError(null);
              try { await decideNow(table.id); await reload(); } catch (e) { setError((e as Error).message); }
            }}
          >
            Decide with the picks so far
          </button>
          <p className="hint center">For when someone has wandered off. Their picks won't count.</p>
        </div>
      )}

      {isHost && (
        <div className="stack-6 center-col">
          {!confirmReset ? (
            <button className="link-btn" onClick={() => setConfirmReset(true)}>Search again</button>
          ) : (
            <div className="stack-6 center-col">
              <p className="hint center">This clears everyone's picks and goes back to the table.</p>
              <div className="row-8">
                <button
                  className="btn-outline"
                  onClick={async () => {
                    try { await resetSearch(table.id); await reload(); } catch (e) { setError((e as Error).message); }
                  }}
                >
                  Clear and search again
                </button>
                <button className="btn-outline" onClick={() => setConfirmReset(false)}>Keep these</button>
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function MatchCard({ match: m, picks, maxPicks, onToggle, sample }: {
  match: Match; picks: string[]; maxPicks: number; onToggle: () => void; sample: boolean;
}) {
  const at = picks.indexOf(m.place_id);
  const solo = maxPicks <= 1;
  let label = 'Not picked';
  let cls = 'pick-btn pick-none';
  if (at >= 0) {
    label = solo ? 'Your choice' : `Your ${ORDINAL[at]} pick`;
    cls = `pick-btn pick-${at + 1} pick-chosen`;
  } else if (picks.length < maxPicks) {
    label = solo ? 'Choose this place' : `Make this my ${ORDINAL[picks.length]} pick`;
    cls = `pick-btn pick-${picks.length + 1}`;
  }

  const link = m.website_uri ?? m.maps_uri;
  return (
    <article className="match-card" aria-labelledby={`m-${m.place_id}`}>
      <div className="match-head">
        <h2 id={`m-${m.place_id}`} className="match-name">{m.name}</h2>
        {link && (
          <a className="ext-link" href={link} target="_blank" rel="noopener noreferrer">
            {m.website_uri ? 'Website' : 'Map'}{EXTERNAL}
          </a>
        )}
      </div>
      <p className="small muted">{metaLine(m)}</p>
      <p className="small muted">{ratingLine(m)}{sample ? ' (sample)' : ''}</p>
      {m.fit.length > 0 && (
        <p className="small"><strong>Fit</strong> · {m.fit.map((f) => `${f.name} ${FIT_WORD[f.level]}`).join(' · ')}</p>
      )}
      {(m.reasons.length > 0 || m.notes.length > 0) && (
        <ul className="reasons">
          {m.reasons.map((r) => <li key={r}>{CHECK}<span>{r}</span></li>)}
          {m.notes.map((n) => <li key={n}>{DASH}<span>{n}</span></li>)}
        </ul>
      )}
      <button className={cls} onClick={onToggle} aria-pressed={at >= 0}>{label}</button>
    </article>
  );
}

function Decision({ table, members, userId, onHome, onRate }: ViewProps & { onRate: () => void }) {
  const matches = table.matches ?? [];
  const byId = new Map(matches.map((m) => [m.place_id, m]));
  const chosen = (table.chosen_place_id && byId.get(table.chosen_place_id)) || matches[0];
  const pickCount = Math.min(table.pick_count ?? 2, matches.length);
  const solo = table.pick_count === 1;
  const scores = tally(matches, members, pickCount);
  const takeout = table.mode === 'takeout';

  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const before = meta?.getAttribute('content');
    meta?.setAttribute('content', '#0E5A47');
    return () => { if (before) meta?.setAttribute('content', before); };
  }, []);

  if (!chosen) {
    return (
      <main className="screen">
        <h1 className="title">This table has closed</h1>
        <BackHome onHome={onHome} />
      </main>
    );
  }

  const pickText = (m: Member) => {
    const list = memberPicks(m).map((id, i) => `${ORDINAL[i]} ${byId.get(id)?.name ?? ''}`);
    return list.length ? list.join(', ') : 'No picks';
  };
  const pointsHint = pickCount >= 3
    ? 'A 1st pick counts 3 points, a 2nd 2 and a 3rd 1. Ties go to the better overall match.'
    : 'A 1st pick counts 2 points, a 2nd pick 1. Ties go to the better overall match.';

  return (
    <div className="page-green">
      <main className="screen">
        <BackHome onHome={onHome} light />
        <div className="stack-10">
          <p className="kicker">{solo ? 'You chose' : 'The table has chosen'}</p>
          <h1 className="title title-xl">{chosen.name}</h1>
          <p className="on-green">{metaLine(chosen, table.mode)}</p>
        </div>

        {!solo && (
        <section className="card stack-14" aria-labelledby="how-h">
          <h2 id="how-h" className="section-title">How everyone picked</h2>
          <dl className="pick-grid">
            {members.map((m) => (
              <div key={m.user_id} className="pick-grid-row">
                <dt>{m.display_name}{m.user_id === userId ? ' (you)' : ''}</dt>
                <dd>{pickText(m)}</dd>
              </div>
            ))}
          </dl>
          <div className="points">
            {scores.filter((s) => s.points > 0 || s.match.place_id === chosen.place_id).map(({ match, points }) => (
              <div key={match.place_id} className={`points-row${match.place_id === chosen.place_id ? ' points-win' : ''}`}>
                <span>{match.name}</span>
                <span>{points} {points === 1 ? 'point' : 'points'}</span>
              </div>
            ))}
          </div>
          <p className="hint">{pointsHint}</p>
        </section>
        )}

        {chosen.notes.some((n) => n.startsWith('Someone at the table')) && (
          <p className="on-green">Someone at the table has a serious allergy, so check with the restaurant before ordering.</p>
        )}

        <RemindCard table={table} userId={userId} onRate={onRate} />

        <div className="stack-10 push-down">
          {takeout && chosen.phone && (
            <a className="btn btn-primary btn-link" href={`tel:${chosen.phone.replace(/[^\d+]/g, '')}`}>Call to order</a>
          )}
          {chosen.maps_uri && (
            <a className="btn btn-primary btn-link" href={chosen.maps_uri} target="_blank" rel="noopener noreferrer">Get directions</a>
          )}
          {chosen.website_uri && (
            <a className="btn btn-ghost-light btn-link" href={chosen.website_uri} target="_blank" rel="noopener noreferrer">Website</a>
          )}
          {table.sample && (
            <p className="on-green center">This was a sample restaurant, so there are no directions or website.</p>
          )}
        </div>
      </main>
    </div>
  );
}
