// Country-aware wording and formats: "ZIP code" in the US, "Postcode"
// everywhere else, miles or km, and the local money sign for price levels.
// Keep postcode rules in step with supabase/functions/_shared/postcode.ts.

// ISO 3166 country codes. Names come from the phone's own language.
const CODES = (
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ ' +
  'CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ ' +
  'MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA ' +
  'RE RO RS RU RW SA SB SC SD SE SG SH SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TL TM TN TO TR TT ' +
  'TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ');

// Places that use US ZIP codes.
const ZIP_COUNTRIES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP']);
// Places that give road distances in miles.
const MILE_COUNTRIES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'GB', 'IM', 'JE', 'GG', 'LR', 'MM']);

const EURO = 'AD AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK GF GP MQ RE YT PM BL MF AX';
const MONEY: Record<string, string> = {
  GB: '£', IM: '£', JE: '£', GG: '£', GI: '£', FK: '£', SH: '£',
  JP: '¥', CN: '¥', IN: '₹', KR: '₩', TR: '₺', PH: '₱', VN: '₫', TH: '฿', IL: '₪', NG: '₦', UA: '₴',
  ...Object.fromEntries(EURO.split(' ').map((c) => [c, '€'])),
};

export function isCountry(code: unknown): code is string {
  return typeof code === 'string' && CODES.includes(code);
}

// The country the phone is set to, from its language and region setting
// (English (UK) is en-GB). The US if the phone doesn't say.
export function deviceCountry(): string {
  const tags = [...(typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [])];
  try { tags.push(Intl.DateTimeFormat().resolvedOptions().locale); } catch { /* ignore */ }
  for (const tag of tags) {
    try {
      const region = new Intl.Locale(tag).region;
      if (region && isCountry(region)) return region;
    } catch { /* ignore */ }
  }
  return 'US';
}

export function countryOf(profileCountry: string | null | undefined) {
  return isCountry(profileCountry) ? profileCountry : deviceCountry();
}

