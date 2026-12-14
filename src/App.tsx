import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isConfigured, supabase, type Profile } from './supabase';
import SignIn from './screens/SignIn';
import Preferences from './screens/Preferences';
import Home from './screens/Home';
import TableScreen from './screens/Table';
import Feedback from './screens/Feedback';
import Places from './screens/Places';
import PlaceDetail from './screens/PlaceDetail';
import Admin from './screens/Admin';
import Meals from './screens/Meals';
import { isAdmin as checkAdmin } from './admin';
import type { PlaceItem } from './places';
import { forgetThisPhone, pushState, rejoinThisPhone, type PushState } from './push';
import NotifyPrompt, { askForNotifications, onAskForNotifications, type AskReason } from './NotifyPrompt';
import { clearPendingCode, joinTable, pendingCode, takeCodeFromUrl } from './tables';
import InstallHint from './InstallHint';
import { setMyCountry } from './region';

type View = 'home' | 'preferences' | 'table' | 'rate' | 'places' | 'place' | 'admin' | 'meals';

// A join link (/?t=CODE) is remembered before anything else runs, so it
// survives signing in and setting preferences.
takeCodeFromUrl();

// A reminder notification opens /?rate=<table id>.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function takeRateFromUrl(): string | null {
  const url = new URL(window.location.href);
  const id = url.searchParams.get('rate');
  if (url.searchParams.has('rate')) {
    url.searchParams.delete('rate');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  return id && UUID.test(id) ? id : null;
}
const startRate = takeRateFromUrl();

// An alert from the daily check opens /?admin=1.
function takeAdminFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('admin')) return false;
  url.searchParams.delete('admin');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  return true;
}
const startAdmin = takeAdminFromUrl();

// Coming back to the app after this long counts as opening it again.
const REOPEN_AFTER_MS = 5 * 60 * 1000;
let askedThisLaunch = false;

