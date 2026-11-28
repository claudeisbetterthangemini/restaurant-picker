import { useMemo, useState } from 'react';
import { countryList, countryName } from '../region';

// "Country: United States. Change". Tapping Change shows the full list, so the
// usual case stays one quiet line.
export default function CountryPicker({ id, value, onChange, label = 'Country' }: {
  id: string; value: string; onChange: (code: string) => void; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const list = useMemo(() => (open ? countryList() : []), [open]);
  if (!open) {
    return (
      <p className="hint">
        {label}: {countryName(value)}.{' '}
        <button type="button" className="link-btn link-strong" onClick={() => setOpen(true)}>Change</button>
      </p>
    );
  }
  return (
    <div className="stack-6">
      <label htmlFor={id} className="label">{label}</label>
      <select id={id} className="input select" value={value} onChange={(e) => { onChange(e.target.value); setOpen(false); }}>
        {list.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
      </select>
    </div>
  );
}
