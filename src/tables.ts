import { fnName, supabase } from './supabase';
import { distanceText, myCountry, priceText as priceIn } from './region';

export type Fit = { user_id: string; name: string; level: 'great' | 'okay' | 'stretch' };

export type Match = {
  place_id: string;
  name: string;
  cuisine: string | null;
  // Every cuisine the place counts as, main one first (newer searches).
  cuisines?: string[];
  price_level: number | null;
  rating: number | null;
  rating_count: number | null;
  distance_m: number | null;
  closes_in_min: number | null;
  maps_uri: string | null;
  website_uri: string | null;
  phone: string | null;
  address: string | null;
  score: number;
  fit: Fit[];
  reasons: string[];
  notes: string[];
  // Dietary needs at the table nobody has confirmed here (option names).
  unconfirmed?: string[];
  // Google's place types, saved with the match.
  types?: string[];
  primary_type?: string | null;
};

// Dietary needs Google confirms with a place type (same list as the search's
// scoring). Checked here too, so tables searched before Google's listing
// counted stop asking about it.
const GOOGLE_DIET_TYPE: Record<string, string> = {
  Halal: 'halal_restaurant',
  Kosher: 'kosher_restaurant',
};

export function googleListed(option: string, m: Pick<Match, 'types' | 'primary_type'>): boolean {
  const t = GOOGLE_DIET_TYPE[option];
  return Boolean(t) && (m.primary_type === t || (m.types ?? []).includes(t));
}

export type TableStatus = 'gathering' | 'searching' | 'picking' | 'decided';
export type Mode = 'dine_in' | 'takeout';

