import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  matchDishes, myFeedback, placeDishes, sameDish, saveFeedback, customTags, tagGroups, type CustomTag,
  type Dish, type DishEntry, type Feedback as FeedbackRow,
} from '../feedback';
import { listNames, loadTable, numberWord, type Member, type TableRow } from '../tables';
import { placeNames } from '../places';

type Props = { tableId: string; userId: string; onDone: () => void };

export function Stars({ id, value, onChange, label }: { id: string; value: number | null; onChange: (v: number | null) => void; label: string }) {
  return (
    <div className="rating" role="radiogroup" aria-labelledby={id}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} out of 5${label ? `, ${label}` : ''}`}
          className={`rate-btn${value != null && n <= value ? ' rate-on' : ''}`}
          onClick={() => onChange(value === n ? null : n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

function Choice<T extends string>({ id, options, value, onChange }: {
  id: string; options: { value: T; label: string }[]; value: T | null; onChange: (v: T | null) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-labelledby={id}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`seg${value === o.value ? ' seg-on' : ''}`}
          onClick={() => onChange(value === o.value ? null : o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function dishCount(d: Dish) {
  if (d.people != null) return d.people === 0 ? 'Not rated yet' : d.people === 1 ? 'Entered by 1 person' : `Entered by ${d.people} people`;
  return d.ratings === 0 ? 'Not rated yet' : d.ratings === 1 ? 'Rated once' : d.ratings === 2 ? 'Rated twice' : `Rated ${d.ratings} times`;
}

export function DishRow({ index, entry, dishes, taken, onChange, onRemove }: {
  index: number; entry: DishEntry; dishes: Dish[]; taken: string[];
  onChange: (e: DishEntry) => void; onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const inputId = `dish-${index}`;
  const suggestions = useMemo(
    () => matchDishes(entry.name, dishes).filter((d) => !taken.some((t) => sameDish(t, d.name))),
    [entry.name, dishes, taken],
  );
  const exact = suggestions.some((d) => sameDish(d.name, entry.name));
  const typed = entry.name.trim();
  const showList = open && typed.length > 0;

  return (
    <div className="dish-row stack-8">
      <label htmlFor={inputId} className="label">Dish</label>
      <div className="dish-box">
        <input
          id={inputId}
          className="input"
          type="text"
          autoComplete="off"
          maxLength={80}
          value={entry.name}
          placeholder="Start typing a dish"
          onChange={(e) => { onChange({ ...entry, name: e.target.value }); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={`${inputId}-list`}
        />
        {showList && (suggestions.length > 0 || !exact) && (
          <ul id={`${inputId}-list`} className="suggest" role="listbox">
            {suggestions.map((d) => (
              <li key={d.id} role="option" aria-selected={false}>
                <button type="button" className="suggest-btn" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { onChange({ ...entry, name: d.name }); setOpen(false); }}>
                  <span>{d.name}</span>
                  <span className="hint">{dishCount(d)}</span>
                </button>
              </li>
            ))}
            {!exact && (
              <li role="option" aria-selected={false}>
                <button type="button" className="suggest-btn suggest-new" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setOpen(false)}>
                  Add “{typed}” as a new dish
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      {typed && (
        <Stars id={`${inputId}-r`} value={entry.rating} onChange={(rating) => onChange({ ...entry, rating })} label={typed} />
      )}
      <button type="button" className="link-btn small-link" onClick={onRemove}>Remove this dish</button>
    </div>
  );
}

export default function Feedback({ tableId, userId, onDone }: Props) {
  const [table, setTable] = useState<TableRow | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error' | 'saved'>('loading');
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [custom, setCustom] = useState<CustomTag[]>([]);
  useEffect(() => { customTags().then(setCustom); }, []);
  const [hadFeedback, setHadFeedback] = useState(false);

  const [food, setFood] = useState<number | null>(null);
  const [experience, setExperience] = useState<number | null>(null);
  const [goAgain, setGoAgain] = useState<FeedbackRow['go_again']>(null);
  const [optionsGood, setOptionsGood] = useState<FeedbackRow['options_good']>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [ordered, setOrdered] = useState<DishEntry[]>([{ name: '', rating: null }]);

  const [lookedUp, setLookedUp] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const foodRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await loadTable(tableId);
        if (!live) return;
        if (!data || data.table.status !== 'decided' || !data.table.chosen_place_id) { setState('missing'); return; }
        setTable(data.table);
        setMembers(data.members);
        const chosenId = data.table.chosen_place_id;
        if (!data.table.matches?.find((m) => m.place_id === chosenId)?.name) {
          // An older meal: its stored name was trimmed, so look it up.
          placeNames([chosenId]).then((n) => { if (live && n[chosenId]) setLookedUp(n[chosenId]); }).catch(() => {});
        }
        const [list, mine] = await Promise.all([placeDishes(data.table.chosen_place_id), myFeedback(tableId, userId)]);
        if (!live) return;
        setDishes(list);
        if (mine) {
          setHadFeedback(true);
          setFood(mine.feedback.food);
          setExperience(mine.feedback.experience);
          setGoAgain(mine.feedback.go_again);
          setOptionsGood(mine.feedback.options_good);
          setTags(mine.feedback.tags ?? []);
          setNote(mine.feedback.note ?? '');
          if (mine.dishes.length) setOrdered(mine.dishes);
        }
        setState('ready');
      } catch {
        if (live) setState('error');
      }
    })();
    return () => { live = false; };
  }, [tableId, userId]);

  if (state === 'loading') return <main className="screen" aria-busy="true" />;
  if (state === 'missing' || state === 'error' || !table) {
    return (
      <main className="screen">
        <h1 className="title">{state === 'missing' ? "That meal can't be rated" : 'Something went wrong'}</h1>
        <p className="muted">
          {state === 'missing' ? "The table may not have chosen a place, or you weren't at it." : "We couldn't load the meal. Check your connection and try again."}
        </p>
        <button className="link-btn link-strong" onClick={onDone}>Back to home</button>
      </main>
    );
  }

  if (state === 'saved') {
    return (
      <main className="screen">
        <h1 className="title">Thanks, that's saved</h1>
        <p className="muted">Your ratings shape future picks for any table you join. You can change them from the table's page any time this week.</p>
        <button className="btn btn-primary" onClick={onDone}>Back to home</button>
      </main>
    );
  }

  const takeout = table.mode === 'takeout';
  const place = table.matches?.find((m) => m.place_id === table.chosen_place_id)?.name ?? lookedUp ?? 'the meal';
  const others = members.filter((m) => m.user_id !== userId).map((m) => m.display_name);
  const header = `${takeout ? 'Takeout' : 'Dine-in'}${others.length ? ` with ${listNames(others)}` : ''}`;
  const optionCount = table.matches?.length ?? 3;
  const groups = tagGroups(table.mode, custom);

  const toggleTag = (id: string) => setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const setDish = (i: number, e: DishEntry) => setOrdered((list) => list.map((d, j) => (j === i ? e : d)));
  const removeDish = (i: number) => setOrdered((list) => (list.length === 1 ? [{ name: '', rating: null }] : list.filter((_, j) => j !== i)));
  const unratedDish = ordered.find((d) => d.name.trim() && !d.rating);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!food) {
      setError('Rate the food from 1 to 5 to save.');
      foodRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (unratedDish) {
      setError(`Give “${unratedDish.name.trim()}” a rating, or remove it.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveFeedback(tableId, {
        food, experience, go_again: goAgain, options_good: optionsGood, tags, note: note.trim() || null,
      }, ordered);
      setState('saved');
      window.scrollTo(0, 0);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <main className="screen">
      <button className="link-btn back" onClick={onDone}>Back</button>
      <header className="stack-8">
        <p className="muted">{header}</p>
        <h1 className="title">How was {place}?</h1>
      </header>

      <form className="stack-24" onSubmit={submit} noValidate>
        <section className="stack-10">
          <h2 id="food-h" ref={foodRef} className="section-title">The food</h2>
          <Stars id="food-h" value={food} onChange={setFood} label="the food" />
        </section>

        <section className="stack-10">
          <h2 id="exp-h" className="section-title">{takeout ? 'The takeout experience' : 'The dine-in experience'}</h2>
          <p className="hint">{takeout ? 'Ordering, timing and packaging. Optional.' : 'Service, wait and atmosphere. Optional.'}</p>
          <Stars id="exp-h" value={experience} onChange={setExperience} label="the experience" />
        </section>

        <section className="stack-10">
          <h2 className="section-title">What did you order?</h2>
          <p className="hint">Optional. Dish ratings show up as tips next time.</p>
          {ordered.map((d, i) => (
            <DishRow
              key={i}
              index={i}
              entry={d}
              dishes={dishes}
              taken={ordered.filter((_, j) => j !== i).map((x) => x.name)}
              onChange={(e) => setDish(i, e)}
              onRemove={() => removeDish(i)}
            />
          ))}
          {ordered.length < 20 && ordered[ordered.length - 1].name.trim() !== '' && (
            <button type="button" className="chip chip-dashed align-start" onClick={() => setOrdered((l) => [...l, { name: '', rating: null }])}>
              Add another dish
            </button>
          )}
        </section>

        <section className="stack-10">
          <h2 id="again-h" className="section-title">{takeout ? 'Would you order again?' : 'Would you go again?'}</h2>
          <Choice id="again-h" value={goAgain} onChange={setGoAgain}
            options={[{ value: 'yes', label: 'Yes' }, { value: 'sometimes', label: 'Sometimes' }, { value: 'never', label: 'Never' }]} />
        </section>

        <section className="stack-14">
          <div className="stack-4">
            <h2 className="section-title">Quick tags</h2>
            <p className="hint">Optional. These feed future rankings for everyone.</p>
          </div>
          {groups.map((g) => (
            <div key={g.title} className="stack-8" role="group" aria-label={g.title}>
              <p className="label">{g.title}</p>
              <div className="chips">
                {g.tags.map((t) => (
                  <button key={t.id} type="button" className={`chip${tags.includes(t.id) ? ' chip-on' : ''}`}
                    aria-pressed={tags.includes(t.id)} onClick={() => toggleTag(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>

        {optionCount > 1 && (
          <section className="stack-10">
            <h2 id="opts-h" className="section-title">Were the {numberWord(optionCount).toLowerCase()} options good ones?</h2>
            <p className="hint">About the choices you were shown, not the meal. Optional.</p>
            <Choice id="opts-h" value={optionsGood} onChange={setOptionsGood}
              options={[{ value: 'yes', label: 'Yes' }, { value: 'mixed', label: 'Mixed' }, { value: 'no', label: 'No' }]} />
          </section>
        )}

        <section className="stack-8">
          <label htmlFor="note" className="section-title">Anything to remember?</label>
          <textarea id="note" className="input textarea" maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          <p className="hint">No one else sees your note. Notes may be anonymized and used to develop new quick tags.</p>
        </section>

        <div className="stack-8">
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : hadFeedback ? 'Save changes' : 'Save feedback'}
          </button>
          <p className="hint center">Your ratings shape future picks for any table you join.</p>
        </div>
      </form>
    </main>
  );
}
