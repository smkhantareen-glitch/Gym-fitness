import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { addDaysISO, generateMemberCode, normalizePhone, todayISO, uuidv4 } from '@/lib/dateUtils';
import { bulkImportMembers, checkDuplicateMembers } from '@/services/dataService';
import type { Member, Section } from '@/types/database';

interface BulkImportModalProps {
  onClose: () => void;
  onImported: () => void;
}

type TargetField =
  | 'member_code'
  | 'full_name'
  | 'phone'
  | 'section'
  | 'gender'
  | 'email'
  | 'start_date'
  | 'end_date'
  | 'due_amount'
  | 'notes';

const FIELD_DEFINITIONS: Array<{ key: TargetField; label: string; required?: boolean }> = [
  { key: 'full_name', label: 'Full Name', required: true },
  { key: 'phone', label: 'Phone / WhatsApp', required: true },
  { key: 'member_code', label: 'Member Code (auto if blank)' },
  { key: 'section', label: 'Section (gym/boxing/karate)' },
  { key: 'gender', label: 'Gender' },
  { key: 'email', label: 'Email' },
  { key: 'start_date', label: 'Start Date (YYYY-MM-DD)' },
  { key: 'end_date', label: 'End Date (YYYY-MM-DD)' },
  { key: 'due_amount', label: 'Due Amount' },
  { key: 'notes', label: 'Notes' },
];

