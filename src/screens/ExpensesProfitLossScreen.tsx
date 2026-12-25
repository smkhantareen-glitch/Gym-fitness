import React, { Suspense, lazy, useEffect, useState } from 'react';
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

const ProfitLossSectionChart = lazy(() =>
  import('@/components/AnalyticsCharts').then((m) => ({ default: m.ProfitLossSectionChart }))
);
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  currentMonthISO,
  formatCurrency,
  formatDateShort,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
  todayISO,
} from '@/lib/dateUtils';
import { sanitizeSpreadsheetRow } from '@/lib/spreadsheet';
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
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [month, setMonth] = useState(currentMonthISO());
  const [summary, setSummary] = useState<ProfitLossSummary | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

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
    setLoading(true);
    try {
      const [pl, expList] = await Promise.all([
        fetchProfitLossSummary(month, activeSection),
        fetchExpenses(month, activeSection),
      ]);
      setSummary(pl);
      setExpenses(expList);
    } finally {
      setLoading(false);
    }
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

  const handleExportExcel = async () => {
    if (!summary) return;
    const XLSX = await import('xlsx');
    const plRows = [
      { Metric: 'Month', Value: summary.month },
      { Metric: 'Section Filter', Value: summary.section.toUpperCase() },
      { Metric: 'Fee Revenue', Value: summary.fee_revenue },
      { Metric: 'POS Supplement Sales', Value: summary.pos_revenue },
      { Metric: 'Total Revenue', Value: summary.total_revenue },
      { Metric: 'Total Expenses', Value: summary.total_expenses },
      { Metric: 'Net Profit / Loss', Value: summary.net_profit },
      { Metric: 'Profit Margin (%)', Value: Number(summary.margin_percent.toFixed(1)) },
    ].map(sanitizeSpreadsheetRow);
    const expRows = expenses.map((e) =>
      sanitizeSpreadsheetRow({
        Date: e.expense_date,
        Section: e.section.toUpperCase(),
        Category: EXPENSE_CATEGORY_LABELS[e.category],
        Title: e.title,
        Amount: e.amount,
        Method: e.payment_method,
        Notes: e.notes || '',
      })
    );

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plRows), 'Profit_Loss_Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), 'Expenses_Detail');
    XLSX.writeFile(wb, `Yahya_Fitness_PL_${month}_${activeSection}.xlsx`);
  };

  const maxCategoryAmt = summary
    ? Math.max(1, ...Object.values(summary.by_expense_category))
    : 1;

  const plChartData = summary
    ? (['gym', 'boxing', 'karate'] as Section[]).map((sec) => ({
        name: SECTION_META[sec].short,
        revenue: summary.by_section[sec].fee_revenue + summary.by_section[sec].pos_revenue,
        expenses: summary.by_section[sec].expenses,
        net: summary.by_section[sec].net,
        color: SECTION_META[sec].colorHex,
      }))
    : [];

  return (
    <div className="space-y-6">
      {/* Month & Export Controls */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-amber-500" />
            <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Owner Profit &amp; Loss Report
            </h2>
          </div>
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="tnum hairline-border rounded-xl bg-zinc-50 px-3 py-1.5 text-xs font-semibold [color-scheme:light] dark:bg-[#18181B] dark:text-[#F4F4F5] dark:[color-scheme:dark]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-2 text-xs font-semibold text-emerald-600 transition hover:bg-emerald-500/20 dark:text-emerald-400"
          >
            <Download className="h-4 w-4" /> Export Excel P&amp;L
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-500"
          >
            <Plus className="h-4 w-4" /> Record Expense
          </button>
        </div>
      </div>

      {/* Executive P&L KPI Cards */}
      {loading || !summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="surface-card shimmer-card h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="surface-card rounded-2xl p-5">
            <div className="text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">Fee Revenue</div>
            <div className="tnum mt-1.5 text-2xl font-bold tracking-tight text-amber-500">
              {formatCurrency(summary.fee_revenue, cur)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Memberships, Admission &amp; PT
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5">
            <div className="text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">
              POS Supplement Sales
            </div>
            <div className="tnum mt-1.5 text-2xl font-bold tracking-tight text-sky-400">
              {formatCurrency(summary.pos_revenue, cur)}
            </div>
            <div className="tnum mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Total Revenue: {formatCurrency(summary.total_revenue, cur)}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">
              <span>Total Expenses</span>
              <TrendingDown className="h-4 w-4 text-red-500" />
            </div>
            <div className="tnum mt-1.5 text-2xl font-bold tracking-tight text-red-500">
              {formatCurrency(summary.total_expenses, cur)}
            </div>
            <div className="tnum mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Includes {formatCurrency(summary.shared_expenses, cur)} shared overhead
            </div>
          </div>

          <div
            className={`rounded-2xl border p-5 ${
              summary.net_profit >= 0
                ? 'border-emerald-500/30 bg-emerald-500/10'
                : 'border-red-500/30 bg-red-500/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-[#F4F4F5]">
              <span>Net Profit / Loss</span>
              <TrendingUp className="h-4 w-4" />
            </div>
            <div
              className={`tnum mt-1.5 text-2xl font-bold tracking-tight ${
                summary.net_profit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(summary.net_profit, cur)}
            </div>
            <div className="tnum mt-1 text-[11px] font-semibold opacity-80">
              Net Margin: {summary.margin_percent.toFixed(1)}%
            </div>
          </div>
        </div>
      )}

      {/* Record Expense Form */}
      {showAdd && (
        <form
          onSubmit={handleAddExpense}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-red-500/25 bg-red-500/5 p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={expSection}
            onChange={(e) => setExpSection(e.target.value as ExpenseSection)}
            className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
          >
            <option value="shared">Shared Overhead</option>
            <option value="gym">Gym</option>
            <option value="boxing">Boxing</option>
            <option value="karate">Karate</option>
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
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
            className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
          />
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            placeholder={`Amount (${cur})`}
            value={amount === 0 ? '' : amount}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const { display, numeric } = parseCleanNumberInput(e.target.value);
              e.currentTarget.value = display;
              setAmount(numeric);
            }}
            className="tnum hairline-border rounded-xl bg-white px-2.5 py-2 text-xs dark:bg-[#18181B]"
          />
          <input
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            className="tnum hairline-border rounded-xl bg-white px-2.5 py-2 text-xs [color-scheme:light] dark:bg-[#18181B] dark:[color-scheme:dark]"
          />
          <div className="flex gap-2">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="hairline-border w-full rounded-xl bg-white px-2 py-2 text-xs dark:bg-[#18181B]"
            >
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank</option>
              <option value="card">Card</option>
              <option value="mobile_wallet">Wallet</option>
            </select>
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-500"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Visual Chart + Breakdown Panels */}
      {summary && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="surface-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                Section Revenue vs Expenses
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> Revenue
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-red-500" /> Expenses
                </span>
              </div>
            </div>
            <Suspense fallback={<div className="surface-elevated shimmer-card h-52 rounded-xl" />}>
              <ProfitLossSectionChart data={plChartData} currency={cur} />
            </Suspense>

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs">
                <thead className="hairline-b text-[11px] uppercase text-zinc-500 dark:text-[#A1A1AA]">
                  <tr>
                    <th className="py-2">Section</th>
                    <th className="py-2 text-right">Fees</th>
                    <th className="py-2 text-right">POS</th>
                    <th className="py-2 text-right">Direct Exp</th>
                    <th className="py-2 text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                  {(['gym', 'boxing', 'karate'] as Section[]).map((sec) => {
                    const row = summary.by_section[sec];
                    return (
                      <tr key={sec}>
                        <td className="py-2.5">
                          <SectionBadge section={sec} />
                        </td>
                        <td className="tnum py-2.5 text-right">
                          {formatCurrency(row.fee_revenue, cur)}
                        </td>
                        <td className="tnum py-2.5 text-right">
                          {formatCurrency(row.pos_revenue, cur)}
                        </td>
                        <td className="tnum py-2.5 text-right text-red-500">
                          {formatCurrency(row.expenses, cur)}
                        </td>
                        <td
                          className={`tnum py-2.5 text-right font-bold ${
                            row.net >= 0 ? 'text-emerald-500' : 'text-red-500'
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

          <div className="surface-card rounded-2xl p-5">
            <h3 className="mb-4 text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Expense Category Breakdown
            </h3>
            <div className="space-y-3">
              {(Object.entries(summary.by_expense_category) as Array<[ExpenseCategory, number]>)
                .filter(([, amt]) => amt > 0)
                .sort((a, b) => b[1] - a[1])
                .map(([cat, amt]) => (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {EXPENSE_CATEGORY_LABELS[cat]}
                      </span>
                      <span className="tnum font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                        {formatCurrency(amt, cur)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-[#18181B]">
                      <div
                        className="h-full rounded-full bg-red-500/85"
                        style={{ width: `${Math.max(4, (amt / maxCategoryAmt) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              {summary.total_expenses === 0 && (
                <div className="surface-elevated flex flex-col items-center justify-center rounded-xl py-10 text-center">
                  <Wallet className="mb-2 h-7 w-7 text-zinc-500 opacity-60" />
                  <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                    No expenses logged for {month}
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                    Track rent, electricity, trainer salaries, and repairs to calculate net margin.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAdd(true)}
                    className="btn-brand mt-3 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" /> Record First Expense
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expenses Ledger */}
      <div className="surface-card rounded-2xl">
        <div className="hairline-b flex items-center gap-2 px-5 py-3.5">
          <Wallet className="h-4 w-4 text-red-500" />
          <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            Expense Entries ({expenses.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="hairline-b bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:bg-[#18181B]/70 dark:text-[#A1A1AA]">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Section</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Description</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-4 py-2.5 text-right">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {expenses.map((e) => (
                <tr key={e.id} className="transition hover:bg-zinc-50 dark:hover:bg-[#18181B]">
                  <td className="tnum px-4 py-3 font-mono text-zinc-600 dark:text-[#A1A1AA]">
                    {formatDateShort(e.expense_date)}
                  </td>
                  <td className="px-4 py-3">
                    <SectionBadge section={e.section} />
                  </td>
                  <td className="px-4 py-3">{EXPENSE_CATEGORY_LABELS[e.category]}</td>
                  <td className="px-4 py-3 font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                    {e.title}
                  </td>
                  <td className="tnum px-4 py-3 text-right font-bold text-red-500">
                    {formatCurrency(e.amount, cur)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void deleteExpense(e.id).then(loadReport)}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-500/12 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center">
                    <div className="flex flex-col items-center gap-1.5">
                      <Wallet className="h-7 w-7 text-zinc-500 opacity-50" />
                      <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                        No Expense Entries for {month}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAdd(true)}
                        className="btn-brand mt-1 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Expense
                      </button>
                    </div>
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
