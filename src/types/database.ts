export type Section = 'gym' | 'boxing' | 'karate';
export type SectionFilter = Section | 'all';
export type ExpenseSection = Section | 'shared';
export type UserRole = 'owner' | 'staff';

export type MemberStatus = 'active' | 'frozen' | 'expired' | 'suspended' | 'archived';
export type MemberStatusFilter =
  | 'all'
  | 'active'
  | 'expiring_tomorrow'
  | 'frozen'
  | 'expired'
  | 'due_soon'
  | 'suspended'
  | 'archived';

export type PlanDuration = 'monthly' | 'quarterly' | 'annual';
export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'mobile_wallet';
export type PaymentStatus = 'paid' | 'pending';
export type LockerStatus = 'available' | 'assigned' | 'maintenance';
export type ExpenseCategory =
  | 'rent'
  | 'electricity'
  | 'trainer_salary'
  | 'maintenance'
  | 'equipment'
  | 'marketing'
  | 'other';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  assigned_section: Section | null;
  is_active: boolean;
}

export interface BrandingSettings {
  id: number;
  gym_name: string;
  logo_url: string | null;
  primary_color: string;
  receipt_footer: string;
  address: string;
  phone: string;
  currency_symbol: string;
  whatsapp_country_code: string;
  updated_at?: string;
}

export interface Plan {
  id: string;
  section: Section;
  name: string;
  duration_type: PlanDuration;
  duration_days: number;
  price: number;
  admission_fee: number;
  pt_addon_fee: number;
  is_active: boolean;
  created_at?: string;
}

export interface Member {
  id: string;
  member_code: string;
  section: Section;
  full_name: string;
  father_name?: string | null;
  phone: string | null;
  email?: string | null;
  gender: 'male' | 'female' | 'other';
  dob?: string | null;
  address?: string | null;
  emergency_contact?: string | null;
  photo_url?: string | null;
  status: MemberStatus;
  current_plan_id?: string | null;
  plan_name?: string | null;
  join_date?: string | null;
  start_date: string;
  end_date: string;
  frozen_at?: string | null;
  frozen_days: number;
  freeze_reason?: string | null;
  monthly_fee?: number | null;
  payment_status?: PaymentStatus | null;
  total_fee: number;
  paid_amount: number;
  due_amount: number;
  has_pt_addon: boolean;
  notes?: string | null;
  client_sync_id: string;
  created_at: string;
  updated_at: string;
}

export interface FreezeLog {
  id: string;
  member_id: string;
  section: Section;
  frozen_at: string;
  unfrozen_at?: string | null;
  days_frozen: number;
  reason?: string | null;
  performed_by?: string | null;
  client_sync_id: string;
  created_at: string;
}

export interface Payment {
  id: string;
  receipt_no: string;
  member_id: string;
  member_name?: string;
  member_code?: string;
  member_phone?: string;
  section: Section;
  plan_id?: string | null;
  plan_name?: string | null;
  plan_fee: number;
  admission_fee: number;
  pt_addon_fee: number;
  discount: number;
  net_amount: number;
  amount_paid: number;
  due_after: number;
  payment_method: PaymentMethod;
  notes?: string | null;
  collected_by?: string | null;
  paid_at: string;
  client_sync_id: string;
}

export interface AttendanceRecord {
  id: string;
  member_id: string;
  member_name?: string;
  member_code?: string;
  section: Section;
  check_in_date: string;
  checked_in_at: string;
  marked_by?: string | null;
  status_snapshot: string;
  due_snapshot: number;
  client_sync_id: string;
  synced?: boolean;
}

export interface Locker {
  id: string;
  locker_number: string;
  section: Section;
  status: LockerStatus;
  member_id?: string | null;
  member_name?: string | null;
  member_code?: string | null;
  monthly_fee: number;
  assigned_at?: string | null;
  expires_at?: string | null;
  notes?: string | null;
  updated_at?: string;
}

export interface SupplementProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  section: Section;
  price: number;
  cost_price: number;
  stock_qty: number;
  low_stock_threshold: number;
  is_active: boolean;
  updated_at?: string;
}

export interface PosSaleItem {
  product_id: string;
  sku: string;
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

export interface PosSale {
  id: string;
  receipt_no: string;
  section: Section;
  member_id?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  items: PosSaleItem[];
  subtotal: number;
  discount: number;
  total_amount: number;
  payment_method: PaymentMethod;
  sold_by?: string | null;
  sold_at: string;
  client_sync_id: string;
}

export interface Expense {
  id: string;
  section: ExpenseSection;
  category: ExpenseCategory;
  title: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  notes?: string | null;
  recorded_by?: string | null;
  client_sync_id: string;
  created_at?: string;
}

export type SyncEntity =
  | 'attendance'
  | 'payment'
  | 'member'
  | 'freeze'
  | 'unfreeze'
  | 'pos_sale'
  | 'expense'
  | 'locker';

export interface SyncQueueItem {
  id?: number;
  client_sync_id: string;
  entity: SyncEntity;
  payload: Record<string, unknown>;
  status: 'pending' | 'failed' | 'synced';
  retries: number;
  last_error?: string | null;
  created_at: string;
  synced_at?: string | null;
}

export interface ProfitLossSummary {
  month: string;
  section: SectionFilter;
  fee_revenue: number;
  pos_revenue: number;
  total_revenue: number;
  total_expenses: number;
  net_profit: number;
  margin_percent: number;
  by_section: Record<
    Section,
    {
      fee_revenue: number;
      pos_revenue: number;
      expenses: number;
      net: number;
    }
  >;
  shared_expenses: number;
  by_expense_category: Record<ExpenseCategory, number>;
}

export interface ReceiptData {
  type: 'membership' | 'pos';
  receipt_no: string;
  date_iso: string;
  section: Section;
  customer_name: string;
  member_code?: string;
  phone?: string;
  payment_method: PaymentMethod;
  items: Array<{ label: string; qty?: number; amount: number }>;
  subtotal: number;
  discount: number;
  total: number;
  amount_paid: number;
  balance_due: number;
  valid_until?: string;
  notes?: string;
}

export const SECTION_META: Record<
  Section,
  { label: string; short: string; badgeClass: string; colorHex: string; prefix: string }
> = {
  gym: {
    label: 'Gym & Fitness',
    short: 'Gym',
    badgeClass:
      'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    colorHex: '#F59E0B',
    prefix: 'GYM',
  },
  boxing: {
    label: 'Boxing Club',
    short: 'Boxing',
    badgeClass:
      'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
    colorHex: '#EF4444',
    prefix: 'BOX',
  },
  karate: {
    label: 'Karate Dojo',
    short: 'Karate',
    badgeClass:
      'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    colorHex: '#10B981',
    prefix: 'KAR',
  },
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Facility Rent',
  electricity: 'Electricity & Utilities',
  trainer_salary: 'Trainer Salaries',
  maintenance: 'Maintenance & Repairs',
  equipment: 'Equipment Purchase',
  marketing: 'Marketing & Ads',
  other: 'Other Expenses',
};
