import { normalizeCurrencySymbol } from '@/lib/dateUtils';
import { db } from '@/db/dexie';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { SectionFilter, SyncEntity, SyncQueueItem } from '@/types/database';

export interface SyncResult {
  synced: number;
  failed: number;
  pendingRemaining: number;
}

let isFlushing = false;
let rerunFlushRequested = false;

/**
 * Adds a mutation to the persistent Dexie sync queue with a unique UUID client_sync_id
 * so retries and reconnects never create duplicate rows in PostgreSQL.
 */
export async function enqueueSyncAction(
  entity: SyncEntity,
  client_sync_id: string,
  payload: Record<string, unknown>
): Promise<void> {
  await db.syncQueue.put({
    client_sync_id,
    entity,
    payload,
    status: 'pending',
    retries: 0,
    last_error: null,
    created_at: new Date().toISOString(),
  });
}

/**
 * Flushes all pending / failed actions in Dexie syncQueue to Supabase using
 * duplicate-safe upsert on `client_sync_id` or idempotent Postgres RPCs.
 */
export async function flushSyncQueue(): Promise<SyncResult> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) {
    const pendingRemaining = await db.syncQueue.where('status').anyOf(['pending', 'failed']).count();
    return { synced: 0, failed: 0, pendingRemaining };
  }

  if (isFlushing) {
    rerunFlushRequested = true;
    const pendingRemaining = await db.syncQueue.where('status').anyOf(['pending', 'failed']).count();
    return { synced: 0, failed: 0, pendingRemaining };
  }

  isFlushing = true;
  rerunFlushRequested = false;
  let synced = 0;
  let failed = 0;

  try {
    do {
      rerunFlushRequested = false;
      const items = await db.syncQueue
        .where('status')
        .anyOf(['pending', 'failed'])
        .sortBy('created_at');

      for (const item of items) {
        try {
          await pushQueueItemToSupabase(item);
          await db.syncQueue.update(item.id!, {
            status: 'synced',
            last_error: null,
            synced_at: new Date().toISOString(),
          });

          if (item.entity === 'attendance') {
            const attId = String(item.payload.id || '');
            if (attId) {
              await db.attendance.update(attId, { synced: true });
            }
          }
          synced++;
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Sync failed';
          await db.syncQueue.update(item.id!, {
            status: 'failed',
            retries: (item.retries || 0) + 1,
            last_error: message,
          });
          failed++;
        }
      }
    } while (rerunFlushRequested && navigator.onLine);

    // Prune synced items older than 24h
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const oldSynced = await db.syncQueue
      .where('status')
      .equals('synced')
      .filter((x) => Boolean(x.synced_at && x.synced_at < cutoff))
      .primaryKeys();
    if (oldSynced.length > 0) {
      await db.syncQueue.bulkDelete(oldSynced);
    }

    const pendingRemaining = await db.syncQueue.where('status').anyOf(['pending', 'failed']).count();
    return { synced, failed, pendingRemaining };
  } finally {
    isFlushing = false;
  }
}

