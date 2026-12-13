// places-nearby: the "Places you know" screens. Lists restaurants around a
// person's areas (their ZIP codes or postcodes, any country), searches them by name or cuisine, and
// fills in the names and details of the places they've marked as tried.
//
// It asks Google only for basic details (name, type, address, location), the
// cheaper tier, and keeps them for a while so the same lists don't cost twice:
// area lists for a day, place details and ZIP code locations for 30 days.
//
// Settings (Supabase > Edge Functions > Secrets):
//   GOOGLE_PLACES_API_KEY  the Places API key. Without it, sample places.
//   BROWSE_DAILY_CALLS     optional; Google calls a day for browsing, across
//                          everyone (default 120). Each person: a third of it.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { cuisineOf, cuisinesOf } from '../find-places/scoring.ts';
import { SAMPLE_PLACES } from '../find-places/sample.ts';
import { areaKey, countryName, parseArea } from '../_shared/postcode.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const DETAILS_URL = 'https://places.googleapis.com/v1/places/';
// Basic fields only (no ratings, prices or opening hours).
const BASIC = ['id', 'displayName', 'primaryType', 'types', 'location', 'formattedAddress', 'googleMapsUri', 'businessStatus'];
const SEARCH_FIELDS = BASIC.map((f) => `places.${f}`).join(',');
const DETAIL_FIELDS = BASIC.join(',');

const AREA_RADIUS_M = 4000;
const AREA_TTL_MS = 24 * 3600 * 1000;
const DETAIL_TTL_MS = 29 * 24 * 3600 * 1000;

class UserError extends Error {}

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, 'public', any>;
type LatLng = { lat: number; lng: number };

type Cached = {
  place_id: string;
  name: string;
  primary_type: string | null;
  types: string[];
  address: string | null;
  maps_uri: string | null;
  website_uri: string | null;
  price_level: number | null;
  lat: number | null;
  lng: number | null;
  fetched_at?: string;
};

type Item = {
  place_id: string;
  name: string;
  cuisine: string | null;
  cuisines: string[];
  address: string | null;
  maps_uri: string | null;
  website_uri: string | null;
  price_level: number | null;
  distance_m: number | null;
  sample?: boolean;
};

function metersBetween(a: LatLng, b: LatLng) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
}

function nearest(p: Cached, centers: LatLng[]) {
  if (p.lat == null || p.lng == null || !centers.length) return null;
  return Math.min(...centers.map((c) => metersBetween(c, { lat: p.lat!, lng: p.lng! })));
}

function toItem(p: Cached, centers: LatLng[], sample = false): Item {
  return {
    place_id: p.place_id,
    name: p.name,
    cuisine: cuisineOf({ types: p.types ?? [], primary_type: p.primary_type, name: p.name }),
    cuisines: cuisinesOf({ types: p.types ?? [], primary_type: p.primary_type, name: p.name }),
    address: p.address,
    maps_uri: p.maps_uri,
    website_uri: p.website_uri,
    price_level: p.price_level,
    distance_m: nearest(p, centers),
    ...(sample ? { sample: true } : {}),
  };
}

function fromGoogle(p: Record<string, any>): Cached | null {
  if (!p?.id || (p.businessStatus && p.businessStatus !== 'OPERATIONAL')) return null;
  return {
    place_id: String(p.id),
    name: String(p.displayName?.text ?? 'Restaurant'),
    primary_type: p.primaryType ?? null,
    types: Array.isArray(p.types) ? p.types : [],
    address: p.formattedAddress ?? null,
    maps_uri: p.googleMapsUri ?? null,
    website_uri: null,
    price_level: null,
    lat: typeof p.location?.latitude === 'number' ? p.location.latitude : null,
    lng: typeof p.location?.longitude === 'number' ? p.location.longitude : null,
  };
}

// Sample places, spread around a made-up spot, while there's no Google key.
const SAMPLE_CENTER: LatLng = { lat: 39.95, lng: -75.16 };
const SAMPLES: Cached[] = SAMPLE_PLACES.map((p, i) => {
  const angle = (i / SAMPLE_PLACES.length) * 2 * Math.PI;
  const d = (p.distance_m ?? 1000) / 111000;
  return {
    place_id: p.place_id, name: p.name, primary_type: p.primary_type, types: p.types, address: null,
    maps_uri: null, website_uri: null, price_level: p.price_level,
    lat: SAMPLE_CENTER.lat + d * Math.sin(angle), lng: SAMPLE_CENTER.lng + (d * Math.cos(angle)) / 0.77,
  };
});

