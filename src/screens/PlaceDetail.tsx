import { useEffect, useState, type FormEvent } from 'react';
import { placeDishes, type Dish, type DishEntry } from '../feedback';
import {
  GOOD_TO_KNOW, myDietary, myKnownPlace, myPlaceDishes, optionWord, placeSummary, saveKnownPlace,
  type PlaceItem, type PlaceSummary,
} from '../places';
import { DIETARY } from '../options';
import { DishRow, Stars } from './Feedback';
import { placeMeta } from './Places';

type Props = { place: PlaceItem; name: string; onBack: () => void };

export default function PlaceDetail({ place, name, onBack }: Props) {
  const [state, setState] = useState<'loading' | 'ready' | 'saved'>('loading');
  const [dineIn, setDineIn] = useState(false);
  const [takeout, setTakeout] = useState(false);
  const [food, setFood] = useState<number | null>(null);
  const [dineExp, setDineExp] = useState<number | null>(null);
  const [takeExp, setTakeExp] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [dietary, setDietary] = useState<string[]>([]);
  const [ordered, setOrdered] = useState<DishEntry[]>([{ name: '', rating: null }]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [summary, setSummary] = useState<PlaceSummary>({ menu_url: null, dietary: [] });
  const [menu, setMenu] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      myKnownPlace(place.place_id), myPlaceDishes(place.place_id), myDietary(place.place_id),
      placeSummary(place.place_id), placeDishes(place.place_id),
    ]).then(([k, mine, diet, sum, list]) => {
      if (!live) return;
      if (k) {
        setDineIn(k.had_dine_in);
        setTakeout(k.had_takeout);
        setFood(k.food);
        setDineExp(k.dine_in_experience);
        setTakeExp(k.takeout_experience);
        setTags(k.tags);
      }
      if (mine.length) setOrdered(mine.map((d) => ({ name: d.name, rating: d.rating })));
      setDietary(diet);
      setSummary(sum);
      setMenu(sum.menu_url ?? '');
      setDishes(list);
      setState('ready');
    }).catch(() => { if (live) setState('ready'); });
    return () => { live = false; };
  }, [place.place_id]);

  const toggle = (list: string[], set: (v: string[]) => void, v: string) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const setDish = (i: number, e: DishEntry) => setOrdered((l) => l.map((d, j) => (j === i ? e : d)));
  const removeDish = (i: number) => setOrdered((l) => (l.length === 1 ? [{ name: '', rating: null }] : l.filter((_, j) => j !== i)));
  const unratedDish = ordered.find((d) => d.name.trim() && !d.rating);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (unratedDish) { setError(`Give “${unratedDish.name.trim()}” a rating, or remove it.`); return; }
    setSaving(true);
    setError(null);
    try {
      await saveKnownPlace(place.place_id, {
        dine_in: dineIn, takeout, food, dine_in_experience: dineExp, takeout_experience: takeExp,
        tags, dishes: ordered, dietary, menu: menu === (summary.menu_url ?? '') ? '' : menu,
      });
      setState('saved');
      window.scrollTo(0, 0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const others = (option: string) => {
    const n = (summary.dietary.find((d) => d.option === option)?.count ?? 0) - (dietary.includes(option) ? 1 : 0);
    return n > 0 ? n : 0;
  };

  if (state === 'loading') return <main className="screen" aria-busy="true" />;

  if (state === 'saved') {
    return (
      <main className="screen">
        <button className="link-btn link-strong back" onClick={onBack}>Back to places</button>
        <h1 className="title">Saved {place.name}</h1>
        <p className="muted">Your ratings now shape your matches at any table you join.</p>
        <div className="stack-10">
          <button className="btn btn-primary" onClick={onBack}>Back to places</button>
          <button className="btn btn-outline" onClick={() => setState('ready')}>Change something</button>
        </div>
      </main>
    );
  }

  return (
    <main className="screen">
      <button className="link-btn link-strong back" onClick={onBack}>Back to places</button>
      <header className="stack-6">
        <h1 className="title">{place.name}</h1>
        <p className="muted">{placeMeta(place)}</p>
        {(place.website_uri || place.maps_uri || summary.menu_url) && (
          <div className="row-8 wrap">
            {summary.menu_url && <a className="ext-link" href={summary.menu_url} target="_blank" rel="noopener noreferrer">Menu</a>}
            {place.website_uri && <a className="ext-link" href={place.website_uri} target="_blank" rel="noopener noreferrer">Website</a>}
            {place.maps_uri && <a className="ext-link" href={place.maps_uri} target="_blank" rel="noopener noreferrer">Map</a>}
          </div>
        )}
      </header>

      <form className="stack-24" onSubmit={submit} noValidate>
        <section className="stack-10" aria-labelledby="had-h">
          <h2 id="had-h" className="section-title">How have you had it?</h2>
          <div className="chips">
            <button type="button" className={`chip${dineIn ? ' chip-on' : ''}`} aria-pressed={dineIn} onClick={() => setDineIn(!dineIn)}>Dine-in</button>
            <button type="button" className={`chip${takeout ? ' chip-on' : ''}`} aria-pressed={takeout} onClick={() => setTakeout(!takeout)}>Takeout</button>
          </div>
        </section>

        <section className="stack-10">
          <h2 id="food-h" className="section-title">How was the food?</h2>
          <Stars id="food-h" value={food} onChange={setFood} label="the food" />
        </section>

        {dineIn && (
          <section className="stack-10">
            <h2 id="dexp-h" className="section-title">The dine-in experience</h2>
            <p className="hint">Service, wait and atmosphere. Optional.</p>
            <Stars id="dexp-h" value={dineExp} onChange={setDineExp} label="dine-in" />
          </section>
        )}
        {takeout && (
          <section className="stack-10">
            <h2 id="texp-h" className="section-title">The takeout experience</h2>
            <p className="hint">Ordering, timing and packaging. Optional.</p>
            <Stars id="texp-h" value={takeExp} onChange={setTakeExp} label="takeout" />
          </section>
        )}

        <section className="stack-10">
          <h2 className="section-title">Dishes you've had</h2>
          <p className="hint">Optional. Pick from the dishes others entered, or add your own.</p>
          {ordered.map((d, i) => (
            <DishRow key={i} index={i} entry={d} dishes={dishes}
              taken={ordered.filter((_, j) => j !== i).map((x) => x.name)}
              onChange={(e) => setDish(i, e)} onRemove={() => removeDish(i)} />
          ))}
          {ordered.length < 30 && ordered[ordered.length - 1].name.trim() !== '' && (
            <button type="button" className="chip chip-dashed align-start" onClick={() => setOrdered((l) => [...l, { name: '', rating: null }])}>
              Add another dish
            </button>
          )}
        </section>

        <section className="stack-10" aria-labelledby="diet-h">
          <div className="stack-4">
            <h2 id="diet-h" className="section-title">It has enough options for</h2>
            <p className="hint">Tap only what you've seen for yourself.</p>
          </div>
          <div className="chips">
            {DIETARY.map((o) => {
              const n = others(o);
              return (
                <button key={o} type="button" className={`chip${dietary.includes(o) ? ' chip-on' : ''}`}
                  aria-pressed={dietary.includes(o)} onClick={() => toggle(dietary, setDietary, o)}
                  aria-label={n ? `${o}, confirmed by ${n} ${n === 1 ? 'other person' : 'other people'}` : o}>
                  {o}{n ? ` · ${n}` : ''}
                </button>
              );
            })}
          </div>
          {summary.dietary.length > 0 && <p className="hint">A number shows how many others have confirmed it.</p>}
        </section>

        <section className="stack-10" aria-labelledby="gtk-h">
          <h2 id="gtk-h" className="section-title">Good to know</h2>
          <div className="chips">
            {GOOD_TO_KNOW.map((t) => (
              <button key={t.id} type="button" className={`chip${tags.includes(t.id) ? ' chip-on' : ''}`}
                aria-pressed={tags.includes(t.id)} onClick={() => toggle(tags, setTags, t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </section>

        <section className="stack-8">
          <label htmlFor="menu" className="section-title">Link to the menu (optional)</label>
          <input id="menu" className="input" type="url" inputMode="url" autoComplete="off" maxLength={500}
            placeholder="https://" value={menu} onChange={(e) => setMenu(e.target.value)} />
          <p className="hint">Saved for everyone, at any table.</p>
        </section>

        <div className="stack-8">
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <p className="hint center">
            Your ratings shape your own matches. Tables will see options you confirm as “{name || 'Alice'} confirmed {optionWord(dietary[0] ?? 'Gluten-free')} options.”
          </p>
        </div>
      </form>
    </main>
  );
}
