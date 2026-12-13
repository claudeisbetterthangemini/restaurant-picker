import { supabase } from './supabase';
import { isIos, isStandalone } from './install';

// Phone notifications for "rate your meal" reminders. On iPhone they only work
// in the app opened from the Home Screen (iOS 16.4 or later). On Android they
// work in Chrome and in the installed app.

export type PushState =
  | 'on'            // this phone gets notifications
  | 'off'           // could be turned on with a tap
  | 'blocked'       // the person said no (change it in Settings)
  | 'needs-install' // iPhone in Safari: add to Home Screen first
  | 'unsupported';  // this browser can't do it

export { isStandalone };

// Screens that show whether this phone gets notifications listen here, so
// turning them on in one place updates the others straight away.
const changeListeners = new Set<(s: PushState) => void>();
export function onPushChange(cb: (s: PushState) => void) {
  changeListeners.add(cb);
  return () => { changeListeners.delete(cb); };
}
function announce(s: PushState) {
  changeListeners.forEach((cb) => cb(s));
  return s;
}

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return 'off';
    await saveSubscription(sub); // keeps the server's copy fresh and on this account
    return 'on';
  } catch {
    return 'off';
  }
}

function keyBytes(b64url: string) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys?.p256dh ?? '', p_auth: json.keys?.auth ?? '',
  });
  if (error) throw new Error("We couldn't save notifications for this phone. Try again.");
}

// Must be called straight from a tap: iPhones only ask for permission then.
export async function turnOnPush(): Promise<PushState> {
  return announce(await askAndSubscribe());
}

async function askAndSubscribe(): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off';

  const { data: key, error } = await supabase.rpc('push_public_key');
  if (error || !key) throw new Error("Notifications aren't ready yet. Try again in a minute.");

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // A subscription made with another key won't work; replace it.
    const old = sub.options.applicationServerKey;
    const oldKey = old ? btoa(String.fromCharCode(...new Uint8Array(old))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';
    if (oldKey && oldKey !== key) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key as string) });
  await saveSubscription(sub);
  return 'on';
}

export async function sendTestNotification() {
  const { data, error } = await supabase.functions.invoke('send-reminders', { body: { action: 'test' } });
  if (error) throw new Error("We couldn't send a test. Check your connection and try again.");
  if (!data?.ok) throw new Error(data?.error ?? "The test didn't reach this phone. Try turning notifications on again.");
}

// True when this phone currently has notifications on. Unlike pushState it
// doesn't touch the server, so it's safe to call before signing out.
export async function phoneHasPush(): Promise<boolean> {
  try {
    if (!supported() || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(await reg?.pushManager.getSubscription());
  } catch {
    return false;
  }
}

// Signing out takes this phone off the account, so it gets no reminders
// while nobody is signed in. The phone keeps its notification sign-up, and
// the next sign-in puts it back on file with no tap (see rejoinThisPhone).
export async function forgetThisPhone() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint });
  } catch { /* ignore */ }
}

// After signing in, a phone that already has notifications on goes straight
// back on file for whoever signed in.
export async function rejoinThisPhone() {
  if (await phoneHasPush()) await pushState().catch(() => {});
}
