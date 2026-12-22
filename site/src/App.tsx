import { Agent } from './Agent';
import { Demo } from './Demo';
import { Hero } from './Hero';
import { useSmoothScroll } from './smooth';
import { Ways } from './Ways';

const REPO = 'https://github.com/benrwarner/putback';

export function App() {
  useSmoothScroll();
  return <>
    <header className="top"><a className="mark" href="#top">putback</a><nav><a href="#agent">Agent</a><a href="#demo">Demo</a><a href="#self-host">Self-host</a><a href="#cloud">Cloud</a><a className="btn btn-ghost" href={REPO}>GitHub</a></nav></header>
    <main id="top">
      <Hero />
      <Agent />
      <Demo />
      <Ways />
    </main>
    <footer>
      <strong aria-hidden="true">putback</strong>
      <p>Version 0.1, new and MIT licensed. Ben Warner set the idea and the requirements, and AI agents (Claude) wrote the code.</p>
      <nav><a href={REPO}>Source</a><a href={`${REPO}/blob/main/docs/AGENTS.md`}>Connect an agent</a><a href={`${REPO}/blob/main/docs/CONNECTIONS.md`}>Connect other apps</a><a href={`${REPO}/issues`}>Report a problem</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refunds">Cancellation and refunds</a></nav>
    </footer>
  </>;
}
