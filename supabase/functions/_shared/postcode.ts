// Postcodes for any country. The app checks each country's own shape
// (src/region.ts); this side only makes sure a code is sane before asking
// Google where it is, and words messages the way the person's country does.

const ZIP_COUNTRIES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP']);

export function cleanCountry(raw: unknown): string {
  const c = String(raw ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : 'US';
}

export function isPostcode(code: string, country: string) {
  return ZIP_COUNTRIES.has(country) ? /^[0-9]{5}$/.test(code) : /^[A-Z0-9][A-Z0-9 -]{1,11}$/.test(code);
}

// "ZIP code" in the US, "postcode" elsewhere (lower case, mid-sentence).
export function postcodeWord(country: string) {
  return ZIP_COUNTRIES.has(country) ? 'ZIP code' : 'postcode';
}

// English country name for Google's text search ("SW1A 1AA, United Kingdom").
export function countryName(country: string) {
  if (country === 'US') return 'USA';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? country;
  } catch {
    return country;
  }
}

// Saved areas: plain digits are US ZIP codes (from before other countries
// were possible); anything else is stored as "GB:SW1A 1AA".
export function parseArea(entry: string): { country: string; code: string } | null {
  const m = /^([A-Z]{2}):(.+)$/.exec(entry);
  const area = m ? { country: m[1], code: m[2] } : { country: 'US', code: entry };
  return isPostcode(area.code, area.country) ? area : null;
}

// The key a postcode's location is cached under. US ZIP codes keep their
// old plain keys so nothing already cached is looked up again.
export function areaKey(a: { country: string; code: string }) {
  return a.country === 'US' ? a.code : `${a.country}:${a.code}`;
}
