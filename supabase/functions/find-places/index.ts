// find-places: the host's "Find places" button. Looks up open restaurants near
// the table's ZIP code or postcode (any country) with Google Places (New), plus up to two searches for the
// table's favorite cuisines, scores them against everyone's preferences, and
// saves 3 to 8 matches on the table (more for smaller tables).
//
// Settings (Supabase > Edge Functions > Secrets):
//   GOOGLE_PLACES_API_KEY  the Places API key. Until it's set, the function
//                          uses made-up sample restaurants so tables can be tested.
//   PLACES_DAILY_CAP       optional; real searches allowed per day (default 40).

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { pickMatches, type Person, type Place } from './scoring.ts';
import { SAMPLE_PLACES } from './sample.ts';
import { cleanCountry, countryName, isPostcode, postcodeWord } from '../_shared/postcode.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const PLACES_URL = 'https://places.googleapis.com/v1/places:searchText';
const PLACE_FIELDS = [
  'places.id', 'places.displayName', 'places.primaryType', 'places.types', 'places.priceLevel',
  'places.rating', 'places.userRatingCount', 'places.businessStatus',
  'places.currentOpeningHours.openNow', 'places.currentOpeningHours.nextCloseTime',
  'places.location', 'places.googleMapsUri', 'places.websiteUri', 'places.nationalPhoneNumber',
  'places.formattedAddress', 'places.dineIn', 'places.takeout', 'places.servesVegetarianFood',
].join(',');

const PRICE: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

const RADIUS_M: Record<string, number> = { walkable: 2000, short_drive: 10000, anywhere: 25000 };

class UserError extends Error {}

type LatLng = { latitude: number; longitude: number };

function metersBetween(a: LatLng, b: LatLng) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
}

async function googleSearch(key: string, fields: string, body: Record<string, unknown>) {
  const res = await fetch(PLACES_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fields },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Places error', res.status, JSON.stringify(data).slice(0, 500));
    if (res.status === 429) throw new UserError("Restaurant search has hit today's limit. Try again tomorrow.");
    throw new Error(`Places search failed (${res.status})`);
  }
  return (data.places ?? []) as Record<string, any>[];
}

// How a favorite reads in a Google search, where its name alone reads oddly.
const SEARCH_WORDS: Record<string, string> = {
  Sandwiches: 'sandwich',
  'Shawarma & Kebab': 'shawarma and kebab',
  'Dim Sum & Dumplings': 'dim sum and dumpling',
};

