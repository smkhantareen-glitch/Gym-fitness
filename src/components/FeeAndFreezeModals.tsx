import React, { useEffect, useState } from 'react';
import { Banknote, Play, Snowflake, X } from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  computeMembershipRenewal,
  computeUnfreezeExtension,
  formatCurrency,
  formatDateShort,
  getPktTodayISO,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
  todayISO,
} from '@/lib/dateUtils';
import {
  collectMemberPayment,
  fetchMemberFreezeLogs,
  fetchPlans,
  freezeMember,
  unfreezeMember,
} from '@/services/dataService';
import type {
  FreezeLog,
  Member,
  PaymentMethod,
  Plan,
  ReceiptData,
} from '@/types/database';

/* ============================================================================
   COLLECT FEE / RENEW / PAY DUE MODAL
   ============================================================================ */
interface CollectFeeModalProps {
  member: Member;
  onClose: () => void;
  onCompleted: (updatedMember: Member, receipt: ReceiptData) => void;
}

export const CollectFeeModal: React.FC<CollectFeeModalProps> = ({
  member,
  onClose,
  onCompleted,
}) => {
  const { profile } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [plans, setPlans] = useState<Plan[]>([]);
  const [mode, setMode] = useState<'renew' | 'due'>(member.due_amount > 0 ? 'due' : 'renew');
  const [selectedPlanId, setSelectedPlanId] = useState(member.current_plan_id || '');
  const [customDurationDays, setCustomDurationDays] = useState(30);
  const [customRenewalFee, setCustomRenewalFee] = useState(
    member.monthly_fee && member.monthly_fee > 0 ? member.monthly_fee : 0
  );
  const [includeAdmission, setIncludeAdmission] = useState(false);
  const [includePt, setIncludePt] = useState(member.has_pt_addon);
  const [discount, setDiscount] = useState(0);
  const [amountPaid, setAmountPaid] = useState(
    member.due_amount > 0
      ? member.due_amount
      : member.monthly_fee && member.monthly_fee > 0
        ? member.monthly_fee
        : 0
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void fetchPlans(member.section).then((list) => {
      const active = list.filter((p) => p.is_active);
      setPlans(active);
      const initial = active.find((p) => p.id === member.current_plan_id) || active[0];
      if (initial) {
        setSelectedPlanId(initial.id);
        setCustomDurationDays(initial.duration_days);
        if (mode === 'renew') {
          setAmountPaid(initial.price + (member.has_pt_addon ? initial.pt_addon_fee : 0));
        }
      } else {
        setSelectedPlanId('');
      }
    });
  }, [member.section]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || null;
  const effectiveDuration = selectedPlan ? selectedPlan.duration_days : Math.max(1, customDurationDays || 30);
  const planFee =
    mode === 'renew'
      ? selectedPlan
        ? selectedPlan.price
        : customRenewalFee > 0
          ? customRenewalFee
          : amountPaid
      : 0;
  const admFee = mode === 'renew' && includeAdmission ? selectedPlan?.admission_fee ?? 0 : 0;
  const ptFee = mode === 'renew' && includePt ? selectedPlan?.pt_addon_fee ?? 0 : 0;
  const gross = mode === 'due' ? member.due_amount : planFee + admFee + ptFee;
  const net = Math.max(0, gross - Math.max(0, discount));
  const projectedDue =
    mode === 'due'
      ? Math.max(0, member.due_amount - discount - amountPaid)
      : Math.max(0, member.due_amount + net - amountPaid);

  const renewalPreview = computeMembershipRenewal(member, {
    isDueOnlyPayment: mode === 'due',
    durationDays: effectiveDuration,
    dueAfter: projectedDue,
    today: getPktTodayISO(),
  });

  const syncAmountPaid = (
    nextMode: 'renew' | 'due',
    p: Plan | null,
    adm: boolean,
    pt: boolean,
    disc: number,
    fallbackFee = customRenewalFee
  ) => {
    if (nextMode === 'due') {
      setAmountPaid(Math.max(0, member.due_amount - disc));
    } else if (p) {
      const g = p.price + (adm ? p.admission_fee : 0) + (pt ? p.pt_addon_fee : 0);
      setAmountPaid(Math.max(0, g - disc));
    } else if (fallbackFee > 0) {
      setAmountPaid(Math.max(0, fallbackFee - disc));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { payment, updatedMember } = await collectMemberPayment({
        member,
        plan: selectedPlan,
        durationDays: effectiveDuration,
        customFee: selectedPlan ? undefined : planFee,
        isDueOnlyPayment: mode === 'due',
        includeAdmission,
        includePtAddon: includePt,
        discount,
        amountPaid,
        paymentMethod,
        notes,
        collectedBy: profile?.id,
      });

      const items: ReceiptData['items'] = [];
      if (mode === 'due') {
        items.push({ label: 'Pending Due Settlement', amount: gross });
      } else {
        if (planFee > 0) items.push({ label: payment.plan_name || 'Membership Renewal', amount: planFee });
        if (admFee > 0) items.push({ label: 'Admission Fee', amount: admFee });
        if (ptFee > 0) items.push({ label: 'Personal Training Add-On', amount: ptFee });
      }

      const receipt: ReceiptData = {
        type: 'membership',
        receipt_no: payment.receipt_no,
        date_iso: payment.paid_at,
        section: member.section,
        customer_name: member.full_name,
        member_code: member.member_code,
        phone: member.phone || undefined,
        payment_method: paymentMethod,
        items,
        subtotal: gross,
        discount,
        total: net,
        amount_paid: amountPaid,
        balance_due: updatedMember.due_amount,
        valid_until: updatedMember.end_date,
        notes: notes || undefined,
      };

      onCompleted(updatedMember, receipt);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#111114]">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 bg-white px-5 py-4 dark:bg-[#111114]">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              Collect Fee — {member.full_name} ({member.member_code})
            </h3>
            <p className="text-xs text-slate-500">
              Current Due: {formatCurrency(member.due_amount, cur)} • Valid until{' '}
              {formatDateShort(member.end_date)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {/* Mode Switch */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('renew');
                syncAmountPaid('renew', selectedPlan, includeAdmission, includePt, discount);
              }}
              className={`rounded-xl border py-2 text-xs font-semibold transition ${
                mode === 'renew'
                  ? 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400'
                  : 'surface-elevated text-zinc-600 dark:text-[#A1A1AA]'
              }`}
            >
              Renew / Assign Plan
            </button>
            <button
              type="button"
              disabled={member.due_amount <= 0}
              onClick={() => {
                setMode('due');
                syncAmountPaid('due', selectedPlan, false, false, discount);
              }}
              className={`rounded-xl border py-2 text-xs font-semibold transition disabled:opacity-40 ${
                mode === 'due'
                  ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              Clear Pending Due ({formatCurrency(member.due_amount, cur)})
            </button>
          </div>

          {mode === 'renew' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Select Plan ({member.section.toUpperCase()})
                </label>
                <select
                  value={selectedPlanId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedPlanId(nextId);
                    const p = plans.find((x) => x.id === nextId) || null;
                    if (p) setCustomDurationDays(p.duration_days);
                    syncAmountPaid('renew', p, includeAdmission, includePt, discount);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.duration_days}d) — {formatCurrency(p.price, cur)}
                    </option>
                  ))}
                  <option value="">Custom / Manual Renewal</option>
                </select>
              </div>

              {!selectedPlan && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-white/[0.08] dark:bg-[#18181B]">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Renewal Duration (Days)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      placeholder="30"
                      value={customDurationDays === 0 ? '' : customDurationDays}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const { display, numeric } = parseCleanNumberInput(e.target.value);
                        e.currentTarget.value = display;
                        setCustomDurationDays(numeric || 30);
                      }}
                      className="tnum w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#111114]"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {[30, 60, 90, 365].map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setCustomDurationDays(days)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                            effectiveDuration === days
                              ? 'bg-amber-500 text-[#09090B]'
                              : 'bg-zinc-200/80 text-zinc-600 hover:bg-zinc-300 dark:bg-white/[0.07] dark:text-zinc-300'
                          }`}
                        >
                          {days}d
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Renewal Fee ({cur})
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="0"
                      value={customRenewalFee === 0 ? '' : customRenewalFee}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const { display, numeric } = parseCleanNumberInput(e.target.value);
                        e.currentTarget.value = display;
                        setCustomRenewalFee(numeric);
                        syncAmountPaid('renew', null, false, false, discount, numeric);
                      }}
                      className="tnum w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#111114]"
                    />
                  </div>
                </div>
              )}

              {selectedPlan && (
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includeAdmission}
                      onChange={(e) => {
                        setIncludeAdmission(e.target.checked);
                        syncAmountPaid('renew', selectedPlan, e.target.checked, includePt, discount);
                      }}
                    />
                    Admission Fee (+{formatCurrency(selectedPlan.admission_fee ?? 0, cur)})
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includePt}
                      onChange={(e) => {
                        setIncludePt(e.target.checked);
                        syncAmountPaid('renew', selectedPlan, includeAdmission, e.target.checked, discount);
                      }}
                    />
                    PT Add-On (+{formatCurrency(selectedPlan.pt_addon_fee ?? 0, cur)})
                  </label>
                </div>
              )}

              <div className="tnum flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <span>New Validity (+{effectiveDuration} days)</span>
                <strong className="font-bold">
                  Active until {formatDateShort(renewalPreview.end_date)}
                </strong>
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Discount ({cur})
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="0"
                value={discount === 0 ? '' : discount}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const { display, numeric } = parseCleanNumberInput(e.target.value);
                  e.currentTarget.value = display;
                  setDiscount(numeric);
                  syncAmountPaid(mode, selectedPlan, includeAdmission, includePt, numeric);
                }}
                className="tnum w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="cash">Cash</option>
                <option value="card">Card / POS</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="mobile_wallet">Mobile Wallet</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Amount Received ({cur}) — Partial Allowed
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="0"
                value={amountPaid === 0 ? '' : amountPaid}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const { display, numeric } = parseCleanNumberInput(e.target.value);
                  e.currentTarget.value = display;
                  setAmountPaid(numeric);
                }}
                className="tnum w-full rounded-xl border border-emerald-500/50 bg-emerald-500/5 px-3 py-2 text-sm font-bold text-emerald-700 dark:text-emerald-300"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Remaining Due After Payment
              </label>
              <div
                className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                  projectedDue > 0
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                }`}
              >
                {formatCurrency(projectedDue, cur)}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Receipt Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Partial payment, rest next week"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              <Banknote className="h-4 w-4" />
              {submitting ? 'Recording...' : 'Save & Open Thermal Receipt'}
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
};

/* ============================================================================
   ONE-CLICK FREEZE / UNFREEZE MODAL
   ============================================================================ */
interface FreezeModalProps {
  member: Member;
  onClose: () => void;
  onUpdated: (updated: Member) => void;
}

export const FreezeMemberModal: React.FC<FreezeModalProps> = ({ member, onClose, onUpdated }) => {
  const { profile } = useAuth();
  const [reason, setReason] = useState(member.freeze_reason || 'Travel / Medical Hold');
  const [logs, setLogs] = useState<FreezeLog[]>([]);
  const [busy, setBusy] = useState(false);

  const isFrozen = member.status === 'frozen';
  const unfreezePreview = computeUnfreezeExtension(member, todayISO());

  useEffect(() => {
    void fetchMemberFreezeLogs(member.id).then(setLogs);
  }, [member.id]);

  const handleToggle = async () => {
    setBusy(true);
    try {
      if (isFrozen) {
        const { member: updated } = await unfreezeMember(member);
        onUpdated(updated);
      } else {
        const updated = await freezeMember(member, reason, profile?.id);
        onUpdated(updated);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal>
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#111114]">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 bg-white px-5 py-4 dark:bg-[#111114]">
          <div className="flex min-w-0 items-center gap-2">
            <Snowflake className="h-5 w-5 shrink-0 text-sky-500" />
            <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {isFrozen ? 'Unfreeze Membership' : 'Freeze / Hold Membership'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="rounded-xl bg-slate-100 p-3.5 text-xs dark:bg-slate-800">
            <div className="font-bold text-slate-900 dark:text-white">
              {member.full_name} ({member.member_code})
            </div>
            <div className="mt-1 text-slate-500">
              Current End Date: <strong>{formatDateShort(member.end_date)}</strong> • Total Frozen
              Days: <strong>{member.frozen_days || 0}d</strong>
            </div>
          </div>

          {isFrozen ? (
            <div className="space-y-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-sky-700 dark:text-sky-300">
              <div>
                Frozen since: <strong>{formatDateShort(member.frozen_at)}</strong>
              </div>
              <div>
                Elapsed hold duration: <strong>{unfreezePreview.daysFrozenNow} day(s)</strong>
              </div>
              <div>
                New extended End Date:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatDateShort(unfreezePreview.newEndDate)}
                </strong>
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Reason for Hold / Freeze
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Medical rest, Out of town"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                When unfrozen later, all elapsed frozen days will automatically extend the member's{' '}
                <code>end_date</code>.
              </p>
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-slate-500">Freeze History</div>
              <div className="max-h-28 space-y-1 overflow-y-auto text-xs">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60"
                  >
                    <span>
                      {formatDateShort(l.frozen_at)} →{' '}
                      {l.unfrozen_at ? formatDateShort(l.unfrozen_at) : 'Active Hold'}
                    </span>
                    <span className="font-semibold">{l.days_frozen}d</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggle()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 ${
                isFrozen
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-sky-600 hover:bg-sky-500'
              }`}
            >
              {isFrozen ? <Play className="h-3.5 w-3.5" /> : <Snowflake className="h-3.5 w-3.5" />}
              {busy
                ? 'Updating...'
                : isFrozen
                  ? `Unfreeze & Extend (+${unfreezePreview.daysFrozenNow}d)`
                  : 'Freeze Membership Now'}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
