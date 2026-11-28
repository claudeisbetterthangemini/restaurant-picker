import { useState, type FormEvent } from 'react';
import { supabase, type Profile } from '../supabase';
import {
  BUDGET, CUISINES, DIETARY, DISTANCE, FAMILIARITY, LEAN, PICKINESS, SPICE, type Choice,
} from '../options';
import CountryPicker from './CountryPicker';
import { countryOf, moneySign } from '../region';

type Props = {
  userId: string;
  profile: Profile | null;
  firstTime: boolean;
  onSaved: (p: Profile) => void;
  onCancel?: () => void;
};

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function Chip({ label, pressed, dark, onClick }: { label: string; pressed: boolean; dark?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`chip${pressed ? (dark ? ' chip-on-dark' : ' chip-on') : ''}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function Segmented({ legend, hint, choices, value, onChange }: {
  legend: string; hint?: string; choices: Choice[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <fieldset className="section">
      <legend className="section-title">{legend}</legend>
      {hint && <p className="hint">{hint}</p>}
      <div className="segmented">
        {choices.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={value === c.value}
            aria-label={c.ariaLabel}
            className={`seg${value === c.value ? ' seg-on' : ''}`}
            onClick={() => onChange(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function Preferences({ userId, profile, firstTime, onSaved, onCancel }: Props) {
  const [name, setName] = useState(profile?.display_name ?? '');
  const [dietary, setDietary] = useState<string[]>(profile?.dietary ?? []);
  const [severe, setSevere] = useState(profile?.severe_allergy ?? false);
  const [favorites, setFavorites] = useState<string[]>(profile?.favorite_cuisines ?? []);
  const [skips, setSkips] = useState<string[]>(profile?.skip_cuisines ?? []);
  const [addingSkip, setAddingSkip] = useState(false);
  const [pickiness, setPickiness] = useState(profile?.pickiness ?? 'somewhat');
  const [spice, setSpice] = useState(profile?.spice ?? 'medium');
  const [familiarity, setFamiliarity] = useState(profile?.familiarity ?? 'mix');
  const [distance, setDistance] = useState(profile?.distance ?? 'short_drive');
  const [lean, setLean] = useState(profile?.lean ?? 'either');
  const [budget, setBudget] = useState(String(profile?.budget ?? 2));
  // Sets "ZIP code" or "Postcode", miles or km, and the money sign.
  const [country, setCountry] = useState(() => countryOf(profile?.country));
  const sign = moneySign(country);
  const budgetChoices = BUDGET.map((c) => ({ ...c, label: sign.repeat(c.label.length) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const skipOptions = CUISINES.filter((c) => !skips.includes(c));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Add your first name so friends know who joined.');
      document.getElementById('name')?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    const row = {
      id: userId,
      display_name: name.trim(),
      dietary,
      severe_allergy: severe,
      favorite_cuisines: favorites,
      skip_cuisines: skips,
      pickiness,
      spice,
      familiarity,
      distance,
      lean,
      budget: Number(budget),
      country,
      preferences_saved_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('profiles').upsert(row).select('*').single();
    setSaving(false);
    if (error || !data) {
      setError("We couldn't save your preferences. Check your connection and try again.");
      return;
    }
    onSaved(data as Profile);
  }

  return (
    <main className="screen">
      <form className="stack-24" onSubmit={save} noValidate>
        <header className="stack-8">
          {onCancel && (
            <button type="button" className="link-btn back" onClick={onCancel}>Back</button>
          )}
          <h1 className="title">What do you like?</h1>
          <p className="muted">{firstTime ? 'Set this once. Change it any time.' : 'Change anything, then save.'}</p>
        </header>

        <div className="section">
          <label htmlFor="name" className="section-title">Your first name</label>
          <p className="hint">Shown to the others at your table.</p>
          <input
            id="name"
            className="input"
            type="text"
            autoComplete="given-name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <CountryPicker id="home-country" label="Where you live" value={country} onChange={setCountry} />
        </div>

        <fieldset className="section">
          <legend className="section-title">Dietary needs</legend>
          <p className="hint">Choose all that apply. We look for places with enough options for you, not places that serve only this.</p>
          <div className="chips">
            {DIETARY.map((d) => (
              <Chip key={d} label={d} pressed={dietary.includes(d)} onClick={() => setDietary(toggle(dietary, d))} />
            ))}
          </div>
          <div className="check-row">
            <input id="severe" type="checkbox" checked={severe} onChange={(e) => setSevere(e.target.checked)} />
            <label htmlFor="severe">One of these is a severe allergy. Remind me to check with the restaurant.</label>
          </div>
        </fieldset>

        <fieldset className="section">
          <legend className="section-title">Favorite cuisines</legend>
          <p className="hint">Choose as many as you like.</p>
          <div className="chips">
            {CUISINES.map((c) => (
              <Chip
                key={c}
                label={c}
                pressed={favorites.includes(c)}
                onClick={() => {
                  setFavorites(toggle(favorites, c));
                  setSkips(skips.filter((s) => s !== c));
                }}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="section">
          <legend className="section-title">Cuisines I'd rather skip</legend>
          <p className="hint">These rank lower for any table you join. Tap one to take it off.</p>
          <div className="chips">
            {skips.map((c) => (
              <Chip key={c} label={c} pressed dark onClick={() => setSkips(skips.filter((s) => s !== c))} />
            ))}
            <button
              type="button"
              className="chip chip-dashed"
              aria-expanded={addingSkip}
              onClick={() => setAddingSkip(!addingSkip)}
            >
              {addingSkip ? 'Done adding' : 'Add a cuisine'}
            </button>
          </div>
          {addingSkip && (
            <div className="chips add-list" role="group" aria-label="Cuisines to skip">
              {skipOptions.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  pressed={false}
                  onClick={() => {
                    setSkips([...skips, c]);
                    setFavorites(favorites.filter((f) => f !== c));
                  }}
                />
              ))}
            </div>
          )}
        </fieldset>

        <Segmented
          legend="How picky an eater are you?"
          hint="The pickier you are, the more your likes and skips count in the ranking. Dietary needs always count in full."
          choices={PICKINESS}
          value={pickiness}
          onChange={setPickiness}
        />
        <Segmented
          legend="How spicy do you like it?"
          hint="A small nudge. It never rules a place out."
          choices={SPICE}
          value={spice}
          onChange={setSpice}
        />
        <Segmented
          legend="Places you know, or places you haven't tried?"
          hint="Based on places you've tried or rated in this app."
          choices={FAMILIARITY}
          value={familiarity}
          onChange={setFamiliarity}
        />
        <Segmented legend="How far will you go?" choices={DISTANCE} value={distance} onChange={setDistance} />
        <Segmented legend="I usually lean" choices={LEAN} value={lean} onChange={setLean} />
        <Segmented legend="Budget" choices={budgetChoices} value={budget} onChange={setBudget} />

        {error && <p className="error" role="alert">{error}</p>}

        <button className="btn btn-primary btn-save" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
      </form>
    </main>
  );
}
