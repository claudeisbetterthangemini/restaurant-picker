import { fnName, supabase } from './supabase';

// "Places you know": your areas, the places you've tried, and what you know
// about each one.

export type PlaceItem = {
  place_id: string;
  name: string;
  cuisine: string | null;
  // Every cuisine the place counts as, main one first.
  cuisines?: string[];
  address: string | null;
  maps_uri: string | null;
  website_uri: string | null;
  price_level: number | null;
  distance_m: number | null;
  sample?: boolean;
};

export type Known = {
  place_id: string;
  food: number | null;
  had_dine_in: boolean;
  had_takeout: boolean;
  dine_in_experience: number | null;
  takeout_experience: number | null;
  tags: string[];
  updated_at: string;
};

export type DietaryCount = { option: string; count: number; names?: string[] };
export type PlaceSummary = { menu_url: string | null; dietary: DietaryCount[] };
export type TablePlaceInfo = { place_id: string; menu_url: string | null; dietary: DietaryCount[]; my_dietary: string[] };

// Short words for each dietary option, as in "Alice confirmed gluten-free options".
const WORD: Record<string, string> = {
  'Nut allergy': 'nut-free',
  'Shellfish allergy': 'shellfish-free',
};
export function optionWord(option: string) {
  return WORD[option] ?? option.toLowerCase();
}

export const GOOD_TO_KNOW: { id: string; label: string }[] = [
  { id: 'good_for_groups', label: 'Good for groups' },
  { id: 'good_for_kids', label: 'Good for kids' },
  { id: 'quiet', label: 'Quiet' },
  { id: 'loud', label: 'Loud' },
  { id: 'clean', label: 'Clean' },
  { id: 'dirty', label: 'Dirty' },
  { id: 'good_value', label: 'Good value' },
  { id: 'pricey', label: 'Pricey' },
  { id: 'easy_parking', label: 'Easy parking' },
  { id: 'hard_to_park', label: 'Hard to park' },
];

function message(error: { message?: string } | null, fallback: string) {
  const m = error?.message ?? '';
  if (!m || /fetch|network|Failed|schema cache|function/i.test(m)) return fallback;
  return m.endsWith('.') ? m : `${m}.`;
}

async function call<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fnName('places-nearby'), { body });
  if (error) {
    let text = '';
    try { text = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* ignore */ }
    throw new Error(text || fallback);
  }
  if (!data?.ok) throw new Error(data?.error ?? fallback);
  return data as T;
}

type ListReply = { places: PlaceItem[]; sample: boolean };

export function browsePlaces() {
  return call<ListReply>({ action: 'browse' }, "We couldn't load places. Check your connection and try again.");
}

export function searchPlaces(q: string) {
  return call<ListReply>({ action: 'search', q }, "The search didn't work. Check your connection and try again.");
}

export function knownPlaceDetails() {
  return call<ListReply & { missing: number }>({ action: 'known' }, "We couldn't load your places. Try again.");
}

export async function placeDetails(placeId: string) {
  return (await call<{ place: PlaceItem }>({ action: 'place', place_id: placeId }, "We couldn't load this place. Try again.")).place;
}

// Names for places your tables chose, for meals older than 30 days.
export async function placeNames(placeIds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < placeIds.length; i += 20) {
    const { data, error } = await supabase.functions.invoke('place-names', { body: { place_ids: placeIds.slice(i, i + 20) } });
    if (error || !data?.ok) break;
    Object.assign(out, data.names ?? {});
  }
  return out;
}

export async function saveAreas(userId: string, areas: string[]) {
  const { error } = await supabase.from('profiles').update({ areas }).eq('id', userId);
  if (error) throw new Error("We couldn't save your areas. Check your connection and try again.");
}

export async function myKnownPlaces(): Promise<Known[]> {
  const { data, error } = await supabase.from('known_places')
    .select('place_id, food, had_dine_in, had_takeout, dine_in_experience, takeout_experience, tags, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw new Error("We couldn't load your places. Check your connection and try again.");
  return (data ?? []) as Known[];
}

export async function myKnownPlace(placeId: string): Promise<Known | null> {
  const { data } = await supabase.from('known_places')
    .select('place_id, food, had_dine_in, had_takeout, dine_in_experience, takeout_experience, tags, updated_at')
    .eq('place_id', placeId).maybeSingle();
  return (data as Known | null) ?? null;
}

export async function myPlaceDishes(placeId: string): Promise<{ name: string; rating: number }[]> {
  const { data } = await supabase.from('known_place_dishes').select('rating, dishes(name)').eq('place_id', placeId);
  return ((data ?? []) as unknown as { rating: number; dishes: { name: string } | null }[])
    .map((r) => ({ name: r.dishes?.name ?? '', rating: r.rating }))
    .filter((d) => d.name);
}

export async function myDietary(placeId: string): Promise<string[]> {
  const { data } = await supabase.from('place_dietary').select('option').eq('place_id', placeId);
  return ((data ?? []) as { option: string }[]).map((r) => r.option);
}

export async function setTried(placeId: string, tried: boolean, food: number | null = null) {
  const { error } = await supabase.rpc('set_tried', { p_place: placeId, p_tried: tried, p_food: food });
  if (error) throw new Error(message(error, "We couldn't save that. Check your connection and try again."));
}

export async function confirmDietary(placeId: string, options: string[]) {
  const { error } = await supabase.rpc('confirm_dietary', { p_place: placeId, p_options: options });
  if (error) throw new Error(message(error, "We couldn't save that. Check your connection and try again."));
}

export async function setMenuLink(placeId: string, url: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_menu_link', { p_place: placeId, p_url: url });
  if (error) throw new Error(message(error, "We couldn't save the link. Check your connection and try again."));
  return (data as string | null) ?? null;
}

export type KnownPlaceForm = {
  dine_in: boolean;
  takeout: boolean;
  food: number | null;
  dine_in_experience: number | null;
  takeout_experience: number | null;
  tags: string[];
  dishes: { name: string; rating: number | null }[];
  dietary: string[];
  menu: string;
};

export async function saveKnownPlace(placeId: string, f: KnownPlaceForm) {
  const { error } = await supabase.rpc('save_known_place', {
    p_place: placeId,
    p_dine_in: f.dine_in,
    p_takeout: f.takeout,
    p_food: f.food,
    p_dine_in_experience: f.dine_in ? f.dine_in_experience : null,
    p_takeout_experience: f.takeout ? f.takeout_experience : null,
    p_tags: f.tags,
    p_dishes: f.dishes.filter((d) => d.name.trim() && d.rating).map((d) => ({ name: d.name.trim(), rating: d.rating })),
    p_dietary: f.dietary,
    p_menu: f.menu.trim() || null,
  });
  if (error) throw new Error(message(error, "We couldn't save this place. Check your connection and try again."));
}

export async function placeSummary(placeId: string): Promise<PlaceSummary> {
  const { data } = await supabase.rpc('place_summary', { p_place: placeId });
  return (data as PlaceSummary | null) ?? { menu_url: null, dietary: [] };
}

export async function tablePlaceInfo(tableId: string): Promise<TablePlaceInfo[]> {
  const { data, error } = await supabase.rpc('table_place_info', { p_table: tableId });
  if (error) return [];
  return (data ?? []) as TablePlaceInfo[];
}
