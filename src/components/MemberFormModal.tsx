import React, { useEffect, useState } from 'react';
import { Loader2, Lock, Save, X } from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { PhotoCapture } from '@/components/PhotoCapture';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  addDaysISO,
  formatCurrency,
  generateMemberCode,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
  SECTION_MEMBER_CODE_FLOORS,
  todayISO,
} from '@/lib/dateUtils';
import type { CompressedPhotoResult } from '@/lib/imageCompression';
import { uploadMemberPhoto } from '@/lib/supabase';
import { fetchNextMemberCode, fetchPlans, saveMember } from '@/services/dataService';
import type { Member, Plan, Section } from '@/types/database';

interface MemberFormModalProps {
  member: Member | null;
  onClose: () => void;
  onSaved: (member: Member) => void;
}

export const MemberFormModal: React.FC<MemberFormModalProps> = ({ member, onClose, onSaved }) => {
  const { isOwner, writableSection } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const isNewMember = !member;
  const [section, setSection] = useState<Section>(member?.section || writableSection);
  const [memberCode, setMemberCode] = useState(
    member?.member_code || generateMemberCode(member?.section || writableSection)
  );
  const [loadingCode, setLoadingCode] = useState(isNewMember);
  const [fullName, setFullName] = useState(member?.full_name || '');
  const [fatherName, setFatherName] = useState(member?.father_name || '');
  const [phone, setPhone] = useState(member?.phone || '');
  const [email, setEmail] = useState(member?.email || '');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>(member?.gender || 'male');
  const [dob, setDob] = useState(member?.dob || '');
  const [address, setAddress] = useState(member?.address || '');
  const [emergencyContact, setEmergencyContact] = useState(member?.emergency_contact || '');
  const [notes, setNotes] = useState(member?.notes || '');

  const [plans, setPlans] = useState<Plan[]>([]);
  const [planId, setPlanId] = useState(member?.current_plan_id || '');
  const [startDate, setStartDate] = useState(member?.start_date || todayISO());
  const [endDate, setEndDate] = useState(member?.end_date || addDaysISO(todayISO(), 30));
  const [includeAdmission, setIncludeAdmission] = useState(!member);
  const [hasPtAddon, setHasPtAddon] = useState(member?.has_pt_addon || false);
  const [totalFee, setTotalFee] = useState(member?.total_fee ?? 0);
  const [paidAmount, setPaidAmount] = useState(member?.paid_amount ?? 0);

  const [capturedPhoto, setCapturedPhoto] = useState<CompressedPhotoResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isNewMember) return;
    let active = true;
    setLoadingCode(true);
    void fetchNextMemberCode(section)
      .then((nextCode) => {
        if (active) setMemberCode(nextCode);
      })
      .finally(() => {
        if (active) setLoadingCode(false);
      });
    return () => {
      active = false;
    };
  }, [isNewMember, section]);

  useEffect(() => {
    void fetchPlans(section).then((list) => {
      const active = list.filter((p) => p.is_active);
      setPlans(active);
      if (!member && active.length > 0 && !planId) {
        const first = active[0];
        setPlanId(first.id);
        setEndDate(addDaysISO(startDate, first.duration_days));
        const fee = first.price + (includeAdmission ? first.admission_fee : 0);
        setTotalFee(fee);
        setPaidAmount(fee);
      }
    });
  }, [section]);

  const handlePlanChange = (newPlanId: string) => {
    setPlanId(newPlanId);
    const chosen = plans.find((p) => p.id === newPlanId);
    if (!chosen) return;
    setEndDate(addDaysISO(startDate, chosen.duration_days));
    const computed =
      chosen.price +
      (includeAdmission ? chosen.admission_fee : 0) +
      (hasPtAddon ? chosen.pt_addon_fee : 0);
    setTotalFee(computed);
    if (!member) setPaidAmount(computed);
  };

  const recalcFee = (adm: boolean, pt: boolean) => {
    const chosen = plans.find((p) => p.id === planId);
    if (!chosen) return;
    const computed =
      chosen.price + (adm ? chosen.admission_fee : 0) + (pt ? chosen.pt_addon_fee : 0);
    setTotalFee(computed);
    if (!member) setPaidAmount(computed);
  };

  const dueAmount = Math.max(0, Number(totalFee) - Number(paidAmount));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !memberCode.trim()) {
      setError('Member Code and Full Name are required.');
      return;
    }

    setSaving(true);
    try {
      // Re-confirm the latest sequential code for new members so concurrent desks never collide
      const finalMemberCode = isNewMember
        ? await fetchNextMemberCode(section)
        : memberCode.trim().toUpperCase();
      if (isNewMember) {
        setMemberCode(finalMemberCode);
      }

      let photoUrl = member?.photo_url || null;
      if (capturedPhoto) {
        photoUrl = await uploadMemberPhoto(
          capturedPhoto.blob,
          capturedPhoto.dataUrl,
          section,
          finalMemberCode
        );
      }

      const chosenPlan = plans.find((p) => p.id === planId);
      const saved = await saveMember(
        {
          id: member?.id,
          client_sync_id: member?.client_sync_id,
          member_code: finalMemberCode,
          section,
          full_name: fullName.trim(),
          father_name: fatherName.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          gender,
          dob: dob || null,
          address: address.trim() || null,
          emergency_contact: emergencyContact.trim() || null,
          photo_url: photoUrl,
          status: member?.status || (endDate >= todayISO() ? 'active' : 'expired'),
          current_plan_id: chosenPlan?.id || member?.current_plan_id || null,
          plan_name: chosenPlan?.name || member?.plan_name || null,
          join_date: member?.join_date || startDate,
          start_date: startDate,
          end_date: endDate,
          frozen_at: member?.frozen_at || null,
          frozen_days: member?.frozen_days || 0,
          freeze_reason: member?.freeze_reason || null,
          monthly_fee: member?.monthly_fee ?? null,
          payment_status: member?.payment_status ?? null,
          total_fee: Number(totalFee) || 0,
          paid_amount: Number(paidAmount) || 0,
          due_amount: dueAmount,
          has_pt_addon: hasPtAddon,
          notes: notes.trim() || null,
        },
        { autoAssignSequentialCode: isNewMember }
      );

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save member');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
      <div className="motion-modal flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-white/10 dark:bg-[#111114] dark:text-[#F4F4F5]">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 bg-white px-6 py-4 dark:bg-[#111114]">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              {member ? `Edit Member — ${member.member_code}` : 'Register New Member'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Photos are automatically resized before upload.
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

        <form
          id="member-form-modal"
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-white p-6 dark:bg-[#111114]"
        >
          <PhotoCapture
            currentPhotoUrl={member?.photo_url}
            onCaptured={(res) => setCapturedPhoto(res)}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Section *
              </label>
              <select
                value={section}
                disabled={!isOwner}
                onChange={(e) => {
                  const sec = e.target.value as Section;
                  setSection(sec);
                  setPlanId('');
                }}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="gym">Gym & Fitness</option>
                <option value="boxing">Boxing Club</option>
                <option value="karate">Karate Dojo</option>
              </select>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-1">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Member Code *
                </label>
                {isNewMember && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    <Lock className="h-2.5 w-2.5" />
                    Auto-Locked
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type="text"
                  required
                  readOnly={isNewMember}
                  tabIndex={isNewMember ? -1 : 0}
                  value={loadingCode ? 'Loading...' : memberCode}
                  onChange={(e) => {
                    if (!isNewMember) setMemberCode(e.target.value);
                  }}
                  title={
                    isNewMember
                      ? `Sequential ID locked automatically (starts from ${generateMemberCode(
                          section,
                          SECTION_MEMBER_CODE_FLOORS[section]
                        )})`
                      : undefined
                  }
                  className={`w-full rounded-xl border px-3 py-2 pr-8 font-mono text-sm uppercase ${
                    isNewMember
                      ? 'cursor-not-allowed border-amber-500/35 bg-zinc-100 font-bold text-zinc-900 select-all focus:outline-none dark:bg-[#18181B] dark:text-amber-300'
                      : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                  }`}
                />
                {isNewMember && (
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-amber-500">
                    {loadingCode ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                  </span>
                )}
              </div>
              {isNewMember && (
                <p className="mt-1 text-[10px] text-zinc-500 dark:text-[#A1A1AA]">
                  {`Locked sequential ID (${generateMemberCode(
                    section,
                    SECTION_MEMBER_CODE_FLOORS[section]
                  )}+)`}
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Gender
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other')}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Hamza Khan"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Father Name
              </label>
              <input
                type="text"
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Phone / WhatsApp (Optional)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03001234567"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Date of Birth
              </label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm [color-scheme:light] dark:border-slate-700 dark:bg-slate-800 dark:[color-scheme:dark]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Emergency Contact
              </label>
              <input
                type="tel"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          {/* Membership Plan & Dates */}
          <div className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/[0.08] dark:bg-[#18181B]">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Membership Plan & Fee Summary
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Plan
                </label>
                <select
                  value={planId}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">Custom / Manual</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrency(p.price, cur)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    const p = plans.find((x) => x.id === planId);
                    if (p) setEndDate(addDaysISO(e.target.value, p.duration_days));
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm [color-scheme:light] dark:border-slate-700 dark:bg-slate-900 dark:[color-scheme:dark]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  End Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm [color-scheme:light] dark:border-slate-700 dark:bg-slate-900 dark:[color-scheme:dark]"
                />
              </div>
            </div>

            {!member && (
              <div className="flex flex-wrap gap-4 pt-1 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeAdmission}
                    onChange={(e) => {
                      setIncludeAdmission(e.target.checked);
                      recalcFee(e.target.checked, hasPtAddon);
                    }}
                    className="rounded border-slate-400"
                  />
                  Include Admission Fee
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hasPtAddon}
                    onChange={(e) => {
                      setHasPtAddon(e.target.checked);
                      recalcFee(includeAdmission, e.target.checked);
                    }}
                    className="rounded border-slate-400"
                  />
                  Personal Training (PT) Add-On
                </label>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Total Fee ({cur})
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={totalFee === 0 ? '' : totalFee}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const { display, numeric } = parseCleanNumberInput(e.target.value);
                    e.currentTarget.value = display;
                    setTotalFee(numeric);
                  }}
                  className="tnum w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Paid ({cur})
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={paidAmount === 0 ? '' : paidAmount}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const { display, numeric } = parseCleanNumberInput(e.target.value);
                    e.currentTarget.value = display;
                    setPaidAmount(numeric);
                  }}
                  className="tnum w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Due Balance
                </label>
                <div
                  className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                    dueAmount > 0
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatCurrency(dueAmount, cur)}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Notes / Medical Info
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
              {error}
            </div>
          )}
        </form>

        <div className="hairline-t flex shrink-0 justify-end gap-2 bg-white px-6 py-3.5 dark:bg-[#111114]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="member-form-modal"
            disabled={saving || loadingCode}
            className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold transition disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : member ? 'Update Member' : 'Save Member'}
          </button>
        </div>
      </div>
    </ModalPortal>
  );
};
