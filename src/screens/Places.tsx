import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  browsePlaces, knownPlaceDetails, myKnownPlaces, saveAreas, searchPlaces, setTried,
  type Known, type PlaceItem,
} from '../places';
import { milesText, priceText } from '../tables';
import { Stars } from './Feedback';
import CountryPicker from './CountryPicker';
import {
  areaEntry, cleanPostcode, countryName, myCountry, parseArea, postcodeExample, postcodeInputMode,
  postcodeWord, postcodeWordLower,
} from '../region';

// How a saved area reads on its chip: "19103", or "SW1A 1AA" (with the
// country if it isn't the person's own).
function areaLabel(entry: string) {
  const a = parseArea(entry);
  return a.country === myCountry() ? a.code : `${a.code}, ${countryName(a.country)}`;
}

type Props = {
  userId: string;
  areas: string[];
  onAreasChange: (areas: string[]) => void;
  onOpenPlace: (place: PlaceItem) => void;
  onBack: () => void;
};

const PAGE = 10;

export function placeMeta(p: PlaceItem) {
  return [p.cuisines?.length ? p.cuisines.join(', ') : p.cuisine ?? 'Restaurant', priceText(p.price_level), milesText(p.distance_m)].filter(Boolean).join(' · ');
}

// Remembered while the app is open, so going into a place and back doesn't
// load (and spend) the list again.
let cache: { key: string; places: PlaceItem[]; sample: boolean } | null = null;

