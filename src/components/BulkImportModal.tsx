import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  PhoneOff,
  Upload,
  X,
} from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { useAuth } from '@/contexts/AuthContext';
import {
  addDaysISO,
  generateMemberCode,
  normalizePhone,
  todayISO,
  uuidv4,
} from '@/lib/dateUtils';
import {
  cleanFatherName,
  cleanOptionalPhone,
  collapseSpaces,
  isSpreadsheetRowEmpty,
  parseImportSection,
  parseOptionalFee,
  parsePakistaniOrExcelDate,
  parsePaymentStatus,
  sanitizeSpreadsheetRow,
} from '@/lib/spreadsheet';
import { bulkImportMembers, checkDuplicateMembers } from '@/services/dataService';
import type { Member, PaymentStatus, Section } from '@/types/database';

interface BulkImportModalProps {
  onClose: () => void;
  onImported: () => void;
}

type TargetField =
  | 'member_code'
  | 'full_name'
  | 'father_name'
  | 'section'
  | 'phone'
  | 'join_date'
  | 'monthly_fee'
  | 'payment_status'
  | 'end_date'
  | 'due_amount'
  | 'gender'
  | 'email'
  | 'notes';

const FIELD_DEFINITIONS: Array<{ key: TargetField; label: string; required?: boolean }> = [
  { key: 'member_code', label: 'Member Code (id)' },
  { key: 'full_name', label: 'Full Name (name)', required: true },
  { key: 'father_name', label: 'Father Name (father)' },
  { key: 'section', label: 'Section (class: Gym/Boxing/Karate)' },
  { key: 'phone', label: 'Phone / WhatsApp (optional)' },
  { key: 'join_date', label: 'Join Date (joinDate: D/M/YY)' },
  { key: 'monthly_fee', label: 'Monthly Fee (fee)' },
  { key: 'payment_status', label: 'Payment Status (paid/pending)' },
  { key: 'end_date', label: 'End Date (optional, +30d if blank)' },
  { key: 'due_amount', label: 'Due Amount (optional override)' },
  { key: 'gender', label: 'Gender (optional)' },
  { key: 'email', label: 'Email (optional)' },
  { key: 'notes', label: 'Notes (optional)' },
];

const EMPTY_MAPPING: Record<TargetField, string> = {
  member_code: '',
  full_name: '',
  father_name: '',
  section: '',
  phone: '',
  join_date: '',
  monthly_fee: '',
  payment_status: '',
  end_date: '',
  due_amount: '',
  gender: '',
  email: '',
  notes: '',
};

interface ParsedPreviewRow {
  rowIndex: number;
  member_code: string;
  full_name: string;
  father_name: string | null;
  phone: string | null;
  section: Section;
  gender: 'male' | 'female' | 'other';
  email: string;
  join_date: string | null;
  start_date: string;
  end_date: string;
  monthly_fee: number | null;
  payment_status: PaymentStatus | null;
  total_fee: number;
  paid_amount: number;
  due_amount: number;
  notes: string;
  noPhoneWarning: boolean;
  duplicateReason: string | null;
  validationError: string | null;
}

