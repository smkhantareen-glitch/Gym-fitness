import { db, DEFAULT_BRANDING } from '@/db/dexie';
import { deleteMemberPhotos, isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  addDaysISO,
  computeMembershipRenewal,
  computeNextSequentialMemberCode,
  computeRestoredMemberStatus,
  computeUnfreezeExtension,
  generateReceiptNo,
  getGymDayKey,
  getGymDayKeyFromTimestamp,
  getGymDayWindow,
  getMemberEffectiveStatus,
  getMonthDateBounds,
  getPktTodayISO,
  getPktTomorrowISO,
  isMemberCheckInBlocked,
  normalizeCurrencySymbol,
  normalizePhone,
  todayISO,
  uuidv4,
} from '@/lib/dateUtils';
import { enqueueSyncAction, flushSyncQueue } from '@/services/syncEngine';
import type {
  AttendanceRecord,
  BrandingSettings,
  Expense,
  ExpenseCategory,
  FreezeLog,
  Locker,
  Member,
  MemberStatus,
  MemberStatusFilter,
  Payment,
  PaymentMethod,
  Plan,
  PosSale,
  PosSaleItem,
  ProfitLossSummary,
  Section,
  SectionFilter,
  SupplementProduct,
} from '@/types/database';

const canUseRemote = () => Boolean(isSupabaseConfigured && supabase && navigator.onLine);

// Explicit minimal column projections (avoid select('*') over 4,000+ rows)
const MEMBER_COLUMNS =
  'id, member_code, section, full_name, father_name, phone, email, gender, dob, address, emergency_contact, photo_url, status, current_plan_id, plan_name, join_date, start_date, end_date, frozen_at, frozen_days, freeze_reason, monthly_fee, payment_status, total_fee, paid_amount, due_amount, has_pt_addon, notes, client_sync_id, created_at, updated_at';

const MEMBER_STATS_COLUMNS =
  'id, member_code, section, full_name, phone, status, end_date, frozen_days, due_amount';

const FREEZE_LOG_COLUMNS =
  'id, member_id, section, frozen_at, unfrozen_at, days_frozen, reason, performed_by, client_sync_id, created_at';

const PLAN_COLUMNS =
  'id, section, name, duration_type, duration_days, price, admission_fee, pt_addon_fee, is_active, created_at';

const PAYMENT_COLUMNS =
  'id, receipt_no, member_id, section, plan_id, plan_name, plan_fee, admission_fee, pt_addon_fee, discount, net_amount, amount_paid, due_after, payment_method, notes, collected_by, paid_at, client_sync_id';

const ATTENDANCE_COLUMNS =
  'id, member_id, section, check_in_date, checked_in_at, marked_by, status_snapshot, due_snapshot, client_sync_id';

const LOCKER_COLUMNS =
  'id, locker_number, section, status, member_id, monthly_fee, assigned_at, expires_at, notes, updated_at';

const PRODUCT_COLUMNS =
  'id, sku, name, category, section, price, cost_price, stock_qty, low_stock_threshold, is_active, updated_at';

const POS_SALE_COLUMNS =
  'id, receipt_no, section, member_id, customer_name, items, subtotal, discount, total_amount, payment_method, sold_by, sold_at, client_sync_id';

const EXPENSE_COLUMNS =
  'id, section, category, title, amount, expense_date, payment_method, notes, recorded_by, client_sync_id, created_at';

const BRANDING_COLUMNS =
  'id, gym_name, logo_url, primary_color, receipt_footer, address, phone, currency_symbol, whatsapp_country_code, updated_at';

// ============================================================================
// MEMBERS (Server-side search + 50 rows/page pagination optimized for 4,000+)
// ============================================================================
export type MemberSortOption = 'newest' | 'expiring' | 'code_asc' | 'name_asc';

export interface MembersQueryParams {
  section: SectionFilter;
  status: MemberStatusFilter;
  search: string;
  sort?: MemberSortOption;
  page: number;
  pageSize?: number;
}

export interface PaginatedMembersResult {
  rows: Member[];
  totalCount: number;
  page: number;
  pageSize: number;
  source: 'supabase' | 'dexie';
}

function compareMembersDeterministic(a: Member, b: Member, sort: MemberSortOption): number {
  const cmpStr = (x?: string | null, y?: string | null) =>
    (x || '').localeCompare(y || '', undefined, { sensitivity: 'base' });

  if (sort === 'expiring') {
    return (
      cmpStr(a.end_date, b.end_date) ||
      cmpStr(a.member_code, b.member_code) ||
      cmpStr(a.id, b.id)
    );
  }
  if (sort === 'code_asc') {
    return cmpStr(a.member_code, b.member_code) || cmpStr(a.id, b.id);
  }
  if (sort === 'name_asc') {
    return (
      cmpStr(a.full_name, b.full_name) ||
      cmpStr(a.member_code, b.member_code) ||
      cmpStr(a.id, b.id)
    );
  }
  // Default ('newest'): newest created first, then latest validity (active/recent on top),
  // then member_code & id for 100% deterministic pagination across bulk-imported records.
  return (
    cmpStr(b.created_at, a.created_at) ||
    cmpStr(b.end_date, a.end_date) ||
    cmpStr(a.member_code, b.member_code) ||
    cmpStr(a.id, b.id)
  );
}

export async function fetchMembersPage({
  section,
  status,
  search,
  sort = 'newest',
  page,
  pageSize = 50,
}: MembersQueryParams): Promise<PaginatedMembersResult> {
  const safePage = Math.max(1, page);
  const from = (safePage - 1) * pageSize;
  const to = from + pageSize - 1;
  const q = search.trim();
  const today = todayISO();
  const pktTomorrow = getPktTomorrowISO();
  const soonDate = addDaysISO(today, 7);

  if (canUseRemote() && supabase) {
    let query = supabase
      .from('members')
      .select(MEMBER_COLUMNS, { count: 'exact' });

    if (sort === 'expiring') {
      query = query
        .order('end_date', { ascending: true })
        .order('member_code', { ascending: true })
        .order('id', { ascending: true });
    } else if (sort === 'code_asc') {
      query = query
        .order('member_code', { ascending: true })
        .order('id', { ascending: true });
    } else if (sort === 'name_asc') {
      query = query
        .order('full_name', { ascending: true })
        .order('member_code', { ascending: true })
        .order('id', { ascending: true });
    } else {
      query = query
        .order('created_at', { ascending: false })
        .order('end_date', { ascending: false })
        .order('member_code', { ascending: true })
        .order('id', { ascending: true });
    }

    query = query.range(from, to);

    if (section !== 'all') {
      query = query.eq('section', section);
    }

    if (status === 'all') {
      // Hide archived members from the active directory list by default
      query = query.neq('status', 'archived');
    } else if (status === 'frozen') {
      query = query.eq('status', 'frozen');
    } else if (status === 'suspended') {
      query = query.eq('status', 'suspended');
    } else if (status === 'archived') {
      query = query.eq('status', 'archived');
    } else if (status === 'expired') {
      query = query.or(`status.eq.expired,and(status.eq.active,end_date.lt.${today})`);
    } else if (status === 'expiring_tomorrow') {
      query = query.eq('status', 'active').eq('end_date', pktTomorrow);
    } else if (status === 'due_soon') {
      query = query.eq('status', 'active').gte('end_date', today).lte('end_date', soonDate);
    } else if (status === 'active') {
      query = query.eq('status', 'active').gte('end_date', today);
    }

    if (q) {
      const escaped = q.replace(/[%_]/g, '');
      query = query.or(
        `full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%,member_code.ilike.%${escaped}%`
      );
    }

    const { data, count, error } = await query;
    if (!error && data) {
      // Mirror fetched page to Dexie silently
      await db.members.bulkPut(data as Member[]).catch(() => {});
      return {
        rows: data as Member[],
        totalCount: count ?? data.length,
        page: safePage,
        pageSize,
        source: 'supabase',
      };
    }
  }

  // Offline or Local Preview fallback via Dexie
  const all =
    section === 'all'
      ? await db.members.toArray()
      : await db.members.where('section').equals(section).toArray();

  const lower = q.toLowerCase();
  const filtered = all
    .filter((m) => {
      const eff = getMemberEffectiveStatus(m, today);
      if (status === 'all') {
        if (eff === 'archived') return false;
      } else if (status === 'expiring_tomorrow') {
        if (m.status !== 'active' || m.end_date !== pktTomorrow) return false;
      } else if (status === 'active') {
        if (eff !== 'active' && eff !== 'due_soon') return false;
      } else if (eff !== status) {
        return false;
      }
      if (!lower) return true;
      return (
        m.full_name.toLowerCase().includes(lower) ||
        (m.father_name || '').toLowerCase().includes(lower) ||
        (m.phone || '').toLowerCase().includes(lower) ||
        m.member_code.toLowerCase().includes(lower)
      );
    })
    .sort((a, b) => compareMembersDeterministic(a, b, sort));

  return {
    rows: filtered.slice(from, to + 1),
    totalCount: filtered.length,
    page: safePage,
    pageSize,
    source: 'dexie',
  };
}

