import { useCallback, useEffect, useState } from 'react';
import { deleteMeal, myMeals, type MyMeal } from '../feedback';
import { placeNames } from '../places';

type Props = { onRate: (tableId: string) => void; onBack: () => void };

export function mealDate(iso: string) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// A "Delete this meal" link that asks once, in place, before it deletes.
export function DeleteMeal({ tableId, onDeleted }: { tableId: string; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteMeal(tableId);
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!asking) {
    return (
      <button type="button" className="link-btn small-link" onClick={() => setAsking(true)}>
        Delete this meal
      </button>
    );
  }
  return (
    <div className="stack-8" role="group" aria-label="Delete this meal?">
      <p className="muted small">Delete this meal from your history? Your rating goes too, and this can't be undone.</p>
      <div className="row-8">
        <button type="button" className="btn btn-outline grow" onClick={() => setAsking(false)} disabled={busy}>Keep it</button>
        <button type="button" className="btn btn-danger grow" onClick={remove} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export default function Meals({ onRate, onBack }: Props) {
  const [meals, setMeals] = useState<MyMeal[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await myMeals();
      setMeals(list);
      // Meals older than 30 days have no stored name; look those up.
      const ids = [...new Set(list.filter((m) => !m.place_name && m.place_id).map((m) => m.place_id!))];
      if (ids.length) {
        placeNames(ids)
          .then((names) => setMeals((cur) => (cur ?? []).map((m) => (
            !m.place_name && m.place_id && names[m.place_id] ? { ...m, place_name: names[m.place_id] } : m))))
          .catch(() => { /* keep the plain wording */ });
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <main className="screen" aria-busy={meals === null && !error}>
      <button className="link-btn back" onClick={onBack}>Back</button>
      <header className="stack-8">
        <h1 className="title title-lg">Your meals</h1>
        <p className="muted">Every meal your tables chose. Deleting one takes it and your rating out of your history. The place stays in Places you know.</p>
      </header>

      {error && (
        <>
          <p className="error" role="alert">{error}</p>
          <button className="btn btn-primary" onClick={load}>Try again</button>
        </>
      )}

      {meals !== null && meals.length === 0 && <p className="muted">No meals yet. They show up here once a table picks a place.</p>}

      {meals?.map((m) => (
        <section key={m.table_id} className="card stack-8" aria-labelledby={`meal-${m.table_id}`}>
          <div className="row-between">
            <h2 id={`meal-${m.table_id}`} className="card-title card-title-sm">{m.place_name ?? 'The place your table chose'}</h2>
            <span className="badge">{m.rated ? 'Rated' : 'Not rated'}</span>
          </div>
          <p className="muted">{m.mode === 'takeout' ? 'Takeout' : 'Dine-in'}, {mealDate(m.decided_at)}</p>
          <button type="button" className="link-btn link-strong small-link" onClick={() => onRate(m.table_id)}>
            {m.rated ? 'Change my rating' : 'Rate it'}
          </button>
          <DeleteMeal tableId={m.table_id} onDeleted={() => setMeals((list) => (list ?? []).filter((x) => x.table_id !== m.table_id))} />
        </section>
      ))}
    </main>
  );
}
