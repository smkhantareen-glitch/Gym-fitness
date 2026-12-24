import Dexie, { type EntityTable } from 'dexie';
import type {
  AttendanceRecord,
  BrandingSettings,
  Expense,
  FreezeLog,
  Locker,
  Member,
  Payment,
  Plan,
  PosSale,
  SupplementProduct,
  SyncQueueItem,
} from '@/types/database';
import { addDaysISO, todayISO, uuidv4 } from '@/lib/dateUtils';

export class IronDojoOfflineDB extends Dexie {
  members!: EntityTable<Member, 'id'>;
  plans!: EntityTable<Plan, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  attendance!: EntityTable<AttendanceRecord, 'id'>;
  freezeLogs!: EntityTable<FreezeLog, 'id'>;
  lockers!: EntityTable<Locker, 'id'>;
  products!: EntityTable<SupplementProduct, 'id'>;
  posSales!: EntityTable<PosSale, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  branding!: EntityTable<BrandingSettings, 'id'>;
  syncQueue!: EntityTable<SyncQueueItem, 'id'>;

  constructor() {
    super('IronDojoProDB');
    this.version(1).stores({
      members: 'id, &member_code, section, status, phone, full_name, end_date, updated_at',
      plans: 'id, section, duration_type, is_active',
      payments: 'id, &receipt_no, member_id, section, paid_at, client_sync_id',
      attendance: 'id, &client_sync_id, member_id, section, check_in_date, checked_in_at',
      freezeLogs: 'id, member_id, section, frozen_at, client_sync_id',
      lockers: 'id, [section+locker_number], section, status, member_id',
      products: 'id, &sku, section, category, is_active',
      posSales: 'id, &receipt_no, section, member_id, sold_at, client_sync_id',
      expenses: 'id, section, category, expense_date, client_sync_id',
      branding: 'id',
      syncQueue: '++id, &client_sync_id, entity, status, created_at',
    });
  }
}

export const db = new IronDojoOfflineDB();

/**
 * Counts all pending or failed mutations in the offline sync queue.
 */
export async function countUnsyncedActions(): Promise<number> {
  return db.syncQueue.where('status').anyOf(['pending', 'failed']).count();
}

/**
 * Securely wipes all cached user/section data and sync queue from IndexedDB
 * on sign-out or when switching between different authenticated accounts.
 */
export async function clearAllOfflineData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.members,
      db.plans,
      db.payments,
      db.attendance,
      db.freezeLogs,
      db.lockers,
      db.products,
      db.posSales,
      db.expenses,
      db.branding,
      db.syncQueue,
    ],
    async () => {
      await Promise.all([
        db.members.clear(),
        db.plans.clear(),
        db.payments.clear(),
        db.attendance.clear(),
        db.freezeLogs.clear(),
        db.lockers.clear(),
        db.products.clear(),
        db.posSales.clear(),
        db.expenses.clear(),
        db.branding.clear(),
        db.syncQueue.clear(),
      ]);
    }
  );
}

export const DEFAULT_BRANDING: BrandingSettings = {
  id: 1,
  gym_name: 'Yahya Fitness',
  logo_url: null,
  primary_color: '#F59E0B',
  receipt_footer: 'Thank you for training with us! Stay disciplined, stay strong.',
  address: '120 Fitness Boulevard, Main Commercial Area',
  phone: '+92 300 5550199',
  currency_symbol: 'Rs.',
  whatsapp_country_code: '92',
};

/**
 * Seeds realistic local demo data ONLY when IndexedDB is empty and Supabase is not configured.
 */