/**
 * Computes the next sequential member code for a section by combining live Supabase
 * `member_code` values (when online) with local Dexie cached/offline members.
 * Gym strictly starts at GYM-2046 and increments sequentially.
 */
export async function fetchNextMemberCode(section: Section): Promise<string> {
  const codes = new Set<string>();

  // Always include local Dexie members (covers offline-created & unsynced rows)
  const localRows = await db.members.where('section').equals(section).toArray();
  for (const row of localRows) {
    if (row.member_code) codes.add(row.member_code);
  }

  // Merge live Supabase member codes when online (paginated lightweight single-column fetch)
  if (canUseRemote() && supabase) {
    const pageSize = 1000;
    for (let offset = 0; offset < 20000; offset += pageSize) {
      const { data, error } = await supabase
        .from('members')
        .select('member_code')
        .eq('section', section)
        .range(offset, offset + pageSize - 1);
      if (error || !data || data.length === 0) break;
      for (const row of data as Array<{ member_code?: string | null }>) {
        if (row.member_code) codes.add(row.member_code);
      }
      if (data.length < pageSize) break;
    }
  }

  return computeNextSequentialMemberCode(section, codes);
}

export async function saveMember(
  input: Omit<Member, 'id' | 'client_sync_id' | 'created_at' | 'updated_at'> & {
    id?: string;
    client_sync_id?: string;
  },
  options?: { autoAssignSequentialCode?: boolean }
): Promise<Member> {
  const now = new Date().toISOString();
  const isNewMember = !input.id;
  const existing = input.id ? await db.members.get(input.id) : undefined;
  let member: Member = {
    ...input,
    id: input.id || uuidv4(),
    client_sync_id: input.client_sync_id || existing?.client_sync_id || uuidv4(),
    created_at: existing?.created_at || now,
    updated_at: now,
  };

  if (canUseRemote() && supabase) {
    const maxAttempts = isNewMember && options?.autoAssignSequentialCode ? 4 : 1;
    let savedRemotely = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const { error } = await supabase.from('members').upsert(member, {
        onConflict: 'client_sync_id',
      });

      if (!error) {
        savedRemotely = true;
        break;
      }

      // If another reception desk grabbed the same sequential member_code simultaneously,
      // fetch the next available sequential code and retry cleanly.
      const isCodeCollision =
        isNewMember &&
        options?.autoAssignSequentialCode &&
        (error.code === '23505' || /member_code/i.test(error.message || ''));

      if (isCodeCollision && attempt < maxAttempts - 1) {
        const nextCode = await fetchNextMemberCode(member.section);
        member = {
          ...member,
          member_code: nextCode,
          updated_at: new Date().toISOString(),
        };
        continue;
      }

      await db.members.put(member);
      await enqueueSyncAction('member', member.client_sync_id, member as unknown as Record<string, unknown>);
      return member;
    }

    if (savedRemotely) {
      await db.members.put(member);
      return member;
    }
  }

  await db.members.put(member);
  if (isSupabaseConfigured) {
    await enqueueSyncAction('member', member.client_sync_id, member as unknown as Record<string, unknown>);
  }

  return member;
}

async function persistMemberStatusChange(updated: Member): Promise<Member> {
  await db.members.put(updated);

  if (canUseRemote() && supabase) {
    const { error } = await supabase.from('members').upsert(updated, {
      onConflict: 'client_sync_id',
    });
    if (error) {
      await enqueueSyncAction('member', updated.client_sync_id, updated as unknown as Record<string, unknown>);
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('member', updated.client_sync_id, updated as unknown as Record<string, unknown>);
  }

  return updated;
}

/**
 * Soft-kicks / suspends a member (available to owner & section staff).
 * Blocks Check-In Desk while preserving all payments, POS sales, and attendance history.
 */
export async function suspendMember(member: Member, reason?: string): Promise<Member> {
  const cleanReason = reason?.trim();
  const existingNotes = member.notes?.trim() || '';
  const suspensionTag = cleanReason ? `[Suspended ${todayISO()}: ${cleanReason}]` : '';
  const mergedNotes = suspensionTag
    ? existingNotes
      ? `${existingNotes}\n${suspensionTag}`
      : suspensionTag
    : member.notes || null;

  const updated: Member = {
    ...member,
    status: 'suspended',
    frozen_at: null,
    freeze_reason: cleanReason || member.freeze_reason || null,
    notes: mergedNotes,
    updated_at: new Date().toISOString(),
  };

  return persistMemberStatusChange(updated);
}

/**
 * Archives a left member so they are hidden from the active roster without deleting
 * any payment, POS, or attendance accounting records.
 */
export async function archiveMember(member: Member): Promise<Member> {
  const updated: Member = {
    ...member,
    status: 'archived',
    frozen_at: null,
    updated_at: new Date().toISOString(),
  };

  return persistMemberStatusChange(updated);
}

/**
 * Archives multiple members in batch (safe alternative to bulk delete).
 */
export async function archiveMembersBulk(members: Member[]): Promise<Member[]> {
  const results: Member[] = [];
  for (const m of members) {
    results.push(await archiveMember(m));
  }
  return results;
}

/**
 * Restores / reactivates a suspended or archived member back to 'active' or 'expired'
 * based on their current end_date.
 */
export async function restoreMember(member: Member): Promise<Member> {
  const restoredStatus = computeRestoredMemberStatus(member, todayISO());
  const updated: Member = {
    ...member,
    status: restoredStatus,
    frozen_at: null,
    freeze_reason: null,
    updated_at: new Date().toISOString(),
  };

  return persistMemberStatusChange(updated);
}

export interface MemberRelatedRecordsSummary {
  paymentCount: number;
  posSaleCount: number;
  attendanceCount: number;
  assignedLockerCount: number;
}

/**
 * Counts related accounting & operational records for one or more members
 * so the Owner sees an accurate warning before permanently deleting.
 */
export async function getMemberRelatedRecordsSummary(
  memberIds: string[]
): Promise<MemberRelatedRecordsSummary> {
  const uniqueIds = Array.from(new Set(memberIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { paymentCount: 0, posSaleCount: 0, attendanceCount: 0, assignedLockerCount: 0 };
  }

  if (canUseRemote() && supabase) {
    let paymentCount = 0;
    let posSaleCount = 0;
    let attendanceCount = 0;
    let assignedLockerCount = 0;
    let remoteFailed = false;

    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      const [pRes, posRes, attRes, lckRes] = await Promise.all([
        supabase.from('payments').select('id', { count: 'exact', head: true }).in('member_id', chunk),
        supabase.from('pos_sales').select('id', { count: 'exact', head: true }).in('member_id', chunk),
        supabase.from('attendance').select('id', { count: 'exact', head: true }).in('member_id', chunk),
        supabase
          .from('lockers')
          .select('id', { count: 'exact', head: true })
          .in('member_id', chunk)
          .eq('status', 'assigned'),
      ]);

      if (pRes.error || posRes.error || attRes.error || lckRes.error) {
        remoteFailed = true;
        break;
      }
      paymentCount += pRes.count ?? 0;
      posSaleCount += posRes.count ?? 0;
      attendanceCount += attRes.count ?? 0;
      assignedLockerCount += lckRes.count ?? 0;
    }

    if (!remoteFailed) {
      return { paymentCount, posSaleCount, attendanceCount, assignedLockerCount };
    }
  }

  const idSet = new Set(uniqueIds);
  const [payments, sales, attendance, lockers] = await Promise.all([
    db.payments.filter((p) => idSet.has(p.member_id)).count(),
    db.posSales.filter((s) => Boolean(s.member_id && idSet.has(s.member_id))).count(),
    db.attendance.filter((a) => idSet.has(a.member_id)).count(),
    db.lockers.filter((l) => Boolean(l.member_id && idSet.has(l.member_id) && l.status === 'assigned')).count(),
  ]);

  return {
    paymentCount: payments,
    posSaleCount: sales,
    attendanceCount: attendance,
    assignedLockerCount: lockers,
  };
}

/**
 * Permanently deletes one or more members (OWNER ONLY).
 * Enforces owner check client-side and relies on Supabase RLS `members_owner_delete`
 * server-side, removes private photos from `member-photos`, and cleans local Dexie cache
 * (including stale queued sync items, cascaded records, and released lockers).
 */
export async function permanentlyDeleteMembers(
  members: Member[],
  options: { isOwner: boolean }
): Promise<{ deletedCount: number; photosRemoved: number; photoCleanupFailed: boolean }> {
  if (!options.isOwner) {
    throw new Error('Permission denied: Only the Owner can permanently delete members.');
  }
  if (members.length === 0) {
    return { deletedCount: 0, photosRemoved: 0, photoCleanupFailed: false };
  }

  const ids = Array.from(new Set(members.map((m) => m.id)));
  const idSet = new Set(ids);

  if (isSupabaseConfigured) {
    if (!supabase || !navigator.onLine) {
      throw new Error(
        'Permanent deletion requires an active internet connection so Supabase RLS and private photo cleanup can be verified.'
      );
    }

    let remoteDeleted = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const { data, error } = await supabase
        .from('members')
        .delete()
        .in('id', chunk)
        .select('id');
      if (error) {
        throw new Error(error.message || 'Failed to delete member(s) in Supabase.');
      }
      remoteDeleted += data?.length ?? 0;
    }

    if (remoteDeleted === 0) {
      throw new Error(
        'No member rows were deleted. Verify your Owner permissions and that the latest Supabase migration (004_safe_member_removal.sql) is applied.'
      );
    }
  }

  // Clean up private photos from `member-photos` bucket (non-fatal if storage object already missing)
  const photoCleanup = await deleteMemberPhotos(members.map((m) => m.photo_url));

  // Atomically clean local Dexie cache so offline lists stay synced and never resurrect deleted rows
  await db.transaction(
    'rw',
    [db.members, db.payments, db.attendance, db.freezeLogs, db.posSales, db.lockers, db.syncQueue],
    async () => {
      await db.members.bulkDelete(ids);

      const [payKeys, attKeys, freezeKeys, posRows, lockerRows, queueRows] = await Promise.all([
        db.payments.filter((p) => idSet.has(p.member_id)).primaryKeys(),
        db.attendance.filter((a) => idSet.has(a.member_id)).primaryKeys(),
        db.freezeLogs.filter((f) => idSet.has(f.member_id)).primaryKeys(),
        db.posSales.filter((s) => Boolean(s.member_id && idSet.has(s.member_id))).toArray(),
        db.lockers.filter((l) => Boolean(l.member_id && idSet.has(l.member_id))).toArray(),
        db.syncQueue
          .filter((item) => {
            const pid = String(item.payload.member_id || item.payload.id || '');
            return idSet.has(pid);
          })
          .primaryKeys(),
      ]);

      if (payKeys.length > 0) await db.payments.bulkDelete(payKeys);
      if (attKeys.length > 0) await db.attendance.bulkDelete(attKeys);
      if (freezeKeys.length > 0) await db.freezeLogs.bulkDelete(freezeKeys);
      if (queueRows.length > 0) await db.syncQueue.bulkDelete(queueRows);

      for (const sale of posRows) {
        await db.posSales.update(sale.id, { member_id: null });
      }
      for (const locker of lockerRows) {
        await db.lockers.update(locker.id, {
          status: locker.status === 'assigned' ? 'available' : locker.status,
          member_id: null,
          member_name: null,
          member_code: null,
          assigned_at: null,
          expires_at: null,
          updated_at: new Date().toISOString(),
        });
      }
    }
  );

  return {
    deletedCount: ids.length,
    photosRemoved: photoCleanup.removed.length,
    photoCleanupFailed: photoCleanup.failed,
  };
}