// Counts Google calls against the daily browsing cap. Each person gets a
// third of the total, so one busy phone can't use it all.
class Budget {
  used = 0;
  constructor(private admin: Admin, private userId: string, private left: number) {}
  static async load(admin: Admin, userId: string) {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const cap = Number(Deno.env.get('BROWSE_DAILY_CALLS') ?? '120');
    const { data } = await admin.from('place_searches').select('user_id, google_calls')
      .eq('kind', 'browse').eq('sample', false).gte('created_at', since).limit(5000);
    const rows = (data ?? []) as { user_id: string | null; google_calls: number }[];
    const all = rows.reduce((n, r) => n + (r.google_calls ?? 0), 0);
    const mine = rows.filter((r) => r.user_id === userId).reduce((n, r) => n + (r.google_calls ?? 0), 0);
    return new Budget(admin, userId, Math.max(0, Math.min(cap - all, Math.ceil(cap / 3) - mine)));
  }
  take(n = 1) {
    if (this.left - this.used < n) throw new UserError("Place search has hit today's limit. Try again tomorrow.");
    this.used += n;
  }
  async save() {
    if (!this.used) return;
    await this.admin.from('place_searches').insert({ user_id: this.userId, sample: false, google_calls: this.used, kind: 'browse' });
  }
}

async function google(key: string, url: string, fields: string, body?: Record<string, unknown>) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fields },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!body && (res.status === 404 || res.status === 400)) return null;
  if (!res.ok) {
    console.error('Places error', res.status, JSON.stringify(data).slice(0, 500));
    if (res.status === 429) throw new UserError("Place search has hit today's limit. Try again tomorrow.");
    throw new Error(`Places request failed (${res.status})`);
  }
  return data as Record<string, any>;
}

async function saveCache(admin: Admin, rows: Cached[]) {
  if (!rows.length) return;
  // Leave prices and websites from table searches in place.
  const plain = rows.map(({ website_uri: _w, price_level: _p, ...r }) => ({ ...r, fetched_at: new Date().toISOString() }));
  const { error } = await admin.from('place_cache').upsert(plain, { onConflict: 'place_id' });
  if (error) console.error('place_cache', error.message);
}

type Area = { country: string; code: string };

async function zipCenter(admin: Admin, key: string, area: Area, budget: Budget): Promise<LatLng | null> {
  const zip = areaKey(area);
  const { data } = await admin.from('zip_centers').select('lat, lng, fetched_at').eq('zip', zip).maybeSingle();
  if (data && Date.now() - Date.parse(data.fetched_at) < DETAIL_TTL_MS) return { lat: data.lat, lng: data.lng };
  // Postcode areas only first (so M1 is Manchester, not the motorway), then any match.
  const where = { textQuery: `${area.code}, ${countryName(area.country)}`, pageSize: 1, regionCode: area.country };
  budget.take();
  let found = await google(key, SEARCH_URL, 'places.location', { ...where, includedType: 'postal_code', strictTypeFiltering: true })
    .catch((e) => { if (e instanceof UserError) throw e; return null; });
  if (typeof found?.places?.[0]?.location?.latitude !== 'number') {
    budget.take();
    found = await google(key, SEARCH_URL, 'places.location', where);
  }
  const loc = found?.places?.[0]?.location;
  if (typeof loc?.latitude !== 'number') return null;
  const center = { lat: loc.latitude, lng: loc.longitude };
  await admin.from('zip_centers').upsert({ zip, ...center, fetched_at: new Date().toISOString() }, { onConflict: 'zip' });
  return center;
}

async function cachedPlaces(admin: Admin, ids: string[]): Promise<Map<string, Cached>> {
  const out = new Map<string, Cached>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin.from('place_cache').select('*').in('place_id', ids.slice(i, i + 200));
    for (const row of (data ?? []) as Cached[]) {
      if (row.fetched_at && Date.now() - Date.parse(row.fetched_at) < DETAIL_TTL_MS) out.set(row.place_id, row);
    }
  }
  return out;
}

