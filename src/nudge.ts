// Gentle nudges toward clearer preferences. A favorite adds the same boost
// whether someone has 1 or 15, so a long list makes nearly every place a
// favorite and a table's results come out close. These only suggest; they
// never limit picks or change scores.
import { supabase } from './supabase';

export const FAVORITES_SOFT_MAX = 5;
export const FAVORITES_GUIDE = '3 to 5';
export const KNOWN_PLACES_GOAL = 3;
const HIDE_DAYS = 14;

export type NudgeKind = 'preferences' | 'places';

function key(kind: NudgeKind, userId: string) {
  return `nudge-hidden-${kind}-${userId}`;
}

// "Not now" hides a card on this device for two weeks.
export function nudgeHidden(kind: NudgeKind, userId: string) {
  try {
    const at = Number(localStorage.getItem(key(kind, userId)));
    return Boolean(at) && Date.now() - at < HIDE_DAYS * 86400000;
  } catch {
    return false;
  }
}

export function hideNudge(kind: NudgeKind, userId: string) {
  try { localStorage.setItem(key(kind, userId), String(Date.now())); } catch { /* private mode */ }
}

export function preferencesLookBroad(favorites: number, skips: number) {
  return favorites > FAVORITES_SOFT_MAX || skips === 0;
}

export async function knownPlaceCount(userId: string) {
  const { count, error } = await supabase.from('known_places')
    .select('place_id', { count: 'exact', head: true }).eq('user_id', userId);
  if (error) throw error;
  return count ?? 0;
}
