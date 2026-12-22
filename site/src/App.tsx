import { Agent } from './Agent';
import { Demo } from './Demo';
import { Hero } from './Hero';
import { Nav } from './Nav';
import { useSmoothScroll } from './smooth';
import { Ways } from './Ways';

const REPO = 'https://github.com/benrwarner/putback';

export function App() {
  useSmoothScroll();
  return <>
    <Nav />
    <main id="top">
      <Hero />
      <Agent />
      <Demo />
      <Ways />
    </main>
    <footer>
      <strong aria-hidden="true">putback</strong>
      <p>Version 0.1, new and MIT licensed. Ben Warner set the idea and the requirements, and AI agents (Claude) wrote the code.</p>
      <nav><a href={REPO}>Source</a><a href="https://docs.putback.space/">Documentation</a><a href="https://docs.putback.space/connect-agent/">Connect an agent</a><a href="https://docs.putback.space/connected-apps/">Connect other apps</a><a href={`${REPO}/issues`}>Report a problem</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refunds">Cancellation and refunds</a></nav>
    </footer>
  </>;
}
