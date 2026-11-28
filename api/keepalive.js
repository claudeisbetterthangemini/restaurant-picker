// Called once a day by Vercel's scheduled job (see "crons" in vercel.json).
// It asks the Supabase admin-jobs function for its daily keep-alive check,
// so the free Supabase project sees traffic every day even if its own
// database schedule stops. Nothing secret is needed or returned.

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || 'https://pjerdqcfsdlsftuuoves.supabase.co').replace(/\/$/, '');

export default async function handler(_req, res) {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/admin-jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'keepalive' }),
    });
    res.status(r.ok ? 200 : 502).json({ ok: r.ok });
  } catch {
    res.status(502).json({ ok: false });
  }
}
