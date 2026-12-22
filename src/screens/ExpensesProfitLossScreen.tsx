import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BarChart3,
  Download,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { currentMonthISO, formatCurrency, formatDateShort, todayISO } from '@/lib/dateUtils';
import {
  deleteExpense,
  fetchExpenses,
  fetchProfitLossSummary,
  saveExpense,
} from '@/services/dataService';
import {
  EXPENSE_CATEGORY_LABELS,
  SECTION_META,
  type Expense,
  type ExpenseCategory,
  type ExpenseSection,
  type PaymentMethod,
  type ProfitLossSummary,
  type Section,
} from '@/types/database';

export const ExpensesProfitLossScreen: React.FC = () => {
  const { activeSection, profile } = useAuth();
  const { branding } = useBranding();
  const cur = branding.currency_symbol || 'Rs.';

  const [month, setMonth] = useState(currentMonthISO());
  const [summary, setSummary] = useState<ProfitLossSummary | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  // New Expense Form
  const [showAdd, setShowAdd] = useState(false);
  const [expSection, setExpSection] = useState<ExpenseSection>('shared');
  const [category, setCategory] = useState<ExpenseCategory>('rent');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState(0);
  const [expenseDate, setExpenseDate] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');

  const loadReport = async () => {
    const [pl, expList] = await Promise.all([
      fetchProfitLossSummary(month, activeSection),
      fetchExpenses(month, activeSection),
    ]);
    setSummary(pl);
    setExpenses(expList);
  };

  useEffect(() => {
    void loadReport();
  }, [month, activeSection]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || amount <= 0) return;
    await saveExpense({
      section: expSection,
      category,
      title: title.trim(),
      amount: Number(amount),
      expense_date: expenseDate,
      payment_method: method,
      notes: notes.trim() || null,
      recorded_by: profile?.id || null,
    });
    setTitle('');
    setAmount(0);
    setNotes('');
    setShowAdd(false);
    await loadReport();
  };

  const handleExportExcel = () => {
    if (!summary) return;
    const plRows = [
      { Metric: 'Month', Value: summary.month },
      { Metric: 'Section Filter', Value: summary.section.toUpperCase() },
      { Metric: 'Fee Revenue', Value: summary.fee_revenue },
      { Metric: 'POS Supplement Sales', Value: summary.pos_revenue },
      { Metric: 'Total Revenue', Value: summary.total_revenue },
      { Metric: 'Total Expenses', Value: summary.total_expenses },
      { Metric: 'Net Profit / Loss', Value: summary.net_profit },
      { Metric: 'Profit Margin (%)', Value: Number(summary.margin_percent.toFixed(1)) },
    ];
    const expRows = expenses.map((e) => ({
      Date: e.expense_date,
      Section: e.section.toUpperCase(),
      Category: EXPENSE_CATEGORY_LABELS[e.category],
      Title: e.title,
      Amount: e.amount,
      Method: e.payment_method,
      Notes: e.notes || '',
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plRows), 'Profit_Loss_Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), 'Expenses_Detail');
    XLSX.writeFile(wb, `IronDojo_PL_${month}_${activeSection}.xlsx`);
  };

  const maxCategoryAmt = summary
    ? Math.max(1, ...Object.values(summary.by_expense_category))
    : 1;

  return (
    <div className="space-y-6">
      {/* Month & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-indigo-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Owner Profit & Loss Report
            </h2>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold [color-scheme:light] dark:border-slate-700 dark:bg-slate-800 dark:[color-scheme:dark]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Download className="h-4 w-4" /> Export Excel P&L
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Plus className="h-4 w-4" /> Record Expense
          </button>
        </div>
      </div>

      {/* Executive P&L KPI Cards */}
      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">Fee Revenue</div>
            <div className="mt-1.5 text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
              {formatCurrency(summary.fee_revenue, cur)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Memberships, Admission & PT</div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">POS Supplement Sales</div>
            <div className="mt-1.5 text-2xl font-extrabold text-sky-600 dark:text-sky-400">
              {formatCurrency(summary.pos_revenue, cur)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Total Revenue: {formatCurrency(summary.total_revenue, cur)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Total Expenses</span>
              <TrendingDown className="h-4 w-4 text-rose-500" />
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-rose-600 dark:text-rose-400">
              {formatCurrency(summary.total_expenses, cur)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Includes {formatCurrency(summary.shared_expenses, cur)} shared overhead
            </div>
          </div>

          <div
            className={`rounded-2xl border p-5 ${
              summary.net_profit >= 0
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : 'border-rose-500/40 bg-rose-500/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Net Profit / Loss</span>
              <TrendingUp className="h-4 w-4" />
            </div>
            <div
              className={`mt-1.5 text-2xl font-extrabold ${
                summary.net_profit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(summary.net_profit, cur)}
            </div>
            <div className="mt-1 text-[11px] font-semibold opacity-80">
              Net Margin: {summary.margin_percent.toFixed(1)}%
            </div>
          </div>
        </div>
      )}

      {/* Record Expense Form */}
      {showAdd && (
        <form
          onSubmit={handleAddExpense}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={expSection}
            onChange={(e) => setExpSection(e.target.value as ExpenseSection)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="shared">Shared Overhead</option>
            <option value="gym">Gym</option>
            <option value="boxing">Boxing</option>
            <option value="karate">Karate</option>
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Description (e.g. Monthly Rent)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <input
            type="number"
            required
            min={1}
            placeholder="Amount"
            value={amount || ''}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          />
          <input
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs [color-scheme:light] dark:border-slate-700 dark:bg-slate-900 dark:[color-scheme:dark]"
          />
          <div className="flex gap-2">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank</option>
              <option value="card">Card</option>
              <option value="mobile_wallet">Wallet</option>
            </select>
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Breakdown Panels: Section P&L + Expense Categories */}
      {summary && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              Section Performance Breakdown
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2">Section</th>
                    <th className="py-2 text-right">Fees</th>
                    <th className="py-2 text-right">POS</th>
                    <th className="py-2 text-right">Direct Exp</th>
                    <th className="py-2 text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(['gym', 'boxing', 'karate'] as Section[]).map((sec) => {
                    const row = summary.by_section[sec];
                    return (
                      <tr key={sec}>
                        <td className="py-2.5 font-semibold">{SECTION_META[sec].label}</td>
                        <td className="py-2.5 text-right">{formatCurrency(row.fee_revenue, cur)}</td>
                        <td className="py-2.5 text-right">{formatCurrency(row.pos_revenue, cur)}</td>
                        <td className="py-2.5 text-right text-rose-500">
                          {formatCurrency(row.expenses, cur)}
                        </td>
                        <td
                          className={`py-2.5 text-right font-bold ${
                            row.net >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {formatCurrency(row.net, cur)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              Expense Category Breakdown
            </h3>
            <div className="space-y-2.5">
              {(Object.entries(summary.by_expense_category) as Array<[ExpenseCategory, number]>)
                .filter(([, amt]) => amt > 0)
                .sort((a, b) => b[1] - a[1])
                .map(([cat, amt]) => (
                  <div key={cat} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {EXPENSE_CATEGORY_LABELS[cat]}
                      </span>
                      <span className="font-bold">{formatCurrency(amt, cur)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-rose-500"
                        style={{ width: `${Math.max(4, (amt / maxCategoryAmt) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              {summary.total_expenses === 0 && (
                <p className="text-xs text-slate-500">No expenses logged for this period.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expenses Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <Wallet className="h-4 w-4 text-rose-500" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Expense Entries ({expenses.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Section</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-right">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-mono">{formatDateShort(e.expense_date)}</td>
                  <td className="px-4 py-3">
                    <SectionBadge section={e.section} />
                  </td>
                  <td className="px-4 py-3">{EXPENSE_CATEGORY_LABELS[e.category]}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                    {e.title}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-rose-500">
                    {formatCurrency(e.amount, cur)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void deleteExpense(e.id).then(loadReport)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No expenses recorded for {month}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
