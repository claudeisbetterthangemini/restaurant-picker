import { useState, type FormEvent } from 'react';
import { supabase } from '../supabase';

function friendlyError(message: string) {
  const m = message.toLowerCase();
  if (m.includes('rate') || m.includes('security purposes') || m.includes('too many')) {
    return 'Too many codes asked for just now. Wait a few minutes, then try again.';
  }
  if (m.includes('expired') || m.includes('invalid') || m.includes('token')) {
    return "That code didn't work. It may have expired, so ask for a new one.";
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
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: 'email',
    });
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
            ? "No password needed. We'll email you a 6-digit code."
            : 'Type the 6-digit code from the email. It can take a minute to arrive, so check your spam folder too.'}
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
            {busy ? 'Sending…' : 'Send me a code'}
          </button>
        </form>
      ) : (
        <form className="card stack-14" onSubmit={verify}>
          {notice && <p className="muted" role="status">{notice}</p>}
          <div className="stack-6">
            <label htmlFor="code" className="label">Code</label>
            <input
              id="code"
              className="input input-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6,10}"
              maxLength={10}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy || code.length < 6}>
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
