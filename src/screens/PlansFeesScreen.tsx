import React, { useEffect, useState } from 'react';
import { CreditCard, Pencil, Plus, Printer, Receipt, Trash2, Users, X } from 'lucide-react';
import { SectionBadge } from '@/components/StatusBadge';
import { ThermalReceiptModal } from '@/components/ThermalReceiptModal';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  formatTimeShort,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
} from '@/lib/dateUtils';
import type { NavTab } from '@/screens/DashboardScreen';
import { deletePlan, fetchPlans, fetchRecentPayments, savePlan } from '@/services/dataService';
import type { Payment, Plan, PlanDuration, ReceiptData, Section } from '@/types/database';

interface PlansFeesScreenProps {
  onNavigate?: (tab: NavTab) => void;
}

export const PlansFeesScreen: React.FC<PlansFeesScreenProps> = ({ onNavigate }) => {
  const { activeSection, isOwner, writableSection } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [plans, setPlans] = useState<Plan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Add / Edit Plan form state
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planSection, setPlanSection] = useState<Section>(writableSection);
  const [name, setName] = useState('');
  const [durationType, setDurationType] = useState<PlanDuration>('monthly');
  const [price, setPrice] = useState(4500);
  const [admissionFee, setAdmissionFee] = useState(2000);
  const [ptAddonFee, setPtAddonFee] = useState(6000);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [p, pay] = await Promise.all([
        fetchPlans(activeSection),
        fetchRecentPayments(activeSection, 80),
      ]);
      setPlans(p);
      setPayments(pay);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    if (!editingPlanId) {
      setPlanSection(writableSection);
    }
  }, [activeSection, writableSection, editingPlanId]);

  const openNewPlanForm = () => {
    setEditingPlanId(null);
    setPlanSection(writableSection);
    setName('');
    setDurationType('monthly');
    setPrice(4500);
    setAdmissionFee(2000);
    setPtAddonFee(6000);
    setShowPlanForm(true);
  };

  const openEditPlanForm = (plan: Plan) => {
    setEditingPlanId(plan.id);
    setPlanSection(plan.section);
    setName(plan.name);
    setDurationType(plan.duration_type);
    setPrice(plan.price);
    setAdmissionFee(plan.admission_fee);
    setPtAddonFee(plan.pt_addon_fee);
    setShowPlanForm(true);
  };

  const closePlanForm = () => {
    setShowPlanForm(false);
    setEditingPlanId(null);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const durationDays = durationType === 'monthly' ? 30 : durationType === 'quarterly' ? 90 : 365;
    await savePlan({
      id: editingPlanId || undefined,
      section: isOwner ? planSection : writableSection,
      name: name.trim(),
      duration_type: durationType,
      duration_days: durationDays,
      price: Number(price) || 0,
      admission_fee: Number(admissionFee) || 0,
      pt_addon_fee: Number(ptAddonFee) || 0,
      is_active: true,
    });
    closePlanForm();
    await loadAll();
  };

  const openPaymentReceipt = (p: Payment) => {
    const items: ReceiptData['items'] = [];
    if (p.plan_fee > 0) items.push({ label: p.plan_name || 'Membership Plan', amount: p.plan_fee });
    if (p.admission_fee > 0) items.push({ label: 'Admission Fee', amount: p.admission_fee });
    if (p.pt_addon_fee > 0) items.push({ label: 'Personal Training Add-On', amount: p.pt_addon_fee });
    if (items.length === 0)
      items.push({ label: p.plan_name || 'Due Settlement', amount: p.net_amount + p.discount });

    setReceipt({
      type: 'membership',
      receipt_no: p.receipt_no,
      date_iso: p.paid_at,
      section: p.section,
      customer_name: p.member_name || 'Member',
      member_code: p.member_code,
      phone: p.member_phone,
      payment_method: p.payment_method,
      items,
      subtotal: p.net_amount + p.discount,
      discount: p.discount,
      total: p.net_amount,
      amount_paid: p.amount_paid,
      balance_due: p.due_after,
      notes: p.notes || undefined,
    });
  };

  return (
    <div className="space-y-6">
      {/* Plans Section */}
      <div className="surface-card rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <CreditCard className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                Membership Plans (Monthly / Quarterly / Annual)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
                Includes default admission fees &amp; personal training (PT) add-on rates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => (showPlanForm && !editingPlanId ? closePlanForm() : openNewPlanForm())}
            className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold tracking-tight"
          >
            <Plus className="h-4 w-4" />
            New Plan
          </button>
        </div>

        {showPlanForm && (
          <form
            onSubmit={handleSavePlan}
            className="mb-5 space-y-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                {editingPlanId ? 'Edit Membership Plan' : 'Create New Membership Plan'}
              </span>
              <button
                type="button"
                onClick={closePlanForm}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-[#18181B]"
                title="Cancel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  Section
                </label>
                <select
                  value={planSection}
                  disabled={!isOwner}
                  onChange={(e) => setPlanSection(e.target.value as Section)}
                  className="hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                >
                  <option value="gym">Gym</option>
                  <option value="boxing">Boxing</option>
                  <option value="karate">Karate</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  Plan Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Boxing Monthly"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  Duration
                </label>
                <select
                  value={durationType}
                  onChange={(e) => setDurationType(e.target.value as PlanDuration)}
                  className="hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                >
                  <option value="monthly">Monthly (30d)</option>
                  <option value="quarterly">Quarterly (90d)</option>
                  <option value="annual">Annual (365d)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  Plan Price ({cur})
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={price === 0 ? '' : price}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const { display, numeric } = parseCleanNumberInput(e.target.value);
                    e.currentTarget.value = display;
                    setPrice(numeric);
                  }}
                  className="tnum hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  Admission ({cur})
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={admissionFee === 0 ? '' : admissionFee}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const { display, numeric } = parseCleanNumberInput(e.target.value);
                    e.currentTarget.value = display;
                    setAdmissionFee(numeric);
                  }}
                  className="tnum hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                  PT Add-on ({cur})
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="0"
                    value={ptAddonFee === 0 ? '' : ptAddonFee}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const { display, numeric } = parseCleanNumberInput(e.target.value);
                      e.currentTarget.value = display;
                      setPtAddonFee(numeric);
                    }}
                    className="tnum hairline-border w-full rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                  >
                    {editingPlanId ? 'Update' : 'Add'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="surface-elevated shimmer-card h-36 rounded-xl" />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="surface-elevated flex flex-col items-center justify-center rounded-xl px-6 py-10 text-center">
            <CreditCard className="mb-2 h-8 w-8 text-zinc-500 opacity-50" />
            <div className="text-xs font-bold text-zinc-800 dark:text-[#F4F4F5]">
              No Membership Plans Configured
            </div>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Add Monthly, Quarterly, or Annual packages for your section.
            </p>
            <button
              type="button"
              onClick={openNewPlanForm}
              className="btn-brand mt-3 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" /> Add First Plan
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <div
                key={p.id}
                className="surface-elevated flex flex-col justify-between rounded-xl p-4 transition hover:-translate-y-0.5 hover:border-amber-500/35"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <SectionBadge section={p.section} />
                    <h3 className="mt-2 text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                      {p.name}
                    </h3>
                    <div className="tnum text-[11px] capitalize text-zinc-500 dark:text-[#A1A1AA]">
                      {p.duration_type} • {p.duration_days} days
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditPlanForm(p)}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-amber-500/12 hover:text-amber-500"
                      title="Edit plan"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => void deletePlan(p.id).then(loadAll)}
                        className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-500/12 hover:text-red-500"
                        title="Delete plan"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="hairline-t mt-3.5 flex items-end justify-between pt-3">
                  <div>
                    <div className="tnum text-lg font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                      {formatCurrency(p.price, cur)}
                    </div>
                    <div className="tnum text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                      Admission: {formatCurrency(p.admission_fee, cur)} • PT:{' '}
                      {formatCurrency(p.pt_addon_fee, cur)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Fee Payments & Thermal Receipts */}
      <div className="surface-card rounded-2xl">
        <div className="hairline-b flex items-center gap-2.5 px-5 py-4">
          <Receipt className="h-5 w-5 text-emerald-500" />
          <div>
            <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Fee Receipts &amp; Payment Ledger
            </h2>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Reprint 58mm / 80mm thermal receipts or share on WhatsApp in one click
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="hairline-b bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-[#18181B]/70 dark:text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-3 font-semibold">Receipt #</th>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Plan / Breakdown</th>
                <th className="px-4 py-3 font-semibold">Paid</th>
                <th className="px-4 py-3 font-semibold">Due After</th>
                <th className="px-4 py-3 text-right font-semibold">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {loading ? (
                [1, 2, 3].map((n) => (
                  <tr key={n}>
                    <td colSpan={6} className="px-4 py-3">
                      <div className="shimmer-card h-10 rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Receipt className="h-8 w-8 text-zinc-500 opacity-50" />
                      <div className="text-xs font-bold text-zinc-800 dark:text-[#F4F4F5]">
                        No Fee Receipts Recorded Yet
                      </div>
                      <p className="max-w-sm text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        Collect a renewal, admission, or due payment from any member profile to
                        generate a printable thermal receipt.
                      </p>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('members')}
                          className="btn-brand mt-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                        >
                          <Users className="h-3.5 w-3.5" /> Go to Members &amp; Collect Fee
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr
                    key={p.id}
                    className="transition hover:bg-zinc-50 dark:hover:bg-[#18181B]"
                  >
                    <td className="tnum px-4 py-3 font-mono font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                      {p.receipt_no}
                      <div className="font-sans text-[10px] font-normal text-zinc-500 dark:text-[#A1A1AA]">
                        {formatDateShort(p.paid_at)} {formatTimeShort(p.paid_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                        {p.member_name || 'Member'}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        <span className="tnum font-mono">{p.member_code}</span>
                        <SectionBadge section={p.section} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-800 dark:text-zinc-200">
                        {p.plan_name || 'Fee Payment'}
                      </div>
                      <div className="tnum text-[11px] uppercase text-zinc-500 dark:text-[#A1A1AA]">
                        {p.payment_method.replace('_', ' ')}
                        {p.discount > 0 ? ` • Disc: ${formatCurrency(p.discount, cur)}` : ''}
                      </div>
                    </td>
                    <td className="tnum px-4 py-3 font-bold text-emerald-500">
                      {formatCurrency(p.amount_paid, cur)}
                    </td>
                    <td className="tnum px-4 py-3">
                      {p.due_after > 0 ? (
                        <span className="font-bold text-red-500">
                          {formatCurrency(p.due_after, cur)}
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-500">Cleared</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openPaymentReceipt(p)}
                        className="btn-brand inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print / WA
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
};
