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
  // Every cuisine the place stands for, main one first, for the card.
  cuisines: string[];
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
  cantonese_restaurant: 'Chinese',
  chinese_noodle_restaurant: 'Chinese',
  // Most chicken places are fried chicken; grilled ones are caught by name
  // in cuisineOf.
  chicken_restaurant: 'Fried Chicken',
  breakfast_restaurant: 'Brunch',
  hamburger_restaurant: 'Burgers',
  caribbean_restaurant: 'Caribbean',
  chinese_restaurant: 'Chinese',
  deli: 'Deli',
  dim_sum_restaurant: 'Dim Sum & Dumplings',
  dumpling_restaurant: 'Dim Sum & Dumplings',
  ethiopian_restaurant: 'Ethiopian',
  falafel_restaurant: 'Middle Eastern',
  filipino_restaurant: 'Filipino',
  french_restaurant: 'French',
  greek_restaurant: 'Greek',
  gyro_restaurant: 'Greek',
  indian_restaurant: 'Indian',
  italian_restaurant: 'Italian',
  japanese_restaurant: 'Japanese',
  kebab_shop: 'Shawarma & Kebab',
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
  sandwich_shop: 'Sandwiches',
  seafood_restaurant: 'Seafood',
  shawarma_restaurant: 'Shawarma & Kebab',
  steak_house: 'Steakhouse',
  sushi_restaurant: 'Sushi',
  spanish_restaurant: 'Spanish',
  tapas_restaurant: 'Tapas',
  thai_restaurant: 'Thai',
  turkish_restaurant: 'Turkish',
  vietnamese_restaurant: 'Vietnamese',
  chicken_wings_restaurant: 'Wings',
};

// Labels that also stand for cuisines on the app's list: a Korean barbecue
// place counts as Korean and BBQ, a taco place as Mexican, and so on.
const TYPE_ALSO: Record<string, string[]> = {
  korean_barbecue_restaurant: ['Korean', 'BBQ'],
  mongolian_barbecue_restaurant: ['BBQ'],
  yakiniku_restaurant: ['Japanese', 'BBQ'],
  yakitori_restaurant: ['Japanese'],
  tonkatsu_restaurant: ['Japanese'],
  south_indian_restaurant: ['Indian'],
  north_indian_restaurant: ['Indian'],
  bangladeshi_restaurant: ['Indian'],
  sri_lankan_restaurant: ['Indian'],
  nepalese_restaurant: ['Indian'],
  taco_restaurant: ['Mexican'],
  burrito_restaurant: ['Mexican'],
  tex_mex_restaurant: ['Mexican'],
  afghani_restaurant: ['Middle Eastern'],
  israeli_restaurant: ['Middle Eastern'],
  moroccan_restaurant: ['Mediterranean'],
  portuguese_restaurant: ['Mediterranean'],
  hot_pot_restaurant: ['Chinese'],
  taiwanese_restaurant: ['Chinese'],
  sichuan_restaurant: ['Chinese'],
  cuban_restaurant: ['Caribbean'],
  jamaican_restaurant: ['Caribbean'],
  soul_food_restaurant: ['American'],
  californian_restaurant: ['American'],
  western_restaurant: ['American'],
  cajun_restaurant: ['American', 'Seafood'],
  hot_dog_restaurant: ['American'],
  hot_dog_stand: ['American'],
  fish_and_chips_restaurant: ['Seafood'],
  oyster_bar_restaurant: ['Seafood'],
  pizza_delivery: ['Pizza'],
};

