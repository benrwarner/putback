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
    <section className="ways" id="pricing">
      <Rise><h2>Your shelf or ours.</h2></Rise>
      <div className="halves">
        <article id="self-host" className="half is-own">
          <header><h3>Self-hosted</h3><p><b>Free</b><span>available now</span></p></header>
          <p>The whole app on a machine you own. MIT licence, your parts on your disk, agents over MCP on your network.</p>
          <div className="command"><code ref={code}>{RUN_PARTS.map((s) => <Fragment key={s}><span>{s}</span> </Fragment>)}</code></div>
          <div className="row"><button type="button" className="btn btn-tape js-only" onClick={copy}>{copied ? 'Copied' : 'Copy command'}</button><a className="btn" href="https://docs.putback.space/install/">Setup guide</a></div>
        </article>
        <article id="cloud" className="half is-cloud">
          <header><h3>Cloud</h3><p><b>$5</b><span>a month, coming soon</span></p></header>
          <p>Cloud storage and cloud MCP in one plan. Your agent gets one address that works from anywhere, with no server or tunnel to set up.</p>
          <p className="command">Not open yet. The same app is yours to host today, and it stays open source.</p>
          <div className="row"><a className="btn btn-tape" href={REPO}>Follow along on GitHub</a></div>
        </article>
      </div>
    </section>
  );
}
