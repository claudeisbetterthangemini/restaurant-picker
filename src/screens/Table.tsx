import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  decideNow, displayOrder, findPlaces, googleListed, joinLink, listNames, loadTable, memberPicks, metaLine, numberWord,
  ORDINAL, ratingLine, resetSearch, setPicks, setSetup, tally, watchTable, type Match, type Member, type Mode, type TableRow,
} from '../tables';
import RemindCard from './RemindCard';
import { askOnceForTable } from '../NotifyPrompt';
import { confirmDietary, optionWord, setMenuLink, tablePlaceInfo, type TablePlaceInfo } from '../places';
import { DIETARY } from '../options';
import CountryPicker from './CountryPicker';
import { cleanPostcode, countryName, myCountry, postcodeExample, postcodeInputMode, postcodeWord, postcodeWordLower } from '../region';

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

  const reload = useCallback(async (): Promise<TableRow['status'] | null> => {
    const mine = ++seq.current;
    try {
      const data = await loadTable(tableId);
      if (mine !== seq.current) return null; // a newer load is on its way
      if (!data) { setState('missing'); return null; }
      setTable(data.table);
      setMembers(data.members);
      setState('ready');
      return data.table.status;
    } catch {
      if (mine === seq.current) setState((s) => (s === 'ready' ? s : 'error'));
      return null;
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
  reload: () => Promise<TableRow['status'] | null>;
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
  // A table eats in one place. It starts in the host's own country; they can
  // change it when everyone's meeting somewhere else.
  const [country, setCountry] = useState(table.zip_code && table.country ? table.country : myCountry());
  const [mode, setMode] = useState<Mode>(table.mode);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const host = members.find((m) => m.user_id === table.host_id);
  const word = postcodeWord(country);
  const lower = postcodeWordLower(country);

  // Non-hosts follow the host's choices as they change.
  useEffect(() => {
    if (!isHost) { setZip(table.zip_code ?? ''); setMode(table.mode); setCountry(table.country ?? 'US'); }
  }, [isHost, table.zip_code, table.mode, table.country]);

  async function chooseMode(m: Mode) {
    setMode(m);
    try { await setSetup(table.id, cleanPostcode(zip, country) ?? '', m, country); } catch { /* saved again on search */ }
  }

  function chooseCountry(c: string) {
    setCountry(c);
    setError(null);
    const clean = cleanPostcode(zip, c);
    setSetup(table.id, clean ?? '', mode, c).catch(() => {});
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    const clean = cleanPostcode(zip, country);
    if (!clean) {
      setError(zip.trim()
        ? `That doesn't look like a ${lower} in ${countryName(country)}. Check it, or change the country.`
        : `Enter a ${lower}.`);
      document.getElementById('zip')?.focus();
      return;
    }
    setZip(clean);
    setBusy(true);
    setError(null);
    try {
      await setSetup(table.id, clean, mode, country);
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
              inputMode={postcodeInputMode(country)}
              autoCapitalize="characters"
              autoComplete="postal-code"
              placeholder={postcodeExample(country) ? `${word}, like ${postcodeExample(country)}` : word}
              maxLength={12}
              value={zip}
              onChange={(e) => setZip(country === 'US' ? e.target.value.replace(/[^\d-]/g, '').slice(0, 10) : e.target.value.slice(0, 12))}
              onBlur={() => {
                const clean = cleanPostcode(zip, country);
                if (clean) { setZip(clean); setSetup(table.id, clean, mode, country).catch(() => {}); }
              }}
              aria-invalid={shownError ? true : undefined}
              aria-describedby={shownError ? 'search-error' : undefined}
            />
            <CountryPicker id="table-country" value={country} onChange={chooseCountry} />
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
            <p><span className="label">Where</span> {table.zip_code ? `${postcodeWord(table.country ?? 'US')} ${table.zip_code}${(table.country ?? 'US') !== myCountry() ? `, ${countryName(table.country ?? 'US')}` : ''}` : 'Not set yet'}</p>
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
        <p className="muted">Looking for open restaurants near {postcodeWordLower(table.country ?? 'US')} {table.zip_code} that suit everyone.</p>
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

// Menu links and dietary confirmations for a table's matches, kept fresh
// while the matches screen is open.
function useTableInfo(tableId: string, matchKey: string) {
  const [info, setInfo] = useState<Map<string, TablePlaceInfo>>(new Map());
  const refresh = useCallback(async () => {
    const rows = await tablePlaceInfo(tableId);
    setInfo(new Map(rows.map((r) => [r.place_id, r])));
  }, [tableId]);
  useEffect(() => { if (matchKey) refresh(); }, [refresh, matchKey]);
  return { info, refresh };
}

function joinWords(list: string[]) {
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function capital(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function Matches({ table, members, userId, isHost, onHome, reload }: ViewProps) {
  const me = members.find((m) => m.user_id === userId);
  const matches = displayOrder(table.id, table.matches ?? []);
  const maxPicks = Math.min(table.pick_count ?? 2, matches.length);
  const solo = maxPicks <= 1;
  const mine = memberPicks(me).join('|');
  const [picks, setLocal] = useState<string[]>(() => memberPicks(me));
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [confirmEarly, setConfirmEarly] = useState(false);
  const saving = useRef(false);
  const { info, refresh } = useTableInfo(table.id, matches.map((m) => m.place_id).join('|'));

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
    const finishing = next.length >= maxPicks;
    if (finishing && solo) setDeciding(true);
    try {
      await setPicks(table.id, next);
    } catch (e) {
      setError((e as Error).message);
      setDeciding(false);
    } finally {
      saving.current = false;
    }
    // When the last pick is in, keep loading until the table has moved on,
    // so nobody is left looking at their own pick wondering what to press.
    for (let i = 0; i < 6; i++) {
      const status = await reload();
      if (!finishing || status !== 'picking') break;
      await new Promise((r) => setTimeout(r, 700));
    }
    setDeciding(false);
  }

  const done = (m: Member) => memberPicks(m).length >= Math.max(maxPicks, 1);
  const waiting = members.filter((m) => !done(m)).map((m) => (m.user_id === userId ? 'you' : m.display_name));
  const someonePicked = members.some((m) => m.first_pick != null);
  const names = members.map((m) => m.display_name);
  const pickedOthers = members.filter((m) => m.user_id !== userId && m.first_pick != null).map((m) => m.display_name);
  const waitingSentence = `${capitalize(listNames(waiting))} ${waiting.length === 1 && waiting[0] !== 'you' ? "hasn't" : "haven't"} finished picking.`;

  let status = solo
    ? (deciding ? 'Got it. Opening your choice…' : 'Choose the place you want. One tap and you’re done.')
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
        <MatchCard key={m.place_id} match={m} picks={picks} maxPicks={maxPicks} onToggle={() => toggle(m.place_id)} sample={table.sample}
          country={table.country} info={info.get(m.place_id)} onInfoChange={refresh} />
      ))}

      {isHost && someonePicked && waiting.length > 0 && (
        !confirmEarly ? (
          <div className="stack-6">
            <button className="btn btn-dark" onClick={() => { setError(null); setConfirmEarly(true); }}>
              Decide with the picks so far
            </button>
            <p className="hint center">For when someone has wandered off. Their unfinished picks won't count.</p>
          </div>
        ) : (
          <div className="stack-6 center-col">
            <p className="hint center">
              Are you sure? {waitingSentence} If you decide now, their unfinished picks won't count.
            </p>
            <div className="row-8">
              <button
                className="btn-outline"
                onClick={async () => {
                  setError(null);
                  try { await decideNow(table.id); await reload(); } catch (e) { setError((e as Error).message); }
                  setConfirmEarly(false);
                }}
              >
                Yes, decide now
              </button>
              <button className="btn-outline" onClick={() => setConfirmEarly(false)}>Keep waiting</button>
            </div>
          </div>
        )
      )}

      {isHost && (
        <div className="stack-6 center-col">
          {!confirmReset ? (
            <button className="link-btn" onClick={() => setConfirmReset(true)}>Search again</button>
          ) : (
            <div className="stack-6 center-col">
              <p className="hint center">
                Are you sure? This clears everyone's picks{pickedOthers.length ? `, including ${listNames(pickedOthers)}'s,` : ''} and
                everyone has to pick again from the new list.
              </p>
              <div className="row-8">
                <button
                  className="btn-outline"
                  onClick={async () => {
                    try { await resetSearch(table.id); await reload(); } catch (e) { setError((e as Error).message); }
                  }}
                >
                  Yes, clear and search again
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

function MatchCard({ match: m, picks, maxPicks, onToggle, sample, country, info, onInfoChange }: {
  match: Match; picks: string[]; maxPicks: number; onToggle: () => void; sample: boolean; country?: string | null;
  info?: TablePlaceInfo; onInfoChange: () => Promise<void>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [knowOpen, setKnowOpen] = useState(false);
  const [thanks, setThanks] = useState<string | null>(null);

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

  // Needs nobody had confirmed when the table searched, less any confirmed since.
  const asked = m.unconfirmed;
  const confirmedNow = (info?.dietary ?? []).filter((d) => d.count > 0 && asked?.includes(d.option));
  // Needs Google lists the place for count as confirmed. Matches searched
  // before that rule still carry them as open, so they're dropped here too.
  const byGoogle = (asked ?? []).filter((o) => googleListed(o, m));
  const googleLines = byGoogle.map((o) => `Listed as ${optionWord(o)} on Google`).filter((l) => !m.reasons.includes(l));
  const stillOpen = (asked ?? []).filter((o) => !byGoogle.includes(o) && !confirmedNow.some((d) => d.option === o));
  const notes = asked ? m.notes.filter((n) => !n.endsWith('options not confirmed yet')) : m.notes;
  const oldAsk = !asked && m.notes.some((n) => n.endsWith('options not confirmed yet'));
  const confirmLines = confirmedNow.map((d) => {
    const names = d.names ?? [];
    return names.length
      ? `${joinWords(names)} confirmed ${optionWord(d.option)} options`
      : `${d.count} ${d.count === 1 ? 'person has' : 'people have'} confirmed ${optionWord(d.option)} options`;
  });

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
      <p className="small muted">{metaLine(m, undefined, country)}</p>
      <p className="small muted">{ratingLine(m)}{sample ? ' (sample)' : ''}</p>
      {m.fit.length > 0 && (
        <p className="small"><strong>Fit</strong> · {m.fit.map((f) => `${f.name} ${FIT_WORD[f.level]}`).join(' · ')}</p>
      )}
      {(m.reasons.length > 0 || notes.length > 0 || confirmLines.length > 0 || googleLines.length > 0 || stillOpen.length > 0) && (
        <ul className="reasons">
          {confirmLines.map((r) => <li key={r}>{CHECK}<span>{r}</span></li>)}
          {googleLines.map((r) => <li key={r}>{CHECK}<span>{r}</span></li>)}
          {m.reasons.map((r) => <li key={r}>{CHECK}<span>{r}</span></li>)}
          {stillOpen.length > 0 && (
            <li>{DASH}<span>{capital(joinWords(stillOpen.map(optionWord)))} options not confirmed yet</span></li>
          )}
          {notes.map((n) => <li key={n}>{DASH}<span>{n}</span></li>)}
        </ul>
      )}
      {(stillOpen.length > 0 || oldAsk) && (
        <button type="button" className="link-btn link-strong know-btn" onClick={() => { setKnowOpen(true); setThanks(null); }}>
          Know this place?
        </button>
      )}
      {thanks && <p className="status-box" role="status">{thanks}</p>}

      {info?.menu_url ? (
        <a className="ext-link align-start" href={info.menu_url} target="_blank" rel="noopener noreferrer">Menu{EXTERNAL}</a>
      ) : !sample && !menuOpen ? (
        <button type="button" className="link-btn small-link" onClick={() => { setMenuOpen(true); setThanks(null); }}>Add menu link</button>
      ) : null}
      {menuOpen && !info?.menu_url && (
        <MenuForm placeId={m.place_id} onCancel={() => setMenuOpen(false)}
          onSaved={async () => { setMenuOpen(false); setThanks('Menu link saved. Thanks.'); await onInfoChange(); }} />
      )}

      <button className={cls} onClick={onToggle} aria-pressed={at >= 0}>{label}</button>

      {knowOpen && (
        <KnowSheet name={m.name} placeId={m.place_id} mine={info?.my_dietary ?? []}
          onClose={() => setKnowOpen(false)}
          onSaved={async (added) => {
            setKnowOpen(false);
            setThanks(added.length ? `You confirmed ${joinWords(added.map(optionWord))} options. Thanks.` : 'Saved. Thanks.');
            await onInfoChange();
          }} />
      )}
    </article>
  );
}

function MenuForm({ placeId, onCancel, onSaved }: { placeId: string; onCancel: () => void; onSaved: () => Promise<void> }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `menu-${placeId}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) { setError('Paste the link to the menu first.'); return; }
    setBusy(true);
    setError(null);
    try {
      await setMenuLink(placeId, url);
      await onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="inline-form stack-8" onSubmit={save} noValidate>
      <label htmlFor={id} className="label">Link to the menu</label>
      <input id={id} className="input" type="url" inputMode="url" autoComplete="off" maxLength={500} placeholder="https://"
        value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
      <p className="hint">Saved for everyone, at any table, from now on.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-8">
        <button className="btn btn-dark grow" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save link'}</button>
        <button className="btn btn-outline" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function KnowSheet({ name, placeId, mine, onClose, onSaved }: {
  name: string; placeId: string; mine: string[]; onClose: () => void; onSaved: (added: string[]) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>(mine);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await confirmDietary(placeId, picked);
      await onSaved(picked.filter((o) => !mine.includes(o)));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`know-${placeId}`}>
        <h2 id={`know-${placeId}`} className="section-title">Does {name} have enough options for…</h2>
        <p className="hint">Tap only what you've seen for yourself.</p>
        <div className="chips">
          {DIETARY.map((o) => (
            <button key={o} type="button" className={`chip${picked.includes(o) ? ' chip-on' : ''}`} aria-pressed={picked.includes(o)}
              onClick={() => setPicked((l) => (l.includes(o) ? l.filter((x) => x !== o) : [...l, o]))}>
              {o}
            </button>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row-8">
          <button className="btn btn-outline" type="button" onClick={onClose}>Back to matches</button>
          <button className="btn btn-primary grow" type="button" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
        <p className="hint">Your table and your picks stay as they are. To rate dishes, go to Places you know later.</p>
      </div>
    </div>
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
  const { info } = useTableInfo(table.id, chosen?.place_id ?? '');
  const menuUrl = chosen ? info.get(chosen.place_id)?.menu_url : null;

  // Each table that chooses a place asks once more to turn on notifications.
  useEffect(() => { askOnceForTable(table.id); }, [table.id]);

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
          <p className="on-green">{metaLine(chosen, table.mode, table.country)}</p>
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
          {menuUrl && (
            <a className="btn btn-ghost-light btn-link" href={menuUrl} target="_blank" rel="noopener noreferrer">Menu</a>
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

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
