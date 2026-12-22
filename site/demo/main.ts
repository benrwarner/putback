import { start } from './server';

await start();
if (!localStorage.getItem('putback-theme')) localStorage.setItem('putback-theme', 'light');
await import('../../web/src/main');
const { listen } = await import('./agent');
listen();