export async function deleteMember(memberId: string, isOwner = false): Promise<void> {
  const existing = await db.members.get(memberId);
  if (existing) {
    await permanentlyDeleteMembers([existing], { isOwner });
    return;
  }
  if (!isOwner) {
    throw new Error('Permission denied: Only the Owner can permanently delete members.');
  }
  await db.members.delete(memberId);
  if (canUseRemote() && supabase) {
    const { error } = await supabase.from('members').delete().eq('id', memberId);
    if (error) throw error;
  }
}

export async function checkDuplicateMembers(
  phones: string[],
  codes: string[]
): Promise<{ existingPhones: Set<string>; existingCodes: Set<string> }> {
  const existingPhones = new Set<string>();
  const existingCodes = new Set<string>();

  if (canUseRemote() && supabase) {
    // Only check non-empty phone numbers (blank/null phones never collide)
    const rawPhones = Array.from(
      new Set(
        phones
          .flatMap((p) => {
            const trimmed = p.trim();
            const norm = normalizePhone(trimmed);
            return [trimmed, norm];
          })
          .filter(Boolean)
      )
    );
    const cleanCodes = Array.from(
      new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))
    );

    for (let i = 0; i < rawPhones.length; i += 200) {
      const { data } = await supabase
        .from('members')
        .select('phone')
        .in('phone', rawPhones.slice(i, i + 200));
      data?.forEach((r) => {
        const norm = normalizePhone(r.phone || '');
        if (norm) existingPhones.add(norm);
      });
    }
    for (let i = 0; i < cleanCodes.length; i += 200) {
      const { data } = await supabase
        .from('members')
        .select('member_code')
        .in('member_code', cleanCodes.slice(i, i + 200));
      data?.forEach((r) => {
        if (r.member_code) existingCodes.add(r.member_code.toUpperCase());
      });
    }
  }

  const localMembers = await db.members.toArray();
  localMembers.forEach((m) => {
    const norm = normalizePhone(m.phone || '');
    if (norm) existingPhones.add(norm);
    if (m.member_code) existingCodes.add(m.member_code.toUpperCase());
  });

  return { existingPhones, existingCodes };
}

export async function bulkImportMembers(
  members: Member[],
  onProgress?: (done: number, total: number) => void
): Promise<{ inserted: number; failed: number; errorMessage?: string | null }> {
  let inserted = 0;
  let failed = 0;
  let firstError: string | null = null;
  const chunkSize = 200;

  for (let i = 0; i < members.length; i += chunkSize) {
    const chunk = members.slice(i, i + chunkSize);

    if (canUseRemote() && supabase) {
      const { error } = await supabase.from('members').upsert(chunk, {
        onConflict: 'member_code',
      });
      if (error) {
        failed += chunk.length;
        if (!firstError) firstError = error.message;
      } else {
        await db.members.bulkPut(chunk);
        inserted += chunk.length;
      }
    } else {
      await db.members.bulkPut(chunk);
      inserted += chunk.length;
    }

    onProgress?.(Math.min(i + chunk.length, members.length), members.length);
  }

  return { inserted, failed, errorMessage: firstError };
}

