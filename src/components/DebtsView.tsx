import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BookOpen,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { AppSettings, Currency, CustomerDebt } from '../types';
import { STRINGS } from '../i18n/translations';
import { formatDateTime, formatLbp, formatUsd, roundLbp, toLbp, toUsd } from '../utils/currency';

interface DebtsViewProps {
  customers: CustomerDebt[];
  settings: AppSettings;
  onAddCustomer: (data: { name: string; phone?: string; note?: string }) => Promise<CustomerDebt>;
  onRecordPayment: (data: {
    customerId: string;
    amount: number;
    currency: Currency;
    note?: string;
  }) => Promise<void>;
  onAddManualDebt: (data: {
    customerId: string;
    amount: number;
    currency: Currency;
    note?: string;
  }) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
}

export const DebtsView: React.FC<DebtsViewProps> = ({
  customers,
  settings,
  onAddCustomer,
  onRecordPayment,
  onAddManualDebt,
  onDeleteCustomer,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'owing' | 'settled'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(customers[0]?.id || null);

  // Modals
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newNote, setNewNote] = useState('');

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentCurrency, setPaymentCurrency] = useState<Currency>('USD');
  const [paymentAmountStr, setPaymentAmountStr] = useState('');
  const [paymentNote, setPaymentNote] = useState('');

  const [manualDebtOpen, setManualDebtOpen] = useState(false);
  const [debtCurrency, setDebtCurrency] = useState<Currency>('USD');
  const [debtAmountStr, setDebtAmountStr] = useState('');
  const [debtNote, setDebtNote] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const stats = useMemo(() => {
    let totalBalanceUsd = 0;
    let owingCount = 0;
    let totalCollectedUsd = 0;

    for (const c of customers) {
      if (c.balanceUsd > 0.009) {
        totalBalanceUsd += c.balanceUsd;
        owingCount += 1;
      }
      for (const e of c.entries) {
        if (e.type === 'payment') totalCollectedUsd += e.amountUsd;
      }
    }

    return {
      totalBalanceUsd,
      totalBalanceLbp: roundLbp(
        toLbp(totalBalanceUsd, 'USD', settings.exchangeRate),
        settings.lbpRounding
      ),
      owingCount,
      totalCollectedUsd,
      totalCollectedLbp: roundLbp(
        toLbp(totalCollectedUsd, 'USD', settings.exchangeRate),
        settings.lbpRounding
      ),
    };
  }, [customers, settings.exchangeRate, settings.lbpRounding]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterMode === 'owing' && c.balanceUsd <= 0.009) return false;
      if (filterMode === 'settled' && c.balanceUsd > 0.009) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.note || '').toLowerCase().includes(q)
      );
    });
  }, [customers, search, filterMode]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) || filtered[0] || null,
    [customers, selectedId, filtered]
  );

  // Live partial payment calculation
  const enteredPaymentNum = Math.max(0, Number(paymentAmountStr.replace(/,/g, '')) || 0);
  const paymentUsdEquivalent = toUsd(enteredPaymentNum, paymentCurrency, settings.exchangeRate);
  const currentBalanceUsd = selectedCustomer?.balanceUsd || 0;
  const remainingAfterUsd = Math.max(0, Math.round((currentBalanceUsd - paymentUsdEquivalent) * 100) / 100);
  const remainingAfterLbp = roundLbp(
    toLbp(remainingAfterUsd, 'USD', settings.exchangeRate),
    settings.lbpRounding
  );
  const overpayUsd =
    paymentUsdEquivalent > currentBalanceUsd + 0.009
      ? paymentUsdEquivalent - currentBalanceUsd
      : 0;

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const created = await onAddCustomer({
      name: clean,
      phone: newPhone.trim() || undefined,
      note: newNote.trim() || undefined,
    });
    setSelectedId(created.id);
    setNewName('');
    setNewPhone('');
    setNewNote('');
    setAddCustomerOpen(false);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || enteredPaymentNum <= 0) return;
    await onRecordPayment({
      customerId: selectedCustomer.id,
      amount: enteredPaymentNum,
      currency: paymentCurrency,
      note: paymentNote.trim() || undefined,
    });
    setPaymentAmountStr('');
    setPaymentNote('');
    setPaymentModalOpen(false);
  };

  const handleSubmitManualDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.max(0, Number(debtAmountStr.replace(/,/g, '')) || 0);
    if (!selectedCustomer || amount <= 0) return;
    await onAddManualDebt({
      customerId: selectedCustomer.id,
      amount,
      currency: debtCurrency,
      note: debtNote.trim() || undefined,
    });
    setDebtAmountStr('');
    setDebtNote('');
    setManualDebtOpen(false);
  };

  const openPayModal = () => {
    setPaymentCurrency('USD');
    setPaymentAmountStr('');
    setPaymentNote('');
    setPaymentModalOpen(true);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            <span>{t.debtsTitle}</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t.debtsSubtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => setAddCustomerOpen(true)}
          className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          <UserPlus className="h-4 w-4" />
          <span>{t.addCustomerBtn}</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.totalDebtsLabel}</div>
          <div
            className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums"
            dir="ltr"
          >
            {formatUsd(stats.totalBalanceUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.totalBalanceLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.debtCustomersLabel}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.owingCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {lang === 'ar' ? `من أصل ${customers.length} زبون` : `of ${customers.length} customers`}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.totalCollectedLabel}</div>
          <div
            className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
            dir="ltr"
          >
            {formatUsd(stats.totalCollectedUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.totalCollectedLbp, settings.lbpRounding, lang)}
          </div>
        </div>
      </div>

      {/* Main Split View */}
      {customers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] py-16 px-6 text-center space-y-3">
          <BookOpen className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {t.noDebtsYet}
          </p>
          <button
            type="button"
            onClick={() => setAddCustomerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>{t.addCustomerBtn}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Customer List */}
          <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.searchCustomerPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-8 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Clear"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                {(
                  [
                    { id: 'all', label: t.all },
                    { id: 'owing', label: lang === 'ar' ? 'عليه دين' : 'Owing' },
                    { id: 'settled', label: t.settledLabel },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      filterMode === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[540px] overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t.noFilterMatch}
                </div>
              ) : (
                filtered.map((customer) => {
                  const isActive = selectedCustomer?.id === customer.id;
                  const isSettled = customer.balanceUsd <= 0.009;
                  const balLbp = roundLbp(
                    toLbp(customer.balanceUsd, 'USD', settings.exchangeRate),
                    settings.lbpRounding
                  );
                  return (
                    <div
                      key={customer.id}
                      onClick={() => setSelectedId(customer.id)}
                      className={`flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-teal-50/80 dark:bg-teal-950/35 border-s-4 border-teal-700 dark:border-teal-400'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-s-4 border-transparent'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {customer.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
                          {customer.phone || customer.note || formatDateTime(customer.updatedAt, lang)}
                        </div>
                      </div>

                      <div className="text-end shrink-0">
                        {isSettled ? (
                          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            {t.settledLabel}
                          </span>
                        ) : (
                          <>
                            <div
                              className="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums"
                              dir="ltr"
                            >
                              {formatUsd(customer.balanceUsd)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatLbp(balLbp, settings.lbpRounding, lang)}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Selected Customer Ledger */}
          <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden">
            {selectedCustomer ? (
              <>
                <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        {selectedCustomer.name}
                      </h2>
                      {(selectedCustomer.phone || selectedCustomer.note) && (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {[selectedCustomer.phone, selectedCustomer.note].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedCustomer.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      title={t.delete}
                      aria-label={t.delete}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Balance Hero Box */}
                  <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-amber-900 dark:text-amber-300">
                        {t.currentBalanceLabel}
                      </div>
                      <div
                        className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                          selectedCustomer.balanceUsd > 0.009
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                        dir="ltr"
                      >
                        {formatUsd(selectedCustomer.balanceUsd)}
                      </div>
                      <div className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {formatLbp(
                          roundLbp(
                            toLbp(selectedCustomer.balanceUsd, 'USD', settings.exchangeRate),
                            settings.lbpRounding
                          ),
                          settings.lbpRounding,
                          lang
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={selectedCustomer.balanceUsd <= 0.009}
                        onClick={openPayModal}
                        className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Banknote className="h-4 w-4" />
                        <span>{t.recordPaymentBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDebtCurrency('USD');
                          setDebtAmountStr('');
                          setDebtNote('');
                          setManualDebtOpen(true);
                        }}
                        className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{t.addManualDebtBtn}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Account History */}
                <div className="p-5 space-y-3">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t.accountHistoryTitle}
                  </h3>

                  {selectedCustomer.entries.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      {lang === 'ar' ? 'لا توجد حركات مسجلة بعد.' : 'No entries recorded yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {selectedCustomer.entries.map((entry) => {
                        const isPayment = entry.type === 'payment';
                        return (
                          <div
                            key={entry.id}
                            className="py-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className={`mt-0.5 rounded-lg p-1.5 shrink-0 ${
                                  isPayment
                                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {isPayment ? (
                                  <ArrowDownLeft className="h-4 w-4" />
                                ) : (
                                  <ArrowUpRight className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                  {isPayment ? t.paymentReceivedLabel : t.debtRecordedLabel}
                                  {entry.invoiceNumber ? ` · ${entry.invoiceNumber}` : ''}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {formatDateTime(entry.createdAt, lang)}
                                  {entry.note ? ` · ${entry.note}` : ''}
                                </div>
                              </div>
                            </div>

                            <div className="text-end shrink-0 font-mono tabular-nums">
                              <div
                                className={`text-sm font-bold ${
                                  isPayment
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                                dir="ltr"
                              >
                                {isPayment ? '-' : '+'}
                                {formatUsd(entry.amountUsd)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {formatLbp(entry.amountLbp, 1, lang)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </section>
        </div>
      )}

      {/* Partial Payment Modal (Live Remaining Auto-Calc) */}
      {paymentModalOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleSubmitPayment(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.recordPaymentBtn}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{selectedCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2.5 text-xs">
                <span className="text-slate-600 dark:text-slate-400">{t.currentBalanceLabel}</span>
                <div className="text-end font-mono font-bold tabular-nums">
                  <span className="text-amber-700 dark:text-amber-400" dir="ltr">
                    {formatUsd(currentBalanceUsd)}
                  </span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>
                    {formatLbp(
                      roundLbp(
                        toLbp(currentBalanceUsd, 'USD', settings.exchangeRate),
                        settings.lbpRounding
                      ),
                      settings.lbpRounding,
                      lang
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t.amountPaidNowLabel}
                  </label>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                    {(['USD', 'LBP'] as Currency[]).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => {
                          setPaymentCurrency(cur);
                          setPaymentAmountStr('');
                        }}
                        className={`rounded-md px-3 py-1 text-xs font-bold cursor-pointer ${
                          paymentCurrency === cur
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="number"
                  min="0"
                  step={paymentCurrency === 'USD' ? '0.01' : '1000'}
                  value={paymentAmountStr}
                  onChange={(e) => setPaymentAmountStr(e.target.value)}
                  placeholder={paymentCurrency === 'USD' ? '0.00' : '0'}
                  autoFocus
                  className="w-full rounded-xl border-2 border-emerald-600/60 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-700 tabular-nums"
                  dir="ltr"
                />

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const full =
                        paymentCurrency === 'USD'
                          ? currentBalanceUsd.toFixed(2)
                          : String(
                              roundLbp(
                                toLbp(currentBalanceUsd, 'USD', settings.exchangeRate),
                                settings.lbpRounding
                              )
                            );
                      setPaymentAmountStr(full);
                    }}
                    className="rounded-lg border border-emerald-600/50 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                  >
                    {t.fullPaymentBtn}
                  </button>
                  {(paymentCurrency === 'USD' ? [5, 10, 20, 50] : [100000, 250000, 500000, 1000000]).map(
                    (amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setPaymentAmountStr(String(amt))}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer tabular-nums"
                        dir="ltr"
                      >
                        {paymentCurrency === 'USD'
                          ? `$${amt}`
                          : amt >= 1000000
                          ? '1M'
                          : `${amt / 1000}K`}
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Automatic Remaining Balance Calculation */}
              <div className="rounded-xl border border-teal-600/40 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">
                  {t.remainingAfterPaymentLabel}
                </span>
                <div className="text-end font-mono tabular-nums">
                  <div className="text-lg font-bold text-teal-900 dark:text-teal-100" dir="ltr">
                    {formatUsd(remainingAfterUsd)}
                  </div>
                  <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                    {formatLbp(remainingAfterLbp, settings.lbpRounding, lang)}
                  </div>
                </div>
              </div>

              {overpayUsd > 0 && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {lang === 'ar'
                    ? `المبلغ أكبر من الدين — الباقي للزبون: ${formatUsd(overpayUsd)}`
                    : `Amount exceeds debt — change due: ${formatUsd(overpayUsd)}`}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.customerNoteLabel}
                </label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={enteredPaymentNum <= 0}
                className="rounded-lg bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
              >
                {t.confirmPaymentBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Manual Debt Modal */}
      {manualDebtOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleSubmitManualDebt(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t.addManualDebtBtn} — {selectedCustomer.name}
              </h2>
              <button
                type="button"
                onClick={() => setManualDebtOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'قيمة الدين' : 'Debt Amount'}
                </label>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                  {(['USD', 'LBP'] as Currency[]).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setDebtCurrency(cur)}
                      className={`rounded-md px-3 py-1 text-xs font-bold cursor-pointer ${
                        debtCurrency === cur
                          ? 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="number"
                min="0"
                step={debtCurrency === 'USD' ? '0.01' : '1000'}
                value={debtAmountStr}
                onChange={(e) => setDebtAmountStr(e.target.value)}
                placeholder={debtCurrency === 'USD' ? '0.00' : '0'}
                autoFocus
                className="w-full rounded-xl border-2 border-amber-500/60 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-2xl font-bold outline-none focus:border-amber-600 tabular-nums"
                dir="ltr"
              />

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.customerNoteLabel}
                </label>
                <input
                  type="text"
                  value={debtNote}
                  onChange={(e) => setDebtNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setManualDebtOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={(Number(debtAmountStr) || 0) <= 0}
                className="rounded-lg bg-amber-600 px-5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-40 cursor-pointer"
              >
                {t.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add New Customer Modal */}
      {addCustomerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleCreateCustomer(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t.addCustomerBtn}
              </h2>
              <button
                type="button"
                onClick={() => setAddCustomerOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t.customerNameLabel}
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.customerPhoneLabel}
                </label>
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono outline-none focus:border-teal-600"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.customerNoteLabel}
                </label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setAddCustomerOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={!newName.trim()}
                className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
              >
                {t.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Customer Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {lang === 'ar' ? 'تأكيد حذف حساب الزبون' : 'Delete Customer Account'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {lang === 'ar'
                ? 'سيتم حذف الزبون وجميع سجلات الديون والمدفوعات الخاصة به.'
                : 'This will permanently delete the customer and all ledger entries.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteId;
                  setConfirmDeleteId(null);
                  await onDeleteCustomer(id);
                  if (selectedId === id) setSelectedId(null);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 cursor-pointer"
              >
                {t.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
