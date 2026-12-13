/**
 * Local store for purchase events (auto-staples). Append-only on the device;
 * the server copy is authoritative for anything already synced, so a pull
 * replaces every synced row (which also carries a "Clear purchase history"
 * made on another device) and leaves unsynced rows to be pushed.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { PurchaseEvent } from './autoStaples';

export interface PurchaseRepository {
  getAll(): Promise<PurchaseEvent[]>;
  insert(events: PurchaseEvent[]): Promise<void>;
  markSynced(ids: string[]): Promise<void>;
  /** Replace all synced rows with `events` (stored as synced); unsynced rows stay. */
  replaceSynced(events: PurchaseEvent[]): Promise<void>;
  /** Delete events purchased before `iso`. */
  pruneBefore(iso: string): Promise<void>;
  clear(): Promise<void>;
}

type PurchaseRow = {
  id: string;
  name_key: string;
  display_name: string;
  purchased_at: string;
  synced: number;
};

export class SqlitePurchaseRepo implements PurchaseRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async getAll(): Promise<PurchaseEvent[]> {
    const rows = await this.db.getAllAsync<PurchaseRow>(
      'SELECT * FROM purchase_events ORDER BY purchased_at ASC',
    );
    return rows.map((r) => ({
      id: r.id,
      nameKey: r.name_key,
      displayName: r.display_name,
      purchasedAt: r.purchased_at,
      synced: r.synced === 1,
    }));
  }

  async insert(events: PurchaseEvent[]): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      for (const e of events) await this.insertOne(e);
    });
  }

  private async insertOne(e: PurchaseEvent): Promise<void> {
    await this.db.runAsync(
      `INSERT OR IGNORE INTO purchase_events (id, name_key, display_name, purchased_at, synced)
       VALUES (?, ?, ?, ?, ?)`,
      [e.id, e.nameKey, e.displayName, e.purchasedAt, e.synced ? 1 : 0],
    );
  }

  async markSynced(ids: string[]): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      for (const id of ids) {
        await this.db.runAsync('UPDATE purchase_events SET synced = 1 WHERE id = ?', [id]);
      }
    });
  }

  async replaceSynced(events: PurchaseEvent[]): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM purchase_events WHERE synced = 1');
      for (const e of events) {
        // An unsynced copy of the same id wins the IGNORE and is upgraded here.
        await this.insertOne({ ...e, synced: true });
        await this.db.runAsync('UPDATE purchase_events SET synced = 1 WHERE id = ?', [e.id]);
      }
    });
  }

  async pruneBefore(iso: string): Promise<void> {
    await this.db.runAsync('DELETE FROM purchase_events WHERE purchased_at < ?', [iso]);
  }

  async clear(): Promise<void> {
    await this.db.runAsync('DELETE FROM purchase_events');
  }
}

/** In-memory {@link PurchaseRepository} for tests. */
export class MemoryPurchaseRepo implements PurchaseRepository {
  private events = new Map<string, PurchaseEvent>();

  async getAll(): Promise<PurchaseEvent[]> {
    return [...this.events.values()]
      .map((e) => ({ ...e }))
      .sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt));
  }

  async insert(events: PurchaseEvent[]): Promise<void> {
    for (const e of events) if (!this.events.has(e.id)) this.events.set(e.id, { ...e });
  }

  async markSynced(ids: string[]): Promise<void> {
    for (const id of ids) {
      const e = this.events.get(id);
      if (e) e.synced = true;
    }
  }

  async replaceSynced(events: PurchaseEvent[]): Promise<void> {
    for (const [id, e] of this.events) if (e.synced) this.events.delete(id);
    for (const e of events) this.events.set(e.id, { ...e, synced: true });
  }

  async pruneBefore(iso: string): Promise<void> {
    for (const [id, e] of this.events) if (e.purchasedAt < iso) this.events.delete(id);
  }

  async clear(): Promise<void> {
    this.events.clear();
  }
}
