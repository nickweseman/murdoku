import { useEffect, useState } from 'react';
import { checkHealth, type Health } from './lib/health.ts';

function StatusLine({ label, ok }: { label: string; ok: boolean }) {
  return (
    <li className="flex justify-between gap-6 py-2">
      <span>{label}</span>
      <strong style={{ color: ok ? 'var(--ok)' : 'var(--problem)' }}>
        {ok ? 'Working' : 'Not working'}
      </strong>
    </li>
  );
}

function Status({ health }: { health: Health }) {
  switch (health.state) {
    case 'checking':
      return <p>Checking the server…</p>;
    case 'signed-out':
      return (
        <p>
          Your sign-in has expired.{' '}
          <button className="underline" onClick={() => window.location.reload()}>
            Sign in again
          </button>
        </p>
      );
    case 'unavailable':
      return <p>The server can’t be reached or isn’t set up yet.</p>;
    case 'ready':
      return (
        <ul className="m-0 list-none divide-y divide-(--border) p-0">
          <StatusLine label="Sign-in" ok />
          <StatusLine label="Puzzle database" ok={health.database} />
          <StatusLine label="Picture storage" ok={health.pictures} />
        </ul>
      );
  }
}

export function App() {
  const [health, setHealth] = useState<Health>({ state: 'checking' });

  useEffect(() => {
    void checkHealth().then(setHealth);
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 py-10">
      <main className="flex-1">
        <h1 className="mb-2 text-3xl font-bold">Murdoku Board</h1>
        <p className="mb-6 text-(--text-muted)">The board builder arrives in Phase 1.</p>
        <section
          aria-live="polite"
          className="rounded-lg border border-(--border) bg-(--surface) px-5 py-3"
        >
          <Status health={health} />
        </section>
      </main>
      <footer className="no-print pt-8 text-sm text-(--text-muted)">Build {__BUILD_SHA__}</footer>
    </div>
  );
}
