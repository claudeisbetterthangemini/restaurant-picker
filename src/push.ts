import { supabase } from './supabase';

// Phone notifications for "rate your meal" reminders. On iPhone they only work
// in the app opened from the Home Screen (iOS 16.4 or later).

export type PushState =
  | 'on'            // this phone gets notifications
  | 'off'           // could be turned on with a tap
  | 'blocked'       // the person said no (change it in Settings)
  | 'needs-install' // iPhone in Safari: add to Home Screen first
  | 'unsupported';  // this browser can't do it

function isIos() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
}

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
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

// Signing out shouldn't leave this phone getting someone's reminders.
export async function forgetThisPhone() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } catch { /* ignore */ }
}