export async function seedDemoDatabaseIfEmpty(): Promise<void> {
  const existingBranding = await db.branding.get(1);
  if (!existingBranding) {
    await db.branding.put(DEFAULT_BRANDING);
  }

  const planCount = await db.plans.count();
  if (planCount > 0) return;

  const today = todayISO();
  const plans: Plan[] = [
    { id: 'plan-gym-m', section: 'gym', name: 'Gym Monthly Standard', duration_type: 'monthly', duration_days: 30, price: 4500, admission_fee: 2000, pt_addon_fee: 6000, is_active: true },
    { id: 'plan-gym-q', section: 'gym', name: 'Gym Quarterly Pro', duration_type: 'quarterly', duration_days: 90, price: 12000, admission_fee: 1500, pt_addon_fee: 15000, is_active: true },
    { id: 'plan-gym-a', section: 'gym', name: 'Gym Annual VIP', duration_type: 'annual', duration_days: 365, price: 42000, admission_fee: 0, pt_addon_fee: 50000, is_active: true },
    { id: 'plan-box-m', section: 'boxing', name: 'Boxing Monthly Ring Pass', duration_type: 'monthly', duration_days: 30, price: 5500, admission_fee: 2500, pt_addon_fee: 7500, is_active: true },
    { id: 'plan-box-q', section: 'boxing', name: 'Boxing Quarterly Fighter', duration_type: 'quarterly', duration_days: 90, price: 15000, admission_fee: 2000, pt_addon_fee: 18000, is_active: true },
    { id: 'plan-box-a', section: 'boxing', name: 'Boxing Annual Champion', duration_type: 'annual', duration_days: 365, price: 52000, admission_fee: 0, pt_addon_fee: 60000, is_active: true },
    { id: 'plan-kar-m', section: 'karate', name: 'Karate Monthly Dojo', duration_type: 'monthly', duration_days: 30, price: 4000, admission_fee: 1500, pt_addon_fee: 5000, is_active: true },
    { id: 'plan-kar-q', section: 'karate', name: 'Karate Quarterly Belt Prep', duration_type: 'quarterly', duration_days: 90, price: 10800, admission_fee: 1000, pt_addon_fee: 13000, is_active: true },
    { id: 'plan-kar-a', section: 'karate', name: 'Karate Annual Black Belt', duration_type: 'annual', duration_days: 365, price: 38000, admission_fee: 0, pt_addon_fee: 45000, is_active: true },
  ];

  const firstNames = [
    'Hamza', 'Bilal', 'Usman', 'Ayesha', 'Zainab', 'Tariq', 'Saad', 'Hina', 'Faisal', 'Omar',
    'Kamran', 'Nadia', 'Raza', 'Hassan', 'Sana', 'Imran', 'Danish', 'Maha', 'Farhan', 'Ali',
    'Zohaib', 'Taimoor', 'Sadia', 'Waqas', 'Noman', 'Rabia', 'Shahzaib', 'Amina', 'Junaid', 'Salman',
  ];
  const lastNames = [
    'Khan', 'Ahmed', 'Malik', 'Siddiqui', 'Raza', 'Qureshi', 'Butt', 'Sheikh', 'Chaudhry', 'Mirza',
    'Javed', 'Tariq', 'Iqbal', 'Shah', 'Hussain',
  ];

  const members: Member[] = [];
  const payments: Payment[] = [];
  const attendance: AttendanceRecord[] = [];
  const sections: Array<'gym' | 'boxing' | 'karate'> = ['gym', 'boxing', 'karate'];

  for (let i = 0; i < 66; i++) {
    const section = sections[i % 3];
    const secPlans = plans.filter((p) => p.section === section);
    const plan = secPlans[i % secPlans.length];
    const codePrefix = section === 'gym' ? 'GYM' : section === 'boxing' ? 'BOX' : 'KAR';
    const seq = Math.floor(i / 3) + 1001;
    const memberId = `mem-${section}-${seq}`;
    const fullName = `${firstNames[i % firstNames.length]} ${lastNames[(i * 3) % lastNames.length]}`;
    const phone = `03${(i % 4) + 0}${String(10000000 + i * 13791).slice(0, 8)}`;

    // Mix of Active, Due Soon, Frozen, Expired
    let status: Member['status'] = 'active';
    let endOffset = 18 + (i % 40);
    let frozenAt: string | null = null;
    let frozenDays = 0;
    let freezeReason: string | null = null;

    if (i % 11 === 0) {
      status = 'frozen';
      frozenAt = addDaysISO(today, -6);
      frozenDays = 4;
      endOffset = 15;
      freezeReason = 'Out of city travel';
    } else if (i % 9 === 0) {
      status = 'expired';
      endOffset = -(2 + (i % 15));
    } else if (i % 7 === 0) {
      status = 'active';
      endOffset = 2 + (i % 5); // Due soon (<= 7 days)
    }

    const hasPt = i % 5 === 0;
    const totalFee = plan.price + (hasPt ? plan.pt_addon_fee : 0);
    const dueAmount = i % 4 === 0 ? 1500 : i % 6 === 0 ? 2500 : 0;
    const paidAmount = Math.max(0, totalFee - dueAmount);
    const startDate = addDaysISO(today, endOffset - plan.duration_days);
    const endDate = addDaysISO(today, endOffset);

    const member: Member = {
      id: memberId,
      member_code: `${codePrefix}-${seq}`,
      section,
      full_name: fullName,
      phone,
      email: `${fullName.toLowerCase().replace(/\s+/g, '.')}@example.com`,
      gender: i % 4 === 3 ? 'female' : 'male',
      status,
      current_plan_id: plan.id,
      plan_name: plan.name,
      start_date: startDate,
      end_date: endDate,
      frozen_at: frozenAt,
      frozen_days: frozenDays,
      freeze_reason: freezeReason,
      total_fee: totalFee,
      paid_amount: paidAmount,
      due_amount: dueAmount,
      has_pt_addon: hasPt,
      notes: hasPt ? 'Includes personal training sessions' : '',
      client_sync_id: uuidv4(),
      created_at: new Date(Date.now() - i * 86400_000).toISOString(),
      updated_at: new Date().toISOString(),
    };
    members.push(member);

    // Seed payments for recent members in current month
    if (i < 24) {
      const paidDate = addDaysISO(today, -(i % 15));
      payments.push({
        id: `pay-${i + 1}`,
        receipt_no: `FEE-${today.slice(0, 7).replace('-', '')}-${String(1001 + i)}`,
        member_id: member.id,
        member_name: member.full_name,
        member_code: member.member_code,
        member_phone: member.phone || undefined,
        section,
        plan_id: plan.id,
        plan_name: plan.name,
        plan_fee: plan.price,
        admission_fee: i % 3 === 0 ? plan.admission_fee : 0,
        pt_addon_fee: hasPt ? plan.pt_addon_fee : 0,
        discount: i % 6 === 0 ? 500 : 0,
        net_amount: totalFee,
        amount_paid: paidAmount,
        due_after: dueAmount,
        payment_method: i % 3 === 0 ? 'cash' : i % 3 === 1 ? 'bank_transfer' : 'card',
        paid_at: `${paidDate}T10:${String((i * 7) % 59).padStart(2, '0')}:00.000Z`,
        client_sync_id: uuidv4(),
      });
    }

    // Seed today's attendance for a few active members
    if (i < 12 && status === 'active') {
      attendance.push({
        id: `att-${i + 1}`,
        member_id: member.id,
        member_name: member.full_name,
        member_code: member.member_code,
        section,
        check_in_date: today,
        checked_in_at: new Date(Date.now() - (i + 1) * 900_000).toISOString(),
        status_snapshot: status,
        due_snapshot: dueAmount,
        client_sync_id: uuidv4(),
        synced: true,
      });
    }
  }

  // Lockers (12 per section)
  const lockers: Locker[] = [];
  sections.forEach((sec) => {
    const secMembers = members.filter((m) => m.section === sec && m.status === 'active');
    const prefix = sec === 'gym' ? 'G' : sec === 'boxing' ? 'B' : 'K';
    for (let n = 1; n <= 12; n++) {
      const assigned = n <= 5 && secMembers[n - 1];
      const maint = n === 12;
      lockers.push({
        id: `lck-${sec}-${n}`,
        locker_number: `${prefix}-${String(n).padStart(2, '0')}`,
        section: sec,
        status: maint ? 'maintenance' : assigned ? 'assigned' : 'available',
        member_id: assigned ? assigned.id : null,
        member_name: assigned ? assigned.full_name : null,
        member_code: assigned ? assigned.member_code : null,
        monthly_fee: 500,
        assigned_at: assigned ? addDaysISO(today, -10) : null,
        expires_at: assigned ? addDaysISO(today, 20) : null,
        notes: maint ? 'Lock cylinder replacement pending' : '',
        updated_at: new Date().toISOString(),
      });
    }
  });

  // Supplements & Gear
  const products: SupplementProduct[] = [
    { id: 'prod-1', sku: 'SUP-WHEY-01', name: 'Gold Whey Isolate 2kg', category: 'Protein', section: 'gym', price: 16500, cost_price: 13000, stock_qty: 14, low_stock_threshold: 4, is_active: true },
    { id: 'prod-2', sku: 'SUP-CREA-02', name: 'Creatine Monohydrate 300g', category: 'Performance', section: 'gym', price: 4800, cost_price: 3400, stock_qty: 22, low_stock_threshold: 5, is_active: true },
    { id: 'prod-3', sku: 'SUP-PRE-03', name: 'Nitro Pre-Workout 30 Serv', category: 'Pre-Workout', section: 'gym', price: 5900, cost_price: 4100, stock_qty: 3, low_stock_threshold: 4, is_active: true },
    { id: 'prod-4', sku: 'SUP-BCAA-04', name: 'Hydra BCAA Electrolytes', category: 'Recovery', section: 'gym', price: 4200, cost_price: 2900, stock_qty: 18, low_stock_threshold: 5, is_active: true },
    { id: 'prod-5', sku: 'BOX-GLV-01', name: 'Pro Leather Boxing Gloves 14oz', category: 'Gear', section: 'boxing', price: 7500, cost_price: 5200, stock_qty: 10, low_stock_threshold: 3, is_active: true },
    { id: 'prod-6', sku: 'BOX-WRP-02', name: '4.5m Cotton Hand Wraps (Pair)', category: 'Gear', section: 'boxing', price: 1200, cost_price: 650, stock_qty: 35, low_stock_threshold: 8, is_active: true },
    { id: 'prod-7', sku: 'BOX-GRD-03', name: 'Dual-Layer Mouthguard', category: 'Safety', section: 'boxing', price: 950, cost_price: 450, stock_qty: 4, low_stock_threshold: 6, is_active: true },
    { id: 'prod-8', sku: 'KAR-GI-01', name: 'Heavyweight Karate Gi Uniform', category: 'Apparel', section: 'karate', price: 6800, cost_price: 4500, stock_qty: 15, low_stock_threshold: 4, is_active: true },
    { id: 'prod-9', sku: 'KAR-BLT-02', name: 'Cotton Obi Ranking Belt', category: 'Apparel', section: 'karate', price: 850, cost_price: 400, stock_qty: 40, low_stock_threshold: 10, is_active: true },
  ];

  // Sample POS Sales
  const posSales: PosSale[] = [
    {
      id: 'pos-1',
      receipt_no: `POS-${today.slice(0, 7).replace('-', '')}-2001`,
      section: 'gym',
      member_id: members[0].id,
      customer_name: members[0].full_name,
      customer_phone: members[0].phone,
      items: [{ product_id: 'prod-1', sku: 'SUP-WHEY-01', name: 'Gold Whey Isolate 2kg', qty: 1, unit_price: 16500, line_total: 16500 }],
      subtotal: 16500,
      discount: 500,
      total_amount: 16000,
      payment_method: 'cash',
      sold_at: `${addDaysISO(today, -2)}T14:20:00.000Z`,
      client_sync_id: uuidv4(),
    },
    {
      id: 'pos-2',
      receipt_no: `POS-${today.slice(0, 7).replace('-', '')}-2002`,
      section: 'boxing',
      member_id: members[1].id,
      customer_name: members[1].full_name,
      customer_phone: members[1].phone,
      items: [
        { product_id: 'prod-5', sku: 'BOX-GLV-01', name: 'Pro Leather Boxing Gloves 14oz', qty: 1, unit_price: 7500, line_total: 7500 },
        { product_id: 'prod-6', sku: 'BOX-WRP-02', name: '4.5m Cotton Hand Wraps (Pair)', qty: 2, unit_price: 1200, line_total: 2400 },
      ],
      subtotal: 9900,
      discount: 0,
      total_amount: 9900,
      payment_method: 'card',
      sold_at: `${addDaysISO(today, -1)}T17:40:00.000Z`,
      client_sync_id: uuidv4(),
    },
    {
      id: 'pos-3',
      receipt_no: `POS-${today.slice(0, 7).replace('-', '')}-2003`,
      section: 'karate',
      member_id: members[2].id,
      customer_name: members[2].full_name,
      customer_phone: members[2].phone,
      items: [{ product_id: 'prod-8', sku: 'KAR-GI-01', name: 'Heavyweight Karate Gi Uniform', qty: 1, unit_price: 6800, line_total: 6800 }],
      subtotal: 6800,
      discount: 0,
      total_amount: 6800,
      payment_method: 'mobile_wallet',
      sold_at: `${today}T09:15:00.000Z`,
      client_sync_id: uuidv4(),
    },
  ];

  // Sample Expenses for current month
  const expenses: Expense[] = [
    { id: 'exp-1', section: 'shared', category: 'rent', title: 'Monthly Facility Building Rent', amount: 85000, expense_date: `${today.slice(0, 7)}-01`, payment_method: 'bank_transfer', notes: 'Paid to landlord', client_sync_id: uuidv4() },
    { id: 'exp-2', section: 'shared', category: 'electricity', title: 'Commercial Electricity & AC Bill', amount: 34500, expense_date: `${today.slice(0, 7)}-05`, payment_method: 'bank_transfer', notes: 'Peak summer tariff', client_sync_id: uuidv4() },
    { id: 'exp-3', section: 'gym', category: 'trainer_salary', title: 'Gym Floor Trainers Payroll', amount: 55000, expense_date: `${today.slice(0, 7)}-03`, payment_method: 'bank_transfer', notes: '2 full-time trainers', client_sync_id: uuidv4() },
    { id: 'exp-4', section: 'boxing', category: 'trainer_salary', title: 'Head Boxing Coach Stipend', amount: 38000, expense_date: `${today.slice(0, 7)}-03`, payment_method: 'cash', notes: '', client_sync_id: uuidv4() },
    { id: 'exp-5', section: 'karate', category: 'trainer_salary', title: 'Karate Sensei Monthly Fee', amount: 32000, expense_date: `${today.slice(0, 7)}-03`, payment_method: 'bank_transfer', notes: '', client_sync_id: uuidv4() },
    { id: 'exp-6', section: 'gym', category: 'maintenance', title: 'Treadmill Belt & Cable Servicing', amount: 9200, expense_date: addDaysISO(today, -3), payment_method: 'cash', notes: 'Preventive service', client_sync_id: uuidv4() },
  ];

  await db.transaction(
    'rw',
    [db.plans, db.members, db.payments, db.attendance, db.lockers, db.products, db.posSales, db.expenses],
    async () => {
      await db.plans.bulkPut(plans);
      await db.members.bulkPut(members);
      await db.payments.bulkPut(payments);
      await db.attendance.bulkPut(attendance);
      await db.lockers.bulkPut(lockers);
      await db.products.bulkPut(products);
      await db.posSales.bulkPut(posSales);
      await db.expenses.bulkPut(expenses);
    }
  );
}
