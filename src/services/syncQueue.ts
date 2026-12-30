export type SyncOpType =
  | 'upsert_product'
  | 'delete_product'
  | 'create_sale'
  | 'upsert_customer'
  | 'delete_customer'
  | 'upsert_supplier'
  | 'delete_supplier'
  | 'upsert_settings';

export interface QueuedSyncOp {
  id: string;
  type: SyncOpType;
  entityId: string;
  queuedAt: number;
}

const OUTBOX_STORAGE_KEY = 'raseed_cloud_outbox_v1';

export function loadCloudOutbox(): QueuedSyncOp[] {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedSyncOp[]) : [];
  } catch {
    return [];
  }
}

export function saveCloudOutbox(ops: QueuedSyncOp[]): void {
  try {
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(ops.slice(-2000)));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Enqueues a sync mutation into the persistent local outbox.
 * Automatically deduplicates repeated updates to the same entity so only
 * the latest state is pushed when internet returns.
 */
export function enqueueSyncOp(type: SyncOpType, entityId: string): QueuedSyncOp[] {
  const current = loadCloudOutbox();
  let next: QueuedSyncOp[];

  if (type === 'upsert_settings') {
    next = current.filter((op) => op.type !== 'upsert_settings');
    next.push({ id: `op_settings_${Date.now()}`, type, entityId: 'app', queuedAt: Date.now() });
  } else if (type === 'delete_product') {
    next = current.filter(
      (op) => !((op.type === 'upsert_product' || op.type === 'delete_product') && op.entityId === entityId)
    );
    next.push({ id: `op_dp_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else if (type === 'upsert_product') {
    next = current.filter(
      (op) => !((op.type === 'upsert_product' || op.type === 'delete_product') && op.entityId === entityId)
    );
    next.push({ id: `op_up_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else if (type === 'delete_customer') {
    next = current.filter(
      (op) => !((op.type === 'upsert_customer' || op.type === 'delete_customer') && op.entityId === entityId)
    );
    next.push({ id: `op_dc_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else if (type === 'upsert_customer') {
    next = current.filter(
      (op) => !((op.type === 'upsert_customer' || op.type === 'delete_customer') && op.entityId === entityId)
    );
    next.push({ id: `op_uc_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else if (type === 'delete_supplier') {
    next = current.filter(
      (op) => !((op.type === 'upsert_supplier' || op.type === 'delete_supplier') && op.entityId === entityId)
    );
    next.push({ id: `op_dsup_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else if (type === 'upsert_supplier') {
    next = current.filter(
      (op) => !((op.type === 'upsert_supplier' || op.type === 'delete_supplier') && op.entityId === entityId)
    );
    next.push({ id: `op_usup_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() });
  } else {
    // create_sale (immutable)
    if (current.some((op) => op.type === 'create_sale' && op.entityId === entityId)) {
      return current;
    }
    next = [
      ...current,
      { id: `op_s_${entityId}_${Date.now()}`, type, entityId, queuedAt: Date.now() },
    ];
  }

  saveCloudOutbox(next);
  return next;
}

export function clearCloudOutbox(): void {
  saveCloudOutbox([]);
}
