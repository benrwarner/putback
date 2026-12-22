import { Fragment, useRef, useState } from 'react';
import { Rise } from './Rise';

const REPO = 'https://github.com/benrwarner/putback';
// Kept in pieces so a narrow screen breaks the line between options, not inside one
const RUN_PARTS = ['docker run -d', '--name putback', '-p 8480:8480', '-v putback:/data', 'ghcr.io/benrwarner/putback'];

export function Ways() {
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(RUN_PARTS.join(' ')); } catch { getSelection()?.selectAllChildren(code.current!); return; }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="ways">
      <Rise><h2>Your machine or ours.</h2></Rise>
      <div className="two">
        <Rise className="way">
          <article id="self-host">
            <header><h3>Self-hosted</h3><p><b>Free</b><span>Available now</span></p></header>
            <ul>
              <li>Your parts stay on your own disk</li>
              <li>The whole app, open source under MIT</li>
              <li>Agents connect over MCP on your network</li>
              <li>Docker, k3s, CasaOS or plain Node</li>
            </ul>
            <div className="command"><code ref={code}>{RUN_PARTS.map((s) => <Fragment key={s}><span>{s}</span> </Fragment>)}</code></div>
            <div className="row"><button type="button" className="btn btn-main js-only" onClick={copy}>{copied ? 'Copied' : 'Copy command'}</button><a className="btn" href={`${REPO}#run-it`}>Setup guide</a></div>
          </article>
        </Rise>
        <Rise className="way" delay={0.08}>
          <article id="cloud">
            <header><h3>Cloud</h3><p><b>$5<i> a month</i></b><span>Coming soon</span></p></header>
            <ul>
              <li>Cloud storage for your parts, photos and 3D files</li>
              <li>Cloud MCP: one address your agent reaches from anywhere</li>
              <li>No server to run and no tunnel to set up</li>
              <li>One plan covers both</li>
            </ul>
            <p className="note-line">Not open yet. You can self-host today, and the whole setup stays open source.</p>
            <div className="row"><a className="btn btn-main" href={REPO}>Follow along on GitHub</a></div>
          </article>
        </Rise>
      </div>
    </section>
  );
}
