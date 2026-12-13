import type { PurchaseEvent } from './autoStaples';
import { MemoryPurchaseRepo } from './purchaseRepo';
import { pushPurchases, syncPurchases } from './purchaseSync';
import type { PurchaseEventDto, PurchaseSyncApi } from './types';

const NOW = new Date('2026-12-12T12:00:00.000Z');

function event(id: string, synced: boolean, purchasedAt = '2026-12-10T10:00:00.000Z'): PurchaseEvent {
  return { id, nameKey: 'milk', displayName: 'Milk', purchasedAt, synced };
}

/** A fake server that stores uploads by id, like the real endpoint. */
class FakeServer implements PurchaseSyncApi {
  stored = new Map<string, PurchaseEventDto>();
  uploads: number[] = [];
  failUploads = false;

  async uploadPurchases(events: PurchaseEventDto[]): Promise<number> {
    if (this.failUploads) throw new Error('offline');
    this.uploads.push(events.length);
    let accepted = 0;
    for (const e of events) {
      if (!this.stored.has(e.id)) {
        this.stored.set(e.id, e);
        accepted += 1;
      }
    }
    return accepted;
  }

  async listPurchases(): Promise<PurchaseEventDto[]> {
    return [...this.stored.values()];
  }

  async clearPurchases(): Promise<void> {
    this.stored.clear();
  }
}

describe('purchase sync', () => {
  it('pushes only unsynced events and marks them synced', async () => {
    const repo = new MemoryPurchaseRepo();
    await repo.insert([event('a', false), event('b', true)]);
    const server = new FakeServer();

    expect(await pushPurchases(repo, server)).toBe(1);
    expect([...server.stored.keys()]).toEqual(['a']);
    expect((await repo.getAll()).every((e) => e.synced)).toBe(true);
    expect(await pushPurchases(repo, server)).toBe(0);
  });

  it('uploads in batches of at most 500', async () => {
    const repo = new MemoryPurchaseRepo();
    await repo.insert(Array.from({ length: 1201 }, (_, i) => event(`e${i}`, false)));
    const server = new FakeServer();
    await pushPurchases(repo, server);
    expect(server.uploads).toEqual([500, 500, 201]);
  });

  it('keeps events unsynced when the upload fails, for the next try', async () => {
    const repo = new MemoryPurchaseRepo();
    await repo.insert([event('a', false)]);
    const server = new FakeServer();
    server.failUploads = true;
    await expect(pushPurchases(repo, server)).rejects.toThrow('offline');
    expect((await repo.getAll())[0].synced).toBe(false);
  });

  it('full sync pulls events from other devices', async () => {
    const repo = new MemoryPurchaseRepo();
    const server = new FakeServer();
    server.stored.set('other', {
      id: 'other',
      name_key: 'egg',
      display_name: 'Eggs',
      purchased_at: '2026-12-11T09:00:00.000Z',
    });
    await repo.insert([event('mine', false)]);

    await syncPurchases(repo, server, NOW);
    const ids = (await repo.getAll()).map((e) => [e.id, e.synced]);
    expect(ids).toEqual([
      ['mine', true],
      ['other', true],
    ]);
  });

  it('full sync drops synced events the server no longer has (cleared elsewhere)', async () => {
    const repo = new MemoryPurchaseRepo();
    await repo.insert([event('old', true)]);
    await syncPurchases(repo, new FakeServer(), NOW);
    expect(await repo.getAll()).toEqual([]);
  });

  it('full sync prunes events older than the retention window', async () => {
    const repo = new MemoryPurchaseRepo();
    await repo.insert([event('ancient', false, '2026-01-01T00:00:00.000Z')]);
    const server = new FakeServer();
    await syncPurchases(repo, server, NOW);
    expect(await repo.getAll()).toEqual([]);
  });
});
