/**
 * Sync purchase events with the server. Events are append-only with
 * device-generated ids, so there are no conflicts: push what the server lacks,
 * then (on a full sync) take the server's set as the truth for synced events.
 */
import { RETENTION_DAYS, type PurchaseEvent } from './autoStaples';
import type { PurchaseRepository } from './purchaseRepo';
import type { PurchaseEventDto, PurchaseSyncApi } from './types';

/** Server's per-request limit for `POST /grocery/purchases`. */
const UPLOAD_BATCH = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

function toDto(e: PurchaseEvent): PurchaseEventDto {
  return {
    id: e.id,
    name_key: e.nameKey,
    display_name: e.displayName,
    purchased_at: e.purchasedAt,
  };
}

function fromDto(d: PurchaseEventDto): PurchaseEvent {
  return {
    id: d.id,
    nameKey: d.name_key,
    displayName: d.display_name,
    purchasedAt: d.purchased_at,
    synced: true,
  };
}

/** Upload unsynced events; returns how many were sent. */
export async function pushPurchases(repo: PurchaseRepository, api: PurchaseSyncApi): Promise<number> {
  const pending = (await repo.getAll()).filter((e) => !e.synced);
  for (let i = 0; i < pending.length; i += UPLOAD_BATCH) {
    const batch = pending.slice(i, i + UPLOAD_BATCH);
    await api.uploadPurchases(batch.map(toDto));
    await repo.markSynced(batch.map((e) => e.id));
  }
  return pending.length;
}

/** Push, then replace synced events with the server's copy and prune old ones. */
export async function syncPurchases(
  repo: PurchaseRepository,
  api: PurchaseSyncApi,
  now: Date,
): Promise<void> {
  await pushPurchases(repo, api);
  await repo.replaceSynced((await api.listPurchases()).map(fromDto));
  await repo.pruneBefore(new Date(now.getTime() - RETENTION_DAYS * DAY_MS).toISOString());
}
