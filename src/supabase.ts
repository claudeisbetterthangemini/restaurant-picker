import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  // Always ask the server, so an iPhone never answers from a stale copy.
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
});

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
  preferences_saved_at: string | null;
};