// Google labels that say nothing at all about the place's food or style.
// Takeout and delivery are read from the place's own takeout field.
const GENERIC_TYPES = new Set([
  'restaurant', 'food', 'establishment', 'point_of_interest', 'store', 'food_store', 'service',
  'meal_takeaway', 'meal_delivery', 'food_delivery',
]);
// Labels that count for matching but aren't cuisines to show on the card.
const HIDDEN_TYPES = new Set([
  'family_restaurant', 'fine_dining_restaurant', 'fast_food_restaurant', 'buffet_restaurant', 'coffee_shop',
]);
const SHOWN_TYPES = new Set(['bakery', 'confectionery', 'deli', 'steak_house', 'kebab_shop']);
// Plain names for labels the app has no cuisine of its own for.
const TYPE_NAME: Record<string, string> = {
  afghani_restaurant: 'Afghan',
  korean_barbecue_restaurant: 'Korean BBQ',
  mongolian_barbecue_restaurant: 'Mongolian BBQ',
  tex_mex_restaurant: 'Tex-Mex',
  taco_restaurant: 'Tacos',
  burrito_restaurant: 'Burritos',
  hot_dog_restaurant: 'Hot Dogs',
  hot_dog_stand: 'Hot Dogs',
  noodle_shop: 'Noodles',
  bagel_shop: 'Bagels',
  cake_shop: 'Cakes',
  pastry_shop: 'Pastries',
  donut_shop: 'Donuts',
  dessert_shop: 'Desserts',
  dessert_restaurant: 'Desserts',
  ice_cream_shop: 'Ice Cream',
  salad_shop: 'Salads',
  bar_and_grill: 'Bar & Grill',
  fine_dining_restaurant: 'Fine Dining',
  fast_food_restaurant: 'Fast Food',
  family_restaurant: 'Family Restaurant',
  pizza_delivery: 'Pizza',
};

