// place-names: the names of places a person's own tables chose, for meals
// older than 30 days. By then the table's stored Google details have been
// trimmed back to place ids, as Google's terms ask (only place ids may be
// kept). Names are looked up fresh each time and not saved. Lookups count
// toward the same daily cap as browsing places.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const DETAILS_URL = 'https://places.googleapis.com/v1/places/';
const CACHE_TTL_MS = 29 * 24 * 3600 * 1000;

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
  try { body = await req.json(); } catch { /* empty body */ }
  const asked = Array.isArray(body.place_ids) ? (body.place_ids as unknown[]).map(String) : [];
  const want = [...new Set(asked)].filter((id) => /^[A-Za-z0-9_-]{6,300}$/.test(id)).slice(0, 20);
  if (!want.length) return reply({ ok: true, names: {} });

  // Only places this person's own tables chose.
  const { data: rows, error } = await admin.from('table_members').select('tables!inner(chosen_place_id)')
    .eq('user_id', user.id).in('tables.chosen_place_id', want).limit(200);
  if (error) { console.error('tables', error.message); return reply({ ok: false, error: 'Try again in a minute.' }); }
  // deno-lint-ignore no-explicit-any
  const allowed = [...new Set((rows ?? []).map((r: any) => String(r.tables?.chosen_place_id ?? '')).filter(Boolean))];
  const names: Record<string, string> = {};

  // Details still in the 30-day cache need no new lookup.
  if (allowed.length) {
    const { data: cached } = await admin.from('place_cache').select('place_id, name, fetched_at').in('place_id', allowed);
    for (const c of cached ?? []) {
      if (Date.now() - Date.parse(c.fetched_at) < CACHE_TTL_MS) names[c.place_id] = c.name;
    }
  }

  const key = Deno.env.get('GOOGLE_PLACES_API_KEY');
  const missing = allowed.filter((id) => !names[id] && !id.startsWith('sample-'));
  if (key && missing.length) {
    // Same daily cap as browsing: 120 Google calls in all, a third per person.
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const cap = Number(Deno.env.get('BROWSE_DAILY_CALLS') ?? '120');
    const { data: used } = await admin.from('place_searches').select('user_id, google_calls')
      .eq('kind', 'browse').eq('sample', false).gte('created_at', since).limit(5000);
    const list = (used ?? []) as { user_id: string | null; google_calls: number }[];
    const all = list.reduce((n, r) => n + (r.google_calls ?? 0), 0);
    const mine = list.filter((r) => r.user_id === user.id).reduce((n, r) => n + (r.google_calls ?? 0), 0);
    const left = Math.max(0, Math.min(cap - all, Math.ceil(cap / 3) - mine));

    let calls = 0;
    for (const id of missing.slice(0, left)) {
      calls++;
      try {
        const res = await fetch(DETAILS_URL + encodeURIComponent(id), {
          headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'displayName' },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { console.error('Places error', res.status, JSON.stringify(data).slice(0, 300)); continue; }
        const name = data?.displayName?.text;
        if (typeof name === 'string' && name.trim()) names[id] = name.trim();
      } catch (e) {
        console.error(e);
      }
    }
    if (calls) {
      await admin.from('place_searches').insert({ user_id: user.id, sample: false, google_calls: calls, kind: 'browse' });
    }
  }

  return reply({ ok: true, names });
});
