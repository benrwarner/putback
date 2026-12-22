import { Rise } from './Rise';

const SAY: [string, string, string][] = [
  ['Plan me a balcony weather station.', 'It checks your drawers and reserves what you already own, so no other build counts on the same parts. You see what is left to buy.', 'reserve_parts'],
  ['Right, let’s build it.', 'The reserved parts move to the project, and it tells you which shelf and bucket to open.', 'start_build'],
  ['I’m grabbing two ESP32s.', 'The count drops and the project holds them. With a voice agent that supports MCP, you can say it and keep soldering.', 'use_part'],
  ['Where did I put the M3 screws?', 'Shelf and bucket, how many are left, and which builds have the rest. Map your shelves and it lights up the spot.', 'find_parts'],
  ['My order arrived.', 'New stock goes onto the right drawers, and new parts get one.', 'receive_shipment'],
];

export function Agent() {
  return (
    <section className="agent" id="agent">
      <Rise><h2>Just say it.</h2><p className="lede">Claude Code and other MCP agents work on the same drawers you do.</p></Rise>
      <ol>{SAY.map(([said, does, tool]) => <li key={tool}><Rise className="line"><q>{said}</q><div><p>{does}</p><code>{tool}</code></div></Rise></li>)}</ol>
    </section>
  );
}
