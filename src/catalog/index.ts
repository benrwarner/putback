import type { CatalogDef } from '../core/adapters.js';

export { Lookup, type LookupResult } from './lookup.js';
export { parseScan, type Scan } from './scan.js';

export const CATALOGS: CatalogDef[] = [
  {
    id: 'library', label: 'Offline library', description: 'Parts lists stored on this server. Works without internet.', runs: 'local', options: [],
    matches: (id) => /^C\d{2,10}$/i.test(id.trim()),
    create: async (_o, ctx) => (await import('./library.js')).createLibrary(ctx),
  },
  {
    id: 'lcsc', label: 'LCSC and JLCPCB', description: 'Look up C numbers such as C25804. No account needed.', runs: 'cloud',
    options: [{ key: 'details', label: 'Also fetch maker and photo', type: 'boolean', default: true, help: 'Asks EasyEDA as well. One extra request per part.' }],
    matches: (id) => /^C\d{2,10}$/i.test(id.trim()),
    create: async (o) => (await import('./lcsc.js')).createLcsc(o),
  },
  {
    id: 'mouser', label: 'Mouser', description: 'Needs a free Search API key. Up to 1,000 lookups a day.', runs: 'cloud',
    options: [{ key: 'apiKey', label: 'Search API key', type: 'secret', required: true, help: 'Ask for one at mouser.com/api-search. It arrives by email.' }],
    // A two or three digit maker prefix, then the part number: 603-RC0603FR-0710KL
    matches: (id) => /^\d{2,3}-\S{2,}$/.test(id.trim()) && !/-ND$/i.test(id.trim()),
    create: async (o) => (await import('./mouser.js')).createMouser(o),
  },
  {
    id: 'digikey', label: 'DigiKey', description: 'Needs a free developer app. Up to 1,000 lookups a day.', runs: 'cloud',
    options: [
      { key: 'clientId', label: 'Client ID', type: 'text', required: true, help: 'Create a production app with "Product Information V4" at developer.digikey.com.' },
      { key: 'clientSecret', label: 'Client secret', type: 'secret', required: true },
      { key: 'site', label: 'Country', type: 'text', default: 'US', placeholder: 'CA', help: 'Two letters. Decides stock and links.' },
      { key: 'currency', label: 'Currency', type: 'text', default: 'USD', placeholder: 'CAD' },
      { key: 'accountId', label: 'Account ID', type: 'text', help: 'Only if DigiKey asks for it.' },
    ],
    matches: (id) => /-ND$/i.test(id.trim()),
    create: async (o) => (await import('./digikey.js')).createDigikey(o),
  },
];