// ============================================================================
// FREEZE / UNFREEZE (Accurate frozen_days tracking & end_date extension)
// ============================================================================
export async function freezeMember(
  member: Member,
  reason: string,
  userId?: string
): Promise<Member> {
  const today = todayISO();
  const syncId = uuidv4();
  const updated: Member = {
    ...member,
    status: 'frozen',
    frozen_at: today,
    freeze_reason: reason || 'Member Hold Request',
    updated_at: new Date().toISOString(),
  };

  const log: FreezeLog = {
    id: uuidv4(),
    member_id: member.id,
    section: member.section,
    frozen_at: today,
    unfrozen_at: null,
    days_frozen: 0,
    reason: updated.freeze_reason,
    performed_by: userId || null,
    client_sync_id: syncId,
    created_at: new Date().toISOString(),
  };

  await db.members.put(updated);
  await db.freezeLogs.put(log);

  if (canUseRemote() && supabase) {
    const { data, error } = await supabase.rpc('freeze_member', {
      p_member_id: member.id,
      p_reason: updated.freeze_reason,
      p_client_sync_id: syncId,
    });
    if (!error && data) {
      await db.members.put(data as Member);
      return data as Member;
    }
    if (error) {
      await enqueueSyncAction('freeze', syncId, {
        member_id: member.id,
        reason: updated.freeze_reason,
      });
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('freeze', syncId, {
      member_id: member.id,
      reason: updated.freeze_reason,
    });
  }

  return updated;
}

export async function unfreezeMember(member: Member): Promise<{
  member: Member;
  daysExtended: number;
}> {
  const today = todayISO();
  const syncId = uuidv4();
  const { daysFrozenNow, newEndDate, totalFrozenDays } = computeUnfreezeExtension(member, today);

  const updated: Member = {
    ...member,
    status: newEndDate >= today ? 'active' : 'expired',
    end_date: newEndDate,
    frozen_days: totalFrozenDays,
    frozen_at: null,
    freeze_reason: null,
    updated_at: new Date().toISOString(),
  };

  await db.members.put(updated);

  const openLogs = await db.freezeLogs
    .where('member_id')
    .equals(member.id)
    .filter((l) => !l.unfrozen_at)
    .toArray();
  if (openLogs.length > 0) {
    const latest = openLogs[openLogs.length - 1];
    await db.freezeLogs.update(latest.id, {
      unfrozen_at: today,
      days_frozen: daysFrozenNow,
    });
  }

  if (canUseRemote() && supabase) {
    const { data, error } = await supabase.rpc('unfreeze_member', {
      p_member_id: member.id,
      p_client_sync_id: syncId,
    });
    if (!error && data) {
      await db.members.put(data as Member);
      return { member: data as Member, daysExtended: daysFrozenNow };
    }
    if (error) {
      await enqueueSyncAction('unfreeze', syncId, { member_id: member.id });
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('unfreeze', syncId, { member_id: member.id });
  }

  return { member: updated, daysExtended: daysFrozenNow };
}

export async function fetchMemberFreezeLogs(memberId: string): Promise<FreezeLog[]> {
  if (canUseRemote() && supabase) {
    const { data } = await supabase
      .from('member_freeze_logs')
      .select(FREEZE_LOG_COLUMNS)
      .eq('member_id', memberId)
      .order('created_at', { ascending: false });
    if (data) return data as FreezeLog[];
  }
  const logs = await db.freezeLogs.where('member_id').equals(memberId).toArray();
  return logs.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ============================================================================
// PLANS & FEE PAYMENTS
// ============================================================================
export async function fetchPlans(section: SectionFilter): Promise<Plan[]> {
  if (canUseRemote() && supabase) {
    let q = supabase.from('plans').select(PLAN_COLUMNS).order('section').order('duration_days');
    if (section !== 'all') q = q.eq('section', section);
    const { data } = await q;
    if (data) {
      await db.plans.bulkPut(data as Plan[]).catch(() => {});
      return data as Plan[];
    }
  }
  const list =
    section === 'all'
      ? await db.plans.toArray()
      : await db.plans.where('section').equals(section).toArray();
  return list.sort((a, b) => a.duration_days - b.duration_days);
}

export async function savePlan(plan: Omit<Plan, 'id'> & { id?: string }): Promise<Plan> {
  const record: Plan = {
    ...plan,
    id: plan.id || uuidv4(),
  };
  await db.plans.put(record);
  if (canUseRemote() && supabase) {
    await supabase.from('plans').upsert(record, { onConflict: 'id' });
  }
  return record;
}

export async function deletePlan(planId: string): Promise<void> {
  await db.plans.delete(planId);
  if (canUseRemote() && supabase) {
    await supabase.from('plans').delete().eq('id', planId);
  }
}

export interface CollectFeeInput {
  member: Member;
  plan?: Plan | null;
  /** Renewal duration in days when no catalog plan is selected (defaults to 30). */
  durationDays?: number;
  /** Renewal fee amount when no catalog plan is selected (falls back to amountPaid). */
  customFee?: number;
  isDueOnlyPayment: boolean;
  includeAdmission: boolean;
  includePtAddon: boolean;
  discount: number;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  collectedBy?: string;
}

export async function collectMemberPayment(
  input: CollectFeeInput
): Promise<{ payment: Payment; updatedMember: Member }> {
  const { member, plan, isDueOnlyPayment } = input;
  const today = getPktTodayISO();
  const syncId = uuidv4();

  const amountPaid = Math.max(0, input.amountPaid);
  const customFeeBase = Math.max(0, input.customFee ?? amountPaid);
  const planFee = isDueOnlyPayment ? 0 : plan ? plan.price : customFeeBase;
  const admissionFee = !isDueOnlyPayment && input.includeAdmission ? plan?.admission_fee ?? 0 : 0;
  const ptFee = !isDueOnlyPayment && input.includePtAddon ? plan?.pt_addon_fee ?? 0 : 0;
  const gross = isDueOnlyPayment ? member.due_amount : planFee + admissionFee + ptFee;
  const discount = Math.min(gross, Math.max(0, input.discount));
  const netAmount = Math.max(0, gross - discount);

  const dueAfter = isDueOnlyPayment
    ? Math.max(0, member.due_amount - discount - amountPaid)
    : Math.max(0, member.due_amount + netAmount - amountPaid);

  const renewal = computeMembershipRenewal(member, {
    isDueOnlyPayment,
    durationDays: plan?.duration_days ?? input.durationDays ?? 30,
    dueAfter,
    today,
  });

  const resolvedDuration = plan?.duration_days ?? Math.max(1, Math.round(input.durationDays ?? 30));
  const fallbackPlanLabel =
    resolvedDuration === 30
      ? 'Monthly Renewal (30d)'
      : resolvedDuration === 90
        ? 'Quarterly Renewal (90d)'
        : resolvedDuration === 365
          ? 'Annual Renewal (365d)'
          : `Custom Renewal (${resolvedDuration}d)`;

  const updatedMember: Member = {
    ...member,
    current_plan_id: plan?.id ?? member.current_plan_id,
    plan_name: plan?.name ?? member.plan_name ?? (!isDueOnlyPayment ? fallbackPlanLabel : null),
    start_date: renewal.start_date,
    end_date: renewal.end_date,
    status: renewal.status,
    payment_status: dueAfter === 0 ? 'paid' : 'pending',
    has_pt_addon: isDueOnlyPayment ? member.has_pt_addon : input.includePtAddon,
    total_fee: isDueOnlyPayment ? member.total_fee : member.total_fee + netAmount,
    paid_amount: member.paid_amount + amountPaid,
    due_amount: dueAfter,
    updated_at: new Date().toISOString(),
  };

  const payment: Payment = {
    id: uuidv4(),
    receipt_no: generateReceiptNo('FEE'),
    member_id: member.id,
    member_name: member.full_name,
    member_code: member.member_code,
    member_phone: member.phone || undefined,
    section: member.section,
    plan_id: plan?.id ?? null,
    plan_name: isDueOnlyPayment ? 'Due Balance Payment' : plan?.name ?? fallbackPlanLabel,
    plan_fee: planFee,
    admission_fee: admissionFee,
    pt_addon_fee: ptFee,
    discount,
    net_amount: netAmount,
    amount_paid: amountPaid,
    due_after: dueAfter,
    payment_method: input.paymentMethod,
    notes: input.notes || null,
    collected_by: input.collectedBy || null,
    paid_at: new Date().toISOString(),
    client_sync_id: syncId,
  };

  await db.members.put(updatedMember);
  await db.payments.put(payment);

  if (canUseRemote() && supabase) {
    const { error: mErr } = await supabase
      .from('members')
      .upsert(updatedMember, { onConflict: 'client_sync_id' });
    const { error: pErr } = await supabase.from('payments').upsert(
      {
        id: payment.id,
        receipt_no: payment.receipt_no,
        member_id: payment.member_id,
        section: payment.section,
        plan_id: payment.plan_id,
        plan_name: payment.plan_name,
        plan_fee: payment.plan_fee,
        admission_fee: payment.admission_fee,
        pt_addon_fee: payment.pt_addon_fee,
        discount: payment.discount,
        net_amount: payment.net_amount,
        amount_paid: payment.amount_paid,
        due_after: payment.due_after,
        payment_method: payment.payment_method,
        notes: payment.notes,
        collected_by: payment.collected_by,
        paid_at: payment.paid_at,
        client_sync_id: payment.client_sync_id,
      },
      { onConflict: 'client_sync_id' }
    );
    if (mErr) {
      await enqueueSyncAction('member', updatedMember.client_sync_id, updatedMember as unknown as Record<string, unknown>);
    }
    if (pErr) {
      await enqueueSyncAction('payment', payment.client_sync_id, payment as unknown as Record<string, unknown>);
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('member', updatedMember.client_sync_id, updatedMember as unknown as Record<string, unknown>);
    await enqueueSyncAction('payment', payment.client_sync_id, payment as unknown as Record<string, unknown>);
  }

  return { payment, updatedMember };
}

export async function fetchRecentPayments(section: SectionFilter, limit = 100): Promise<Payment[]> {
  if (canUseRemote() && supabase) {
    let q = supabase
      .from('payments')
      .select(`${PAYMENT_COLUMNS}, members(full_name, member_code, phone)`)
      .order('paid_at', { ascending: false })
      .limit(limit);
    if (section !== 'all') q = q.eq('section', section);
    const { data } = await q;
    if (data) {
      const normalized = data.map((row: Record<string, unknown>) => {
        const m = row.members as { full_name?: string; member_code?: string; phone?: string } | null;
        return {
          ...(row as unknown as Payment),
          member_name: m?.full_name || (row.member_name as string | undefined),
          member_code: m?.member_code || (row.member_code as string | undefined),
          member_phone: m?.phone || (row.member_phone as string | undefined),
        };
      });
      await db.payments.bulkPut(normalized).catch(() => {});
      return normalized;
    }
  }

  const list =
    section === 'all'
      ? await db.payments.toArray()
      : await db.payments.where('section').equals(section).toArray();
  return list.sort((a, b) => b.paid_at.localeCompare(a.paid_at)).slice(0, limit);
}

/**
 * Fetches the most recent fee payment for a specific member (used for Print Thermal Receipt).
 */
export async function fetchLatestMemberPayment(memberId: string): Promise<Payment | null> {
  if (canUseRemote() && supabase) {
    const { data } = await supabase
      .from('payments')
      .select(PAYMENT_COLUMNS)
      .eq('member_id', memberId)
      .order('paid_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) return data as Payment;
  }

  const local = await db.payments.where('member_id').equals(memberId).toArray();
  if (local.length === 0) return null;
  local.sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  return local[0];
}

// ============================================================================
// MANUAL ATTENDANCE (<200ms offline-first check-in + Dexie sync queue)
// ============================================================================
/**
 * Refreshes local Dexie member cache from live Supabase rows so Check-In Desk
 * always reflects the latest renewals, status updates, and dues across tabs/devices.
 */
export async function refreshMembersCache(section: SectionFilter): Promise<boolean> {
  if (!canUseRemote()) return false;
  try {
    const fresh = await fetchLiveMembersForStats(section, true);
    return fresh.length > 0;
  } catch {
    return false;
  }
}

export async function searchMembersFastLocal(
  section: SectionFilter,
  query: string,
  limit = 40,
  options?: { excludeArchivedWhenEmpty?: boolean; excludeStatuses?: MemberStatus[] }
): Promise<Member[]> {
  const q = query.trim().toLowerCase();
  let all =
    section === 'all'
      ? await db.members.toArray()
      : await db.members.where('section').equals(section).toArray();

  // If local cache hasn't hydrated yet after a fresh login, fetch live once with full fields
  if (all.length === 0 && canUseRemote()) {
    all = await fetchLiveMembersForStats(section, true);
  }

  const excluded = options?.excludeStatuses ? new Set(options.excludeStatuses) : null;
  const filteredPool = all.filter((m) => {
    if (excluded && excluded.has(m.status)) return false;
    if (!q && options?.excludeArchivedWhenEmpty && m.status === 'archived') return false;
    return true;
  });

  if (!q) {
    return filteredPool.slice(0, limit);
  }

  const results: Member[] = [];
  for (const m of filteredPool) {
    if (
      m.member_code.toLowerCase().includes(q) ||
      m.full_name.toLowerCase().includes(q) ||
      (m.phone || '').toLowerCase().includes(q)
    ) {
      results.push(m);
      if (results.length >= limit) break;
    }
  }
  return results;
}

export async function markMemberAttendance(
  member: Member,
  markedBy?: string,
  options?: { onSynced?: (recordId: string) => void }
): Promise<AttendanceRecord> {
  if (isMemberCheckInBlocked(member)) {
    throw new Error(
      member.status === 'suspended'
        ? 'Check-in blocked: This member is currently suspended.'
        : 'Check-in blocked: This member is archived. Restore them first.'
    );
  }
  const now = new Date();
  const gymDay = getGymDayKey(now);
  const syncId = uuidv4();
  const effStatus = getMemberEffectiveStatus(member, gymDay);

  const record: AttendanceRecord = {
    id: uuidv4(),
    member_id: member.id,
    member_name: member.full_name,
    member_code: member.member_code,
    section: member.section,
    check_in_date: gymDay,
    checked_in_at: now.toISOString(),
    marked_by: markedBy || null,
    status_snapshot: effStatus,
    due_snapshot: member.due_amount,
    client_sync_id: syncId,
    synced: !isSupabaseConfigured,
  };

  // Instant write to IndexedDB (<5ms)
  await db.attendance.put(record);

  if (isSupabaseConfigured) {
    await enqueueSyncAction('attendance', syncId, record as unknown as Record<string, unknown>);
    if (navigator.onLine) {
      // Immediate background flush with duplicate-safe upsert on client_sync_id,
      // notifying caller as soon as the entry is confirmed synced.
      void flushSyncQueue().then(async () => {
        const refreshed = await db.attendance.get(record.id);
        if (refreshed?.synced) {
          options?.onSynced?.(record.id);
        }
      });
    }
  }

  return record;
}

/**
 * Undoes a check-in entry cleanly from both pending offline queue, local Dexie cache,
 * and remote Supabase `attendance` table (respecting section RLS).
 */
export async function undoAttendanceRecord(record: AttendanceRecord): Promise<void> {
  // Remove any pending/failed queue item first so an offline check-in never replays later
  if (record.client_sync_id) {
    await db.syncQueue.where('client_sync_id').equals(record.client_sync_id).delete().catch(() => {});
  }

  await db.attendance.delete(record.id).catch(() => {});

  if (canUseRemote() && supabase) {
    const filters = [`id.eq.${record.id}`];
    if (record.client_sync_id) {
      filters.push(`client_sync_id.eq.${record.client_sync_id}`);
    }
    const { error } = await supabase
      .from('attendance')
      .delete()
      .or(filters.join(','));
    if (error) {
      throw new Error(error.message || 'Failed to remove attendance entry from server.');
    }
  }
}

export async function fetchTodayAttendance(
  section: SectionFilter,
  gymDayKey = getGymDayKey()
): Promise<AttendanceRecord[]> {
  const window = getGymDayWindow(gymDayKey);

  if (canUseRemote() && supabase) {
    let q = supabase
      .from('attendance')
      .select(`${ATTENDANCE_COLUMNS}, members(full_name, member_code)`)
      .gte('checked_in_at', window.startISO)
      .lte('checked_in_at', window.endISO)
      .order('checked_in_at', { ascending: false });
    if (section !== 'all') q = q.eq('section', section);
    const { data } = await q;
    if (data) {
      const normalized = data.map((row: Record<string, unknown>) => {
        const m = row.members as { full_name?: string; member_code?: string } | null;
        return {
          ...(row as unknown as AttendanceRecord),
          member_name: m?.full_name || (row.member_name as string | undefined),
          member_code: m?.member_code || (row.member_code as string | undefined),
          synced: true,
        };
      });
      await db.attendance.bulkPut(normalized).catch(() => {});
    }
  }

  const allLocal = await db.attendance.toArray();
  return allLocal
    .filter(
      (a) =>
        (section === 'all' || a.section === section) &&
        a.checked_in_at >= window.startISO &&
        a.checked_in_at <= window.endISO
    )
    .sort((a, b) => b.checked_in_at.localeCompare(a.checked_in_at));
}

// ============================================================================
// LOCKERS
// ============================================================================
export async function fetchLockers(section: SectionFilter): Promise<Locker[]> {
  if (canUseRemote() && supabase) {
    let q = supabase
      .from('lockers')
      .select(`${LOCKER_COLUMNS}, members(full_name, member_code)`)
      .order('locker_number');
    if (section !== 'all') q = q.eq('section', section);
    const { data, error } = await q;

    if (!error && data) {
      const normalized: Locker[] = data.map((row: Record<string, unknown>) => {
        const rawMembers = row.members as
          | { full_name?: string; member_code?: string }
          | Array<{ full_name?: string; member_code?: string }>
          | null;
        const m = Array.isArray(rawMembers) ? rawMembers[0] : rawMembers;
        const { members: _ignore, ...rest } = row;
        return {
          ...(rest as unknown as Locker),
          member_name: m?.full_name ?? null,
          member_code: m?.member_code ?? null,
        };
      });

      // Backfill any assigned locker whose relation embed came back null
      const missingMemberIds = Array.from(
        new Set(
          normalized
            .filter((l) => Boolean(l.member_id && !l.member_name))
            .map((l) => l.member_id as string)
        )
      );
      if (missingMemberIds.length > 0) {
        const { data: memberRows } = await supabase
          .from('members')
          .select('id, full_name, member_code')
          .in('id', missingMemberIds);
        const byId = new Map(
          (memberRows || []).map((m) => [m.id as string, m as { full_name: string; member_code: string }])
        );
        for (const l of normalized) {
          if (l.member_id && !l.member_name) {
            const match = byId.get(l.member_id);
            if (match) {
              l.member_name = match.full_name;
              l.member_code = match.member_code;
            }
          }
        }
      }

      await db.lockers.bulkPut(normalized).catch(() => {});
      return normalized;
    }

    // Fallback to plain lockers query if relation embed fails
    if (error) {
      console.warn('Lockers join query failed, retrying plain select:', error.message);
      let plainQ = supabase.from('lockers').select(LOCKER_COLUMNS).order('locker_number');
      if (section !== 'all') plainQ = plainQ.eq('section', section);
      const { data: plainData, error: plainErr } = await plainQ;
      if (!plainErr && plainData) {
        const memberIds = Array.from(
          new Set(
            (plainData as Locker[])
              .filter((l) => Boolean(l.member_id))
              .map((l) => l.member_id as string)
          )
        );
        const byId = new Map<string, { full_name: string; member_code: string }>();
        if (memberIds.length > 0) {
          const { data: remoteMembers } = await supabase
            .from('members')
            .select('id, full_name, member_code')
            .in('id', memberIds);
          (remoteMembers || []).forEach((m) => {
            byId.set(m.id as string, {
              full_name: m.full_name as string,
              member_code: m.member_code as string,
            });
          });
        }
        const localMembers = await db.members.toArray();
        localMembers.forEach((m) => {
          if (!byId.has(m.id)) {
            byId.set(m.id, { full_name: m.full_name, member_code: m.member_code });
          }
        });
        const normalized: Locker[] = (plainData as Locker[]).map((l) => {
          const m = l.member_id ? byId.get(l.member_id) : undefined;
          return {
            ...l,
            member_name: m?.full_name ?? l.member_name ?? null,
            member_code: m?.member_code ?? l.member_code ?? null,
          };
        });
        await db.lockers.bulkPut(normalized).catch(() => {});
        return normalized;
      }
    }
  }

  const [list, localMembers] = await Promise.all([
    section === 'all'
      ? db.lockers.toArray()
      : db.lockers.where('section').equals(section).toArray(),
    db.members.toArray(),
  ]);
  const byId = new Map(localMembers.map((m) => [m.id, m]));
  return list
    .map((l) => {
      const m = l.member_id ? byId.get(l.member_id) : undefined;
      return {
        ...l,
        member_name: l.member_name || m?.full_name || null,
        member_code: l.member_code || m?.member_code || null,
      };
    })
    .sort((a, b) => a.locker_number.localeCompare(b.locker_number));
}

export async function saveLocker(locker: Locker): Promise<Locker> {
  const updated: Locker = { ...locker, updated_at: new Date().toISOString() };
  await db.lockers.put(updated);

  if (canUseRemote() && supabase) {
    const { error } = await supabase.from('lockers').upsert(
      {
        id: updated.id,
        locker_number: updated.locker_number,
        section: updated.section,
        status: updated.status,
        member_id: updated.member_id || null,
        monthly_fee: updated.monthly_fee,
        assigned_at: updated.assigned_at || null,
        expires_at: updated.expires_at || null,
        notes: updated.notes || null,
      },
      { onConflict: 'id' }
    );
    if (error) {
      await enqueueSyncAction('locker', uuidv4(), updated as unknown as Record<string, unknown>);
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('locker', uuidv4(), updated as unknown as Record<string, unknown>);
  }
  return updated;
}

// ============================================================================
// SUPPLEMENTS & POS SALES (Automatic Stock Deduction)
// ============================================================================
export async function fetchProducts(section: SectionFilter): Promise<SupplementProduct[]> {
  if (canUseRemote() && supabase) {
    let q = supabase.from('supplements_products').select(PRODUCT_COLUMNS).order('name');
    if (section !== 'all') q = q.eq('section', section);
    const { data, error } = await q;
    if (error) {
      console.warn('Products query failed, falling back to local cache:', error.message);
    } else if (data) {
      await db.products.bulkPut(data as SupplementProduct[]).catch(() => {});
      return data as SupplementProduct[];
    }
  }
  const list =
    section === 'all'
      ? await db.products.toArray()
      : await db.products.where('section').equals(section).toArray();
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveProduct(
  product: Omit<SupplementProduct, 'id'> & { id?: string }
): Promise<SupplementProduct> {
  const record: SupplementProduct = {
    ...product,
    id: product.id || uuidv4(),
    updated_at: new Date().toISOString(),
  };
  await db.products.put(record);
  if (canUseRemote() && supabase) {
    await supabase.from('supplements_products').upsert(record, { onConflict: 'id' });
  }
  return record;
}

export async function recordPosSale(params: {
  section: Section;
  memberId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  items: PosSaleItem[];
  discount: number;
  paymentMethod: PaymentMethod;
  soldBy?: string;
}): Promise<PosSale> {
  if (params.items.length === 0) {
    throw new Error('Cart is empty');
  }

  // Validate stock locally first
  for (const item of params.items) {
    const prod = await db.products.get(item.product_id);
    if (prod && prod.stock_qty < item.qty) {
      throw new Error(`Insufficient stock for ${prod.name} (only ${prod.stock_qty} left)`);
    }
  }

  const subtotal = params.items.reduce((sum, it) => sum + it.line_total, 0);
  const discount = Math.min(subtotal, Math.max(0, params.discount));
  const totalAmount = Math.max(0, subtotal - discount);
  const syncId = uuidv4();

  const sale: PosSale = {
    id: uuidv4(),
    receipt_no: generateReceiptNo('POS'),
    section: params.section,
    member_id: params.memberId || null,
    customer_name: params.customerName.trim() || 'Walk-in Customer',
    customer_phone: params.customerPhone || null,
    items: params.items,
    subtotal,
    discount,
    total_amount: totalAmount,
    payment_method: params.paymentMethod,
    sold_by: params.soldBy || null,
    sold_at: new Date().toISOString(),
    client_sync_id: syncId,
  };

  // Atomically deduct local stock & save sale in Dexie
  await db.transaction('rw', [db.products, db.posSales], async () => {
    for (const item of params.items) {
      const prod = await db.products.get(item.product_id);
      if (prod) {
        await db.products.update(prod.id, {
          stock_qty: Math.max(0, prod.stock_qty - item.qty),
          updated_at: new Date().toISOString(),
        });
      }
    }
    await db.posSales.put(sale);
  });

  if (canUseRemote() && supabase) {
    const { data, error } = await supabase.rpc('record_pos_sale', {
      p_receipt_no: sale.receipt_no,
      p_section: sale.section,
      p_member_id: sale.member_id,
      p_customer_name: sale.customer_name,
      p_items: sale.items,
      p_subtotal: sale.subtotal,
      p_discount: sale.discount,
      p_total_amount: sale.total_amount,
      p_payment_method: sale.payment_method,
      p_client_sync_id: syncId,
    });
    if (!error && data) {
      return { ...(data as PosSale), customer_phone: sale.customer_phone };
    }
    if (error) {
      await enqueueSyncAction('pos_sale', syncId, sale as unknown as Record<string, unknown>);
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('pos_sale', syncId, sale as unknown as Record<string, unknown>);
  }

  return sale;
}

export async function fetchPosSales(section: SectionFilter, limit = 100): Promise<PosSale[]> {
  if (canUseRemote() && supabase) {
    let q = supabase.from('pos_sales').select(POS_SALE_COLUMNS).order('sold_at', { ascending: false }).limit(limit);
    if (section !== 'all') q = q.eq('section', section);
    const { data } = await q;
    if (data) {
      await db.posSales.bulkPut(data as PosSale[]).catch(() => {});
      return data as PosSale[];
    }
  }
  const list =
    section === 'all'
      ? await db.posSales.toArray()
      : await db.posSales.where('section').equals(section).toArray();
  return list.sort((a, b) => b.sold_at.localeCompare(a.sold_at)).slice(0, limit);
}

// ============================================================================
// EXPENSES & OWNER PROFIT / LOSS REPORT
// ============================================================================
export async function fetchExpenses(monthISO: string, section: SectionFilter): Promise<Expense[]> {
  const { start, end } = getMonthDateBounds(monthISO);

  if (canUseRemote() && supabase) {
    let q = supabase
      .from('expenses')
      .select(EXPENSE_COLUMNS)
      .gte('expense_date', start)
      .lte('expense_date', end)
      .order('expense_date', { ascending: false });
    if (section !== 'all') q = q.eq('section', section);
    const { data } = await q;
    if (data) {
      await db.expenses.bulkPut(data as Expense[]).catch(() => {});
      return data as Expense[];
    }
  }

  const all = await db.expenses.toArray();
  return all
    .filter((e) => {
      if (e.expense_date < start || e.expense_date > end) return false;
      if (section !== 'all' && e.section !== section) return false;
      return true;
    })
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
}

export async function saveExpense(
  input: Omit<Expense, 'id' | 'client_sync_id'> & { id?: string }
): Promise<Expense> {
  const syncId = uuidv4();
  const expense: Expense = {
    ...input,
    id: input.id || uuidv4(),
    client_sync_id: syncId,
    created_at: new Date().toISOString(),
  };

  await db.expenses.put(expense);

  if (canUseRemote() && supabase) {
    const { error } = await supabase.from('expenses').upsert(expense, {
      onConflict: 'client_sync_id',
    });
    if (error) {
      await enqueueSyncAction('expense', syncId, expense as unknown as Record<string, unknown>);
    }
  } else if (isSupabaseConfigured) {
    await enqueueSyncAction('expense', syncId, expense as unknown as Record<string, unknown>);
  }

  return expense;
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await db.expenses.delete(expenseId);
  if (canUseRemote() && supabase) {
    await supabase.from('expenses').delete().eq('id', expenseId);
  }
}

export async function fetchProfitLossSummary(
  monthISO: string,
  section: SectionFilter
): Promise<ProfitLossSummary> {
  const { start, end } = getMonthDateBounds(monthISO);

  let payments: Payment[] = [];
  let sales: PosSale[] = [];
  let expenses: Expense[] = [];

  if (canUseRemote() && supabase) {
    const [pRes, sRes, eRes] = await Promise.all([
      supabase
        .from('payments')
        .select('section, amount_paid, paid_at')
        .gte('paid_at', `${start}T00:00:00Z`)
        .lte('paid_at', `${end}T23:59:59Z`),
      supabase
        .from('pos_sales')
        .select('section, total_amount, sold_at')
        .gte('sold_at', `${start}T00:00:00Z`)
        .lte('sold_at', `${end}T23:59:59Z`),
      supabase
        .from('expenses')
        .select('section, category, amount, expense_date')
        .gte('expense_date', start)
        .lte('expense_date', end),
    ]);
    payments = (pRes.data as Payment[]) || [];
    sales = (sRes.data as PosSale[]) || [];
    expenses = (eRes.data as Expense[]) || [];
  } else {
    const [allP, allS, allE] = await Promise.all([
      db.payments.toArray(),
      db.posSales.toArray(),
      db.expenses.toArray(),
    ]);
    payments = allP.filter((p) => p.paid_at.slice(0, 10) >= start && p.paid_at.slice(0, 10) <= end);
    sales = allS.filter((s) => s.sold_at.slice(0, 10) >= start && s.sold_at.slice(0, 10) <= end);
    expenses = allE.filter((e) => e.expense_date >= start && e.expense_date <= end);
  }

  const bySection: ProfitLossSummary['by_section'] = {
    gym: { fee_revenue: 0, pos_revenue: 0, expenses: 0, net: 0 },
    boxing: { fee_revenue: 0, pos_revenue: 0, expenses: 0, net: 0 },
    karate: { fee_revenue: 0, pos_revenue: 0, expenses: 0, net: 0 },
  };
  let sharedExpenses = 0;

  const byCategory: Record<ExpenseCategory, number> = {
    rent: 0,
    electricity: 0,
    trainer_salary: 0,
    maintenance: 0,
    equipment: 0,
    marketing: 0,
    other: 0,
  };

  for (const p of payments) {
    if (bySection[p.section]) {
      bySection[p.section].fee_revenue += Number(p.amount_paid || 0);
    }
  }
  for (const s of sales) {
    if (bySection[s.section]) {
      bySection[s.section].pos_revenue += Number(s.total_amount || 0);
    }
  }
  for (const e of expenses) {
    const amt = Number(e.amount || 0);
    if (e.section === 'shared') {
      sharedExpenses += amt;
    } else if (bySection[e.section]) {
      bySection[e.section].expenses += amt;
    }
    if (section === 'all' || e.section === section) {
      byCategory[e.category] = (byCategory[e.category] || 0) + amt;
    }
  }

  (['gym', 'boxing', 'karate'] as Section[]).forEach((sec) => {
    bySection[sec].net =
      bySection[sec].fee_revenue + bySection[sec].pos_revenue - bySection[sec].expenses;
  });

  const feeRevenue =
    section === 'all'
      ? bySection.gym.fee_revenue + bySection.boxing.fee_revenue + bySection.karate.fee_revenue
      : bySection[section].fee_revenue;
  const posRevenue =
    section === 'all'
      ? bySection.gym.pos_revenue + bySection.boxing.pos_revenue + bySection.karate.pos_revenue
      : bySection[section].pos_revenue;
  const totalExpenses =
    section === 'all'
      ? bySection.gym.expenses + bySection.boxing.expenses + bySection.karate.expenses + sharedExpenses
      : bySection[section].expenses;

  const totalRevenue = feeRevenue + posRevenue;
  const netProfit = totalRevenue - totalExpenses;
  const marginPercent = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

  return {
    month: monthISO,
    section,
    fee_revenue: feeRevenue,
    pos_revenue: posRevenue,
    total_revenue: totalRevenue,
    total_expenses: totalExpenses,
    net_profit: netProfit,
    margin_percent: marginPercent,
    by_section: bySection,
    shared_expenses: sharedExpenses,
    by_expense_category: byCategory,
  };
}

// ============================================================================
// BRANDING SETTINGS
// ============================================================================
export async function fetchBrandingSettings(): Promise<BrandingSettings> {
  if (canUseRemote() && supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      return DEFAULT_BRANDING;
    }
    const { data } = await supabase
      .from('branding_settings')
      .select(BRANDING_COLUMNS)
      .eq('id', 1)
      .maybeSingle();
    if (data) {
      const normalized: BrandingSettings = {
        ...(data as BrandingSettings),
        currency_symbol: normalizeCurrencySymbol((data as BrandingSettings).currency_symbol),
      };
      await db.branding.put(normalized);
      return normalized;
    }
  }
  const local = await db.branding.get(1);
  if (!local) return DEFAULT_BRANDING;
  const cleanCurrency = normalizeCurrencySymbol(local.currency_symbol);
  if (cleanCurrency !== local.currency_symbol) {
    const healed: BrandingSettings = { ...local, currency_symbol: cleanCurrency };
    await db.branding.put(healed).catch(() => {});
    return healed;
  }
  return local;
}

export async function saveBrandingSettings(settings: BrandingSettings): Promise<BrandingSettings> {
  const record: BrandingSettings = {
    ...settings,
    id: 1,
    currency_symbol: normalizeCurrencySymbol(settings.currency_symbol),
    updated_at: new Date().toISOString(),
  };
  await db.branding.put(record);

  if (canUseRemote() && supabase) {
    const { error } = await supabase.from('branding_settings').upsert(record, { onConflict: 'id' });
    if (error) throw error;
  }
  return record;
}

// ============================================================================
// DASHBOARD OVERVIEW STATS
// ============================================================================
export interface DailyTrendPoint {
  date: string;
  label: string;
  revenue: number;
  checkins: number;
}

export interface SectionBreakdownPoint {
  section: Section;
  name: string;
  members: number;
  revenue: number;
  color: string;
}

export interface DashboardStats {
  totalMembers: number;
  activeMembers: number;
  expiringTomorrowMembers: number;
  dueSoonMembers: number;
  frozenMembers: number;
  expiredMembers: number;
  totalDueAmount: number;
  todayCheckins: number;
  monthlyFeeRevenue: number;
  monthlyPosRevenue: number;
  totalProducts: number;
  lowStockCount: number;
  assignedLockers: number;
  availableLockers: number;
  maintenanceLockers: number;
  totalLockers: number;
  dueAlertMembers: Member[];
  dailyTrend: DailyTrendPoint[];
  sectionBreakdown: SectionBreakdownPoint[];
}

async function fetchRecentAttendanceForTrend(
  section: SectionFilter,
  sinceGymDayKey: string
): Promise<AttendanceRecord[]> {
  const startWindow = getGymDayWindow(sinceGymDayKey);

  if (canUseRemote() && supabase) {
    let q = supabase
      .from('attendance')
      .select('id, member_id, section, check_in_date, checked_in_at, status_snapshot, due_snapshot, client_sync_id')
      .gte('checked_in_at', startWindow.startISO)
      .order('checked_in_at', { ascending: true })
      .limit(2000);
    if (section !== 'all') q = q.eq('section', section);
    const { data, error } = await q;
    if (!error && data) {
      return data as AttendanceRecord[];
    }
  }
  const all = await db.attendance.toArray();
  return all.filter(
    (a) =>
      (a.checked_in_at >= startWindow.startISO || a.check_in_date >= sinceGymDayKey) &&
      (section === 'all' || a.section === section)
  );
}

async function fetchLiveMembersForStats(
  section: SectionFilter,
  includeFullFields = false
): Promise<Member[]> {
  if (canUseRemote() && supabase) {
    const collected: Member[] = [];
    const pageSize = 1000;
    let failed = false;

    for (let offset = 0; offset < 10000; offset += pageSize) {
      let q = supabase
        .from('members')
        .select(includeFullFields ? MEMBER_COLUMNS : MEMBER_STATS_COLUMNS)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (section !== 'all') q = q.eq('section', section);

      const { data, error } = await q;
      if (error) {
        failed = true;
        console.warn('Live members stats query failed, falling back to Dexie:', error.message);
        break;
      }
      if (!data || data.length === 0) break;
      collected.push(...(data as unknown as Member[]));
      if (data.length < pageSize) break;
    }

    if (!failed) {
      if (includeFullFields && collected.length > 0) {
        await db.members.bulkPut(collected).catch(() => {});
      }
      return collected;
    }
  }

  return section === 'all'
    ? db.members.toArray()
    : db.members.where('section').equals(section).toArray();
}

export async function fetchDashboardStats(section: SectionFilter): Promise<DashboardStats> {
  const gymDay = getGymDayKey();
  const today = todayISO();
  const pktTomorrow = getPktTomorrowISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const trendStart = addDaysISO(gymDay, -13);

  const [members, todayAtt, recentAtt, payments, posSales, products, lockers] = await Promise.all([
    fetchLiveMembersForStats(section),
    fetchTodayAttendance(section, gymDay),
    fetchRecentAttendanceForTrend(section, trendStart),
    fetchRecentPayments(section, 500),
    fetchPosSales(section, 500),
    fetchProducts(section),
    fetchLockers(section),
  ]);

  let totalActiveRoster = 0;
  let activeMembers = 0;
  let expiringTomorrowMembers = 0;
  let dueSoonMembers = 0;
  let frozenMembers = 0;
  let expiredMembers = 0;
  let totalDueAmount = 0;
  const dueAlertMembers: Member[] = [];

  const secCounts: Record<Section, { members: number; revenue: number }> = {
    gym: { members: 0, revenue: 0 },
    boxing: { members: 0, revenue: 0 },
    karate: { members: 0, revenue: 0 },
  };

  for (const m of members) {
    const eff = getMemberEffectiveStatus(m, today);
    // Archived members are hidden from active roster counts & alerts while accounting revenue stays intact
    if (eff === 'archived') continue;

    totalActiveRoster++;
    if (secCounts[m.section]) secCounts[m.section].members++;
    if (m.status === 'active' && m.end_date === pktTomorrow) {
      expiringTomorrowMembers++;
    }
    if (eff === 'active') activeMembers++;
    else if (eff === 'due_soon') {
      activeMembers++;
      dueSoonMembers++;
    } else if (eff === 'frozen') frozenMembers++;
    else if (eff === 'expired') expiredMembers++;

    totalDueAmount += Number(m.due_amount || 0);
    if (eff !== 'suspended' && (m.due_amount > 0 || eff === 'due_soon' || eff === 'expired')) {
      dueAlertMembers.push(m);
    }
  }

  dueAlertMembers.sort((a, b) => (b.due_amount || 0) - (a.due_amount || 0));

  const monthlyPayments = payments.filter((p) => p.paid_at.slice(0, 10) >= monthStart);
  const monthlySales = posSales.filter((s) => s.sold_at.slice(0, 10) >= monthStart);

  for (const p of monthlyPayments) {
    if (secCounts[p.section]) secCounts[p.section].revenue += Number(p.amount_paid || 0);
  }
  for (const s of monthlySales) {
    if (secCounts[s.section]) secCounts[s.section].revenue += Number(s.total_amount || 0);
  }

  const monthlyFeeRevenue = monthlyPayments.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
  const monthlyPosRevenue = monthlySales.reduce((sum, s) => sum + Number(s.total_amount || 0), 0);

  // Build 14-day trend series aligned strictly to Asia/Karachi (PKT) 5:00 AM Gym Day rollover
  const trendMap = new Map<string, DailyTrendPoint>();
  for (let i = 13; i >= 0; i--) {
    const d = addDaysISO(gymDay, -i);
    const dt = new Date(`${d}T00:00:00Z`);
    const label = dt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    trendMap.set(d, { date: d, label, revenue: 0, checkins: 0 });
  }
  for (const p of payments) {
    const dayKey = getGymDayKeyFromTimestamp(p.paid_at);
    const pt = dayKey ? trendMap.get(dayKey) : undefined;
    if (pt) pt.revenue += Number(p.amount_paid || 0);
  }
  for (const s of posSales) {
    const dayKey = getGymDayKeyFromTimestamp(s.sold_at);
    const pt = dayKey ? trendMap.get(dayKey) : undefined;
    if (pt) pt.revenue += Number(s.total_amount || 0);
  }
  for (const a of recentAtt) {
    const dayKey = getGymDayKeyFromTimestamp(a.checked_in_at) || a.check_in_date;
    const pt = dayKey ? trendMap.get(dayKey) : undefined;
    if (pt) pt.checkins += 1;
  }
  // Guarantee Today's Check-Ins KPI and the current Gym Day chart bar always match exactly
  const todayPoint = trendMap.get(gymDay);
  if (todayPoint) {
    todayPoint.checkins = todayAtt.length;
  }

  const sectionBreakdown: SectionBreakdownPoint[] = [
    { section: 'gym', name: 'Gym', members: secCounts.gym.members, revenue: secCounts.gym.revenue, color: '#F59E0B' },
    { section: 'boxing', name: 'Boxing', members: secCounts.boxing.members, revenue: secCounts.boxing.revenue, color: '#EF4444' },
    { section: 'karate', name: 'Karate', members: secCounts.karate.members, revenue: secCounts.karate.revenue, color: '#10B981' },
  ];

  return {
    totalMembers: totalActiveRoster,
    activeMembers,
    expiringTomorrowMembers,
    dueSoonMembers,
    frozenMembers,
    expiredMembers,
    totalDueAmount,
    todayCheckins: todayAtt.length,
    monthlyFeeRevenue,
    monthlyPosRevenue,
    totalProducts: products.length,
    lowStockCount: products.filter((p) => p.stock_qty <= p.low_stock_threshold).length,
    assignedLockers: lockers.filter((l) => l.status === 'assigned').length,
    availableLockers: lockers.filter((l) => l.status === 'available').length,
    maintenanceLockers: lockers.filter((l) => l.status === 'maintenance').length,
    totalLockers: lockers.length,
    dueAlertMembers: dueAlertMembers.slice(0, 12),
    dailyTrend: Array.from(trendMap.values()),
    sectionBreakdown,
  };
}