async function pushQueueItemToSupabase(item: SyncQueueItem): Promise<void> {
  if (!supabase) return;
  const p = item.payload;

  switch (item.entity) {
    case 'attendance': {
      const { error } = await supabase.from('attendance').upsert(
        {
          id: p.id,
          member_id: p.member_id,
          section: p.section,
          check_in_date: p.check_in_date,
          checked_in_at: p.checked_in_at,
          marked_by: p.marked_by || null,
          status_snapshot: p.status_snapshot,
          due_snapshot: p.due_snapshot ?? 0,
          client_sync_id: item.client_sync_id,
        },
        { onConflict: 'client_sync_id' }
      );
      if (error) throw error;
      return;
    }

    case 'member': {
      const { error } = await supabase.from('members').upsert(
        {
          id: p.id,
          member_code: p.member_code,
          section: p.section,
          full_name: p.full_name,
          father_name: p.father_name || null,
          phone: p.phone || null,
          email: p.email || null,
          gender: p.gender || 'male',
          dob: p.dob || null,
          address: p.address || null,
          emergency_contact: p.emergency_contact || null,
          photo_url: p.photo_url || null,
          status: p.status,
          current_plan_id: p.current_plan_id || null,
          plan_name: p.plan_name || null,
          join_date: p.join_date || null,
          start_date: p.start_date,
          end_date: p.end_date,
          frozen_at: p.frozen_at || null,
          frozen_days: p.frozen_days ?? 0,
          freeze_reason: p.freeze_reason || null,
          monthly_fee: p.monthly_fee ?? null,
          payment_status: p.payment_status || null,
          total_fee: p.total_fee ?? 0,
          paid_amount: p.paid_amount ?? 0,
          due_amount: p.due_amount ?? 0,
          has_pt_addon: Boolean(p.has_pt_addon),
          notes: p.notes || null,
          client_sync_id: item.client_sync_id,
        },
        { onConflict: 'client_sync_id' }
      );
      if (error) throw error;
      return;
    }

    case 'payment': {
      const { error } = await supabase.from('payments').upsert(
        {
          id: p.id,
          receipt_no: p.receipt_no,
          member_id: p.member_id,
          section: p.section,
          plan_id: p.plan_id || null,
          plan_name: p.plan_name || null,
          plan_fee: p.plan_fee ?? 0,
          admission_fee: p.admission_fee ?? 0,
          pt_addon_fee: p.pt_addon_fee ?? 0,
          discount: p.discount ?? 0,
          net_amount: p.net_amount ?? 0,
          amount_paid: p.amount_paid ?? 0,
          due_after: p.due_after ?? 0,
          payment_method: p.payment_method || 'cash',
          notes: p.notes || null,
          collected_by: p.collected_by || null,
          paid_at: p.paid_at,
          client_sync_id: item.client_sync_id,
        },
        { onConflict: 'client_sync_id' }
      );
      if (error) throw error;
      return;
    }

    case 'freeze': {
      const { error } = await supabase.rpc('freeze_member', {
        p_member_id: p.member_id,
        p_reason: p.reason || 'Member Hold Request',
        p_client_sync_id: item.client_sync_id,
      });
      if (error) throw error;
      return;
    }

    case 'unfreeze': {
      const { error } = await supabase.rpc('unfreeze_member', {
        p_member_id: p.member_id,
        p_client_sync_id: item.client_sync_id,
      });
      if (error) throw error;
      return;
    }

    case 'pos_sale': {
      const { error } = await supabase.rpc('record_pos_sale', {
        p_receipt_no: p.receipt_no,
        p_section: p.section,
        p_member_id: p.member_id || null,
        p_customer_name: p.customer_name || 'Walk-in Customer',
        p_items: p.items,
        p_subtotal: p.subtotal,
        p_discount: p.discount,
        p_total_amount: p.total_amount,
        p_payment_method: p.payment_method,
        p_client_sync_id: item.client_sync_id,
      });
      if (error) throw error;
      return;
    }

    case 'expense': {
      const { error } = await supabase.from('expenses').upsert(
        {
          id: p.id,
          section: p.section,
          category: p.category,
          title: p.title,
          amount: p.amount,
          expense_date: p.expense_date,
          payment_method: p.payment_method,
          notes: p.notes || null,
          recorded_by: p.recorded_by || null,
          client_sync_id: item.client_sync_id,
        },
        { onConflict: 'client_sync_id' }
      );
      if (error) throw error;
      return;
    }

    case 'locker': {
      const { error } = await supabase.from('lockers').upsert(
        {
          id: p.id,
          locker_number: p.locker_number,
          section: p.section,
          status: p.status,
          member_id: p.member_id || null,
          monthly_fee: p.monthly_fee ?? 500,
          assigned_at: p.assigned_at || null,
          expires_at: p.expires_at || null,
          notes: p.notes || null,
        },
        { onConflict: 'id' }
      );
      if (error) throw error;
      return;
    }
  }
}

