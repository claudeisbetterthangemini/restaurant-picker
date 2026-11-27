import { useState, type FormEvent } from 'react';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase } from '../supabase';

const LINK_TYPES: EmailOtpType[] = ['magiclink', 'signup', 'email', 'invite'];

// Supabase's built-in email sends a sign-in link rather than a code. A link
// tapped in Mail opens Safari, not the installed app, so the app also accepts
// the link pasted in, and signs in with the token inside it.
function tokenFromLink(text: string): { token_hash: string; type: EmailOtpType } | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const wrapped = url.searchParams.get('q') || url.searchParams.get('url');
  if (wrapped && /^https?:\/\//.test(wrapped)) {
    try { url = new URL(wrapped); } catch { /* keep the outer link */ }
  }
  const token = url.searchParams.get('token') || url.searchParams.get('token_hash');
  if (!token) return null;
  const rawType = url.searchParams.get('type') as EmailOtpType | null;
  const type = rawType && LINK_TYPES.includes(rawType) ? rawType : 'magiclink';
  return { token_hash: token, type };
}

function friendlyError(message: string) {
  const m = message.toLowerCase();
  if (m.includes('rate') || m.includes('security purposes') || m.includes('too many')) {
    return 'The app has sent as many sign-in emails as it can for now. Try again in an hour.';
  }
  if (m.includes('expired') || m.includes('invalid') || m.includes('token')) {
    return "That code didn't work. It may have been used already, expired, or been replaced by a newer email, so use the newest one or ask for a new code.";
  }
  if (m.includes('email')) return "That email address doesn't look right.";
  return 'Something went wrong. Check your connection and try again.';
}

export default function SignIn() {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (error) {
      setError(friendlyError(error.message));
      return;
    }
    setCode('');
    setStep('code');
    setNotice(`We sent a code to ${email.trim()}.`);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fromLink = tokenFromLink(code);
    const { error } = fromLink
      ? await supabase.auth.verifyOtp(fromLink)
      : await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError(friendlyError(error.message));
  }

  return (
    <main className="screen">
      <header className="stack-8">
        <p className="muted">{__APP_NAME__}</p>
        <h1 className="title">{step === 'email' ? 'Sign in' : 'Check your email'}</h1>
        <p className="muted">
          {step === 'email'
            ? "No password needed. We'll email you a sign-in code."
            : 'It can take a minute to arrive, so check your spam folder too.'}
        </p>
      </header>

      {step === 'email' ? (
        <form className="card stack-14" onSubmit={sendCode}>
          <div className="stack-6">
            <label htmlFor="email" className="label">Email</label>
            <input
              id="email"
              className="input"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy || !email.trim()}>
            {busy ? 'Sending…' : 'Email me a code'}
          </button>
        </form>
      ) : (
        <form className="card stack-14" onSubmit={verify}>
          {notice && <p className="muted" role="status">{notice}</p>}
          <div className="stack-6">
            <label htmlFor="code" className="label">Code or sign-in link</label>
            <input
              id="code"
              className="input"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
            />
            <p className="hint">
              If the email has a code, type it here. If it has a <strong>Sign in</strong> link instead, don't tap it:
              press and hold it, choose <strong>Copy Link</strong>, then paste it here.
            </p>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy || !(tokenFromLink(code) || /^\d{6,10}$/.test(code))}>
            {busy ? 'Checking…' : 'Sign in'}
          </button>
          <div className="row-between">
            <button type="button" className="link-btn" disabled={busy} onClick={() => sendCode()}>
              Send a new code
            </button>
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => { setStep('email'); setError(null); setNotice(null); }}
            >
              Use a different email
            </button>
          </div>
        </form>
      )}

      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}
