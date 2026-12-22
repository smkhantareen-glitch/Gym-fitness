import React, { useEffect, useState } from 'react';
import { CreditCard, Plus, Printer, Receipt, Trash2 } from 'lucide-react';
import { SectionBadge } from '@/components/StatusBadge';
import { ThermalReceiptModal } from '@/components/ThermalReceiptModal';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort, formatTimeShort } from '@/lib/dateUtils';
import { deletePlan, fetchPlans, fetchRecentPayments, savePlan } from '@/services/dataService';
import type { Payment, Plan, PlanDuration, ReceiptData, Section } from '@/types/database';

export const PlansFeesScreen: React.FC = () => {
  const { activeSection, isOwner, writableSection } = useAuth();
  const { branding } = useBranding();
  const cur = branding.currency_symbol || 'Rs.';

  const [plans, setPlans] = useState<Plan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Add Plan form state
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planSection, setPlanSection] = useState<Section>(writableSection);
  const [name, setName] = useState('');
  const [durationType, setDurationType] = useState<PlanDuration>('monthly');
  const [price, setPrice] = useState(4500);
  const [admissionFee, setAdmissionFee] = useState(2000);
  const [ptAddonFee, setPtAddonFee] = useState(6000);

  const loadAll = async () => {
    const [p, pay] = await Promise.all([
      fetchPlans(activeSection),
      fetchRecentPayments(activeSection, 80),
    ]);
    setPlans(p);
    setPayments(pay);
  };

  useEffect(() => {
    void loadAll();
    setPlanSection(writableSection);
  }, [activeSection, writableSection]);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const durationDays = durationType === 'monthly' ? 30 : durationType === 'quarterly' ? 90 : 365;
    await savePlan({
      section: isOwner ? planSection : writableSection,
      name: name.trim(),
      duration_type: durationType,
      duration_days: durationDays,
      price: Number(price) || 0,
      admission_fee: Number(admissionFee) || 0,
      pt_addon_fee: Number(ptAddonFee) || 0,
      is_active: true,
    });
    setName('');
    setShowNewPlan(false);
    await loadAll();
  };

  const openPaymentReceipt = (p: Payment) => {
    const items: ReceiptData['items'] = [];
    if (p.plan_fee > 0) items.push({ label: p.plan_name || 'Membership Plan', amount: p.plan_fee });
    if (p.admission_fee > 0) items.push({ label: 'Admission Fee', amount: p.admission_fee });
    if (p.pt_addon_fee > 0) items.push({ label: 'Personal Training Add-On', amount: p.pt_addon_fee });
    if (items.length === 0) items.push({ label: p.plan_name || 'Due Settlement', amount: p.net_amount + p.discount });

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
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-indigo-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Membership Plans (Monthly / Quarterly / Annual)
              </h2>
              <p className="text-xs text-slate-500">
                Includes default admission fees & personal training (PT) add-on rates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowNewPlan((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            New Plan
          </button>
        </div>

        {showNewPlan && (
          <form
            onSubmit={handleCreatePlan}
            className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 sm:grid-cols-3 lg:grid-cols-6"
          >
            <select
              value={planSection}
              disabled={!isOwner}
              onChange={(e) => setPlanSection(e.target.value as Section)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="gym">Gym</option>
              <option value="boxing">Boxing</option>
              <option value="karate">Karate</option>
            </select>
            <input
              type="text"
              required
              placeholder="Plan Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <select
              value={durationType}
              onChange={(e) => setDurationType(e.target.value as PlanDuration)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="monthly">Monthly (30d)</option>
              <option value="quarterly">Quarterly (90d)</option>
              <option value="annual">Annual (365d)</option>
            </select>
            <input
              type="number"
              min={0}
              placeholder="Plan Price"
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <input
              type="number"
              min={0}
              placeholder="Admission Fee"
              value={admissionFee}
              onChange={(e) => setAdmissionFee(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                placeholder="PT Add-on"
                value={ptAddonFee}
                onChange={(e) => setPtAddonFee(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Add
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <SectionBadge section={p.section} />
                  <h3 className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                    {p.name}
                  </h3>
                  <div className="text-[11px] capitalize text-slate-500">
                    {p.duration_type} • {p.duration_days} days
                  </div>
                </div>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => void deletePlan(p.id).then(loadAll)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    title="Delete plan"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="mt-3 flex items-end justify-between border-t border-slate-200 pt-3 dark:border-slate-700">
                <div>
                  <div className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                    {formatCurrency(p.price, cur)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Admission: {formatCurrency(p.admission_fee, cur)} • PT:{' '}
                    {formatCurrency(p.pt_addon_fee, cur)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Fee Payments & Thermal Receipts */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <Receipt className="h-5 w-5 text-emerald-500" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Fee Receipts & Payment Ledger
            </h2>
            <p className="text-xs text-slate-500">
              Reprint 58mm / 80mm thermal receipts or share on WhatsApp in one click
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th className="px-4 py-3">Receipt #</th>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Plan / Breakdown</th>
                <th className="px-4 py-3">Paid</th>
                <th className="px-4 py-3">Due After</th>
                <th className="px-4 py-3 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                    {p.receipt_no}
                    <div className="font-sans text-[10px] font-normal text-slate-500">
                      {formatDateShort(p.paid_at)} {formatTimeShort(p.paid_at)}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {p.member_name || 'Member'}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span>{p.member_code}</span>
                      <SectionBadge section={p.section} />
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{p.plan_name || 'Fee Payment'}</div>
                    <div className="text-[11px] uppercase text-slate-500">
                      {p.payment_method.replace('_', ' ')}
                      {p.discount > 0 ? ` • Disc: ${formatCurrency(p.discount, cur)}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(p.amount_paid, cur)}
                  </td>
                  <td className="px-4 py-3">
                    {p.due_after > 0 ? (
                      <span className="font-bold text-rose-500">
                        {formatCurrency(p.due_after, cur)}
                      </span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openPaymentReceipt(p)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print / WA
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
};