/**
 * Hydrates local Dexie cache from Supabase (paginated in 1,000-row chunks)
 * so offline Attendance search across 4,000+ members stays <200ms.
 */
export async function syncRemoteCacheToDexie(section: SectionFilter): Promise<number> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) return 0;

  const MEMBER_CACHE_COLUMNS =
    'id, member_code, section, full_name, father_name, phone, email, gender, dob, address, emergency_contact, photo_url, status, current_plan_id, plan_name, join_date, start_date, end_date, frozen_at, frozen_days, freeze_reason, monthly_fee, payment_status, total_fee, paid_amount, due_amount, has_pt_addon, notes, client_sync_id, created_at, updated_at';

  let syncedMembers = 0;
  let completedFullMemberFetch = true;
  const remoteMemberIds = new Set<string>();
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    let q = supabase
      .from('members')
      .select(MEMBER_CACHE_COLUMNS)
      .order('updated_at', { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (section !== 'all') {
      q = q.eq('section', section);
    }

    const { data, error } = await q;
    if (error) {
      completedFullMemberFetch = false;
      break;
    }
    if (!data || data.length === 0) break;
    await db.members.bulkPut(data as never[]);
    for (const row of data as Array<{ id: string }>) {
      remoteMemberIds.add(row.id);
    }
    syncedMembers += data.length;
    if (data.length < pageSize) break;
  }

  // Prune locally cached members that were permanently deleted remotely on another device
  // (never pruning any member with a pending/failed local syncQueue mutation)
  if (completedFullMemberFetch) {
    const [localScopeMembers, unsyncedItems] = await Promise.all([
      section === 'all'
        ? db.members.toArray()
        : db.members.where('section').equals(section).toArray(),
      db.syncQueue.where('status').anyOf(['pending', 'failed']).toArray(),
    ]);
    const protectedIds = new Set<string>();
    for (const item of unsyncedItems) {
      if (item.entity === 'member' && item.payload.id) {
        protectedIds.add(String(item.payload.id));
      }
    }
    const staleIds = localScopeMembers
      .filter((m) => !remoteMemberIds.has(m.id) && !protectedIds.has(m.id))
      .map((m) => m.id);
    if (staleIds.length > 0) {
      await db.members.bulkDelete(staleIds);
    }
  }

  // Sync plans, lockers, products, branding in parallel with explicit minimal columns
  const PLAN_COLS = 'id, section, name, duration_type, duration_days, price, admission_fee, pt_addon_fee, is_active, created_at';
  const LOCKER_COLS = 'id, locker_number, section, status, member_id, monthly_fee, assigned_at, expires_at, notes, updated_at';
  const PROD_COLS = 'id, sku, name, category, section, price, cost_price, stock_qty, low_stock_threshold, is_active, updated_at';
  const BRAND_COLS = 'id, gym_name, logo_url, primary_color, receipt_footer, address, phone, currency_symbol, whatsapp_country_code, updated_at';

  const [plansRes, lockersRes, productsRes, brandingRes] = await Promise.all([
    section === 'all'
      ? supabase.from('plans').select(PLAN_COLS)
      : supabase.from('plans').select(PLAN_COLS).eq('section', section),
    section === 'all'
      ? supabase.from('lockers').select(LOCKER_COLS)
      : supabase.from('lockers').select(LOCKER_COLS).eq('section', section),
    section === 'all'
      ? supabase.from('supplements_products').select(PROD_COLS)
      : supabase.from('supplements_products').select(PROD_COLS).eq('section', section),
    supabase.from('branding_settings').select(BRAND_COLS).eq('id', 1).maybeSingle(),
  ]);

  if (plansRes.data) await db.plans.bulkPut(plansRes.data);
  if (lockersRes.data) await db.lockers.bulkPut(lockersRes.data);
  if (productsRes.data) await db.products.bulkPut(productsRes.data);
  if (brandingRes.data) {
    await db.branding.put({
      ...brandingRes.data,
      currency_symbol: normalizeCurrencySymbol(brandingRes.data.currency_symbol),
    });
  }

  return syncedMembers;
}