function labelName(t: string): string {
  return TYPE_NAME[t] ?? t.replace(/_(restaurant|shop|stand|store)$/, '').split('_')
    .map((w) => (w === 'and' ? '&' : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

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
const SHAWARMA_NAME = /\b(shawarma|shawerma|shwarma|kebabs?|kebap|kabobs?|kababs?|doner|d\u00f6ner|donair)\b/i;
const FRIED_CHICKEN_NAME = /\b(fried chicken|hot chicken|chicken shack|chicken shop|chicken cottage|chicken (and|&|n'?) waffles|kfc|popeyes|bojangles|raising cane'?s|chick-fil-a|church'?s (texas )?chicken|texas chicken|bonchon|pelicana|dave'?s hot chicken|howlin'? ray'?s|hattie b'?s|golden chick|zaxby'?s|morley'?s|dixy chicken)\b/i;
// Listed by Google as a chicken place, but grilled or roast, not fried.
const GRILLED_CHICKEN_NAME = /\b(nando'?s|peri[- ]?peri|piri[- ]?piri|rotisserie|pollo a la brasa|pollo loco|charcoal|grill(ed)?|roast(ed)?)\b/i;
const SANDWICH_NAME = /\b(sandwich(es)?|sandwicherie|hoagies?|subs|cheesesteaks?|po'?\s?boys?|banh mi|paninis?|jersey mike'?s|jimmy john'?s|potbelly|pret( a manger)?|which wich)\b/i;
const DIM_SUM_NAME = /\b(dim sum|yum cha|dumplings?|xiao long bao|din tai fung|har gow|siu mai)\b/i;
// A broad listing narrowed by a clear name, e.g. a place Google lists only
// as Middle Eastern that's called Shiraz Kitchen is Persian.
const NARROWER: [RegExp, string][] = [
  [TURKISH_NAME, 'Turkish'],
  [LEBANESE_NAME, 'Lebanese'],
  [PERSIAN_NAME, 'Persian'],
  [ARABIAN_NAME, 'Arabian'],
  [SHAWARMA_NAME, 'Shawarma & Kebab'],
];
const NARROW_FROM: Record<string, [RegExp, string][]> = {
  'Middle Eastern': NARROWER,
  Mediterranean: NARROWER,
  Chinese: [[DIM_SUM_NAME, 'Dim Sum & Dumplings']],
  American: [[FRIED_CHICKEN_NAME, 'Fried Chicken'], [SANDWICH_NAME, 'Sandwiches']],
};
// Food a place also serves, whatever its main cuisine: a Turkish place
// called Istanbul Kebab is Turkish, and also counts for kebab fans.
const ALSO_SERVES: [RegExp, string[], string][] = [
  [/\b(shawarma|shawerma|shwarma|kebabs?|kebap|kabobs?|kababs?|doner|d\u00f6ner|donair|gyros?)\b/i, ['kebab_shop', 'shawarma_restaurant', 'gyro_restaurant'], 'Shawarma & Kebab'],
  [FRIED_CHICKEN_NAME, [], 'Fried Chicken'],
  [SANDWICH_NAME, ['sandwich_shop'], 'Sandwiches'],
  [DIM_SUM_NAME, ['dim_sum_restaurant', 'dumpling_restaurant'], 'Dim Sum & Dumplings'],
];
const WEST_AFRICAN_NAME = /\b(west african|nigerian?|naija|ghanaian|ghana|senegalese|senegal|ivorian|liberian|sierra leone(an)?|gambian|cameroonian|togolese|jollof|suya|egusi|fufu|thieboudienne|yassa)\b/i;
// Listed as African but clearly not West African.
const OTHER_AFRICAN_NAME = /\b(ethiopian|eritrean|habesha|somali|moroccan|egyptian|sudanese|kenyan|south african|tanzanian|ugandan)\b/i;

const NAME_CUISINE: [RegExp, string][] = [
  [PAKISTANI_NAME, 'Pakistani'],
  ...NARROWER,
  [WEST_AFRICAN_NAME, 'West African'],
  [DIM_SUM_NAME, 'Dim Sum & Dumplings'],
  [FRIED_CHICKEN_NAME, 'Fried Chicken'],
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
  [SANDWICH_NAME, 'Sandwiches'],
  [/\bsteak/i, 'Steakhouse'],
  [/\b(trattoria|osteria|pasta)\b/i, 'Italian'],
  [/\b(tandoor[i]?|masala|biryani)\b/i, 'Indian'],
  [/^(?!.*\b(thai|japanese|katsu|malaysian|caribbean|jamaican)\b).*\bcurry\b/i, 'Indian'],
  [/\b(gyros?|souvlaki)\b/i, 'Greek'],
  [/\bfalafel\b/i, 'Middle Eastern'],
  [/\b(brunch|breakfast)\b/i, 'Brunch'],
  // A cuisine named outright.
  [/\bamerican\b/i, 'American'],
  [/\bchinese\b/i, 'Chinese'],
  [/\bjapanese\b/i, 'Japanese'],
  [/\bkorean\b/i, 'Korean'],
  [/\bvietnamese\b/i, 'Vietnamese'],
  [/\b(indian|south indian|north indian|punjabi|hyderabadi|bengali)\b/i, 'Indian'],
  [/\b(italian|italiano)\b/i, 'Italian'],
  [/\b(mexican|mexicano)\b/i, 'Mexican'],
  [/\bgreek\b/i, 'Greek'],
  [/\bfrench\b/i, 'French'],
  [/\b(ethiopian|eritrean|habesha)\b/i, 'Ethiopian'],
  [/\b(caribbean|jamaican|trinidadian|haitian)\b/i, 'Caribbean'],
  [/\bmediterranean\b/i, 'Mediterranean'],
  [/\bmiddle eastern\b/i, 'Middle Eastern'],
  [/\bseafood\b/i, 'Seafood'],
  [/\b(afghan|afghani)\b/i, 'Afghan'],
  [/\bafrican\b/i, 'African'],
  [/\bsalads?\b/i, 'Salads'],
  [/\bhalal\b/i, 'Halal'],
];

const HEALTHY_CUISINES = new Set(['Mediterranean', 'Greek', 'Japanese', 'Sushi', 'Vietnamese', 'Middle Eastern', 'Lebanese', 'Turkish', 'Ethiopian', 'Salads', 'Juice', 'Acai', 'Poke']);
const COMFORT_CUISINES = new Set(['Burgers', 'Pizza', 'BBQ', 'Wings', 'American', 'Deli', 'Steakhouse', 'Brunch', 'Ramen', 'British', 'Fried Chicken', 'Sandwiches', 'Hot Dogs', 'Soul Food', 'Bar & Grill', 'Pub', 'Gastropub', 'Tex-Mex', 'Bagels', 'Donuts']);
const HEALTHY_TYPES = new Set(['vegan_restaurant', 'vegetarian_restaurant', 'salad_shop', 'juice_shop', 'acai_shop']);
const COMFORT_TYPES = new Set(['fast_food_restaurant', 'diner', 'hamburger_restaurant', 'pizza_restaurant', 'barbecue_restaurant']);
const SPICY_CUISINES = new Set(['Thai', 'Indian', 'Pakistani', 'Mexican', 'Korean', 'Ethiopian', 'Caribbean', 'Wings', 'Malaysian', 'West African', 'Hot Pot', 'Cajun', 'Sichuan', 'Jamaican']);
const SEAFOOD_CUISINES = new Set(['Seafood', 'Sushi']);

// A narrower cuisine also counts for the broader one it grew out of, so
// someone who picked (or skips) Middle Eastern still gets (or avoids)
// Turkish, Lebanese, Persian, Arabian and shawarma places, dim sum counts
// as Chinese, a deli counts for sandwich fans, and Spanish and Tapas count
// for each other.
const ALSO_COUNTS_AS: Record<string, string[]> = {
  Turkish: ['Middle Eastern'],
  Lebanese: ['Middle Eastern'],
  Persian: ['Middle Eastern'],
  Arabian: ['Middle Eastern'],
  'Shawarma & Kebab': ['Middle Eastern'],
  'Dim Sum & Dumplings': ['Chinese'],
  Deli: ['Sandwiches'],
  Spanish: ['Tapas'],
  Tapas: ['Spanish'],
};

// What one of Google's labels stands for at this place. Every label counts.
// A name can add to a label (Middle Eastern on Istanbul Grill also gives
// Turkish; Indian on Karachi Grill also gives Pakistani), and where the name
// shows the app's usual reading is wrong, the label's plain meaning stays (a
// grilled-chicken place listed as a chicken restaurant still counts as
// chicken, an Ethiopian place listed as African still counts as African).
function labelCuisines(t: string, name: string, listed: string[]): string[] {
  if (GENERIC_TYPES.has(t)) return [];
  const out: string[] = [];
  const mapped = TYPE_CUISINE[t];
  if (!mapped) out.push(labelName(t));
  else if (t === 'chicken_restaurant' && GRILLED_CHICKEN_NAME.test(name)) out.push('Chicken');
  else if (mapped === 'West African' && (OTHER_AFRICAN_NAME.test(name) || listed.includes('ethiopian_restaurant'))) {
    out.push('African');
    if (/\b(ethiopian|eritrean|habesha)\b/i.test(name)) out.push('Ethiopian');
  } else {
    if (t === 'indian_restaurant' && PAKISTANI_NAME.test(name)) out.push('Pakistani');
    for (const [re, c] of NARROW_FROM[mapped] ?? []) if (re.test(name)) { out.push(c); break; }
    out.push(mapped);
  }
  out.push(...(TYPE_ALSO[t] ?? []));
  return out;
}

// Every cuisine the place's name points to, not just the first.
function nameCuisines(name: string): string[] {
  return [...new Set(NAME_CUISINE.filter(([re]) => re.test(name)).map(([, c]) => c))];
}

const CUISINE_NAMES = new Set([...Object.values(TYPE_CUISINE), ...Object.values(TYPE_ALSO).flat()]);

// Everything a place counts as: its main cuisine, what every one of Google's
// labels stands for, every cuisine its name points to, and what it also
// serves. The value says whether it belongs on the card (a sports-bar label
// still counts for matching, but isn't a cuisine to show).
function labelsOf(p: Pick<Place, 'types' | 'primary_type' | 'name'>, cuisine: string | null): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const add = (c: string, shown: boolean) => out.set(c, (out.get(c) ?? false) || shown);
  if (cuisine) add(cuisine, true);
  const listed = [p.primary_type, ...p.types].filter((t): t is string => Boolean(t));
  for (const t of listed) {
    const shown = !HIDDEN_TYPES.has(t) && (/_(restaurant|shop|stand)$/.test(t) || SHOWN_TYPES.has(t));
    for (const c of labelCuisines(t, p.name, listed)) add(c, shown || CUISINE_NAMES.has(c));
  }
  for (const c of nameCuisines(p.name)) add(c, true);
  for (const [re, types, c] of ALSO_SERVES) {
    if (re.test(p.name) || listed.some((t) => types.includes(t))) add(c, true);
  }
  return out;
}

// The cuisines to show for a place, main one first.
export function cuisinesOf(p: Pick<Place, 'types' | 'primary_type' | 'name'>, cuisine: string | null = cuisineOf(p)): string[] {
  return [...labelsOf(p, cuisine)].filter(([, shown]) => shown).map(([c]) => c);
}

// Everything a place counts as for favorites, skips, diets, spice and lean;
// through matchCount, the broader cuisines those belong to count too.
export function servesOf(p: Pick<Place, 'types' | 'primary_type' | 'name'>, cuisine: string | null): string[] {
  return [...labelsOf(p, cuisine).keys()];
}

// How many entries of someone's list (favorites or skips) this place matches,
// through any of its labels. Each of the person's cuisines counts once, even
// when two labels point to it (sushi_restaurant and japanese_restaurant both
// match a Japanese favorite once; Sushi and Japanese favorites match twice).
function matchCount(list: string[], serves: string[]): number {
  return list.filter((x) => serves.some((c) => c === x || (ALSO_COUNTS_AS[c] ?? []).includes(x))).length;
}

const DISTANCE_LIMIT_M: Record<string, number> = { walkable: 1600, short_drive: 10000, anywhere: 30000 };

// Dietary needs Google can confirm with a place type. A place Google lists as
// a halal (or kosher) restaurant counts as confirmed, and says so on the card.
// The matches screen keeps its own copy of this list (src/tables.ts) for
// tables searched before this change.
export const GOOGLE_DIET_TYPE: Record<string, string> = {
  Halal: 'halal_restaurant',
  Kosher: 'kosher_restaurant',
};

export function googleListed(option: string, p: Pick<Place, 'types' | 'primary_type'>): boolean {
  const t = GOOGLE_DIET_TYPE[option];
  return Boolean(t) && (p.primary_type === t || p.types.includes(t));
}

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
  const typed = (t: string | null) =>
    !t || (t === 'chicken_restaurant' && GRILLED_CHICKEN_NAME.test(p.name)) ? null : TYPE_CUISINE[t] ?? null;
  let listed: string | null = typed(p.primary_type);
  if (!listed) for (const t of p.types) if ((listed = typed(t))) break;
  for (const [re, c] of (listed && NARROW_FROM[listed]) || []) if (re.test(p.name)) return c;
  if (listed === 'West African' && OTHER_AFRICAN_NAME.test(p.name)) {
    return /\b(ethiopian|eritrean|habesha)\b/i.test(p.name) ? 'Ethiopian' : null;
  }
  if (listed) return listed;
  for (const [re, c] of NAME_CUISINE) if (re.test(p.name)) return c;
  // Otherwise the plain name of its first label that says something.
  const t = [p.primary_type, ...p.types].find((x) => x && !GENERIC_TYPES.has(x) && !HIDDEN_TYPES.has(x));
  return t ? labelName(t) : null;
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

function hasType(p: Pick<Place, 'types' | 'primary_type'>, t: string): boolean {
  return p.primary_type === t || p.types.includes(t);
}

// Cuisines that usually lean on what a dietary need rules out, worst first,
// with how much each lowers that person's score.
type DietRisk = { tiers: [string[], number][]; allergy?: boolean; good?: string[] };
const SWEETS = ['Desserts', 'Bakery', 'Cakes', 'Pastries', 'Donuts', 'Ice Cream', 'Candy', 'Confectionery'];
const STARCHY = ['Pizza', 'Sandwiches', 'Deli', 'Burgers', 'Italian', 'Ramen', 'Noodles', 'Dim Sum & Dumplings', 'Brunch', 'Fried Chicken', 'Bagels', 'Juice', ...SWEETS];
const DIET_RISK: Record<string, DietRisk> = {
  'Shellfish allergy': {
    allergy: true,
    tiers: [[['Seafood', 'Sushi'], 2.5], [['Thai', 'Vietnamese', 'Malaysian', 'Filipino', 'Chinese', 'Spanish', 'Tapas', 'Cajun', 'Caribbean'], 1]],
  },
  'Nut allergy': {
    allergy: true,
    tiers: [[['Thai', 'Malaysian', 'West African', 'Indian', 'Pakistani', 'Chinese', 'Vietnamese', 'Persian', 'Turkish', ...SWEETS], 1.5]],
  },
  'Gluten-free': {
    tiers: [[['Pizza', 'Sandwiches', 'Deli', 'Burgers', 'Italian', 'Ramen', 'Noodles', 'Dim Sum & Dumplings', 'Brunch', 'Fried Chicken', 'British', 'Bagels', 'Bakery', 'Cakes', 'Pastries', 'Donuts'], 1.2], [['Chinese', 'Korean'], 0.5]],
  },
  'Dairy-free': {
    tiers: [[['Pizza', 'Italian', 'French', 'Indian', 'Pakistani', 'Brunch', 'Mexican', 'Greek', 'Ice Cream', 'Desserts', 'Bakery', 'Cakes', 'Pastries'], 1.2]],
  },
  'Egg-free': {
    tiers: [[['Brunch', 'Ramen', 'French', 'Bakery', 'Cakes', 'Pastries', 'Desserts', 'Donuts'], 1.2]],
  },
  'Low-carb': { tiers: [[STARCHY, 1]], good: ['Steakhouse', 'Seafood', 'Mediterranean', 'Greek', 'Salads', 'Korean BBQ'] },
  'Diabetic-friendly': { tiers: [[STARCHY, 1]], good: ['Steakhouse', 'Seafood', 'Mediterranean', 'Greek', 'Salads'] },
};

type PersonResult = {
  score: number;
  favorites: number;
  lean: 'healthy' | 'comfort' | null;
  spicy: boolean;
  vegFriendly: boolean;
  rated: number | null;
};

function scorePerson(person: Person, place: Place, serves: string[]): PersonResult {
  const strict = person.pickiness === 'very_picky' ? 1.5 : person.pickiness === 'not_picky' ? 0.6 : 1;
  let s = 1;
  const r: PersonResult = { score: 0, favorites: 0, lean: null, spicy: false, vegFriendly: false, rated: null };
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

  // Every matching favorite adds and every matching skip takes away:
  // +2 for the first favorite and +1 for each more; -4 for the first skip and
  // -2 for each more (times how picky the person is). No cap.
  const favs = matchCount(person.favorite_cuisines, serves);
  if (favs > 0) { s += 2 + (favs - 1); r.favorites = favs; }
  const skips = matchCount(person.skip_cuisines, serves);
  if (skips > 0) s -= (4 + 2 * (skips - 1)) * strict;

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
  const healthy = serves.some((c) => HEALTHY_CUISINES.has(c)) || place.types.some((t) => HEALTHY_TYPES.has(t));
  const comfort = serves.some((c) => COMFORT_CUISINES.has(c)) || place.types.some((t) => COMFORT_TYPES.has(t));
  if (person.lean === 'healthy') {
    if (healthy) { s += 1; r.lean = 'healthy'; } else if (comfort) s -= 0.5 * strict;
  } else if (person.lean === 'comfort') {
    if (comfort) { s += 1; r.lean = 'comfort'; } else if (healthy) s -= 0.3 * strict;
  }

  // Spice.
  const spicy = serves.some((c) => SPICY_CUISINES.has(c));
  if (spicy && person.spice === 'hot') { s += 0.5; r.spicy = true; }
  if (spicy && person.spice === 'mild') s -= 0.4 * strict;

  // Diet. Google's vegan and vegetarian labels mean the place has those
  // options, not that the whole menu is.
  const vegan = person.dietary.includes('Vegan');
  const veganListed = hasType(place, 'vegan_restaurant');
  const vegetarianListed = hasType(place, 'vegetarian_restaurant');
  if (vegan || person.dietary.includes('Vegetarian')) {
    if (confirmed.has('Vegan') || (confirmed.has('Vegetarian') && !vegan)) s += 1.2;
    else if (veganListed || (vegetarianListed && !vegan)) { s += 1.2; r.vegFriendly = true; }
    else if (vegetarianListed || place.serves_vegetarian === true) { s += 0.8; r.vegFriendly = true; }
    else if (place.serves_vegetarian === false) s -= 2.5 * strict;
    else if (serves.includes('Steakhouse') || serves.includes('BBQ')) s -= 1.5 * strict;
  }
  if (person.dietary.includes('Pescatarian') && serves.some((c) => SEAFOOD_CUISINES.has(c))) s += 0.5;
  // Other needs nobody has confirmed here count against cuisines that lean on
  // what this person can't have, using every cuisine the place counts as.
  // Allergies weigh half again as much for someone with a serious allergy.
  for (const need of person.dietary) {
    const risk = DIET_RISK[need];
    if (!risk || confirmed.has(need)) continue;
    const weight = risk.allergy && person.severe_allergy ? 1.5 : 1;
    const tier = risk.tiers.find(([list]) => serves.some((c) => list.includes(c)));
    if (tier) s -= tier[1] * weight;
    else if (risk.good && serves.some((c) => risk.good!.includes(c))) s += 0.5;
  }
  if (person.dietary.includes('Halal') && (googleListed('Halal', place) || /\bhalal\b/i.test(place.name))) s += 2;
  if (person.dietary.includes('Kosher') && (googleListed('Kosher', place) || /\bkosher\b/i.test(place.name))) s += 2;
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
  const serves = servesOf(place, cuisine);
  const cuisines = cuisinesOf(place, cuisine);
  const results = people.map((p) => ({ person: p, r: scorePerson(p, place, serves) }));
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
  for (const option of Object.keys(GOOGLE_DIET_TYPE)) {
    if (needed.has(option) && googleListed(option, place)) reasons.push(`Listed as ${NOTE_LABEL[option]} on Google`);
  }
  const rated = results.filter((x) => x.r.rated != null);
  if (rated.length === 1) reasons.push(`${rated[0].person.name} rated the food ${rated[0].r.rated} out of 5`);
  else if (rated.length > 1) reasons.push(`${joinNames(rated.map((x) => x.person.name))} rated the food 4 or 5 out of 5`);
  const fav = results.filter((x) => x.r.favorites > 0);
  if (fav.length && fav.every((x) => x.r.favorites === 1)) {
    reasons.push(`A favorite cuisine for ${joinNames(fav.map((x) => x.person.name))}`);
  } else if (fav.length) {
    reasons.push(`Favorite cuisines for ${joinNames(fav.map((x) => `${x.person.name} (${x.r.favorites})`))}`);
  }
  if (results.some((x) => x.r.vegFriendly)) {
    reasons.push(hasType(place, 'vegan_restaurant') ? 'Has vegan options, according to Google' : 'Has vegetarian options, according to Google');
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
      if (confirmedHere.has(d) || googleListed(d, place)) continue;
      if (UNCONFIRMABLE.includes(d)) needs.add(d);
      if (d === 'Vegan' && !hasType(place, 'vegan_restaurant')) needs.add(d);
      if (d === 'Vegetarian' && place.serves_vegetarian == null
        && !hasType(place, 'vegan_restaurant') && !hasType(place, 'vegetarian_restaurant')) {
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
    cuisines,
    score,
    fit: results.map((x) => ({ user_id: x.person.user_id, name: x.person.name, level: levelFor(x.r.score) })),
    reasons: reasons.slice(0, 3),
    notes,
    unconfirmed,
  };
}

// The best few, keeping the cuisines varied where the scores allow it: a
// place is passed over for variety only when every cuisine it counts as is
// already on the list.
export function pickMatches(places: Place[], people: Person[], count = 3): Match[] {
  const scored = places.map((p) => scorePlace(p, people)).sort((a, b) => b.score - a.score);
  const chosen: Match[] = [];
  const cuisines = new Set<string>();
  for (const m of scored) {
    if (chosen.length >= count) break;
    // Don't let variety pull in something far worse than the best match.
    if (chosen.length && m.score < chosen[0].score - 3) break;
    if (m.cuisines.length && m.cuisines.every((c) => cuisines.has(c))) continue;
    chosen.push(m);
    for (const c of m.cuisines) cuisines.add(c);
  }
  for (const m of scored) {
    if (chosen.length >= count) break;
    if (!chosen.includes(m)) chosen.push(m);
  }
  return chosen.sort((a, b) => b.score - a.score);
}