// Up to two cuisines to search for on their own, so a table's favorites show
// up even when Google's general "restaurants" list is short on them. Liked by
// the most people first, never one anyone at the table skips, ties shuffled
// so repeat searches try different favorites.
export function favoriteSearches(people: Person[], max = 2): string[] {
  const skipped = new Set(people.flatMap((p) => p.skip_cuisines));
  const counts = new Map<string, number>();
  for (const p of people) for (const c of p.favorite_cuisines) {
    if (!skipped.has(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([c, n]) => ({ c, n, r: Math.random() }))
    .sort((a, b) => b.n - a.n || a.r - b.r)
    .slice(0, max)
    .map((x) => x.c);
}

// deno-lint-ignore no-explicit-any
function toPlace(p: Record<string, any>, center: LatLng, now: number): Place {
  const close = p.currentOpeningHours?.nextCloseTime ? Date.parse(p.currentOpeningHours.nextCloseTime) : NaN;
  const closesIn = Number.isFinite(close) ? Math.round((close - now) / 60000) : null;
  return {
    place_id: String(p.id),
    name: String(p.displayName?.text ?? 'Restaurant'),
    types: Array.isArray(p.types) ? p.types : [],
    primary_type: p.primaryType ?? null,
    price_level: p.priceLevel && p.priceLevel in PRICE ? PRICE[p.priceLevel] : null,
    rating: typeof p.rating === 'number' ? p.rating : null,
    rating_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
    distance_m: p.location ? metersBetween(center, p.location) : null,
    closes_in_min: closesIn != null && closesIn >= 0 && closesIn <= 24 * 60 ? closesIn : null,
    serves_vegetarian: typeof p.servesVegetarianFood === 'boolean' ? p.servesVegetarianFood : null,
    dine_in: typeof p.dineIn === 'boolean' ? p.dineIn : null,
    takeout: typeof p.takeout === 'boolean' ? p.takeout : null,
    maps_uri: p.googleMapsUri ?? null,
    website_uri: p.websiteUri ?? null,
    phone: p.nationalPhoneNumber ?? null,
    address: p.formattedAddress ?? null,
    lat: typeof p.location?.latitude === 'number' ? p.location.latitude : null,
    lng: typeof p.location?.longitude === 'number' ? p.location.longitude : null,
  };
}

async function searchGoogle(
  key: string, zip: string, country: string, mode: string, people: Person[], favorites: string[],
): Promise<Place[]> {
  // 1. Where is the ZIP code or postcode?
  // Postcode areas only first, so a short UK code like M1 finds Manchester
  // and not the M1 motorway; then any match, as before.
  const where = { textQuery: `${zip}, ${countryName(country)}`, pageSize: 1, regionCode: country };
  const exact = await googleSearch(key, 'places.location,places.types', { ...where, includedType: 'postal_code', strictTypeFiltering: true })
    .catch((e) => { if (e instanceof UserError) throw e; return []; });
  const spots = exact[0]?.location ? exact : await googleSearch(key, 'places.location,places.types', where);
  const center = spots[0]?.location as LatLng | undefined;
  if (!center) throw new UserError(`We couldn't find that ${postcodeWord(country)}. Check it and try again.`);

  // 2. Open restaurants around it, as far out as the most relaxed person goes,
  // plus a search for each of the table's top favorite cuisines.
  const radius = Math.max(...people.map((p) => RADIUS_M[p.distance ?? 'short_drive'] ?? 10000), 2000);
  const area = { regionCode: country, includedType: 'restaurant', openNow: true, locationBias: { circle: { center, radius } } };
  const suffix = mode === 'takeout' ? 'restaurants with takeout' : 'restaurants';
  const [general, ...extra] = await Promise.all([
    googleSearch(key, PLACE_FIELDS, { ...area, textQuery: suffix, pageSize: 20 }),
    // A favorites search that fails just leaves the general list.
    ...favorites.map((c) => googleSearch(key, PLACE_FIELDS, { ...area, textQuery: `${SEARCH_WORDS[c] ?? c} ${suffix}`, pageSize: 10 })
      .catch((e) => { console.error('Favorite search failed', c, e); return []; })),
  ]);

  const seen = new Set<string>();
  const raw = [...general, ...extra.flat()].filter((p) => {
    const id = String(p.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const now = Date.now();
  return raw
    .filter((p) => (p.businessStatus ?? 'OPERATIONAL') === 'OPERATIONAL')
    .filter((p) => p.currentOpeningHours?.openNow !== false)
    .filter((p) => (mode === 'takeout' ? p.takeout !== false : p.dineIn !== false))
    .map((p) => toPlace(p, center, now))
    // Leave out anywhere closing within 20 minutes, and anything absurdly far.
    .filter((p) => p.closes_in_min == null || p.closes_in_min > 20)
    .filter((p) => p.distance_m == null || p.distance_m <= 40000);
}

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, 'public', any>;

async function addWhatPeopleKnow(admin: Admin, places: Place[], people: Person[]) {
  const ids = places.map((p) => p.place_id);
  if (!ids.length || !people.length) return;
  const [{ data: known }, { data: confirmed }] = await Promise.all([
    admin.from('known_places').select('user_id, place_id, food')
      .in('user_id', people.map((p) => p.user_id)).in('place_id', ids),
    admin.from('place_dietary').select('place_id, user_id, option').in('place_id', ids).limit(5000),
  ]);
  for (const k of (known ?? []) as { user_id: string; place_id: string; food: number | null }[]) {
    const person = people.find((p) => p.user_id === k.user_id);
    if (person) person.tried![k.place_id] = k.food;
  }
  const byPlace = new Map<string, Map<string, { names: string[]; count: number }>>();
  for (const c of (confirmed ?? []) as { place_id: string; user_id: string; option: string }[]) {
    const opts = byPlace.get(c.place_id) ?? new Map();
    byPlace.set(c.place_id, opts);
    const entry = opts.get(c.option) ?? { names: [], count: 0 };
    opts.set(c.option, entry);
    entry.count += 1;
    const at = people.find((p) => p.user_id === c.user_id);
    if (at) entry.names.push(at.name);
  }
  for (const p of places) {
    const opts = byPlace.get(p.place_id);
    p.confirmed = opts ? [...opts.entries()].map(([option, v]) => ({ option, ...v })) : [];
  }
}

// Kept so "Places you know" can show these places without asking Google
// again. A daily job deletes entries after 30 days.
async function cachePlaces(admin: Admin, places: Place[]) {
  const rows = places.map((p) => ({
    place_id: p.place_id, name: p.name, primary_type: p.primary_type, types: p.types, address: p.address,
    maps_uri: p.maps_uri, website_uri: p.website_uri, price_level: p.price_level, lat: p.lat ?? null, lng: p.lng ?? null,
    fetched_at: new Date().toISOString(),
  }));
  const { error } = await admin.from('place_cache').upsert(rows, { onConflict: 'place_id' });
  if (error) console.error('place_cache', error.message);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ ok: false, error: 'Use POST' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return reply({ ok: false, error: 'Sign in again, then try once more.' }, 401);

  let tableId = '';
  try {
    tableId = String((await req.json())?.table_id ?? '');
  } catch { /* handled below */ }
  if (!/^[0-9a-f-]{36}$/i.test(tableId)) return reply({ ok: false, error: 'Missing table' }, 400);

  // Claim the search so a double tap doesn't run it twice.
  const { data: claimed, error: claimError } = await admin
    .from('tables')
    .update({ status: 'searching', search_error: null })
    .eq('id', tableId)
    .eq('host_id', user.id)
    .eq('status', 'gathering')
    .select('id, zip_code, country, mode')
    .maybeSingle();
  if (claimError) {
    console.error(claimError);
    return reply({ ok: false, error: 'Something went wrong. Try again.' }, 500);
  }
  if (!claimed) return reply({ ok: false, error: 'Only the host can start the search, once.' }, 409);

  const fail = async (message: string) => {
    await admin.from('tables').update({ status: 'gathering', search_error: message }).eq('id', tableId);
    return reply({ ok: false, error: message });
  };

  try {
    const zip = String(claimed.zip_code ?? '').trim();
    const country = cleanCountry(claimed.country);
    if (!isPostcode(zip, country)) {
      return await fail(country === 'US' ? 'Add a 5-digit ZIP code first.' : 'Add a postcode first.');
    }

    const { data: members } = await admin.from('table_members').select('user_id, display_name').eq('table_id', tableId);
    const ids = (members ?? []).map((m) => m.user_id);
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, dietary, severe_allergy, favorite_cuisines, skip_cuisines, pickiness, spice, familiarity, distance, lean, budget')
      .in('id', ids);
    const people: Person[] = (members ?? []).map((m) => {
      const p: Record<string, any> = (profiles ?? []).find((x) => x.id === m.user_id) ?? {};
      return {
        user_id: m.user_id,
        name: m.display_name,
        dietary: p.dietary ?? [],
        severe_allergy: Boolean(p.severe_allergy),
        favorite_cuisines: p.favorite_cuisines ?? [],
        skip_cuisines: p.skip_cuisines ?? [],
        pickiness: p.pickiness ?? null,
        spice: p.spice ?? null,
        distance: p.distance ?? null,
        lean: p.lean ?? null,
        budget: p.budget ?? null,
        familiarity: p.familiarity ?? null,
        tried: {},
      };
    });

    const key = Deno.env.get('GOOGLE_PLACES_API_KEY');
    let places: Place[];
    if (key) {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const cap = Number(Deno.env.get('PLACES_DAILY_CAP') ?? '40');
      const { count: all } = await admin.from('place_searches').select('id', { count: 'exact', head: true })
        .eq('sample', false).eq('kind', 'table').gte('created_at', since);
      const { count: mine } = await admin.from('place_searches').select('id', { count: 'exact', head: true })
        .eq('sample', false).eq('kind', 'table').eq('user_id', user.id).gte('created_at', since);
      if ((all ?? 0) >= cap || (mine ?? 0) >= 10) {
        return await fail("Restaurant search has hit today's limit. Try again tomorrow.");
      }
      // Logged before calling Google, so failed tries count toward the cap too.
      const favorites = favoriteSearches(people);
      await admin.from('place_searches').insert({
        table_id: tableId, user_id: user.id, sample: false, google_calls: 2 + favorites.length, kind: 'table',
      });
      places = await searchGoogle(key, zip, country, claimed.mode, people, favorites);
    } else {
      await admin.from('place_searches').insert({ table_id: tableId, user_id: user.id, sample: true, google_calls: 0, kind: 'table' });
      places = SAMPLE_PLACES.filter((p) => (claimed.mode === 'takeout' ? p.takeout !== false : p.dine_in !== false));
    }

    if (!places.length) {
      return await fail(`Nothing open nearby right now. Try a different ${postcodeWord(country)}, or switch dine-in and takeout.`);
    }

    // Places you know: everyone's own ratings, and dietary options people
    // have confirmed (named only if they're at this table).
    await addWhatPeopleKnow(admin, places, people);
    if (key) await cachePlaces(admin, places);

    // Smaller tables share more likes, so they get a longer shortlist, and
    // with two or three people everyone gets three picks instead of two.
    // Someone on their own just chooses one.
    const n = people.length;
    const matchCount = n >= 5 ? 3 : n === 4 ? 4 : n === 3 ? 5 : n === 2 ? 6 : 8;
    const pickCount = n <= 1 ? 1 : n < 4 ? 3 : 2;
    const matches = pickMatches(places, people, matchCount);
    const { error: saveError } = await admin
      .from('tables')
      .update({
        status: 'picking', matches, pick_count: pickCount, sample: !key,
        searched_at: new Date().toISOString(), search_error: null,
      })
      .eq('id', tableId)
      .eq('status', 'searching');
    if (saveError) throw saveError;

    return reply({ ok: true, count: matches.length, sample: !key });
  } catch (e) {
    console.error(e);
    return await fail(e instanceof UserError ? e.message : 'The restaurant search failed. Try again in a minute.');
  }
});
