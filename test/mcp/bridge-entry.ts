/** Spawned by http.test.ts: the bridge as a real process. */
import { runStdioBridge } from '../../src/mcp/bridge.js';
await runStdioBridge({ url: process.env.BRIDGE_URL!, token: process.env.BRIDGE_TOKEN });
