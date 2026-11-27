type Props = {
  name: string;
  onEditPreferences: () => void;
  onSignOut: () => void;
};

export default function Home({ name, onEditPreferences, onSignOut }: Props) {
  return (
    <main className="screen">
      <header className="stack-8">
        {name && <p className="muted">Hi, {name}</p>}
        <h1 className="title title-lg">Who's eating?</h1>
      </header>

      <section className="card card-green stack-14" aria-labelledby="start-h">
        <h2 id="start-h" className="card-title">Start a table</h2>
        <p className="on-green">You pick the area, then share a code so the others can sit down.</p>
        <button className="btn btn-primary" disabled aria-describedby="soon-start">Start a table</button>
        <p id="soon-start" className="soon on-green">Tables are coming in the next update.</p>
      </section>

      <section className="card stack-14" aria-labelledby="join-h">
        <h2 id="join-h" className="card-title">Join a table</h2>
        <div className="stack-6">
          <label htmlFor="table-code" className="label">Table code</label>
          <div className="row-8">
            <input
              id="table-code"
              className="input input-code grow"
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={6}
              disabled
            />
            <button className="btn btn-dark" disabled>Join</button>
          </div>
        </div>
        <p className="muted">Or tap the link someone sent you. Joining arrives with tables in the next update.</p>
      </section>

      <nav className="footer-links" aria-label="More">
        <span className="soon-link">Places you know (coming later)</span>
        <button className="link-btn link-strong" onClick={onEditPreferences}>Edit my preferences</button>
        <button className="link-btn" onClick={onSignOut}>Sign out</button>
      </nav>
    </main>
  );
}
