// send-reminders: the "rate your meal" reminders.
//
// Called three ways:
//   {"action":"due"}    by the every-minute database job (x-reminders-secret
//                       header), when at least one reminder is due.
//   {"action":"setup"}  makes the app's notification keys if there are none.
//   {"action":"test"}   by a signed-in person, to send themselves a test
//                       notification on every phone they've turned them on for.
//
// Reminders go out as a phone notification. Anyone with no phone that takes
// notifications gets an email instead, once email is set up:
//   SMTP_USER       the Gmail address that sends (Supabase > Edge Functions > Secrets)
//   SMTP_PASSWORD   a Google app password for that address
//   APP_URL         optional; defaults to the live app's address

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { bytesToB64url, sendPush, type PushSubscription, type VapidKeys } from './webpush.ts';

const APP_URL = (Deno.env.get('APP_URL') ?? 'https://restaurant-picker-beryl.vercel.app').replace(/\/$/, '');
const APP_NAME = 'Restaurant Picker';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

async function vapidKeys(create: boolean): Promise<VapidKeys | null> {
  const { data } = await admin.rpc('get_vapid_keys');
  let row = (data as { public_key: string | null; private_key: string | null }[] | null)?.[0];
  if ((!row?.public_key || !row?.private_key) && create) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
    const pub = bytesToB64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    await admin.rpc('store_vapid_keys', { p_public: pub, p_private: jwk.d });
    const again = await admin.rpc('get_vapid_keys');
    row = (again.data as typeof row[] | null)?.[0];
  }
  if (!row?.public_key || !row?.private_key) return null;
  return { publicKey: row.public_key, privateKey: row.private_key, subject: APP_URL };
}

type Sub = PushSubscription & { user_id: string };

// Sends to every phone a person has. Returns how many took it, and whether
// any failure looked temporary (worth trying again later).
async function pushToUser(userId: string, data: Record<string, unknown>, keys: VapidKeys) {
  const { data: subs } = await admin.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').eq('user_id', userId);
  let delivered = 0;
  let temporary = false;
  for (const s of (subs ?? []) as Sub[]) {
    try {
      const res = await sendPush(s, data, keys);
      if (res.status >= 200 && res.status < 300) {
        delivered++;
        await admin.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('endpoint', s.endpoint);
      } else if (res.status === 404 || res.status === 410) {
        // The phone turned notifications off, or the app was removed.
        console.log('Dropping subscription', res.status, s.user_id, res.text);
        await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      } else {
        // 403 and the rest point at our side (for example the app's keys),
        // not the phone, so the phone stays on file.
        console.error('Push failed', res.status, s.user_id, res.text);
        temporary = true;
      }
    } catch (e) {
      console.error('Push error', String(e));
      temporary = true;
    }
  }
  return { phones: subs?.length ?? 0, delivered, temporary };
}

// Loaded only when email is set up, so a mail problem can't stop notifications.
type Mailer = { sendMail: (m: Record<string, unknown>) => Promise<unknown> };
let mailer: Mailer | null | undefined;
async function getMailer() {
  if (mailer !== undefined) return mailer;
  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASSWORD');
  if (!user || !pass) return (mailer = null);
  const nodemailer = (await import('npm:nodemailer@6.9.16')).default;
  mailer = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s+/g, '') } });
  return mailer;
}

async function emailReminder(to: string, place: string, mode: string) {
  const m = await getMailer();
  if (!m) return false;
  const what = mode === 'takeout' ? 'your takeout' : 'your meal';
  const text = [
    `How was ${place}?`,
    '',
    `It takes a minute to rate ${what} while it's fresh. Open ${APP_NAME} from your Home Screen and tap "Rate your meal", or open:`,
    APP_URL,
    '',
    'Your ratings shape future picks for any table you join.',
    '',
    `You're getting this because you were at a table in ${APP_NAME} and notifications aren't turned on for your phone. Choose "No reminder" after a table decides to skip these.`,
  ].join('\n');
  await m.sendMail({ from: `${APP_NAME} <${Deno.env.get('SMTP_USER')}>`, to, subject: `How was ${place}?`, text });
  return true;
}

async function sendDue() {
  const keys = await vapidKeys(false);
  const { data, error } = await admin.rpc('claim_due_reminders', { p_limit: 25 });
  if (error) throw error;
  const rows = (data ?? []) as { table_id: string; user_id: string; email: string | null; place_name: string | null; mode: string; rated: boolean }[];
  const results: Record<string, number> = { push: 0, email: 0, none: 0, rated: 0, retry: 0 };

  for (const r of rows) {
    let sentBy: string | null = null;
    try {
      if (r.rated) {
        sentBy = 'rated';
      } else {
        const place = r.place_name ?? 'your meal';
        let temporary = false;
        if (keys) {
          const p = await pushToUser(r.user_id, {
            title: `How was ${place}?`,
            body: 'Tap to rate it while it’s fresh. It takes a minute.',
            url: `/?rate=${r.table_id}`,
            tag: `rate-${r.table_id}`,
          }, keys);
          if (p.delivered > 0) sentBy = 'push';
          temporary = p.temporary;
        }
        if (!sentBy && r.email) {
          try {
            if (await emailReminder(r.email, place, r.mode)) sentBy = 'email';
          } catch (e) {
            console.error('Email failed', String(e));
            temporary = true;
          }
        }
        if (!sentBy && !temporary) sentBy = 'none';
      }
    } catch (e) {
      console.error('Reminder failed', String(e));
    }
    await admin.rpc('finish_reminder', { p_table: r.table_id, p_user: r.user_id, p_sent_by: sentBy });
    results[sentBy ?? 'retry']++;
  }
  return results;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ ok: false, error: 'POST only' }, 405);

  const body = await req.json().catch(() => ({}));
  const action = body?.action;

  try {
    if (action === 'due' || action === 'setup') {
      const secret = req.headers.get('x-reminders-secret') ?? '';
      const { data: ok } = await admin.rpc('check_reminders_secret', { p_secret: secret });
      if (ok !== true) return reply({ ok: false, error: 'Not allowed' }, 401);
      if (action === 'setup') {
        const keys = await vapidKeys(true);
        return reply({ ok: Boolean(keys), email: Boolean(await getMailer()) });
      }
      return reply({ ok: true, sent: await sendDue() });
    }

    if (action === 'test') {
      const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: who } = await admin.auth.getUser(jwt);
      if (!who?.user) return reply({ ok: false, error: 'Sign in first' }, 401);
      const keys = await vapidKeys(false);
      if (!keys) return reply({ ok: false, error: 'Notifications aren’t set up yet.' });
      const p = await pushToUser(who.user.id, {
        title: 'Notifications are on',
        body: 'This is how your reminder to rate a meal will arrive.',
        url: '/',
        tag: 'test',
      }, keys);
      return reply({ ok: p.delivered > 0, phones: p.phones, delivered: p.delivered });
    }

    return reply({ ok: false, error: 'Unknown action' }, 400);
  } catch (e) {
    console.error('send-reminders failed', String(e));
    return reply({ ok: false, error: 'Something went wrong' }, 500);
  }
});
