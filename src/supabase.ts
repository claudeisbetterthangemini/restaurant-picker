import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  // Always ask the server, so an iPhone never answers from a stale copy.
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
});

// While the international version is being tried out, test copies of the
// app (anything but the live address) use test copies of the search
// functions, so the live app keeps the old ones until it's switched over.
const LIVE_HOST = 'restaurant-picker-beryl.vercel.app';
export function fnName(name: 'find-places' | 'places-nearby') {
  return typeof location !== 'undefined' && location.hostname === LIVE_HOST ? name : `${name}-test`;
}

export type Profile = {
  id: string;
  display_name: string | null;
  dietary: string[];
  severe_allergy: boolean;
  favorite_cuisines: string[];
  skip_cuisines: string[];
  pickiness: string | null;
  spice: string | null;
  familiarity: string | null;
  distance: string | null;
  lean: string | null;
  budget: number | null;
  areas?: string[];
  // ISO country code, or null to go by the phone's setting.
  country?: string | null;
  preferences_saved_at: string | null;
  // Ticked "Never ask me again" on the prompt to turn on notifications.
  never_notify?: boolean;
};