export default function Places({ userId, areas: startAreas, onAreasChange, onOpenPlace, onBack }: Props) {
  const [areas, setAreas] = useState<string[]>(startAreas);
  const [zip, setZip] = useState('');
  const [zipError, setZipError] = useState<string | null>(null);
  const [country, setCountry] = useState(() => myCountry());
  const [view, setView] = useState<'all' | 'tried'>('all');

  const [places, setPlaces] = useState<PlaceItem[]>(() => (cache?.key === startAreas.join(',') ? cache.places : []));
  const [sample, setSample] = useState(cache?.sample ?? false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceItem[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [known, setKnown] = useState<Map<string, Known>>(new Map());
  const [tried, setTriedList] = useState<PlaceItem[] | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);

  const loadKnown = useCallback(async () => {
    try {
      const rows = await myKnownPlaces();
      setKnown(new Map(rows.map((r) => [r.place_id, r])));
    } catch { /* the list still works */ }
  }, []);

  useEffect(() => { loadKnown(); }, [loadKnown]);

  const loadArea = useCallback(async (list: string[]) => {
    setError(null);
    setShown(PAGE);
    if (!list.length) { setPlaces([]); cache = null; return; }
    if (cache?.key === list.join(',')) { setPlaces(cache.places); setSample(cache.sample); return; }
    setLoading(true);
    try {
      const r = await browsePlaces();
      setPlaces(r.places);
      setSample(r.sample);
      cache = { key: list.join(','), places: r.places, sample: r.sample };
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Once on opening; changes to the areas load from changeAreas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadArea(startAreas); }, []);

  useEffect(() => {
    if (view !== 'tried' || tried) return;
    knownPlaceDetails().then((r) => setTriedList(r.places)).catch((e) => setError((e as Error).message));
  }, [view, tried]);

  async function changeAreas(next: string[]) {
    const before = areas;
    setAreas(next);
    try {
      await saveAreas(userId, next);
      onAreasChange(next);
      setResults(null);
      setTriedList(null);
      loadArea(next);
    } catch (e) {
      setAreas(before);
      setZipError((e as Error).message);
    }
  }

  function addZip(e: FormEvent) {
    e.preventDefault();
    const code = cleanPostcode(zip, country);
    if (!code) {
      setZipError(zip.trim()
        ? `That doesn't look like a ${postcodeWordLower(country)} in ${countryName(country)}. Check it, or change the country.`
        : `Enter a ${postcodeWordLower(country)}.`);
      return;
    }
    const z = areaEntry({ country, code });
    if (areas.includes(z)) { setZipError(`${code} is already one of your areas.`); return; }
    if (areas.length >= 5) { setZipError('You can have up to 5 areas. Remove one first.'); return; }
    setZipError(null);
    setZip('');
    changeAreas([...areas, z]);
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const r = await searchPlaces(q);
      setResults(r.places);
      setShown(PAGE);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  async function toggleTried(p: PlaceItem) {
    const row = known.get(p.place_id);
    if (row) {
      const more = row.had_dine_in || row.had_takeout || row.tags.length > 0 || row.dine_in_experience != null || row.takeout_experience != null;
      if (more && !window.confirm(`This also clears what you saved about ${p.name}, like dish ratings. Remove it from your tried places?`)) return;
    }
    const next = new Map(known);
    if (row) next.delete(p.place_id);
    else next.set(p.place_id, { place_id: p.place_id, food: null, had_dine_in: false, had_takeout: false, dine_in_experience: null, takeout_experience: null, tags: [], updated_at: new Date().toISOString() });
    setKnown(next);
    setRowError(null);
    try {
      await setTried(p.place_id, !row);
      if (tried) setTriedList(row ? tried.filter((t) => t.place_id !== p.place_id) : [p, ...tried]);
    } catch (e) {
      setKnown(known);
      setRowError({ id: p.place_id, text: (e as Error).message });
    }
  }

  async function rate(p: PlaceItem, food: number | null) {
    const row = known.get(p.place_id);
    if (!row) return;
    const next = new Map(known);
    next.set(p.place_id, { ...row, food });
    setKnown(next);
    setRowError(null);
    try {
      await setTried(p.place_id, true, food);
    } catch (e) {
      setKnown(known);
      setRowError({ id: p.place_id, text: (e as Error).message });
    }
  }

  const list = view === 'tried' ? (tried ?? []) : (results ?? places);
  const visible = list.slice(0, shown);
  const triedCount = known.size;

  return (
    <main className="screen screen-tight">
      <button className="link-btn link-strong back" onClick={onBack}>Back to home</button>
      <header className="stack-6">
        <h1 className="title">Places you know</h1>
        <p className="muted">Mark the places you've tried. Your ratings help pick places you'll like.</p>
      </header>

      <section className="stack-10" aria-labelledby="areas-h">
        <h2 id="areas-h" className="section-title">Your areas</h2>
        {areas.length > 0 ? (
          <div className="chips">
            {areas.map((a) => (
              <span key={a} className="chip chip-on area-chip">
                {areaLabel(a)}
                <button type="button" className="area-x" aria-label={`Remove ${areaLabel(a)}`} onClick={() => changeAreas(areas.filter((x) => x !== a))}>×</button>
              </span>
            ))}
          </div>
        ) : (
          <p className="hint">Add the {postcodeWordLower(country)}s where you eat out, like home and work.</p>
        )}
        {areas.length < 5 && (
          <form className="stack-6" onSubmit={addZip} noValidate>
            <label htmlFor="zip-add" className="label">Add a {postcodeWordLower(country)}</label>
            <div className="row-8">
              <input id="zip-add" className="input grow" inputMode={postcodeInputMode(country)} autoCapitalize="characters"
                autoComplete="postal-code" maxLength={12}
                placeholder={postcodeExample(country) ? `Like ${postcodeExample(country)}` : postcodeWord(country)}
                value={zip} onChange={(e) => setZip(country === 'US' ? e.target.value.replace(/[^\d-]/g, '').slice(0, 10) : e.target.value.slice(0, 12))}
                aria-invalid={zipError ? true : undefined} aria-describedby={zipError ? 'zip-error' : undefined} />
              <button className="btn btn-dark" type="submit">Add</button>
            </div>
            <CountryPicker id="area-country" value={country} onChange={(c) => { setCountry(c); setZipError(null); }} />
          </form>
        )}
        {zipError && <p id="zip-error" className="error" role="alert">{zipError}</p>}
      </section>

      <div className="segmented segmented-2" role="radiogroup" aria-label="Which places">
        <button type="button" role="radio" aria-checked={view === 'all'} className={`seg${view === 'all' ? ' seg-on' : ''}`}
          onClick={() => { setView('all'); setShown(PAGE); }}>All nearby</button>
        <button type="button" role="radio" aria-checked={view === 'tried'} className={`seg${view === 'tried' ? ' seg-on' : ''}`}
          onClick={() => { setView('tried'); setShown(PAGE); }}>Tried ({triedCount})</button>
      </div>

      {view === 'all' && areas.length > 0 && (
        <form className="stack-6" onSubmit={search} role="search">
          <label htmlFor="place-q" className="label">Find a restaurant in these areas</label>
          <div className="row-8">
            <input id="place-q" className="input grow" type="search" maxLength={60} placeholder="Name or cuisine"
              value={query} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setResults(null); }} />
            <button className="btn btn-dark" type="submit" disabled={searching || query.trim().length < 2}>
              {searching ? 'Finding…' : 'Find'}
            </button>
          </div>
          {results && (
            <button type="button" className="link-btn small-link" onClick={() => { setResults(null); setQuery(''); setShown(PAGE); }}>
              Back to all nearby
            </button>
          )}
        </form>
      )}

      {sample && view === 'all' && (
        <p className="note-box">These are made-up sample restaurants while real search is being set up.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {(loading || (view === 'tried' && !tried && !error)) && <p className="muted" role="status">Loading places…</p>}

      {!loading && view === 'all' && areas.length > 0 && list.length === 0 && !error && (
        <p className="muted">{results ? 'Nothing matched in your areas. Try another name or cuisine.' : 'No restaurants found in your areas.'}</p>
      )}
      {view === 'tried' && tried && tried.length === 0 && (
        <p className="muted">No tried places yet. Mark them under All nearby, or rate a meal after a table.</p>
      )}

      {visible.map((p) => {
        const row = known.get(p.place_id);
        return (
          <article key={p.place_id} className="match-card" aria-labelledby={`p-${p.place_id}`}>
            <div className="match-head">
              <h2 id={`p-${p.place_id}`} className="match-name">{p.name}</h2>
              <button type="button" className={`chip${row ? ' chip-on' : ''}`} aria-pressed={Boolean(row)} onClick={() => toggleTried(p)}>
                {row ? 'Tried it ✓' : 'Tried it'}
              </button>
            </div>
            <p className="small muted">{placeMeta(p)}</p>
            {row && (
              <div className="stack-6">
                <p id={`f-${p.place_id}`} className="label">How was the food?</p>
                <Stars id={`f-${p.place_id}`} value={row.food} onChange={(v) => rate(p, v)} label={`the food at ${p.name}`} />
              </div>
            )}
            {rowError?.id === p.place_id && <p className="error" role="alert">{rowError.text}</p>}
            <button type="button" className="link-btn small-link" onClick={() => onOpenPlace(p)}>
              Dishes, dietary options and more
            </button>
          </article>
        );
      })}

      {list.length > shown && (
        <button type="button" className="btn btn-outline align-start" onClick={() => setShown((n) => n + PAGE)}>
          Show more places
        </button>
      )}
    </main>
  );
}
