/** Erases a deleted account's hosted data. Only billing/ can call this, over a service binding: it has no address. */
import { WorkerEntrypoint } from 'cloudflare:workers';
import type { Env } from './env';
import type { Inventory } from './inventory';

export class Purge extends WorkerEntrypoint<Env> {
  async purge(account: string) {
    // The id becomes part of a storage prefix, so an empty or odd one must never widen what is deleted
    if (!/^[\w-]+$/.test(account)) throw new Error('not an account id');
    const inventory = this.env.INVENTORY as DurableObjectNamespace<Inventory>;
    await inventory.get(inventory.idFromName(account)).purge(account);
  }
}
