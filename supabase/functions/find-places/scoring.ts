// Scoring for the matches. Plain TypeScript with no imports, so it runs
// in the Supabase edge function and can be tested on its own.

export type Person = {
  user_id: string;
  name: string;
  dietary: string[];
  severe_allergy: boolean;
  favorite_cuisines: string[];
  skip_cuisines: string[];
  pickiness: string | null;
  spice: string | null;
  distance: string | null;
  lean: string | null;
  budget: number | null;
  familiarity?: string | null;
  // Places this person has marked as tried, with their food rating if any.
  tried?: Record<string, number | null>;
};

export type Place = {
  place_id: string;
  name: string;
  types: string[];
  primary_type: string | null;
  price_level: number | null; // 0 free .. 4 very expensive
  rating: number | null;
  rating_count: number | null;
  distance_m: number | null;
  closes_in_min: number | null;
  serves_vegetarian: boolean | null;
  dine_in: boolean | null;
  takeout: boolean | null;
  maps_uri: string | null;
  website_uri: string | null;
  phone: string | null;
  address: string | null;
  lat?: number | null;
  lng?: number | null;
  // Dietary options people have confirmed here ("Places you know"). names
  // holds only the people at this table; count is everyone.
  confirmed?: Confirmation[];
};

export type Confirmation = { option: string; names: string[]; count: number };

export type Fit = { user_id: string; name: string; level: 'great' | 'okay' | 'stretch' };

export type Match = Place & {
  cuisine: string | null;
  score: number;
  fit: Fit[];
  reasons: string[];
  notes: string[];
  // The table's dietary needs nobody has confirmed here yet (option names,
  // e.g. "Gluten-free"), so the matches screen can ask "Know this place?".
  unconfirmed: string[];
};

const TYPE_CUISINE: Record<string, string> = {
  // Most places Google lists only as African are West African; the few
  // others are caught by name in cuisineOf.
  african_restaurant: 'West African',
  american_restaurant: 'American',
  barbecue_restaurant: 'BBQ',
  brazilian_restaurant: 'Brazilian',
  british_restaurant: 'British',
  fish_and_chips_restaurant: 'British',
  brunch_restaurant: 'Brunch',
  breakfast_restaurant: 'Brunch',
  hamburger_restaurant: 'Burgers',
  caribbean_restaurant: 'Caribbean',
  chinese_restaurant: 'Chinese',
  deli: 'Deli',
  ethiopian_restaurant: 'Ethiopian',
  filipino_restaurant: 'Filipino',
  french_restaurant: 'French',
  greek_restaurant: 'Greek',
  indian_restaurant: 'Indian',
  italian_restaurant: 'Italian',
  japanese_restaurant: 'Japanese',
  korean_restaurant: 'Korean',
  lebanese_restaurant: 'Lebanese',
  malaysian_restaurant: 'Malaysian',
  mediterranean_restaurant: 'Mediterranean',
  mexican_restaurant: 'Mexican',
  middle_eastern_restaurant: 'Middle Eastern',
  pakistani_restaurant: 'Pakistani',
  persian_restaurant: 'Persian',
  peruvian_restaurant: 'Peruvian',
  pizza_restaurant: 'Pizza',
  ramen_restaurant: 'Ramen',
  seafood_restaurant: 'Seafood',
  steak_house: 'Steakhouse',
  sushi_restaurant: 'Sushi',
  spanish_restaurant: 'Spanish',
  tapas_restaurant: 'Tapas',
  thai_restaurant: 'Thai',
  turkish_restaurant: 'Turkish',
  vietnamese_restaurant: 'Vietnamese',
  chicken_wings_restaurant: 'Wings',
};