// A cached list of place ids, or a fresh Google search saved for a day.
async function searchList(
  admin: Admin, key: string, cacheKey: string, budget: Budget, body: Record<string, unknown>,
): Promise<Cached[]> {
  const { data: hit } = await admin.from('area_cache').select('place_ids, fetched_at').eq('key', cacheKey).maybeSingle();
  if (hit && Date.now() - Date.parse(hit.fetched_at) < AREA_TTL_MS) {
    const cached = await cachedPlaces(admin, hit.place_ids);
    if (hit.place_ids.every((id: string) => cached.has(id))) return hit.place_ids.map((id: string) => cached.get(id)!);
  }
  budget.take();
  const found = await google(key, SEARCH_URL, SEARCH_FIELDS, body);
  const places = ((found?.places ?? []) as Record<string, any>[]).map(fromGoogle).filter((p): p is Cached => p !== null);
  await saveCache(admin, places);
  await admin.from('area_cache').upsert(
    { key: cacheKey, place_ids: places.map((p) => p.place_id), fetched_at: new Date().toISOString() },
    { onConflict: 'key' },
  );
  return places;
}

async function areaPoints(admin: Admin, key: string, zips: Area[], budget: Budget) {
  const centers: { zip: Area; center: LatLng }[] = [];
  for (const zip of zips) {
    const c = await zipCenter(admin, key, zip, budget);
    if (c) centers.push({ zip, center: c });
  }
  return centers;
}

async function areaCenters(admin: Admin, key: string | undefined, zips: Area[], budget: Budget) {
  if (!key) return zips.length ? [SAMPLE_CENTER] : [];
  return (await areaPoints(admin, key, zips, budget)).map((c) => c.center);
}

const PAD = { lat: 0.08, lng: 0.1 };
function boxAround(centers: LatLng[]) {
  return {
    low: { latitude: Math.min(...centers.map((c) => c.lat)) - PAD.lat, longitude: Math.min(...centers.map((c) => c.lng)) - PAD.lng },
    high: { latitude: Math.max(...centers.map((c) => c.lat)) + PAD.lat, longitude: Math.max(...centers.map((c) => c.lng)) + PAD.lng },
  };
}

function dedupe(items: Item[]) {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.place_id) ? false : (seen.add(i.place_id), true)));
}

const byDistance = (a: Item, b: Item) => (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9);

async function browse(admin: Admin, key: string | undefined, zips: Area[], budget: Budget): Promise<Item[]> {
  if (!zips.length) return [];
  if (!key) return SAMPLES.map((p) => toItem(p, [SAMPLE_CENTER], true)).sort(byDistance);
  const centers: LatLng[] = [];
  const found: Cached[] = [];
  for (const zip of zips) {
    const center = await zipCenter(admin, key, zip, budget);
    if (!center) continue;
    centers.push(center);
    found.push(...await searchList(admin, key, `area:${areaKey(zip)}`, budget, {
      textQuery: 'restaurants', includedType: 'restaurant', pageSize: 20, regionCode: zip.country,
      locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: AREA_RADIUS_M } },
    }));
  }
  return dedupe(found.map((p) => toItem(p, centers))).sort(byDistance);
}

async function search(admin: Admin, key: string | undefined, zips: Area[], q: string, budget: Budget): Promise<Item[]> {
  const words = q.toLowerCase();
  if (!key) {
    return SAMPLES.filter((p) => `${p.name} ${cuisinesOf({ ...p }).join(' ')}`.toLowerCase().includes(words))
      .map((p) => toItem(p, [SAMPLE_CENTER], true)).sort(byDistance);
  }
  const points = await areaPoints(admin, key, zips, budget);
  const centers = points.map((p) => p.center);
  if (!centers.length) {
    throw new UserError(zips.some((z) => z.country !== 'US')
      ? 'Add a postcode first, so the search knows where to look.'
      : 'Add a ZIP code first, so the search knows where to look.');
  }
  // Areas close together (one city, one country) are searched as one box.
  // Areas far apart, like a home abroad and one in the US, each get their own.
  const spread = boxAround(centers);
  const together = spread.high.latitude - spread.low.latitude < 2 && spread.high.longitude - spread.low.longitude < 2.5;
  const groups = together ? [points] : points.map((p) => [p]);
  const list: Cached[] = [];
  for (const group of groups) {
    list.push(...await searchList(admin, key, `q:${group.map((p) => areaKey(p.zip)).sort().join(',')}:${words}`, budget, {
      textQuery: q, includedType: 'restaurant', pageSize: 20, regionCode: group[0].zip.country,
      locationRestriction: { rectangle: boxAround(group.map((p) => p.center)) },
    }));
  }
  return dedupe(list.map((p) => toItem(p, centers))).sort(byDistance);
}