export type TableRow = {
  id: string;
  code: string;
  host_id: string;
  active: boolean;
  status: TableStatus;
  zip_code: string | null;
  // Where the table is eating; decides the ZIP code / postcode wording.
  country?: string | null;
  mode: Mode;
  matches: Match[] | null;
  pick_count: number;
  sample: boolean;
  search_error: string | null;
  chosen_place_id: string | null;
  searched_at: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Member = {
  table_id: string;
  user_id: string;
  display_name: string;
  first_pick: string | null;
  second_pick: string | null;
  third_pick: string | null;
  joined_at: string;
};

export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function cleanCode(raw: string) {
  return raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function joinLink(code: string) {
  return `${window.location.origin}/?t=${encodeURIComponent(code)}`;
}

// A code from a shared link waits here until the person has signed in.
const PENDING_KEY = 'pending-table-code';

export function takeCodeFromUrl() {
  const url = new URL(window.location.href);
  const code = cleanCode(url.searchParams.get('t') ?? '');
  if (url.searchParams.has('t')) {
    url.searchParams.delete('t');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  if (code.length === 4) {
    try { localStorage.setItem(PENDING_KEY, code); } catch { /* ignore */ }
  }
}

export function pendingCode(): string | null {
  try { return localStorage.getItem(PENDING_KEY); } catch { return null; }
}

export function clearPendingCode() {
  try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

function message(error: { message?: string } | null, fallback: string) {
  const m = error?.message ?? '';
  if (!m || /fetch|network|Failed/i.test(m)) return fallback;
  return m.endsWith('.') ? m : `${m}.`;
}

export async function createTable(): Promise<TableRow> {
  const { data, error } = await supabase.rpc('create_table');
  if (error || !data) throw new Error(message(error, "We couldn't start a table. Check your connection and try again."));
  return data as TableRow;
}

export async function joinTable(code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_table', { p_code: code });
  if (error || !data) throw new Error(message(error, "We couldn't join that table. Check your connection and try again."));
  return data as string;
}

export async function setSetup(tableId: string, zip: string, mode: Mode, country: string) {
  const { error } = await supabase.rpc('set_table_setup', { p_table: tableId, p_zip_code: zip, p_mode: mode, p_country: country });
  if (error) throw new Error(message(error, "We couldn't save that. Try again."));
}

export async function findPlaces(tableId: string) {
  const { data, error } = await supabase.functions.invoke(fnName('find-places'), { body: { table_id: tableId } });
  if (error) {
    let text = '';
    try { text = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* ignore */ }
    throw new Error(text || 'The restaurant search failed. Check your connection and try again.');
  }
  if (!data?.ok) throw new Error(data?.error ?? 'The restaurant search failed. Try again.');
}

export async function setPicks(tableId: string, picks: string[]) {
  const { error } = await supabase.rpc('set_picks', {
    p_table: tableId, p_first: picks[0] ?? null, p_second: picks[1] ?? null, p_third: picks[2] ?? null,
  });
  if (error) throw new Error(message(error, "We couldn't save your pick. Try again."));
}

export async function decideNow(tableId: string) {
  const { error } = await supabase.rpc('decide_now', { p_table: tableId });
  if (error) throw new Error(message(error, "We couldn't settle it. Try again."));
}

export async function resetSearch(tableId: string) {
  const { error } = await supabase.rpc('reset_search', { p_table: tableId });
  if (error) throw new Error(message(error, "We couldn't go back. Try again."));
}

export async function loadTable(tableId: string): Promise<{ table: TableRow; members: Member[] } | null> {
  const [t, m] = await Promise.all([
    supabase.from('tables').select('*').eq('id', tableId).maybeSingle(),
    supabase.from('table_members').select('*').eq('table_id', tableId).order('joined_at'),
  ]);
  if (t.error || m.error) throw new Error('load');
  if (!t.data) return null;
  return { table: t.data as TableRow, members: (m.data ?? []) as Member[] };
}

// The newest active table this person is at, so Home can offer to go back.
export async function openTableFor(userId: string): Promise<TableRow | null> {
  const { data } = await supabase
    .from('table_members')
    .select('joined_at, tables!inner(*)')
    .eq('user_id', userId)
    .eq('tables.active', true)
    .order('joined_at', { ascending: false })
    .limit(1);
  const row = data?.[0] as { tables: TableRow } | undefined;
  return row?.tables ?? null;
}

// Calls onChange whenever the table or anyone at it changes. Also reloads
// when the phone wakes the app, since iPhones drop live connections in the
// background.
export function watchTable(tableId: string, onChange: () => void) {
  const channel = supabase
    .channel(`table-${tableId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: `id=eq.${tableId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'table_members', filter: `table_id=eq.${tableId}` }, onChange)
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') onChange();
    });
  const wake = () => { if (document.visibilityState === 'visible') onChange(); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  return () => {
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('focus', wake);
    supabase.removeChannel(channel);
  };
}

// Distances in the viewer's own units (miles in the US and UK, km elsewhere).
export function milesText(m: number | null) {
  return distanceText(m, myCountry());
}

// Price levels in the money sign of the country the place is in.
export function priceText(level: number | null, country?: string | null) {
  return priceIn(level, country ?? myCountry());
}

export function metaLine(m: Match, mode?: Mode, country?: string | null) {
  const parts = [
    mode ? (mode === 'takeout' ? 'Takeout' : 'Dine-in') : null,
    m.cuisines?.length ? m.cuisines.join(', ') : m.cuisine ?? 'Restaurant',
    priceText(m.price_level, country),
    milesText(m.distance_m),
    m.closes_in_min != null && m.closes_in_min <= 90 ? `Closes in ${m.closes_in_min} min` : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

export function ratingLine(m: Match) {
  if (m.rating == null) return 'No Google rating yet';
  const count = m.rating_count ? ` from ${m.rating_count.toLocaleString()} reviews` : '';
  return `Google ${m.rating.toFixed(1)}${count}`;
}

export function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// "Shown in no particular order": a stable shuffle per table, so the best
// match isn't always on top but everyone sees the same order.
export function displayOrder(tableId: string, matches: Match[]) {
  const h = (s: string) => {
    let x = 2166136261;
    for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return x >>> 0;
  };
  return [...matches].sort((a, b) => h(tableId + a.place_id) - h(tableId + b.place_id));
}

// Each person's picks, in order, with the empty ones left off.
export function memberPicks(m: Member | undefined) {
  if (!m) return [];
  const out: string[] = [];
  for (const id of [m.first_pick, m.second_pick, m.third_pick]) {
    if (!id) break;
    out.push(id);
  }
  return out;
}

// With two picks each a 1st pick is 2 points and a 2nd 1; with three picks
// each it's 3, 2 and 1. The server works out the winner the same way.
export function tally(matches: Match[], members: Member[], pickCount: number) {
  return matches
    .map((m) => ({
      match: m,
      points: members.reduce((sum, p) => {
        const at = memberPicks(p).indexOf(m.place_id);
        return sum + (at < 0 ? 0 : Math.max(pickCount - at, 0));
      }, 0),
    }))
    .sort((a, b) => b.points - a.points || b.match.score - a.match.score);
}

export const ORDINAL = ['1st', '2nd', '3rd'];
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export function numberWord(n: number) {
  return NUMBER_WORDS[n] ?? String(n);
}
