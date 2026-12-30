import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileText,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Currency,
  Supplier,
  SupplierInvoice,
} from '../types';
import { formatLbp, formatUsd, roundLbp, toLbp, toUsd } from '../utils/currency';
import { computeSupplierTotals, getTodayIsoDate } from '../utils/invoiceImage';
import { SupplierInvoiceModal } from './SupplierInvoiceModal';

interface SuppliersViewProps {
  suppliers: Supplier[];
  settings: AppSettings;
  isOnline: boolean;
  onAddSupplier: (data: { name: string; phone?: string; note?: string }) => Promise<Supplier>;
  onUpdateSupplier: (
    supplierId: string,
    data: { name: string; phone?: string; note?: string }
  ) => Promise<void>;
  onDeleteSupplier: (supplierId: string) => Promise<void>;
  onSaveInvoice: (supplierId: string, invoice: SupplierInvoice) => Promise<void>;
  onDeleteInvoice: (supplierId: string, invoiceId: string) => Promise<void>;
  onRecordPayment: (
    supplierId: string,
    payment: { amount: number; currency: Currency; date: string; note?: string }
  ) => Promise<void>;
  onDeletePayment: (supplierId: string, paymentId: string) => Promise<void>;
}

export const SuppliersView: React.FC<SuppliersViewProps> = ({
  suppliers,
  settings,
  isOnline,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onSaveInvoice,
  onDeleteInvoice,
  onRecordPayment,
  onDeletePayment,
}) => {
  const lang = settings.language || 'ar';
  const isAr = lang === 'ar';

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(suppliers[0]?.id || null);
  const [activeTab, setActiveTab] = useState<'invoices' | 'payments'>('invoices');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);

  // Add / Edit Company Modal
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Supplier | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyNote, setCompanyNote] = useState('');

  // Invoice Modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invoiceInitialMode, setInvoiceInitialMode] = useState<'manual' | 'photo'>('manual');
  const [editingInvoice, setEditingInvoice] = useState<SupplierInvoice | null>(null);

  // Inline Payment Deduction Box
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<Currency>('USD');
  const [payDate, setPayDate] = useState<string>(getTodayIsoDate());
  const [payNote, setPayNote] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  // Delete confirmations
  const [confirmDeleteSupplierId, setConfirmDeleteSupplierId] = useState<string | null>(null);
  const [confirmDeleteInvoiceId, setConfirmDeleteInvoiceId] = useState<string | null>(null);

  const globalStats = useMemo(() => {
    let totalInvoicedUsd = 0;
    let totalPaidUsd = 0;
    let totalRemainingUsd = 0;
    let totalInvoicesCount = 0;
    for (const s of suppliers) {
      const t = computeSupplierTotals(s.invoices, s.payments);
      totalInvoicedUsd += t.totalInvoicedUsd;
      totalPaidUsd += t.totalPaidUsd;
      if (t.remainingUsd > 0) totalRemainingUsd += t.remainingUsd;
      totalInvoicesCount += s.invoices.length;
    }
    return {
      totalInvoicedUsd: Math.round(totalInvoicedUsd * 100) / 100,
      totalPaidUsd: Math.round(totalPaidUsd * 100) / 100,
      totalRemainingUsd: Math.round(totalRemainingUsd * 100) / 100,
      totalInvoicesCount,
    };
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.note || '').toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedId) || filteredSuppliers[0] || null,
    [suppliers, selectedId, filteredSuppliers]
  );

  const selectedTotals = useMemo(() => {
    if (!selectedSupplier) {
      return { totalInvoicedUsd: 0, totalPaidUsd: 0, remainingUsd: 0 };
    }
    return computeSupplierTotals(selectedSupplier.invoices, selectedSupplier.payments);
  }, [selectedSupplier]);

  const enteredPayNum = Math.max(0, Number(payAmount.replace(/,/g, '')) || 0);
  const enteredPayUsd =
    payCurrency === 'USD'
      ? enteredPayNum
      : toUsd(enteredPayNum, 'LBP', settings.exchangeRate);
  const previewRemainingUsd =
    Math.round((selectedTotals.remainingUsd - enteredPayUsd) * 100) / 100;

  const sortedInvoices = useMemo(() => {
    if (!selectedSupplier) return [];
    return [...selectedSupplier.invoices].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.createdAt - a.createdAt;
    });
  }, [selectedSupplier]);

  const sortedPayments = useMemo(() => {
    if (!selectedSupplier) return [];
    return [...selectedSupplier.payments].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.createdAt - a.createdAt;
    });
  }, [selectedSupplier]);

  const openAddCompany = () => {
    setEditingCompany(null);
    setCompanyName('');
    setCompanyPhone('');
    setCompanyNote('');
    setCompanyModalOpen(true);
  };

  const openEditCompany = (sup: Supplier) => {
    setEditingCompany(sup);
    setCompanyName(sup.name);
    setCompanyPhone(sup.phone || '');
    setCompanyNote(sup.note || '');
    setCompanyModalOpen(true);
  };

  const handleSubmitCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = companyName.trim();
    if (!cleanName) return;
    if (editingCompany) {
      await onUpdateSupplier(editingCompany.id, {
        name: cleanName,
        phone: companyPhone.trim() || undefined,
        note: companyNote.trim() || undefined,
      });
    } else {
      const created = await onAddSupplier({
        name: cleanName,
        phone: companyPhone.trim() || undefined,
        note: companyNote.trim() || undefined,
      });
      setSelectedId(created.id);
    }
    setCompanyModalOpen(false);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier || enteredPayNum <= 0) return;
    setPaySaving(true);
    try {
      await onRecordPayment(selectedSupplier.id, {
        amount: enteredPayNum,
        currency: payCurrency,
        date: payDate || getTodayIsoDate(),
        note: payNote.trim() || undefined,
      });
      setPayAmount('');
      setPayNote('');
    } finally {
      setPaySaving(false);
    }
  };

  const formatLbpFromUsd = (usd: number) =>
    formatLbp(roundLbp(toLbp(Math.abs(usd), 'USD', settings.exchangeRate), settings.lbpRounding), 1, lang);

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Header & Global KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Building2 className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <span>{isAr ? 'فواتير الشركات والموردين' : 'Supplier Purchase Invoices'}</span>
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isAr
              ? 'أضف الشركات، وأدخل فواتير المشتريات كتابةً أو بتصوير الفاتورة وتحويلها تلقائياً إلى جدول مع خصم الدفعات.'
              : 'Manage companies, add purchase invoices manually or via AI photo-to-table scanning, and deduct payments.'}
          </p>
        </div>

        <button
          type="button"
          onClick={openAddCompany}
          className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{isAr ? 'إضافة شركة جديدة' : 'Add Company'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isAr
              ? `إجمالي فواتير الشركات (${globalStats.totalInvoicesCount} فاتورة)`
              : `Total Supplier Invoices (${globalStats.totalInvoicesCount})`}
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
            {formatUsd(globalStats.totalInvoicedUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
            {formatLbpFromUsd(globalStats.totalInvoicedUsd)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي المبالغ المدفوعة' : 'Total Paid'}
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
            {formatUsd(globalStats.totalPaidUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
            {formatLbpFromUsd(globalStats.totalPaidUsd)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isAr ? 'المتبقي المستحق للشركات' : 'Total Remaining Balance'}
          </div>
          <div className="mt-1 font-mono text-xl font-extrabold text-amber-700 dark:text-amber-400 tabular-nums" dir="ltr">
            {formatUsd(globalStats.totalRemainingUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
            {formatLbpFromUsd(globalStats.totalRemainingUsd)}
          </div>
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Companies Sidebar */}
        <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden">
          <div className="p-3 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAr ? 'ابحث باسم الشركة...' : 'Search company name...'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 ps-8 pe-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
            {filteredSuppliers.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <Building2 className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {suppliers.length === 0
                    ? isAr
                      ? 'لا توجد شركات مضافة بعد.'
                      : 'No companies added yet.'
                    : isAr
                    ? 'لا توجد شركات مطابقة للبحث.'
                    : 'No matching companies.'}
                </p>
                {suppliers.length === 0 && (
                  <button
                    type="button"
                    onClick={openAddCompany}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isAr ? 'أضف أول شركة' : 'Add First Company'}</span>
                  </button>
                )}
              </div>
            ) : (
              filteredSuppliers.map((sup) => {
                const totals = computeSupplierTotals(sup.invoices, sup.payments);
                const isSelected = selectedSupplier?.id === sup.id;
                const isSettled = totals.remainingUsd <= 0.009;
                return (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sup.id);
                      setExpandedInvoiceId(null);
                      setConfirmDeleteSupplierId(null);
                      setConfirmDeleteInvoiceId(null);
                    }}
                    className={`w-full text-start px-4 py-3.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/30 border-s-4 border-s-teal-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {sup.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                        <span>
                          {sup.invoices.length} {isAr ? 'فاتورة' : 'invoices'}
                        </span>
                        {sup.phone && (
                          <span className="font-mono" dir="ltr">
                            {sup.phone}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-end shrink-0">
                      <div
                        className={`font-mono text-xs font-extrabold tabular-nums ${
                          isSettled
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                        dir="ltr"
                      >
                        {isSettled ? (isAr ? 'مسددة' : 'Paid') : formatUsd(totals.remainingUsd)}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                        {isAr ? 'من' : 'of'} {formatUsd(totals.totalInvoicedUsd)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Company Detail Panel */}
        <section className="lg:col-span-8 space-y-4">
          {!selectedSupplier ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] p-10 text-center space-y-3">
              <Building2 className="h-10 w-10 mx-auto text-slate-300 dark:text-slate-600" />
              <h2 className="font-display text-base font-bold text-slate-700 dark:text-slate-200">
                {isAr ? 'اختر شركة أو أضف شركة جديدة' : 'Select or Add a Company'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {isAr
                  ? 'كل شركة لها ملف مستقل يضم فواتيرها المنفصلة بتاريخ كل فاتورة، مع المجموع النهائي ومربع خصم الدفعات.'
                  : 'Each company keeps its own separate dated invoices, grand total, and payment deduction box.'}
              </p>
              <button
                type="button"
                onClick={openAddCompany}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{isAr ? 'إضافة شركة الآن' : 'Add Company'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Company Header & Grand Total Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {selectedSupplier.name}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      {selectedSupplier.phone && (
                        <span className="inline-flex items-center gap-1 font-mono" dir="ltr">
                          <Phone className="h-3 w-3" />
                          {selectedSupplier.phone}
                        </span>
                      )}
                      {selectedSupplier.note && <span>{selectedSupplier.note}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditCompany(selectedSupplier)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label={isAr ? 'تعديل الشركة' : 'Edit company'}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteSupplierId !== selectedSupplier.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSupplierId(selectedSupplier.id)}
                        className="rounded-lg border border-red-200 dark:border-red-900/60 p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        aria-label={isAr ? 'حذف الشركة' : 'Delete company'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteSupplier(selectedSupplier.id);
                            setConfirmDeleteSupplierId(null);
                          }}
                          className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                        >
                          {isAr ? 'تأكيد الحذف' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSupplierId(null)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Grand Totals Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isAr ? 'المجموع النهائي لفواتير الشركة' : 'Grand Total of Invoices'}
                    </div>
                    <div className="font-mono text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                      {formatUsd(selectedTotals.totalInvoicedUsd)}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                      {formatLbpFromUsd(selectedTotals.totalInvoicedUsd)}
                    </div>
                  </div>

                  <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 px-3.5 py-2.5">
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {isAr ? 'ما تم دفعه' : 'Total Paid'}
                    </div>
                    <div className="font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
                      {formatUsd(selectedTotals.totalPaidUsd)}
                    </div>
                    <div className="font-mono text-[10px] text-emerald-700/70 dark:text-emerald-400/70 tabular-nums" dir="ltr">
                      {formatLbpFromUsd(selectedTotals.totalPaidUsd)}
                    </div>
                  </div>

                  <div className="rounded-lg bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 px-3.5 py-2.5">
                    <div className="text-[11px] text-amber-800 dark:text-amber-300">
                      {isAr ? 'المتبقي بعد الخصم' : 'Remaining Balance'}
                    </div>
                    <div
                      className={`font-mono text-lg font-extrabold tabular-nums ${
                        selectedTotals.remainingUsd <= 0.009
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-800 dark:text-amber-300'
                      }`}
                      dir="ltr"
                    >
                      {selectedTotals.remainingUsd < 0
                        ? `+${formatUsd(Math.abs(selectedTotals.remainingUsd))}`
                        : formatUsd(selectedTotals.remainingUsd)}
                    </div>
                    <div className="font-mono text-[10px] text-amber-800/70 dark:text-amber-300/70 tabular-nums" dir="ltr">
                      {formatLbpFromUsd(selectedTotals.remainingUsd)}
                    </div>
                  </div>
                </div>

                {/* Inline Payment Deduction Box */}
                <form
                  onSubmit={handleSubmitPayment}
                  className="rounded-xl border border-teal-600/30 bg-teal-50/50 dark:bg-teal-950/20 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
                      <Banknote className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                      <span>
                        {isAr ? 'خصم دفعة (إدخال ما تم دفعه للشركة)' : 'Deduct Payment Made to Company'}
                      </span>
                    </div>
                    {selectedTotals.remainingUsd > 0.009 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (payCurrency === 'USD') {
                            setPayAmount(String(selectedTotals.remainingUsd));
                          } else {
                            setPayAmount(
                              String(
                                roundLbp(
                                  toLbp(selectedTotals.remainingUsd, 'USD', settings.exchangeRate),
                                  settings.lbpRounding
                                )
                              )
                            );
                          }
                        }}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 underline hover:opacity-80 cursor-pointer"
                      >
                        {isAr ? 'سداد كامل المتبقي' : 'Fill Remaining'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-3 flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder={isAr ? 'المبلغ المدفوع' : 'Amount paid'}
                        className="w-full px-2.5 py-2 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 outline-none bg-transparent tabular-nums"
                        dir="ltr"
                      />
                      <select
                        value={payCurrency}
                        onChange={(e) => setPayCurrency(e.target.value as Currency)}
                        className="border-s border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                      >
                        <option value="USD">$</option>
                        <option value="LBP">LBP</option>
                      </select>
                    </div>

                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                      dir="ltr"
                    />

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder={isAr ? 'ملاحظة (مثال: دفعة نقدي / شيك)' : 'Note (optional)'}
                      className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                    />

                    <button
                      type="submit"
                      disabled={paySaving || enteredPayNum <= 0}
                      className="sm:col-span-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {isAr ? 'خصم الدفعة' : 'Deduct'}
                    </button>
                  </div>

                  {enteredPayNum > 0 && (
                    <div className="text-[11px] text-teal-900 dark:text-teal-200">
                      {isAr ? (
                        <>
                          المتبقي بعد خصم هذه الدفعة:{' '}
                          <strong className="font-mono tabular-nums" dir="ltr">
                            {formatUsd(Math.max(0, previewRemainingUsd))}
                          </strong>
                          {previewRemainingUsd < -0.009 && (
                            <span className="ms-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                              (رصيد زائد للشركة: {formatUsd(Math.abs(previewRemainingUsd))})
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          Remaining after deduction:{' '}
                          <strong className="font-mono tabular-nums" dir="ltr">
                            {formatUsd(Math.max(0, previewRemainingUsd))}
                          </strong>
                        </>
                      )}
                    </div>
                  )}
                </form>

                {/* Primary Invoice Entry Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingInvoice(null);
                      setInvoiceInitialMode('photo');
                      setInvoiceModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-bold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    <span>
                      {isAr
                        ? 'تصوير فاتورة وتحويلها لجدول'
                        : 'Scan Invoice Photo to Table'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingInvoice(null);
                      setInvoiceInitialMode('manual');
                      setInvoiceModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-2 rounded-lg border border-teal-700/40 bg-teal-600/10 px-4 py-2.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    <span>{isAr ? 'إدخال فاتورة كتابةً' : 'Add Invoice Manually'}</span>
                  </button>
                </div>
              </div>

              {/* Tabs: Invoices / Payments */}
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('invoices')}
                  className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'invoices'
                      ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {isAr ? `الفواتير (${sortedInvoices.length})` : `Invoices (${sortedInvoices.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('payments')}
                  className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'payments'
                      ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {isAr
                    ? `سجل الدفعات المخصومة (${sortedPayments.length})`
                    : `Payments History (${sortedPayments.length})`}
                </button>
              </div>

              {/* Invoices List (each invoice as its own dated cover card) */}
              {activeTab === 'invoices' ? (
                sortedInvoices.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] p-8 text-center space-y-2">
                    <FileText className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'لا توجد فواتير مضافة لهذه الشركة بعد. استخدم الأزرار أعلاه لإضافة أول فاتورة بالصورة أو كتابةً.'
                        : 'No invoices recorded for this company yet.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {sortedInvoices.map((inv) => {
                      const isExpanded = expandedInvoiceId === inv.id;
                      return (
                        <article
                          key={inv.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden shadow-xs"
                        >
                          {/* Invoice Cover */}
                          <button
                            type="button"
                            onClick={() => setExpandedInvoiceId(isExpanded ? null : inv.id)}
                            className="w-full px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-start hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-11 w-11 rounded-lg bg-teal-600/10 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                                <Calendar className="h-5 w-5" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className="font-mono text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums"
                                    dir="ltr"
                                  >
                                    {inv.date}
                                  </span>
                                  {inv.invoiceNumber && (
                                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300" dir="ltr">
                                      #{inv.invoiceNumber}
                                    </span>
                                  )}
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300">
                                    {inv.currency}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                                  <span>
                                    {inv.items.length} {isAr ? 'مادة' : 'items'}
                                  </span>
                                  {inv.note && <span>· {inv.note}</span>}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <div className="text-end">
                                <div className="font-mono text-base font-extrabold text-teal-700 dark:text-teal-400 tabular-nums" dir="ltr">
                                  {inv.currency === 'USD'
                                    ? formatUsd(inv.totalAmount)
                                    : formatLbp(inv.totalAmount, 1, lang)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                                  {inv.currency === 'USD'
                                    ? formatLbp(inv.totalLbp, 1, lang)
                                    : formatUsd(inv.totalUsd)}
                                </div>
                              </div>
                              {isExpanded ? (
                                <ChevronUp className="h-4 w-4 text-slate-400" />
                              ) : (
                                <ChevronDown className="h-4 w-4 text-slate-400" />
                              )}
                            </div>
                          </button>

                          {/* Expanded Invoice Table */}
                          {isExpanded && (
                            <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3.5 space-y-3 bg-slate-50/50 dark:bg-slate-900/30">
                              <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-x-auto bg-white dark:bg-[#121A24]">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
                                    <tr>
                                      <th className="py-2 px-3 text-center w-9 font-semibold">#</th>
                                      <th className="py-2 px-3 text-start font-semibold">
                                        {isAr ? 'المادة' : 'Item'}
                                      </th>
                                      <th className="py-2 px-3 text-end font-semibold">
                                        {isAr ? 'السعر' : 'Price'}
                                      </th>
                                      <th className="py-2 px-3 text-end font-semibold">
                                        {isAr ? 'الكمية' : 'Qty'}
                                      </th>
                                      <th className="py-2 px-3 text-end font-semibold">
                                        {isAr ? 'المجموع' : 'Total'}
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {inv.items.map((item, idx) => (
                                      <tr key={item.id || idx}>
                                        <td className="py-2 px-3 text-center font-mono text-[11px] text-slate-400 tabular-nums">
                                          {idx + 1}
                                        </td>
                                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                          {item.name}
                                        </td>
                                        <td className="py-2 px-3 text-end font-mono text-slate-700 dark:text-slate-300 tabular-nums" dir="ltr">
                                          {inv.currency === 'USD'
                                            ? formatUsd(item.unitPrice)
                                            : formatLbp(item.unitPrice, 1, lang)}
                                        </td>
                                        <td className="py-2 px-3 text-end font-mono text-slate-700 dark:text-slate-300 tabular-nums" dir="ltr">
                                          {item.quantity}
                                        </td>
                                        <td className="py-2 px-3 text-end font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                                          {inv.currency === 'USD'
                                            ? formatUsd(item.total)
                                            : formatLbp(item.total, 1, lang)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingInvoice(inv);
                                      setInvoiceInitialMode('manual');
                                      setInvoiceModalOpen(true);
                                    }}
                                    className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    <span>{isAr ? 'تعديل الفاتورة' : 'Edit'}</span>
                                  </button>

                                  {confirmDeleteInvoiceId !== inv.id ? (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteInvoiceId(inv.id)}
                                      className="flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/60 px-3 py-1.5 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      <span>{isAr ? 'حذف' : 'Delete'}</span>
                                    </button>
                                  ) : (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await onDeleteInvoice(selectedSupplier.id, inv.id);
                                          setConfirmDeleteInvoiceId(null);
                                          setExpandedInvoiceId(null);
                                        }}
                                        className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                                      >
                                        {isAr ? 'تأكيد الحذف' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteInvoiceId(null)}
                                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                                      >
                                        {isAr ? 'إلغاء' : 'Cancel'}
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                  {isAr ? 'مجموع الفاتورة:' : 'Total:'}{' '}
                                  <span className="font-mono text-teal-700 dark:text-teal-400 tabular-nums" dir="ltr">
                                    {inv.currency === 'USD'
                                      ? formatUsd(inv.totalAmount)
                                      : formatLbp(inv.totalAmount, 1, lang)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )
              ) : sortedPayments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] p-8 text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr
                      ? 'لم تُسجل دفعات مخصومة لهذه الشركة بعد.'
                      : 'No payments deducted yet.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100" dir="ltr">
                            {pay.date}
                          </span>
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {isAr ? 'دفعة مخصومة' : 'Payment'}
                          </span>
                        </div>
                        {pay.note && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {pay.note}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-end">
                          <div className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
                            -{pay.currency === 'USD' ? formatUsd(pay.amount) : formatLbp(pay.amount, 1, lang)}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                            {pay.currency === 'USD' ? formatLbp(pay.amountLbp, 1, lang) : formatUsd(pay.amountUsd)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeletePayment(selectedSupplier.id, pay.id)}
                          className="rounded p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          aria-label={isAr ? 'حذف الدفعة' : 'Delete payment'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Add / Edit Company Modal */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={handleSubmitCompany}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {editingCompany
                  ? isAr
                    ? 'تعديل بيانات الشركة'
                    : 'Edit Company'
                  : isAr
                  ? 'إضافة شركة / مورد جديد'
                  : 'Add New Company'}
              </h3>
              <button
                type="button"
                onClick={() => setCompanyModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'اسم الشركة *' : 'Company Name *'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder={isAr ? 'مثال: شركة لبنان للأغذية' : 'e.g. ABC Foods'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'رقم الهاتف (اختياري)' : 'Phone (optional)'}
                </label>
                <input
                  type="text"
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  placeholder="70 123 456"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                </label>
                <input
                  type="text"
                  value={companyNote}
                  onChange={(e) => setCompanyNote(e.target.value)}
                  placeholder={isAr ? 'مثال: موزّع مشروبات — التسليم الثلاثاء' : 'Distributor note'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompanyModalOpen(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
              >
                {isAr ? 'حفظ الشركة' : 'Save Company'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Invoice Photo/Manual Modal */}
      {selectedSupplier && (
        <SupplierInvoiceModal
          isOpen={invoiceModalOpen}
          supplierName={selectedSupplier.name}
          initialMode={invoiceInitialMode}
          editingInvoice={editingInvoice}
          settings={settings}
          isOnline={isOnline}
          onClose={() => {
            setInvoiceModalOpen(false);
            setEditingInvoice(null);
          }}
          onSave={async (invoice) => {
            await onSaveInvoice(selectedSupplier.id, invoice);
            setExpandedInvoiceId(invoice.id);
            setActiveTab('invoices');
          }}
        />
      )}
    </div>
  );
};
