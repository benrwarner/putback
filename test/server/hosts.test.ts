import { expect, test } from 'vitest';
import { homeHost } from '../../src/server/app.js';

test('home addresses are allowed without a token, public names are not', () => {
  for (const h of ['localhost:8480', '192.168.1.5:8480', '[::1]:8480', 'server-pi', 'pi.local', 'parts.home.arpa', 'dietpi.tail1234.ts.net', 'partwall.partwall.svc.cluster.local']) expect(homeHost(h), h).toBe(true);
  for (const h of ['evil.example', 'parts.example.com:443', '1.2.3.4.evil.com', 'local.evil.com']) expect(homeHost(h), h).toBe(false);
});