let names: Intl.DisplayNames | null = null;
export function countryName(code: string) {
  try {
    names ??= new Intl.DisplayNames(undefined, { type: 'region' });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

export function countryList() {
  return CODES.map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const usesZip = (country: string) => ZIP_COUNTRIES.has(country);

// "ZIP code" or "Postcode", and the lower-case form for mid-sentence.
export function postcodeWord(country: string) {
  return usesZip(country) ? 'ZIP code' : 'Postcode';
}
export function postcodeWordLower(country: string) {
  return usesZip(country) ? 'ZIP code' : 'postcode';
}

// Tidies what someone typed: capitals, single spaces, and the usual space in
// UK, Canadian, Dutch and Irish codes. Returns null when it can't be right.
export function cleanPostcode(raw: string, country: string): string | null {
  const s = raw.toUpperCase().replace(/\s+/g, ' ').replace(/ ?- ?/g, '-').trim();
  const bare = s.replace(/[ -]/g, '');
  if (usesZip(country)) return /^\d{5}(\d{4})?$/.test(bare) ? bare.slice(0, 5) : null; // ZIP+4 keeps the first 5
  switch (country) {
    case 'GB': case 'IM': case 'JE': case 'GG':
      if (/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(bare)) return `${bare.slice(0, -3)} ${bare.slice(-3)}`;
      return /^[A-Z]{1,2}\d[A-Z\d]?$/.test(bare) ? bare : null; // just the first half, like SW1A
    case 'CA':
      if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(bare)) return `${bare.slice(0, 3)} ${bare.slice(3)}`;
      return /^[A-Z]\d[A-Z]$/.test(bare) ? bare : null;
    case 'IE':
      if (/^[A-Z]\d[\dW][A-Z\d]{4}$/.test(bare)) return `${bare.slice(0, 3)} ${bare.slice(3)}`;
      return /^[A-Z]\d[\dW]$/.test(bare) ? bare : null;
    case 'NL':
      if (/^\d{4}[A-Z]{2}$/.test(bare)) return `${bare.slice(0, 4)} ${bare.slice(4)}`;
      return /^\d{4}$/.test(bare) ? bare : null;
    case 'AU': case 'NZ': case 'AT': case 'BE': case 'CH': case 'DK': case 'NO': case 'ZA': case 'HU': case 'PH':
      return /^\d{4}$/.test(bare) ? bare : null;
    case 'DE': case 'FR': case 'IT': case 'ES': case 'FI': case 'MX': case 'MY': case 'TH': case 'TR': case 'KR': case 'HR': case 'EE':
      return /^\d{5}$/.test(bare) ? bare : null;
    case 'SE':
      return /^\d{5}$/.test(bare) ? `${bare.slice(0, 3)} ${bare.slice(3)}` : null;
    case 'IN': case 'SG': case 'CN': case 'RU':
      return /^\d{6}$/.test(bare) ? bare : null;
    case 'JP':
      return /^\d{7}$/.test(bare) ? `${bare.slice(0, 3)}-${bare.slice(3)}` : null;
    case 'BR':
      return /^\d{8}$/.test(bare) ? `${bare.slice(0, 5)}-${bare.slice(5)}` : null;
    case 'PT':
      return /^\d{7}$/.test(bare) ? `${bare.slice(0, 4)}-${bare.slice(4)}` : /^\d{4}$/.test(bare) ? bare : null;
    case 'PL':
      return /^\d{5}$/.test(bare) ? `${bare.slice(0, 2)}-${bare.slice(2)}` : null;
    default:
      return /^[A-Z0-9][A-Z0-9 -]{1,9}$/.test(s) && /[0-9]/.test(s) ? s : null;
  }
}

// A short example for the box, so people see the shape it wants.
export function postcodeExample(country: string) {
  const ex: Record<string, string> = {
    US: '19103', GB: 'SW1A 1AA', CA: 'M5V 3L9', AU: '2000', NZ: '1010', IE: 'D02 X285', DE: '10115',
    FR: '75001', IT: '00184', ES: '28013', NL: '1012 JS', JP: '100-0001', IN: '110001', MX: '06600',
  };
  return ex[country] ?? null;
}

// US codes are only digits, so their box gets the number pad.
export const postcodeInputMode = (country: string) =>
  usesZip(country) || ['AU', 'NZ', 'DE', 'FR', 'IT', 'ES', 'IN', 'JP', 'MX', 'BR', 'SE', 'DK', 'NO', 'FI', 'AT', 'BE', 'CH', 'SG', 'CN', 'KR'].includes(country)
    ? 'numeric' as const : 'text' as const;

// Saved areas: plain digits are US ZIP codes (from before other countries
// were possible); anything else is stored as "GB:SW1A 1AA".
export type Area = { country: string; code: string };
export function parseArea(entry: string): Area {
  const m = /^([A-Z]{2}):(.+)$/.exec(entry);
  return m ? { country: m[1], code: m[2] } : { country: 'US', code: entry };
}
export function areaEntry(a: Area) {
  return a.country === 'US' ? a.code : `${a.country}:${a.code}`;
}

export function distanceText(meters: number | null, country: string) {
  if (meters == null) return null;
  if (MILE_COUNTRIES.has(country)) {
    const mi = meters / 1609.34;
    return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
  }
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export function moneySign(country: string) {
  return MONEY[country] ?? '$';
}

export function priceText(level: number | null, country: string) {
  if (level == null || level < 1) return null;
  return moneySign(country).repeat(Math.min(level, 4));
}

// The signed-in person's country: their saved choice, or the phone's.
let mine: string | null = null;
export function setMyCountry(profileCountry: string | null | undefined) {
  mine = isCountry(profileCountry) ? profileCountry : null;
}
export function myCountry() {
  return mine ?? deviceCountry();
}
