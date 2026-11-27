import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isConfigured, supabase, type Profile } from './supabase';
import SignIn from './screens/SignIn';
import Preferences from './screens/Preferences';
import Home from './screens/Home';
import InstallHint from './InstallHint';

type View = 'home' | 'preferences';

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [view, setView] = useState<View>('home');
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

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

  return (
    <>
      <Home
        name={profile?.display_name ?? ''}
        onEditPreferences={() => { setView('preferences'); window.scrollTo(0, 0); }}
        onSignOut={() => supabase.auth.signOut()}
      />
      <InstallHint />
    </>
  );
}
