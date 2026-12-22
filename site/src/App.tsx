import { Demo } from './Demo';
import { Features } from './Features';
import { Hero } from './Hero';
import { Plan } from './Plan';
import { Ways } from './Ways';

const REPO = 'https://github.com/benrwarner/putback';

export function App() {
  return <>
    <header className="top"><a className="mark" href="#top">putback</a><nav><a href="#features">Features</a><a href="#demo">Demo</a><a href="#self-host">Self-host</a><a href="#cloud">Cloud</a><a className="btn" href={REPO}>GitHub</a></nav></header>
    <main id="top">
      <Hero />
      <Ways />
      <Plan />
      <Features />
      <Demo />
    </main>
    <footer>
      <p>putback is new. This is version 0.1, under the MIT licence. Ben Warner set the idea and the requirements, and AI agents (Claude) wrote the code.</p>
      <nav><a href={REPO}>Source</a><a href={`${REPO}/blob/main/docs/AGENTS.md`}>Connect an agent</a><a href={`${REPO}/blob/main/docs/CONNECTIONS.md`}>Connect other apps</a><a href={`${REPO}/issues`}>Report a problem</a></nav>
    </footer>
  </>;
}