// Details for given place ids: from the cache, the samples, or Google (up to
// 20 lookups a request).
async function details(admin: Admin, key: string | undefined, ids: string[], centers: LatLng[], budget: Budget) {
  const cached = await cachedPlaces(admin, ids.filter((id) => !id.startsWith('sample-')));
  const out = new Map<string, Item>();
  const missing: string[] = [];
  for (const id of ids) {
    const sample = SAMPLES.find((s) => s.place_id === id);
    if (sample) out.set(id, toItem(sample, key ? centers : [SAMPLE_CENTER], true));
    else if (cached.has(id)) out.set(id, toItem(cached.get(id)!, centers));
    else missing.push(id);
  }
  if (key) {
    const fresh: Cached[] = [];
    for (const id of missing.slice(0, 20)) {
      if (!/^[A-Za-z0-9_-]{10,300}$/.test(id)) continue;
      // Out of today's lookups: show what's known, the rest fills in later.
      try { budget.take(); } catch { break; }
      const p = await google(key, DETAILS_URL + encodeURIComponent(id), DETAIL_FIELDS);
      const row = p ? fromGoogle({ ...p, businessStatus: 'OPERATIONAL' }) : null;
      if (row) { fresh.push(row); out.set(id, toItem(row, centers)); }
    }
    await saveCache(admin, fresh);
  }
  return out;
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

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const action = String(body.action ?? '');

  const key = Deno.env.get('GOOGLE_PLACES_API_KEY') || undefined;
  const budget = await Budget.load(admin, user.id);

  try {
    const { data: profile } = await admin.from('profiles').select('areas').eq('id', user.id).maybeSingle();
    const zips = ((profile?.areas ?? []) as string[]).map(parseArea).filter((a): a is Area => a !== null).slice(0, 5);

    if (action === 'browse') {
      const places = await browse(admin, key, zips, budget);
      return reply({ ok: true, sample: !key, places });
    }

    if (action === 'search') {
      const q = String(body.q ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (q.length < 2) return reply({ ok: false, error: 'Type at least two letters.' });
      const places = await search(admin, key, zips, q, budget);
      return reply({ ok: true, sample: !key, places });
    }

    if (action === 'known') {
      // Everything this person has marked as tried, with names and details.
      const { data: known } = await admin.from('known_places').select('place_id, food, updated_at')
        .eq('user_id', user.id).order('updated_at', { ascending: false }).limit(500);
      const ids = (known ?? []).map((k) => k.place_id as string);
      const centers = key ? await areaCenters(admin, key, zips, budget) : [SAMPLE_CENTER];
      const found = await details(admin, key, ids, centers, budget);
      const places = ids.map((id) => found.get(id)).filter(Boolean);
      return reply({ ok: true, sample: !key, places, missing: ids.length - places.length });
    }

    if (action === 'place') {
      const id = String(body.place_id ?? '').slice(0, 300);
      if (!id) return reply({ ok: false, error: 'Missing place' }, 400);
      const centers = key ? await areaCenters(admin, key, zips, budget) : [SAMPLE_CENTER];
      const found = await details(admin, key, [id], centers, budget);
      const place = found.get(id);
      if (!place) return reply({ ok: false, error: "We couldn't find that place. It may have closed." });
      return reply({ ok: true, place });
    }

    return reply({ ok: false, error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return reply({ ok: false, error: e instanceof UserError ? e.message : 'Something went wrong. Try again in a minute.' });
  } finally {
    await budget.save().catch((e) => console.error('budget', e));
  }
});
