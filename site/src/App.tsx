import { Agent } from './Agent';
import { Demo } from './Demo';
import { Hero } from './Hero';
import { useSmoothScroll } from './smooth';
import { Ways } from './Ways';

const REPO = 'https://github.com/benrwarner/putback';

export function App() {
  useSmoothScroll();
  return <>
    <header className="top"><a className="mark" href="#top">putback</a><nav><a href="#agent">Agent</a><a href="#demo">Demo</a><a href="#self-host">Self-host</a><a href="#cloud">Cloud</a><a className="docs" href="https://docs.putback.space/">Docs</a><a className="btn btn-ghost" href={REPO}>GitHub</a></nav></header>
    <main id="top">
      <Hero />
      <Agent />
      <Demo />
      <Ways />
    </main>
    <footer>
      <strong aria-hidden="true">putback</strong>
      <p>Version 0.1, new and MIT licensed. Ben Warner set the idea and the requirements, and AI agents (Claude) wrote the code.</p>
      <nav><a href={REPO}>Source</a><a href="https://docs.putback.space/">Documentation</a><a href="https://docs.putback.space/connect-agent/">Connect an agent</a><a href="https://docs.putback.space/connected-apps/">Connect other apps</a><a href={`${REPO}/issues`}>Report a problem</a></nav>
    </footer>
  </>;
}