// Pakistani places are often listed on Google as Indian, so a clearly
// Pakistani name wins over the listed type.
const PAKISTANI_NAME = /\b(pakistani?|karachi|lahor[ei]?|peshawar[i]?|nihari|karahi)\b/i;
// Turkish, Lebanese, Persian and Arabian places are often listed only as
// Middle Eastern or Mediterranean, so a clear name narrows those down.
// Google has no Arabian (Saudi, Yemeni, Gulf) type, so Arabian goes by name.
const TURKISH_NAME = /\b(turkish|turkiye|istanbul|anatolian?|ottoman|d[o\u00f6]ner|lahmacun|pide)\b/i;
const LEBANESE_NAME = /\b(lebanese|lebanon|beirut|byblos|manoush[e\u00e9]h?|man'oushe)\b/i;
const PERSIAN_NAME = /\b(persian|iranian|persia|tehran|shiraz|isfahan|koobideh|tahdig)\b/i;
const ARABIAN_NAME = /\b(arabian|yemeni|yemen|saudi|emirati|kuwaiti|omani|qatari|bahraini|hadramout|hadramawt|sana'?a|mandi|kabsa|madfoon|mathbi|haneeth)\b/i;
const NARROWER: [RegExp, string][] = [
  [TURKISH_NAME, 'Turkish'],
  [LEBANESE_NAME, 'Lebanese'],
  [PERSIAN_NAME, 'Persian'],
  [ARABIAN_NAME, 'Arabian'],
];
const BROAD = new Set(['Middle Eastern', 'Mediterranean']);
const WEST_AFRICAN_NAME = /\b(west african|nigerian?|naija|ghanaian|ghana|senegalese|senegal|ivorian|liberian|sierra leone(an)?|gambian|cameroonian|togolese|jollof|suya|egusi|fufu|thieboudienne|yassa)\b/i;
// Listed as African but clearly not West African.
const OTHER_AFRICAN_NAME = /\b(ethiopian|eritrean|habesha|somali|moroccan|egyptian|sudanese|kenyan|south african|tanzanian|ugandan)\b/i;

const NAME_CUISINE: [RegExp, string][] = [
  [PAKISTANI_NAME, 'Pakistani'],
  ...NARROWER,
  [WEST_AFRICAN_NAME, 'West African'],
  [/\b(brazilian|brasil(eir[ao])?|churrascaria|rodizio|picanha)\b/i, 'Brazilian'],
  [/\b(peruvian|peru|pollo a la brasa|lomo saltado|anticuchos?)\b/i, 'Peruvian'],
  [/\b(filipino|pinoy|pinay|lechon|kamayan|lumpia|sisig)\b/i, 'Filipino'],
  [/\b(malaysian|malaysia|mamak|laksa|penang|nasi lemak|roti canai)\b/i, 'Malaysian'],
  [/\b(spanish|paella|iberico)\b/i, 'Spanish'],
  [/\b(british|chippy|chip shop|carvery|fish (and|&|n'?) chips)\b/i, 'British'],
  [/\btapas\b/i, 'Tapas'],
  [/\bpizz/i, 'Pizza'],
  [/\bsushi\b/i, 'Sushi'],
  [/\bramen\b/i, 'Ramen'],
  [/\b(bbq|barbecue|smokehouse)\b/i, 'BBQ'],
  [/\bwings?\b/i, 'Wings'],
  [/\bburgers?\b/i, 'Burgers'],
  [/\b(taco|taqueria|cantina|burrito)/i, 'Mexican'],
  [/\bthai\b/i, 'Thai'],
  [/\bpho\b/i, 'Vietnamese'],
  [/\bdeli\b/i, 'Deli'],
  [/\bsteak/i, 'Steakhouse'],
  [/\b(trattoria|osteria|pasta)\b/i, 'Italian'],
  [/\b(curry|tandoor|masala)\b/i, 'Indian'],
  [/\b(gyro|souvlaki)\b/i, 'Greek'],
  [/\b(shawarma|falafel|kebab)\b/i, 'Middle Eastern'],
  [/\bbrunch\b/i, 'Brunch'],
];

const HEALTHY_CUISINES = new Set(['Mediterranean', 'Greek', 'Japanese', 'Sushi', 'Vietnamese', 'Middle Eastern', 'Lebanese', 'Turkish', 'Ethiopian']);
const COMFORT_CUISINES = new Set(['Burgers', 'Pizza', 'BBQ', 'Wings', 'American', 'Deli', 'Steakhouse', 'Brunch', 'Ramen', 'British']);
const HEALTHY_TYPES = new Set(['vegan_restaurant', 'vegetarian_restaurant', 'salad_shop', 'juice_shop', 'acai_shop']);
const COMFORT_TYPES = new Set(['fast_food_restaurant', 'diner', 'hamburger_restaurant', 'pizza_restaurant', 'barbecue_restaurant']);
const SPICY_CUISINES = new Set(['Thai', 'Indian', 'Pakistani', 'Mexican', 'Korean', 'Ethiopian', 'Caribbean', 'Wings', 'Malaysian', 'West African']);
const SEAFOOD_CUISINES = new Set(['Seafood', 'Sushi']);

// A narrower cuisine also counts for the broader one it grew out of, so
// someone who picked (or skips) Middle Eastern still gets (or avoids)
// Turkish, Lebanese, Persian and Arabian places, and Spanish and Tapas
// count for each other.
const ALSO_COUNTS_AS: Record<string, string[]> = {
  Turkish: ['Middle Eastern'],
  Lebanese: ['Middle Eastern'],
  Persian: ['Middle Eastern'],
  Arabian: ['Middle Eastern'],
  Spanish: ['Tapas'],
  Tapas: ['Spanish'],
};

function inList(list: string[], cuisine: string): boolean {
  return list.includes(cuisine) || (ALSO_COUNTS_AS[cuisine] ?? []).some((c) => list.includes(c));
}

const DISTANCE_LIMIT_M: Record<string, number> = { walkable: 1600, short_drive: 10000, anywhere: 30000 };

// Dietary needs Google can't confirm, shown on the card without naming anyone.
const UNCONFIRMABLE = ['Gluten-free', 'Dairy-free', 'Egg-free', 'Nut allergy', 'Shellfish allergy', 'Diabetic-friendly', 'Halal', 'Kosher', 'Low-carb'];
const NOTE_LABEL: Record<string, string> = {
  'Gluten-free': 'gluten-free',
  'Dairy-free': 'dairy-free',
  'Egg-free': 'egg-free',
  'Nut allergy': 'nut-free',
  'Shellfish allergy': 'shellfish-free',
  'Diabetic-friendly': 'diabetic-friendly',
  Halal: 'halal',
  Kosher: 'kosher',
  'Low-carb': 'low-carb',
  Vegetarian: 'vegetarian',
  Vegan: 'vegan',
};

export function cuisineOf(p: Pick<Place, 'types' | 'primary_type' | 'name'>): string | null {
  if (PAKISTANI_NAME.test(p.name)) return 'Pakistani';
  let listed: string | null = null;
  if (p.primary_type && TYPE_CUISINE[p.primary_type]) listed = TYPE_CUISINE[p.primary_type];
  else for (const t of p.types) if (TYPE_CUISINE[t]) { listed = TYPE_CUISINE[t]; break; }
  if (listed && BROAD.has(listed)) {
    for (const [re, c] of NARROWER) if (re.test(p.name)) return c;
  }
  if (listed === 'West African' && OTHER_AFRICAN_NAME.test(p.name)) {
    return /\b(ethiopian|eritrean|habesha)\b/i.test(p.name) ? 'Ethiopian' : null;
  }
  if (listed) return listed;
  for (const [re, c] of NAME_CUISINE) if (re.test(p.name)) return c;
  return null;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function possessive(names: string[]): string {
  const joined = joinNames(names);
  return joined.endsWith('s') ? `${joined}'` : `${joined}'s`;
}

type PersonResult = {
  score: number;
  favorite: boolean;
  lean: 'healthy' | 'comfort' | null;
  spicy: boolean;
  vegFriendly: boolean;
  rated: number | null;
};

function scorePerson(person: Person, place: Place, cuisine: string | null): PersonResult {
  const strict = person.pickiness === 'very_picky' ? 1.5 : person.pickiness === 'not_picky' ? 0.6 : 1;
  let s = 1;
  const r: PersonResult = { score: 0, favorite: false, lean: null, spicy: false, vegFriendly: false, rated: null };
  const confirmed = new Set((place.confirmed ?? []).map((c) => c.option));

  // Places you know: your own food rating counts for a lot, and whether you
  // like familiar places or new ones decides whether having been is a plus.
  const tried = person.tried ? Object.prototype.hasOwnProperty.call(person.tried, place.place_id) : false;
  const food = tried ? person.tried![place.place_id] : null;
  if (tried) {
    if (food != null) {
      s += (food - 3) * 0.8 * (food < 3 ? strict : 1);
      if (food >= 4) r.rated = food;
    }
    if (person.familiarity === 'known' && (food == null || food >= 3)) s += 0.6;
    if (person.familiarity === 'new') s -= 0.4;
  } else if (person.familiarity === 'new') {
    s += 0.4;
  }

  if (cuisine && inList(person.favorite_cuisines, cuisine)) { s += 2; r.favorite = true; }
  if (cuisine && inList(person.skip_cuisines, cuisine)) s -= 4 * strict;

  // Budget: 1 = $, 2 = $$, 3 = $$$ (Google's 4 counts as $$$ and over).
  if (place.price_level != null && person.budget != null) {
    const over = place.price_level - person.budget;
    if (over > 0) s -= 1.2 * over * strict;
    else s += 0.3;
  }

  // Distance.
  if (place.distance_m != null) {
    const limit = DISTANCE_LIMIT_M[person.distance ?? 'short_drive'] ?? 10000;
    if (place.distance_m <= limit) {
      if (person.distance === 'walkable') s += place.distance_m < 800 ? 1 : 0.5;
    } else {
      s -= Math.min(3, ((place.distance_m - limit) / limit) * 2.5) * strict;
    }
  }

  // Healthy or comfort lean.
  const healthy = (cuisine && HEALTHY_CUISINES.has(cuisine)) || place.types.some((t) => HEALTHY_TYPES.has(t));
  const comfort = (cuisine && COMFORT_CUISINES.has(cuisine)) || place.types.some((t) => COMFORT_TYPES.has(t));
  if (person.lean === 'healthy') {
    if (healthy) { s += 1; r.lean = 'healthy'; } else if (comfort) s -= 0.5 * strict;
  } else if (person.lean === 'comfort') {
    if (comfort) { s += 1; r.lean = 'comfort'; } else if (healthy) s -= 0.3 * strict;
  }

  // Spice.
  const spicy = cuisine ? SPICY_CUISINES.has(cuisine) : false;
  if (spicy && person.spice === 'hot') { s += 0.5; r.spicy = true; }
  if (spicy && person.spice === 'mild') s -= 0.4 * strict;

  // Diet.
  const meatFree = person.dietary.includes('Vegetarian') || person.dietary.includes('Vegan');
  if (meatFree) {
    if (place.types.includes('vegan_restaurant') || place.types.includes('vegetarian_restaurant')) { s += 2; r.vegFriendly = true; }
    else if (confirmed.has('Vegan') || (confirmed.has('Vegetarian') && !person.dietary.includes('Vegan'))) s += 1.2;
    else if (place.serves_vegetarian === true) { s += 0.8; r.vegFriendly = true; }
    else if (place.serves_vegetarian === false) s -= 2.5 * strict;
    else if (cuisine === 'Steakhouse' || cuisine === 'BBQ') s -= 1.5 * strict;
  }
  if (person.dietary.includes('Pescatarian') && cuisine && SEAFOOD_CUISINES.has(cuisine)) s += 0.5;
  if (person.dietary.includes('Shellfish allergy') && cuisine && SEAFOOD_CUISINES.has(cuisine)) s -= 2.5;
  if (person.dietary.includes('Halal') && /\bhalal\b/i.test(place.name)) s += 2;
  if (person.dietary.includes('Kosher') && /\bkosher\b/i.test(place.name)) s += 2;
  // Someone has seen enough options here for this person's other needs.
  const others = person.dietary.filter((d) => d !== 'Vegetarian' && d !== 'Vegan' && confirmed.has(d)).length;
  s += Math.min(others, 2) * 0.7;

  r.score = s;
  return r;
}

function ratingBonus(p: Place): number {
  if (p.rating == null) return -0.3;
  const confidence = (p.rating_count ?? 0) >= 30 ? 1 : 0.5;
  return (p.rating - 4.0) * 1.5 * confidence;
}

export function levelFor(score: number): Fit['level'] {
  if (score >= 2.5) return 'great';
  if (score >= 0.5) return 'okay';
  return 'stretch';
}

export function scorePlace(place: Place, people: Person[]): Match {
  const cuisine = cuisineOf(place);
  const results = people.map((p) => ({ person: p, r: scorePerson(p, place, cuisine) }));
  const scores = results.map((x) => x.r.score);
  const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
  const min = scores.length ? Math.min(...scores) : 0;
  const score = Math.round((mean + 0.5 * min + ratingBonus(place)) * 100) / 100;

  const reasons: string[] = [];
  const needed = new Set(people.flatMap((p) => p.dietary));
  for (const c of place.confirmed ?? []) {
    if (!needed.has(c.option) || !c.count) continue;
    const label = NOTE_LABEL[c.option] ?? c.option.toLowerCase();
    reasons.push(c.names.length
      ? `${joinNames(c.names)} confirmed ${label} options`
      : `${c.count} ${c.count === 1 ? 'person has' : 'people have'} confirmed ${label} options`);
  }
  const rated = results.filter((x) => x.r.rated != null);
  if (rated.length === 1) reasons.push(`${rated[0].person.name} rated the food ${rated[0].r.rated} out of 5`);
  else if (rated.length > 1) reasons.push(`${joinNames(rated.map((x) => x.person.name))} rated the food 4 or 5 out of 5`);
  const fav = results.filter((x) => x.r.favorite).map((x) => x.person.name);
  if (fav.length) reasons.push(`A favorite cuisine for ${joinNames(fav)}`);
  if (results.some((x) => x.r.vegFriendly)) {
    reasons.push(
      place.types.includes('vegan_restaurant') ? 'An all-vegan menu'
        : place.types.includes('vegetarian_restaurant') ? 'An all-vegetarian menu'
          : 'Has vegetarian options, according to Google',
    );
  }
  const healthy = results.filter((x) => x.r.lean === 'healthy').map((x) => x.person.name);
  if (healthy.length) reasons.push(`Fits ${possessive(healthy)} lean toward healthy food`);
  const comfort = results.filter((x) => x.r.lean === 'comfort').map((x) => x.person.name);
  if (comfort.length) reasons.push(`Comfort food, which suits ${joinNames(comfort)}`);
  if (place.rating != null && place.rating >= 4.5 && (place.rating_count ?? 0) >= 50) {
    reasons.push(`Rated ${place.rating.toFixed(1)} on Google by ${place.rating_count!.toLocaleString('en-US')} people`);
  }
  if (place.price_level != null && people.length && people.every((p) => p.budget == null || place.price_level! <= p.budget)) {
    reasons.push(people.length > 1 ? "In everyone's budget" : 'In your budget');
  }
  if (place.distance_m != null && place.distance_m < 500) reasons.push('Right around the corner');
  else if (place.distance_m != null && place.distance_m < 1200) reasons.push('An easy walk');
  const spicy = results.filter((x) => x.r.spicy).map((x) => x.person.name);
  if (spicy.length) reasons.push(`Something spicy for ${joinNames(spicy)}`);

  // Needs nobody has confirmed yet, without saying whose they are.
  const confirmedHere = new Set((place.confirmed ?? []).filter((c) => c.count > 0).map((c) => c.option));
  const needs = new Set<string>();
  for (const p of people) {
    for (const d of p.dietary) {
      if (confirmedHere.has(d)) continue;
      if (UNCONFIRMABLE.includes(d)) needs.add(d);
      if ((d === 'Vegetarian' || d === 'Vegan') && place.serves_vegetarian == null
        && !place.types.includes('vegan_restaurant') && !place.types.includes('vegetarian_restaurant')) {
        needs.add(d);
      }
    }
  }
  const unconfirmed = [...needs];
  const notes: string[] = [];
  if (needs.size) {
    const list = unconfirmed.map((d) => NOTE_LABEL[d] ?? d.toLowerCase());
    const text = joinNames(list);
    notes.push(`${text.charAt(0).toUpperCase()}${text.slice(1)} options not confirmed yet`);
  }
  if (people.some((p) => p.severe_allergy)) {
    notes.push('Someone at the table has a serious allergy, so check with the restaurant before ordering');
  }

  return {
    ...place,
    cuisine,
    score,
    fit: results.map((x) => ({ user_id: x.person.user_id, name: x.person.name, level: levelFor(x.r.score) })),
    reasons: reasons.slice(0, 3),
    notes,
    unconfirmed,
  };
}

// The best few, keeping the cuisines varied where the scores allow it.
export function pickMatches(places: Place[], people: Person[], count = 3): Match[] {
  const scored = places.map((p) => scorePlace(p, people)).sort((a, b) => b.score - a.score);
  const chosen: Match[] = [];
  const cuisines = new Set<string>();
  for (const m of scored) {
    if (chosen.length >= count) break;
    // Don't let variety pull in something far worse than the best match.
    if (chosen.length && m.score < chosen[0].score - 3) break;
    if (m.cuisine && cuisines.has(m.cuisine)) continue;
    chosen.push(m);
    if (m.cuisine) cuisines.add(m.cuisine);
  }
  for (const m of scored) {
    if (chosen.length >= count) break;
    if (!chosen.includes(m)) chosen.push(m);
  }
  return chosen.sort((a, b) => b.score - a.score);
}
