import { useState, type ReactNode } from 'react';

import { useHealth, type HealthState } from './health.ts';

type Tone = 'ok' | 'danger' | 'muted';

const DOT: Record<Tone, string> = {
  ok: 'bg-ok',
  danger: 'bg-danger',
  muted: 'bg-muted',
};

const TEXT: Record<Tone, string> = {
  ok: 'text-ok',
  danger: 'text-danger',
  muted: 'text-muted',
};

function summary(state: HealthState): { tone: Tone; label: string } {
  if (state.kind === 'loading') return { tone: 'muted', label: 'Checking' };
  if (state.kind === 'unreachable') return { tone: 'danger', label: 'API unreachable' };
  return state.health.status === 'ok'
    ? { tone: 'ok', label: 'Operational' }
    : { tone: 'danger', label: 'Degraded' };
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
      <rect width="32" height="32" rx="7" className="fill-raised" />
      <path d="M8 11.5 16 7l8 4.5-8 4.5-8-4.5Z" className="fill-accent" />
      <path d="m8 16 8 4.5 8-4.5" fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-accent opacity-70" />
      <path d="m8 20.5 8 4.5 8-4.5" fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-accent opacity-40" />
    </svg>
  );
}

function StatusPill({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-xs font-medium">
      <span className={`size-2 rounded-full ${DOT[tone]}`} aria-hidden="true" />
      <span className={TEXT[tone]}>{label}</span>
    </span>
  );
}

function Row({ name, detail, tone, value }: { name: string; detail: string; tone: Tone; value: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{name}</p>
        <p className="mt-0.5 truncate text-xs text-muted">{detail}</p>
      </div>
      <div className={`flex shrink-0 items-center gap-2 text-sm ${TEXT[tone]}`}>
        <span className={`size-2 rounded-full ${DOT[tone]}`} aria-hidden="true" />
        {value}
      </div>
    </li>
  );
}

function rows(state: HealthState) {
  if (state.kind === 'loading') {
    return (
      <>
        <Row name="Gateway API" detail="GET /v1/health" tone="muted" value="Checking" />
        <Row name="Database" detail="PostgreSQL" tone="muted" value="Checking" />
      </>
    );
  }
  if (state.kind === 'unreachable') {
    return (
      <>
        <Row name="Gateway API" detail="GET /v1/health" tone="danger" value="No answer" />
        <Row name="Database" detail="PostgreSQL" tone="muted" value="Unknown" />
      </>
    );
  }
  const { database } = state.health.checks;
  return (
    <>
      <Row name="Gateway API" detail="GET /v1/health" tone="ok" value="Answering" />
      <Row
        name="Database"
        detail="PostgreSQL"
        tone={database.status === 'ok' ? 'ok' : 'danger'}
        value={
          database.status === 'ok'
            ? database.latency_ms === null
              ? 'Connected'
              : `Connected · ${String(database.latency_ms)} ms`
            : 'Not reachable'
        }
      />
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 1500);
    } catch {
      // Clipboard access can be denied. The command stays selectable.
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="shrink-0 rounded-md border border-line bg-raised px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink"
    >
      <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

export function App() {
  const { state, refreshing, refresh } = useHealth();
  const { tone, label } = summary(state);
  const command = `curl ${window.location.origin}/v1/health`;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Logo />
            <span className="text-sm font-semibold tracking-tight">AI Stack Studio</span>
          </div>
          <div role="status">
            <StatusPill tone={tone} label={label} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">System status</h1>
        <p className="mt-2 text-sm text-muted">
          One API in front of OpenAI, Anthropic and Google Gemini. This is what the platform reports
          about itself right now.
        </p>

        <section aria-labelledby="services" className="mt-8 rounded-xl border border-line bg-panel">
          <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
            <h2 id="services" className="text-xs font-medium tracking-wide text-muted uppercase">
              Services
            </h2>
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              className="rounded-md border border-line bg-raised px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink disabled:opacity-60"
            >
              {refreshing ? 'Checking' : 'Check again'}
            </button>
          </div>
          <ul className="divide-y divide-line">{rows(state)}</ul>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 border-t border-line px-5 py-3 text-xs text-muted">
            <div className="flex gap-2">
              <dt>Last checked</dt>
              <dd className="text-ink">
                {state.kind === 'loading' ? 'Not yet' : timeFormat.format(state.checkedAt)}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt>Build</dt>
              <dd className="font-mono text-ink">
                {state.kind === 'loaded' ? state.health.commit.slice(0, 12) : 'Unknown'}
              </dd>
            </div>
          </dl>
        </section>

        {state.kind === 'unreachable' && (
          <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm">
            The API did not answer. The page retries every 15 seconds.
          </p>
        )}

        <section aria-labelledby="terminal" className="mt-8">
          <h2 id="terminal" className="text-xs font-medium tracking-wide text-muted uppercase">
            Check from a terminal
          </h2>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
            <code className="min-w-0 overflow-x-auto font-mono text-sm whitespace-nowrap">{command}</code>
            <CopyButton text={command} />
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <p className="mx-auto max-w-3xl px-4 py-4 text-xs text-muted sm:px-6">
          Foundation build. Sign-in, projects and provider connections are not built yet.
        </p>
      </footer>
    </div>
  );
}