interface ParsedPreviewRow {
  rowIndex: number;
  member_code: string;
  full_name: string;
  phone: string;
  section: Section;
  gender: 'male' | 'female' | 'other';
  email: string;
  start_date: string;
  end_date: string;
  due_amount: number;
  notes: string;
  duplicateReason: string | null;
  validationError: string | null;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({ onClose, onImported }) => {
  const { isOwner, writableSection } = useAuth();

  const [step, setStep] = useState<'upload' | 'map' | 'preview' | 'done'>('upload');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<TargetField, string>>({
    member_code: '',
    full_name: '',
    phone: '',
    section: '',
    gender: '',
    email: '',
    start_date: '',
    end_date: '',
    due_amount: '',
    notes: '',
  });

  const [existingPhones, setExistingPhones] = useState<Set<string>>(new Set());
  const [existingCodes, setExistingCodes] = useState<Set<string>>(new Set());
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resultSummary, setResultSummary] = useState<{ inserted: number; failed: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const downloadSampleTemplate = () => {
    const sample = [
      {
        member_code: 'GYM-5001',
        full_name: 'Ali Raza',
        phone: '03001112233',
        section: writableSection,
        gender: 'male',
        email: 'ali@example.com',
        start_date: todayISO(),
        end_date: addDaysISO(todayISO(), 30),
        due_amount: 0,
        notes: 'Morning batch',
      },
      {
        member_code: 'BOX-5002',
        full_name: 'Sara Malik',
        phone: '03219998877',
        section: isOwner ? 'boxing' : writableSection,
        gender: 'female',
        email: 'sara@example.com',
        start_date: todayISO(),
        end_date: addDaysISO(todayISO(), 90),
        due_amount: 1500,
        notes: 'Quarterly package',
      },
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
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

      if (json.length === 0) {
        setError('Uploaded spreadsheet contains no rows.');
        return;
      }

      const cols = Object.keys(json[0]);
      setFileName(file.name);
      setHeaders(cols);
      setRawRows(json);

      // Auto-detect column mapping
      const autoMap = { ...mapping };
      const matchCol = (patterns: string[]) =>
        cols.find((c) => patterns.some((p) => c.toLowerCase().replace(/[^a-z0-9]/g, '').includes(p))) ||
        '';

      autoMap.member_code = matchCol(['membercode', 'code', 'memberid', 'regno', 'id']);
      autoMap.full_name = matchCol(['fullname', 'name', 'membername']);
      autoMap.phone = matchCol(['phone', 'mobile', 'whatsapp', 'contact', 'cell']);
      autoMap.section = matchCol(['section', 'department', 'branch', 'sport']);
      autoMap.gender = matchCol(['gender', 'sex']);
      autoMap.email = matchCol(['email', 'mail']);
      autoMap.start_date = matchCol(['startdate', 'joined', 'joindate']);
      autoMap.end_date = matchCol(['enddate', 'expiry', 'validuntil', 'duedate']);
      autoMap.due_amount = matchCol(['due', 'balance', 'pending']);
      autoMap.notes = matchCol(['notes', 'remarks', 'comment']);

      setMapping(autoMap);
      setStep('map');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse Excel/CSV file');
    }
  };

  const handleBuildPreview = async () => {
    if (!mapping.full_name || !mapping.phone) {
      setError('Please map at least Full Name and Phone columns.');
      return;
    }
    setError(null);

    const phonesToCheck: string[] = [];
    const codesToCheck: string[] = [];

    rawRows.forEach((row) => {
      const p = normalizePhone(String(row[mapping.phone] || ''));
      const c = mapping.member_code ? String(row[mapping.member_code] || '').trim().toUpperCase() : '';
      if (p) phonesToCheck.push(p);
      if (c) codesToCheck.push(c);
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
      const fullName = String(row[mapping.full_name] || '').trim();
      const rawPhone = String(row[mapping.phone] || '').trim();
      const normPhone = normalizePhone(rawPhone);

      const rawSec = mapping.section ? String(row[mapping.section] || '').trim().toLowerCase() : '';
      let section: Section = writableSection;
      if (isOwner && (rawSec === 'gym' || rawSec === 'boxing' || rawSec === 'karate')) {
        section = rawSec;
      }

      const rawCode = mapping.member_code
        ? String(row[mapping.member_code] || '').trim().toUpperCase()
        : '';
      const code = rawCode || generateMemberCode(section, 6000 + idx);

      const rawGender = mapping.gender ? String(row[mapping.gender] || '').toLowerCase() : 'male';
      const gender: 'male' | 'female' | 'other' =
        rawGender.startsWith('f') ? 'female' : rawGender.startsWith('o') ? 'other' : 'male';

      const startDate =
        mapping.start_date && String(row[mapping.start_date] || '').match(/^\d{4}-\d{2}-\d{2}/)
          ? String(row[mapping.start_date]).slice(0, 10)
          : today;
      const endDate =
        mapping.end_date && String(row[mapping.end_date] || '').match(/^\d{4}-\d{2}-\d{2}/)
          ? String(row[mapping.end_date]).slice(0, 10)
          : addDaysISO(startDate, 30);

      const due = mapping.due_amount ? Number(row[mapping.due_amount]) || 0 : 0;

      let validationError: string | null = null;
      if (!fullName) validationError = 'Missing full name';
      else if (!normPhone) validationError = 'Missing phone';

      let duplicateReason: string | null = null;
      if (existingCodes.has(code)) duplicateReason = `Code "${code}" already exists in DB`;
      else if (existingPhones.has(normPhone)) duplicateReason = `Phone "${rawPhone}" already exists in DB`;
      else if (seenCodes.has(code)) duplicateReason = `Duplicate code "${code}" inside file`;
      else if (seenPhones.has(normPhone)) duplicateReason = `Duplicate phone "${rawPhone}" inside file`;

      if (normPhone) seenPhones.add(normPhone);
      if (code) seenCodes.add(code);

      return {
        rowIndex: idx + 2,
        member_code: code,
        full_name: fullName,
        phone: rawPhone,
        section,
        gender,
        email: mapping.email ? String(row[mapping.email] || '').trim() : '',
        start_date: startDate,
        end_date: endDate,
        due_amount: due,
        notes: mapping.notes ? String(row[mapping.notes] || '').trim() : '',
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
      phone: r.phone,
      email: r.email || null,
      gender: r.gender,
      status: r.end_date >= today ? 'active' : 'expired',
      start_date: r.start_date,
      end_date: r.end_date,
      frozen_days: 0,
      total_fee: r.due_amount,
      paid_amount: 0,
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

  return (
    <div className="motion-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="surface-card motion-modal flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="hairline-b flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Bulk Excel / CSV Member Import Wizard
              </h3>
              <p className="text-xs text-slate-500">
                SheetJS parser with column mapping & duplicate phone/code detection before insert
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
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
                  Optimized for importing 4,000+ members in safe batches
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div className="flex items-center justify-between rounded-xl bg-slate-100 p-4 dark:bg-slate-800/70">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Need a clean starting spreadsheet with the exact recommended columns?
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
                <strong>{rawRows.length.toLocaleString()}</strong> rows and{' '}
                <strong>{headers.length}</strong> columns. Confirm your column mapping below.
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
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-xs text-emerald-700 dark:text-emerald-300">Ready to Insert</div>
                  <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {validToImport.length.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="text-xs text-amber-700 dark:text-amber-300">
                    Duplicates Detected
                  </div>
                  <div className="text-xl font-bold text-amber-600 dark:text-amber-400">
                    {duplicateCount.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                  <div className="text-xs text-rose-700 dark:text-rose-300">Invalid Rows</div>
                  <div className="text-xl font-bold text-rose-600 dark:text-rose-400">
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
                Skip rows with duplicate phone number or member code (recommended)
              </label>

              <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase text-slate-500 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Section</th>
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
                              ? 'bg-amber-500/5'
                              : ''
                        }
                      >
                        <td className="px-3 py-2 text-slate-500">#{r.rowIndex}</td>
                        <td className="px-3 py-2 font-mono">{r.member_code}</td>
                        <td className="px-3 py-2 font-medium">{r.full_name || '—'}</td>
                        <td className="px-3 py-2">{r.phone || '—'}</td>
                        <td className="px-3 py-2 uppercase">{r.section}</td>
                        <td className="px-3 py-2">
                          {r.validationError ? (
                            <span className="inline-flex items-center gap-1 text-rose-500">
                              <AlertTriangle className="h-3.5 w-3.5" /> {r.validationError}
                            </span>
                          ) : r.duplicateReason ? (
                            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-3.5 w-3.5" /> {r.duplicateReason}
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
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Importing batch...</span>
                    <span>
                      {progress.done} / {progress.total}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{
                        width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: DONE */}
          {step === 'done' && resultSummary && (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-emerald-500" />
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">Import Complete</h4>
              <p className="mt-1 text-sm text-slate-500">
                Successfully imported <strong>{resultSummary.inserted}</strong> members
                {resultSummary.failed > 0 ? ` (${resultSummary.failed} failed)` : ''}.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={
              step === 'map'
                ? () => setStep('upload')
                : step === 'preview'
                  ? () => setStep('map')
                  : onClose
            }
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
                ? 'Importing...'
                : `Import ${validToImport.length.toLocaleString()} Members`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