function autoDetectMapping(cols: string[]): Record<TargetField, string> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const used = new Set<string>();

  const pick = (exactNames: string[], fuzzyPatterns: string[] = []): string => {
    // 1. Exact normalized header match first (guarantees id, name, father, class, phone, joinDate, fee, paymentStatus)
    for (const target of exactNames) {
      const found = cols.find((c) => !used.has(c) && norm(c) === target);
      if (found) {
        used.add(found);
        return found;
      }
    }
    // 2. Fuzzy substring match fallback
    for (const pat of fuzzyPatterns) {
      const found = cols.find((c) => !used.has(c) && norm(c).includes(pat));
      if (found) {
        used.add(found);
        return found;
      }
    }
    return '';
  };

  return {
    member_code: pick(
      ['id', 'membercode', 'memberid', 'code', 'regno'],
      ['membercode', 'memberid', 'regno']
    ),
    full_name: pick(['name', 'fullname', 'membername'], ['fullname', 'membername']),
    father_name: pick(['father', 'fathername', 'fname', 'so', 'guardian'], ['father']),
    section: pick(['class', 'section', 'department', 'branch', 'sport'], ['section', 'class']),
    phone: pick(['phone', 'mobile', 'whatsapp', 'contact', 'cell'], ['phone', 'mobile', 'whatsapp']),
    join_date: pick(
      ['joindate', 'joiningdate', 'startdate', 'joined', 'date'],
      ['joindate', 'startdate', 'joined']
    ),
    monthly_fee: pick(['fee', 'monthlyfee', 'fees', 'amount'], ['monthlyfee', 'fee']),
    payment_status: pick(
      ['paymentstatus', 'feestatus', 'paystatus', 'status'],
      ['paymentstatus', 'feestatus']
    ),
    end_date: pick(['enddate', 'expiry', 'expirydate', 'validuntil'], ['enddate', 'expiry', 'validuntil']),
    due_amount: pick(['dueamount', 'due', 'balance', 'pendingamount'], ['dueamount', 'balance']),
    gender: pick(['gender', 'sex'], ['gender']),
    email: pick(['email', 'mail'], ['email']),
    notes: pick(['notes', 'remarks', 'comment'], ['notes', 'remark']),
  };
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({ onClose, onImported }) => {
  const { isOwner, writableSection } = useAuth();

  const [step, setStep] = useState<'upload' | 'map' | 'preview' | 'done'>('upload');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [skippedEmptyRows, setSkippedEmptyRows] = useState(0);
  const [mapping, setMapping] = useState<Record<TargetField, string>>(EMPTY_MAPPING);

  const [existingPhones, setExistingPhones] = useState<Set<string>>(new Set());
  const [existingCodes, setExistingCodes] = useState<Set<string>>(new Set());
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resultSummary, setResultSummary] = useState<{
    inserted: number;
    failed: number;
    errorMessage?: string | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const downloadSampleTemplate = () => {
    const sample = [
      sanitizeSpreadsheetRow({
        id: 'GYM-1',
        name: 'ATA BALOCH',
        father: 'KHAN MUHAMMAD',
        class: writableSection === 'gym' ? 'Gym' : writableSection === 'boxing' ? 'Boxing' : 'Karate',
        phone: '03001112233',
        joinDate: '30/5/25',
        fee: 1000,
        paymentStatus: 'paid',
      }),
      sanitizeSpreadsheetRow({
        id: 'BOX-2',
        name: 'SARA MALIK',
        father: 'F NAME',
        class: isOwner ? 'Boxing' : writableSection === 'gym' ? 'Gym' : writableSection === 'boxing' ? 'Boxing' : 'Karate',
        phone: '',
        joinDate: '21/2/25',
        fee: 1500,
        paymentStatus: 'pending',
      }),
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Members');
    XLSX.writeFile(wb, 'Yahya_Fitness_Members_Import_Template.xlsx');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    const MAX_SPREADSHEET_BYTES = 15 * 1024 * 1024; // 15 MB upload cap
    if (file.size > MAX_SPREADSHEET_BYTES) {
      setError('Spreadsheet file exceeds the 15 MB limit. Split the file into smaller batches.');
      e.target.value = '';
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      // raw: true preserves exact Excel serial date numbers & Pakistani D/M/YY strings without US-locale mangling
      const workbook = XLSX.read(buf, { type: 'array', raw: true });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const allJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
        raw: true,
      });

      if (allJson.length === 0) {
        setError('Uploaded spreadsheet contains no rows.');
        return;
      }

      const cols = Object.keys(allJson[0]);
      const nonEmptyRows = allJson.filter((row) => !isSpreadsheetRowEmpty(row));

      if (nonEmptyRows.length === 0) {
        setError('Uploaded spreadsheet contains only empty rows.');
        return;
      }

      setFileName(file.name);
      setHeaders(cols);
      setRawRows(nonEmptyRows);
      setSkippedEmptyRows(allJson.length - nonEmptyRows.length);
      setMapping(autoDetectMapping(cols));
      setStep('map');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse Excel/CSV file');
    }
  };

  const handleBuildPreview = async () => {
    if (!mapping.full_name) {
      setError('Please map at least the Full Name (name) column.');
      return;
    }
    setError(null);

    const phonesToCheck: string[] = [];
    const codesToCheck: string[] = [];

    rawRows.forEach((row) => {
      const cleanPhone = mapping.phone ? cleanOptionalPhone(row[mapping.phone]) : null;
      const code = mapping.member_code
        ? collapseSpaces(row[mapping.member_code]).toUpperCase()
        : '';
      // Skip duplicate-phone check for blank/null phones
      if (cleanPhone) phonesToCheck.push(cleanPhone);
      if (code) codesToCheck.push(code);
    });

    const dupes = await checkDuplicateMembers(phonesToCheck, codesToCheck);
    setExistingPhones(dupes.existingPhones);
    setExistingCodes(dupes.existingCodes);
    setStep('preview');
  };

  const previewRows: ParsedPreviewRow[] = useMemo(() => {
    if (step !== 'preview') return [];
    const seenPhones = new Set<string>();
    const seenCodes = new Set<string>();
    const today = todayISO();

    return rawRows.map((row, idx) => {
      const fullName = collapseSpaces(row[mapping.full_name]);
      const fatherName = mapping.father_name ? cleanFatherName(row[mapping.father_name]) : null;
      const rawCode = mapping.member_code
        ? collapseSpaces(row[mapping.member_code]).toUpperCase()
        : '';

      const section = parseImportSection(
        mapping.section ? row[mapping.section] : '',
        rawCode,
        writableSection,
        isOwner
      );

      const code = rawCode || generateMemberCode(section, 6000 + idx);

      const cleanPhone = mapping.phone ? cleanOptionalPhone(row[mapping.phone]) : null;
      const normPhone = cleanPhone ? normalizePhone(cleanPhone) : '';
      const noPhoneWarning = !cleanPhone;

      const rawGender = mapping.gender
        ? collapseSpaces(row[mapping.gender]).toLowerCase()
        : 'male';
      const gender: 'male' | 'female' | 'other' = rawGender.startsWith('f')
        ? 'female'
        : rawGender.startsWith('o')
          ? 'other'
          : 'male';

      const parsedJoinDate = mapping.join_date
        ? parsePakistaniOrExcelDate(row[mapping.join_date])
        : null;
      const startDate = parsedJoinDate || today;

      const parsedEndDate = mapping.end_date
        ? parsePakistaniOrExcelDate(row[mapping.end_date])
        : null;
      const endDate = parsedEndDate || addDaysISO(startDate, 30);

      const monthlyFee = mapping.monthly_fee ? parseOptionalFee(row[mapping.monthly_fee]) : null;
      const paymentStatus = mapping.payment_status
        ? parsePaymentStatus(row[mapping.payment_status])
        : null;

      const explicitDue = mapping.due_amount ? parseOptionalFee(row[mapping.due_amount]) : null;
      const totalFee = monthlyFee ?? explicitDue ?? 0;
      const dueAmount =
        explicitDue !== null
          ? explicitDue
          : paymentStatus === 'pending'
            ? (monthlyFee ?? 0)
            : 0;
      const paidAmount =
        paymentStatus === 'paid' && monthlyFee !== null ? monthlyFee : 0;

      let validationError: string | null = null;
      if (!fullName) validationError = 'Missing full name';

      let duplicateReason: string | null = null;
      if (existingCodes.has(code)) {
        duplicateReason = `Code "${code}" already exists in DB`;
      } else if (normPhone && existingPhones.has(normPhone)) {
        duplicateReason = `Phone "${cleanPhone}" already exists in DB`;
      } else if (seenCodes.has(code)) {
        duplicateReason = `Duplicate code "${code}" inside file`;
      } else if (normPhone && seenPhones.has(normPhone)) {
        duplicateReason = `Duplicate phone "${cleanPhone}" inside file`;
      }

      if (normPhone) seenPhones.add(normPhone);
      if (code) seenCodes.add(code);

      return {
        rowIndex: idx + 2,
        member_code: code,
        full_name: fullName,
        father_name: fatherName,
        phone: cleanPhone,
        section,
        gender,
        email: mapping.email ? collapseSpaces(row[mapping.email]) : '',
        join_date: parsedJoinDate,
        start_date: startDate,
        end_date: endDate,
        monthly_fee: monthlyFee,
        payment_status: paymentStatus,
        total_fee: totalFee,
        paid_amount: paidAmount,
        due_amount: dueAmount,
        notes: mapping.notes ? collapseSpaces(row[mapping.notes]) : '',
        noPhoneWarning,
        duplicateReason,
        validationError,
      };
    });
  }, [step, rawRows, mapping, existingPhones, existingCodes, isOwner, writableSection]);

  const validToImport = useMemo(
    () =>
      previewRows.filter(
        (r) => !r.validationError && (!skipDuplicates || !r.duplicateReason)
      ),
    [previewRows, skipDuplicates]
  );

  const noPhoneCount = previewRows.filter(
    (r) => !r.validationError && r.noPhoneWarning
  ).length;
  const duplicateCount = previewRows.filter((r) => Boolean(r.duplicateReason)).length;
  const invalidCount = previewRows.filter((r) => Boolean(r.validationError)).length;

  const handleConfirmImport = async () => {
    if (validToImport.length === 0) return;
    setImporting(true);
    setProgress({ done: 0, total: validToImport.length });

    const now = new Date().toISOString();
    const today = todayISO();
    const payload: Member[] = validToImport.map((r) => ({
      id: uuidv4(),
      member_code: r.member_code,
      section: r.section,
      full_name: r.full_name,
      father_name: r.father_name,
      phone: r.phone,
      email: r.email || null,
      gender: r.gender,
      status: r.end_date >= today ? 'active' : 'expired',
      join_date: r.join_date,
      start_date: r.start_date,
      end_date: r.end_date,
      frozen_days: 0,
      monthly_fee: r.monthly_fee,
      payment_status: r.payment_status,
      total_fee: r.total_fee,
      paid_amount: r.paid_amount,
      due_amount: r.due_amount,
      has_pt_addon: false,
      notes: r.notes || null,
      client_sync_id: uuidv4(),
      created_at: now,
      updated_at: now,
    }));

    const res = await bulkImportMembers(payload, (done, total) => setProgress({ done, total }));
    setResultSummary(res);
    setImporting(false);
    setStep('done');
    onImported();
  };

  const progressPct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <ModalPortal>
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 px-6 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-500" />
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">
                Bulk Excel / CSV Member Import Wizard
              </h3>
              <p className="text-xs text-slate-500">
                Auto-maps id, name, father, class, phone (optional), joinDate (D/M/YY), fee &amp;
                paymentStatus • 200 rows/batch
              </p>
            </div>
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

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
              {error}
            </div>
          )}

          {/* STEP 1: UPLOAD */}
          {step === 'upload' && (
            <div className="space-y-5">
              <label className="surface-elevated flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 p-10 text-center transition hover:border-amber-500/60 dark:border-white/15">
                <Upload className="mb-3 h-10 w-10 text-amber-500" />
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Click to upload Excel (.xlsx, .xls) or CSV (.csv)
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  Optimized for importing 1,300–4,000+ members in 200-row batches • Blank phones &amp;
                  Pakistani D/M/YY dates supported
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-100 p-4 dark:bg-slate-800/70">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Expected headers auto-detected: <code>id</code>, <code>name</code>,{' '}
                  <code>father</code>, <code>class</code>, <code>phone</code>,{' '}
                  <code>joinDate</code>, <code>fee</code>, <code>paymentStatus</code>.
                </div>
                <button
                  type="button"
                  onClick={downloadSampleTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Sample .xlsx
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: COLUMN MAPPING */}
          {step === 'map' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-indigo-500/10 px-4 py-3 text-xs text-indigo-700 dark:text-indigo-300">
                Loaded <strong>{fileName}</strong> — detected{' '}
                <strong>{rawRows.length.toLocaleString()}</strong> non-empty rows and{' '}
                <strong>{headers.length}</strong> columns
                {skippedEmptyRows > 0 && (
                  <>
                    {' '}
                    ({skippedEmptyRows.toLocaleString()} blank trailing row
                    {skippedEmptyRows === 1 ? '' : 's'} ignored)
                  </>
                )}
                . Confirm your auto-mapped columns below.
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {FIELD_DEFINITIONS.map((field) => (
                  <div
                    key={field.key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {field.label}
                      {field.required && <span className="text-rose-500"> *</span>}
                    </span>
                    <select
                      value={mapping[field.key]}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-48 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">— Ignore / Auto —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 3: DUPLICATE & VALIDATION PREVIEW */}
          {step === 'preview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-xs text-emerald-700 dark:text-emerald-300">
                    Ready to Insert
                  </div>
                  <div className="tnum text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {validToImport.length.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="text-xs text-amber-700 dark:text-amber-300">
                    No Phone (Allowed)
                  </div>
                  <div className="tnum text-xl font-bold text-amber-600 dark:text-amber-400">
                    {noPhoneCount.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-3">
                  <div className="text-xs text-orange-700 dark:text-orange-300">
                    Duplicates Detected
                  </div>
                  <div className="tnum text-xl font-bold text-orange-600 dark:text-orange-400">
                    {duplicateCount.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                  <div className="text-xs text-rose-700 dark:text-rose-300">Invalid Rows</div>
                  <div className="tnum text-xl font-bold text-rose-600 dark:text-rose-400">
                    {invalidCount.toLocaleString()}
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                Skip rows with duplicate member code or duplicate non-empty phone number (recommended)
              </label>

              <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase text-slate-500 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Name / Father</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2">Join Date</th>
                      <th className="px-3 py-2">Fee / Status</th>
                      <th className="px-3 py-2">Status Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewRows.slice(0, 150).map((r) => (
                      <tr
                        key={r.rowIndex}
                        className={
                          r.validationError
                            ? 'bg-rose-500/5'
                            : r.duplicateReason
                              ? 'bg-orange-500/5'
                              : ''
                        }
                      >
                        <td className="tnum px-3 py-2 text-slate-500">#{r.rowIndex}</td>
                        <td className="tnum px-3 py-2 font-mono">{r.member_code}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium">{r.full_name || '—'}</div>
                          {r.father_name && (
                            <div className="text-[10px] text-slate-500">S/O {r.father_name}</div>
                          )}
                        </td>
                        <td className="tnum px-3 py-2">
                          {r.phone ? (
                            r.phone
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              <PhoneOff className="h-3 w-3" /> No phone
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 uppercase">{r.section}</td>
                        <td className="tnum px-3 py-2 font-mono text-[11px]">
                          {r.join_date || r.start_date}
                        </td>
                        <td className="tnum px-3 py-2">
                          <span>{r.monthly_fee !== null ? r.monthly_fee.toLocaleString() : '—'}</span>
                          {r.payment_status && (
                            <span
                              className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                r.payment_status === 'paid'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {r.payment_status}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {r.validationError ? (
                            <span className="inline-flex items-center gap-1 text-rose-500">
                              <AlertTriangle className="h-3.5 w-3.5" /> {r.validationError}
                            </span>
                          ) : r.duplicateReason ? (
                            <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400">
                              <AlertTriangle className="h-3.5 w-3.5" /> {r.duplicateReason}
                            </span>
                          ) : r.noPhoneWarning ? (
                            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Valid (No phone)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Clean
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {previewRows.length > 150 && (
                  <div className="p-2 text-center text-[11px] text-slate-500">
                    Showing first 150 of {previewRows.length.toLocaleString()} rows in preview.
                  </div>
                )}
              </div>

              {importing && (
                <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
                  <div className="tnum flex justify-between text-xs font-semibold">
                    <span>
                      Importing in 200-row batches ({progressPct}%)...
                    </span>
                    <span>
                      {progress.done.toLocaleString()} / {progress.total.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: DONE */}
          {step === 'done' && resultSummary && (
            <div className="space-y-3 py-8 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">Import Complete</h4>
              <p className="tnum text-sm text-slate-500">
                Successfully imported{' '}
                <strong>{resultSummary.inserted.toLocaleString()}</strong> members
                {resultSummary.failed > 0
                  ? ` (${resultSummary.failed.toLocaleString()} failed)`
                  : ''}
                .
              </p>
              {resultSummary.errorMessage && (
                <div className="mx-auto max-w-lg rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-500">
                  Supabase error: {resultSummary.errorMessage}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <button
            type="button"
            disabled={importing}
            onClick={
              step === 'map'
                ? () => setStep('upload')
                : step === 'preview'
                  ? () => setStep('map')
                  : onClose
            }
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {step === 'upload' || step === 'done' ? 'Close' : 'Back'}
          </button>

          {step === 'map' && (
            <button
              type="button"
              onClick={() => void handleBuildPreview()}
              className="btn-brand rounded-xl px-5 py-2 text-xs font-bold"
            >
              Check Duplicates &amp; Preview →
            </button>
          )}

          {step === 'preview' && (
            <button
              type="button"
              disabled={importing || validToImport.length === 0}
              onClick={() => void handleConfirmImport()}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {importing
                ? `Importing (${progress.done}/${progress.total})...`
                : `Import ${validToImport.length.toLocaleString()} Members`}
            </button>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
