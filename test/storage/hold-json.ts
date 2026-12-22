/* Run by stores.test.ts as a second process that holds the JSON file until it is killed. */
import { InventoryService } from '../../src/core/service.js';
import { openStore } from './kinds.js';

const s = await openStore('json', {}, process.argv[2]!);
await s.init();
await new InventoryService(s).createPart({ name: 'From the other process', quantity: 1 }, { actor: 'Test' });
process.send!('ready');
setInterval(() => {}, 1000);
