// Gentle nudges toward clearer preferences. These only suggest; they never
// limit picks or change scores. Measured Dec 14, 2026 on 371 real places
// from the app's searches: lists of 10 to 15 favorites matched 40 to 68% of
// places, and the 20 most common cuisines matched about 80%. So the note
// about long lists starts at 20 favorites.
import { supabase } from './supabase';

export const FAVORITES_WARN_AT = 20;
export const FAVORITES_WARNING = 'With 20 or more favorites, about 80% of nearby places can count as a favorite for you, so your picks stand out less.';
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
  return favorites >= FAVORITES_WARN_AT || skips === 0;
}

export async function knownPlaceCount(userId: string) {
  const { count, error } = await supabase.from('known_places')
    .select('place_id', { count: 'exact', head: true }).eq('user_id', userId);
  if (error) throw error;
  return count ?? 0;
}