const TABLE_KEY = 'current-table';
function savedTable() {
  try { return localStorage.getItem(TABLE_KEY); } catch { return null; }
}
function saveTable(id: string | null) {
  try { if (id) localStorage.setItem(TABLE_KEY, id); else localStorage.removeItem(TABLE_KEY); } catch { /* ignore */ }
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [tableId, setTableId] = useState<string | null>(() => savedTable());
  const [view, setView] = useState<View>(() => (startRate ? 'rate' : startAdmin ? 'admin' : savedTable() ? 'table' : 'home'));
  const [admin, setAdmin] = useState(false);
  const [rateId, setRateId] = useState<string | null>(startRate);
  const [place, setPlace] = useState<PlaceItem | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  // A phone with notifications on rejoins whoever signs in on it.
  useEffect(() => { if (userId) rejoinThisPhone(); }, [userId]);

  const [rateBack, setRateBack] = useState<'home' | 'meals'>('home');
  const openRate = useCallback((id: string) => { setRateBack('home'); setRateId(id); setView('rate'); window.scrollTo(0, 0); }, []);

  // Tapping a reminder while the app is already open.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== 'open' || typeof d.url !== 'string') return;
      const params = new URL(d.url, window.location.origin).searchParams;
      const id = params.get('rate');
      if (id && UUID.test(id)) openRate(id);
      else if (params.has('admin')) { setView('admin'); window.scrollTo(0, 0); }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [openRate]);

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setLoadError(null);
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) {
      setLoadError("We couldn't load your profile. Check your connection and try again.");
      return;
    }
    setProfile((data as Profile | null) ?? null);
  }, [userId]);

  useEffect(() => {
    setProfile(undefined);
    if (userId) loadProfile();
  }, [userId, loadProfile]);

  const ready = Boolean(userId && profile?.preferences_saved_at);

  // Ask to turn on notifications each time the app opens and each time a
  // table chooses a place, until the person ticks "Never ask me again".
  const [notify, setNotify] = useState<{ reason: AskReason; state: PushState } | null>(null);
  const askRef = useRef({ ready, never: false, view });
  askRef.current = { ready, never: Boolean(profile?.never_notify), view };
  useEffect(() => onAskForNotifications(async (reason) => {
    const now = askRef.current;
    if (!now.ready || now.never || now.view === 'preferences') return;
    const state = await pushState();
    if (state === 'on' || askRef.current.never) return;
    setNotify((cur) => (cur && reason === 'open' ? cur : { reason, state }));
  }), []);
  useEffect(() => {
    if (!ready || askedThisLaunch) return;
    askedThisLaunch = true;
    askForNotifications('open');
  }, [ready]);
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= REOPEN_AFTER_MS) askForNotifications('open');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => { if (!userId) setNotify(null); }, [userId]);
  const notifySheet = notify && session ? (
    <NotifyPrompt
      reason={notify.reason}
      state={notify.state}
      userId={session.user.id}
      onState={(state) => setNotify((cur) => (cur ? { ...cur, state } : cur))}
      onNever={() => { setProfile((p) => (p ? { ...p, never_notify: true } : p)); setNotify(null); }}
      onClose={() => setNotify(null)}
    />
  ) : null;
  // Wording, distances and money signs follow the person's country. Set
  // before anything below renders with it.
  setMyCountry(profile?.country);

  useEffect(() => {
    setAdmin(false);
    if (userId) checkAdmin().then(setAdmin).catch(() => {});
  }, [userId]);

  // Join the table from a shared link once the person is signed in and set up.
  useEffect(() => {
    if (!ready) return;
    const code = pendingCode();
    if (!code) return;
    clearPendingCode();
    joinTable(code)
      .then((id) => { saveTable(id); setTableId(id); setView('table'); setJoinError(null); })
      .catch((e: Error) => { setJoinError(`Couldn't join table ${code}: ${e.message}`); setView('home'); });
  }, [ready]);

  // Android's Back button (and a back swipe) steps back inside the app instead
  // of closing it. While a screen other than Home is open there's one extra
  // history entry; going back pops it and runs that screen's own Back.
  const goHome = () => { setView('home'); window.scrollTo(0, 0); };
  let back: (() => void) | null = null;
  let backKey = '';
  if (session && profile?.preferences_saved_at) {
    if (view === 'preferences') back = goHome;
    else if (view === 'rate' && rateId) back = () => { setRateId(null); setView(rateBack); window.scrollTo(0, 0); };
    else if (view === 'meals') back = goHome;
    else if (view === 'admin' && admin) back = goHome;
    else if (view === 'place' && place) back = () => { setView('places'); window.scrollTo(0, 0); };
    else if (view === 'places' || view === 'place') back = goHome;
    else if (view === 'table' && tableId) back = () => { saveTable(null); goHome(); };
    if (back) backKey = view;
  }
  const backRef = useRef<(() => void) | null>(null);
  backRef.current = back;
  const skipPop = useRef(false);
  useEffect(() => {
    const onPop = () => {
      if (skipPop.current) { skipPop.current = false; return; }
      backRef.current?.();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const st = window.history.state as { rpBack?: boolean } | null;
    if (backKey) {
      if (!st?.rpBack) window.history.pushState({ rpBack: true }, '');
    } else if (st?.rpBack) {
      // Back on Home by the app's own button: drop the extra entry quietly.
      skipPop.current = true;
      window.history.back();
    }
  }, [backKey]);

  if (!isConfigured) {
    return (
      <main className="screen">
        <h1 className="title">Almost ready</h1>
        <p className="muted">This copy of the app isn't connected to its database yet.</p>
      </main>
    );
  }

  if (session === undefined) return <main className="screen" aria-busy="true" />;

  if (!session) {
    return (
      <>
        <SignIn />
        <InstallHint />
      </>
    );
  }

  if (loadError) {
    return (
      <main className="screen">
        <h1 className="title">Something went wrong</h1>
        <p className="muted">{loadError}</p>
        <button className="btn btn-primary" onClick={loadProfile}>Try again</button>
      </main>
    );
  }

  if (profile === undefined) return <main className="screen" aria-busy="true" />;

  const firstTime = !profile?.preferences_saved_at;

  const page = (() => {
    if (firstTime || view === 'preferences') {
      return (
        <Preferences
          userId={session.user.id}
          profile={profile}
          firstTime={firstTime}
          onSaved={(p) => {
            setProfile(p);
            setView('home');
            window.scrollTo(0, 0);
          }}
          onCancel={firstTime ? undefined : () => { setView('home'); window.scrollTo(0, 0); }}
        />
      );
    }

    if (view === 'rate' && rateId) {
      return (
        <Feedback
          key={rateId}
          tableId={rateId}
          userId={session.user.id}
          onDone={() => { setRateId(null); setView(rateBack); window.scrollTo(0, 0); }}
        />
      );
    }

    if (view === 'meals') {
      return <Meals onRate={(id) => { openRate(id); setRateBack('meals'); }} onBack={() => { setView('home'); window.scrollTo(0, 0); }} />;
    }

    if (view === 'admin' && admin) {
      return <Admin onBack={() => { setView('home'); window.scrollTo(0, 0); }} />;
    }

    if (view === 'place' && place) {
      return (
        <PlaceDetail
          key={place.place_id}
          place={place}
          name={profile?.display_name ?? ''}
          onBack={() => { setView('places'); window.scrollTo(0, 0); }}
        />
      );
    }

    if (view === 'places' || view === 'place') {
      return (
        <Places
          userId={session.user.id}
          areas={profile?.areas ?? []}
          onAreasChange={(areas) => setProfile((p) => (p ? { ...p, areas } : p))}
          onOpenPlace={(p) => { setPlace(p); setView('place'); window.scrollTo(0, 0); }}
          onBack={() => { setView('home'); window.scrollTo(0, 0); }}
        />
      );
    }

    if (view === 'table' && tableId) {
      return (
        <TableScreen
          key={tableId}
          tableId={tableId}
          userId={session.user.id}
          onHome={() => { saveTable(null); setView('home'); window.scrollTo(0, 0); }}
          onRate={openRate}
        />
      );
    }

    return (
      <>
        <Home
          userId={session.user.id}
          name={profile?.display_name ?? ''}
          favoriteCount={profile?.favorite_cuisines?.length ?? 0}
          skipCount={profile?.skip_cuisines?.length ?? 0}
          joinError={joinError}
          onOpenTable={(id) => { saveTable(id); setTableId(id); setJoinError(null); setView('table'); window.scrollTo(0, 0); }}
          onRate={openRate}
          onEditPreferences={() => { setView('preferences'); window.scrollTo(0, 0); }}
          onPlaces={() => { setView('places'); window.scrollTo(0, 0); }}
          onMeals={() => { setView('meals'); window.scrollTo(0, 0); }}
          isAdmin={admin}
          onAdmin={() => { setView('admin'); window.scrollTo(0, 0); }}
          onSignOut={async () => { saveTable(null); setTableId(null); await forgetThisPhone(); supabase.auth.signOut(); }}
        />
        <InstallHint />
      </>
    );
  })();

  return (
    <>
      {page}
      {!firstTime && view !== 'preferences' && notifySheet}
    </>
  );
}
