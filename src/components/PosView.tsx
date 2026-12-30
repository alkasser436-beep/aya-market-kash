import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  BookOpen,
  Check,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Globe,
  LayoutGrid,
  Loader2,
  Menu,
  Minus,
  Moon,
  Pencil,
  Pin,
  Plus,
  Printer,
  QrCode,
  Scale,
  Search,
  ShoppingCart,
  Smartphone,
  Sun,
  Trash2,
  UserPlus,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AppView,
  CartItem,
  Currency,
  CustomerDebt,
  PaymentMethod,
  Product,
} from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import {
  formatLbp,
  formatRate,
  formatUsd,
  getDualPrices,
  roundLbp,
  toLbp,
  toUsd,
} from '../utils/currency';
import { formatWeight, normalizePluCode, parseWeightBarcode, roundQty3 } from '../utils/barcode';
import type { CloudSyncState } from './CloudAccountCard';
import { WhishQrModal } from './WhishQrModal';

interface PosViewProps {
  products: Product[];
  customers: CustomerDebt[];
  cart: CartItem[];
  selectedCartIndex: number | null;
  onSelectCartIndex: (idx: number | null) => void;
  settings: AppSettings;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onAddProduct: (product: Product) => void;
  onBarcodeSubmit: (barcode: string) => void;
  onUpdateCartQty: (productId: string, newQty: number) => void;
  onRemoveCartItem: (productId: string) => void;
  onClearCart: () => void;
  onToggleQuickAccess: (product: Product) => void;
  onOpenNewProduct: (prefill?: { barcode?: string; name?: string; quickAccess?: boolean }) => void;
  onCompleteSale: (payment: {
    paidUsd: number;
    paidLbp: number;
    changeCurrency: Currency;
    changeUsd: number;
    changeLbp: number;
    paymentMethod: PaymentMethod;
    customerId?: string;
    newCustomer?: { name: string; phone?: string; note?: string };
  }) => void;
  onNavigate: (view: AppView) => void;
  onUpdateExchangeRate: (rate: number) => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleLanguage: () => void;
  onQuickBackupJson: () => void;
  onOpenPairMobile: () => void;
  mobileConnectedCount: number;
  lowStockCount: number;
  completeTriggerCount: number;
  cloudSyncState?: CloudSyncState;
  cloudPendingCount?: number;
  cloudEmail?: string | null;
}

export const PosView: React.FC<PosViewProps> = ({
  products,
  customers,
  cart,
  selectedCartIndex,
  onSelectCartIndex,
  settings,
  searchInputRef,
  onAddProduct,
  onBarcodeSubmit,
  onUpdateCartQty,
  onRemoveCartItem,
  onClearCart,
  onToggleQuickAccess,
  onOpenNewProduct,
  onCompleteSale,
  onNavigate,
  onUpdateExchangeRate,
  onToggleTheme,
  onToggleSound,
  onToggleLanguage,
  onQuickBackupJson,
  onOpenPairMobile,
  mobileConnectedCount,
  lowStockCount,
  completeTriggerCount,
  cloudSyncState = 'signed_out',
  cloudPendingCount = 0,
  cloudEmail = null,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const allKey = '__ALL__';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(allKey);
  const [paymentMethod, setPaymentMethod] = useState<'LBP' | 'USD' | 'WHISH'>('LBP');
  const [paidUsdStr, setPaidUsdStr] = useState('');
  const [paidLbpStr, setPaidLbpStr] = useState('');

  // Standalone Header State
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState(String(settings.exchangeRate));
  const rateInputRef = useRef<HTMLInputElement>(null);

  // Quick Access Pin Manager Modal
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  // Debt Checkout Modal
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [debtMode, setDebtMode] = useState<'existing' | 'new'>(
    customers.length > 0 ? 'existing' : 'new'
  );
  const [debtCustomerSearch, setDebtCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    customers[0]?.id || null
  );
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [whishModalOpen, setWhishModalOpen] = useState(false);

  const lastTriggerRef = useRef(completeTriggerCount);

  useEffect(() => {
    setRateDraft(String(settings.exchangeRate));
  }, [settings.exchangeRate]);

  useEffect(() => {
    if (editingRate) {
      rateInputRef.current?.focus();
      rateInputRef.current?.select();
    }
  }, [editingRate]);

  const commitRate = () => {
    const cleaned = Number(rateDraft.replace(/[^\d.]/g, ''));
    if (Number.isFinite(cleaned) && cleaned > 0) {
      onUpdateExchangeRate(Math.round(cleaned));
    } else {
      setRateDraft(String(settings.exchangeRate));
    }
    setEditingRate(false);
  };

  const openDebtCount = useMemo(
    () => customers.filter((c) => c.balanceUsd > 0.009).length,
    [customers]
  );

  const quickProducts = useMemo(
    () => products.filter((p) => p.isQuickAccess),
    [products]
  );

  const categories = useMemo(() => {
    const unique = new Set<string>();
    products.forEach((p) => {
      if (p.category) unique.add(p.category);
    });
    return [allKey, ...Array.from(unique)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== allKey && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.flavor.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.pluCode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  const filteredQuickCandidates = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [products, quickSearch]);

  const filteredDebtCustomers = useMemo(() => {
    const q = debtCustomerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
    );
  }, [customers, debtCustomerSearch]);

  // Dual-currency totals for current invoice
  const totals = useMemo(() => {
    let totalUsd = 0;
    let totalLbp = 0;
    let itemCount = 0;
    for (const item of cart) {
      const dual = getDualPrices(
        item.unitPrice,
        item.unitCurrency,
        settings.exchangeRate,
        settings.lbpRounding
      );
      totalUsd += dual.usd * item.quantity;
      totalLbp += dual.lbp * item.quantity;
      itemCount += item.isWeightItem || item.unitType === 'weight' ? 1 : item.quantity;
    }
    return {
      totalUsd,
      totalLbp: roundLbp(totalLbp, settings.lbpRounding),
      itemCount,
    };
  }, [cart, settings.exchangeRate, settings.lbpRounding]);

  const activeCurrency: Currency = paymentMethod === 'USD' ? 'USD' : 'LBP';
  const paidUsd = paymentMethod === 'WHISH' ? 0 : Math.max(0, Number(paidUsdStr) || 0);
  const paidLbp =
    paymentMethod === 'WHISH' ? 0 : Math.max(0, Number(paidLbpStr.replace(/,/g, '')) || 0);
  const totalPaidUsd = paidUsd + toUsd(paidLbp, 'LBP', settings.exchangeRate);
  const diffUsd = totalPaidUsd - totals.totalUsd;
  const hasEnteredPayment = paymentMethod !== 'WHISH' && (paidUsd > 0 || paidLbp > 0);
  const isShortPayment = hasEnteredPayment && diffUsd < -0.009;

  const effectivePaidUsd =
    paymentMethod === 'WHISH'
      ? Number(totals.totalUsd.toFixed(2))
      : hasEnteredPayment
      ? paidUsd
      : activeCurrency === 'USD'
      ? Number(totals.totalUsd.toFixed(2))
      : 0;
  const effectivePaidLbp =
    paymentMethod === 'WHISH'
      ? 0
      : hasEnteredPayment
      ? paidLbp
      : activeCurrency === 'LBP'
      ? totals.totalLbp
      : 0;
  const changeUsd = diffUsd > 0 ? diffUsd : 0;
  const changeLbp =
    diffUsd > 0
      ? roundLbp(toLbp(diffUsd, 'USD', settings.exchangeRate), settings.lbpRounding)
      : 0;

  const completeWhishSale = () => {
    if (cart.length === 0) return;
    setWhishModalOpen(false);
    onCompleteSale({
      paidUsd: Number(totals.totalUsd.toFixed(2)),
      paidLbp: 0,
      changeCurrency: 'USD',
      changeUsd: 0,
      changeLbp: 0,
      paymentMethod: 'WHISH',
    });
    setPaidUsdStr('');
    setPaidLbpStr('');
  };

  const handleCheckoutCashOrWhish = () => {
    if (cart.length === 0 || isShortPayment) return;
    if (paymentMethod === 'WHISH') {
      setWhishModalOpen(true);
      return;
    }
    onCompleteSale({
      paidUsd: effectivePaidUsd,
      paidLbp: effectivePaidLbp,
      changeCurrency: activeCurrency,
      changeUsd: hasEnteredPayment ? changeUsd : 0,
      changeLbp: hasEnteredPayment ? changeLbp : 0,
      paymentMethod,
    });
    setPaidUsdStr('');
    setPaidLbpStr('');
  };

  const handleOpenDebtModal = () => {
    if (cart.length === 0) return;
    setDebtMode(customers.length > 0 ? 'existing' : 'new');
    setSelectedCustomerId(customers[0]?.id || null);
    setDebtCustomerSearch('');
    setNewCustomerName('');
    setNewCustomerPhone('');
    setNewCustomerNote('');
    setDebtModalOpen(true);
  };

  const handleConfirmDebtSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (debtMode === 'existing') {
      if (!selectedCustomerId) return;
      onCompleteSale({
        paidUsd: 0,
        paidLbp: 0,
        changeCurrency: 'USD',
        changeUsd: 0,
        changeLbp: 0,
        paymentMethod: 'DEBT',
        customerId: selectedCustomerId,
      });
    } else {
      const cleanName = newCustomerName.trim();
      if (!cleanName) return;
      onCompleteSale({
        paidUsd: 0,
        paidLbp: 0,
        changeCurrency: 'USD',
        changeUsd: 0,
        changeLbp: 0,
        paymentMethod: 'DEBT',
        newCustomer: {
          name: cleanName,
          phone: newCustomerPhone.trim() || undefined,
          note: newCustomerNote.trim() || undefined,
        },
      });
    }
    setDebtModalOpen(false);
    setPaidUsdStr('');
    setPaidLbpStr('');
  };

  useEffect(() => {
    if (completeTriggerCount !== lastTriggerRef.current) {
      lastTriggerRef.current = completeTriggerCount;
      handleCheckoutCashOrWhish();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completeTriggerCount]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (cart.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next =
          selectedCartIndex === null ? 0 : Math.min(cart.length - 1, selectedCartIndex + 1);
        onSelectCartIndex(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const next =
          selectedCartIndex === null ? cart.length - 1 : Math.max(0, selectedCartIndex - 1);
        onSelectCartIndex(next);
      } else if (e.key === '+' || e.key === '=') {
        if (selectedCartIndex !== null && cart[selectedCartIndex]) {
          e.preventDefault();
          const item = cart[selectedCartIndex];
          const step = item.isWeightItem || item.unitType === 'weight' ? 0.1 : 1;
          onUpdateCartQty(item.productId, roundQty3(item.quantity + step));
        }
      } else if (e.key === '-') {
        if (selectedCartIndex !== null && cart[selectedCartIndex]) {
          e.preventDefault();
          const item = cart[selectedCartIndex];
          const step = item.isWeightItem || item.unitType === 'weight' ? 0.1 : 1;
          onUpdateCartQty(item.productId, roundQty3(item.quantity - step));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart, selectedCartIndex, onSelectCartIndex, onUpdateCartQty]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    if (parseWeightBarcode(q)) {
      onBarcodeSubmit(q);
      setSearchQuery('');
      return;
    }

    const byBarcode = products.find((p) => p.barcode && p.barcode === q);
    if (byBarcode) {
      onAddProduct(byBarcode);
      setSearchQuery('');
      return;
    }

    if (/^\d{4,}$/.test(q)) {
      onBarcodeSubmit(q);
      setSearchQuery('');
      return;
    }

    if (filteredProducts.length === 1) {
      onAddProduct(filteredProducts[0]);
      setSearchQuery('');
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B1117] overflow-hidden">
      {/* Standalone Dedicated POS Header */}
      <header className="relative z-30 h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {settings.storeName || t.brand}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{t.navDebts}</span>
            {openDebtCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums">({openDebtCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('scale')}
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Scale className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{t.navScale}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Editable Daily Rate */}
          {!editingRate ? (
            <button
              type="button"
              onClick={() => setEditingRate(true)}
              className="hidden md:flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-2.5 py-1.5 text-xs hover:border-teal-600/50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                1$ = {formatRate(settings.exchangeRate)} LBP
              </span>
              <Pencil className="h-3 w-3 text-slate-400" />
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitRate();
              }}
              className="flex items-center gap-1 rounded-lg border border-teal-600 bg-white dark:bg-slate-900 px-2 py-1"
            >
              <input
                ref={rateInputRef}
                type="number"
                value={rateDraft}
                onChange={(e) => setRateDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setRateDraft(String(settings.exchangeRate));
                    setEditingRate(false);
                  }
                }}
                className="w-24 bg-transparent font-mono text-xs font-semibold outline-none tabular-nums"
                dir="ltr"
              />
              <button
                type="submit"
                className="rounded p-1 bg-teal-700 text-white cursor-pointer"
                aria-label={t.save}
              >
                <Check className="h-3 w-3" />
              </button>
            </form>
          )}

          {/* Management Menu Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white cursor-pointer whitespace-nowrap"
            >
              <Menu className="h-3.5 w-3.5" />
              <span>{t.managementMenu}</span>
              {lowStockCount > 0 && (
                <span className="font-mono text-[10px] opacity-80">({lowStockCount})</span>
              )}
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute end-0 top-full mt-2 z-50 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] shadow-xl py-1.5 text-sm">
                  {(
                    [
                      { id: 'inventory', label: t.navInventory },
                      { id: 'scale', label: t.navScale },
                      { id: 'debts', label: t.navDebts },
                      { id: 'suppliers', label: t.navSuppliers },
                      { id: 'labels', label: t.navLabels },
                      { id: 'reports', label: t.navReports },
                      { id: 'settings', label: t.navSettings },
                    ] as Array<{ id: AppView; label: string }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate(item.id);
                      }}
                      className="w-full px-4 py-2 text-start text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <span>{item.label}</span>
                      {item.id === 'inventory' && lowStockCount > 0 && (
                        <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                          {lowStockCount}
                        </span>
                      )}
                      {item.id === 'debts' && openDebtCount > 0 && (
                        <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                          {openDebtCount}
                        </span>
                      )}
                    </button>
                  ))}

                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenPairMobile();
                    }}
                    className="w-full px-4 py-2 text-start text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>{t.pairMobile}</span>
                    </span>
                    {mobileConnectedCount > 0 && (
                      <span className="font-mono text-[11px] font-bold">
                        ({mobileConnectedCount})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate('settings');
                    }}
                    className="w-full px-4 py-2 text-start text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {cloudSyncState === 'syncing' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 shrink-0" />
                      ) : cloudSyncState === 'synced' ? (
                        <Cloud className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <CloudOff className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      )}
                      <span className="truncate">
                        {cloudEmail
                          ? lang === 'ar'
                            ? cloudSyncState === 'offline_pending'
                              ? `سحابة (${cloudPendingCount})`
                              : 'سحابة متصلة'
                            : cloudSyncState === 'offline_pending'
                            ? `Cloud (${cloudPendingCount})`
                            : 'Cloud synced'
                          : lang === 'ar'
                          ? 'ربط حساب Google'
                          : 'Link Google account'}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onQuickBackupJson();
                    }}
                    className="w-full px-4 py-2 text-start text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <DatabaseBackup className="h-3.5 w-3.5" />
                    <span>{t.backup}</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleLanguage}
            className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'EN' : 'ع'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle sound"
          >
            {settings.soundEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle theme"
          >
            {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Standalone POS Body */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Start Pane: Quick Access Squares + Search + Products */}
        <section className="flex-1 flex flex-col min-w-0 border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800">
          {/* Search Bar & Categories */}
          <div className="p-3.5 pb-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  ref={searchInputRef}
                  data-barcode-input="true"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t.posSearchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2.5 ps-10 pe-9 text-sm outline-none focus:border-teal-600 dark:focus:border-teal-400 focus:bg-white dark:focus:bg-slate-900"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onOpenNewProduct()}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{t.newProduct}</span>
              </button>
            </div>

            {/* Quick-Access Squares Strip */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  <LayoutGrid className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>{t.quickAccessTitle}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearch('');
                    setQuickModalOpen(true);
                  }}
                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {t.quickAccessManage}
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 gap-2">
                {quickProducts.map((p) => {
                  const dual = getDualPrices(
                    p.salePrice,
                    p.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  return (
                    <button
                      key={`q_${p.id}`}
                      type="button"
                      onClick={() => onAddProduct(p)}
                      className="rounded-lg border border-teal-600/35 bg-white dark:bg-[#121A24] p-2 text-start hover:border-teal-600 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 active:scale-[0.97] transition-all cursor-pointer flex flex-col justify-between min-h-[60px]"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2 leading-tight">
                        {p.name}
                      </span>
                      <span className="mt-1 font-mono text-[10px] font-bold text-teal-700 dark:text-teal-400 tabular-nums" dir={paymentMethod === 'USD' || paymentMethod === 'WHISH' ? 'ltr' : undefined}>
                        {paymentMethod === 'USD' || paymentMethod === 'WHISH'
                          ? formatUsd(dual.usd)
                          : formatLbp(dual.lbp, settings.lbpRounding, lang)}
                        {p.unitType === 'weight' ? t.perKgShort : ''}
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    if (products.length > 0) {
                      setQuickSearch('');
                      setQuickModalOpen(true);
                    } else {
                      onOpenNewProduct({ quickAccess: true });
                    }
                  }}
                  className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-transparent hover:border-teal-600 hover:bg-teal-50/30 dark:hover:bg-teal-950/20 p-2 flex flex-col items-center justify-center gap-1 min-h-[60px] text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span className="text-[10px] font-semibold">
                    {lang === 'ar' ? 'إضافة مربع' : 'Add Tile'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                    }`}
                  >
                    {cat === allKey ? t.all : localizeCategory(cat, lang)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Product Grid */}
          <div className="flex-1 overflow-y-auto p-3.5">
            {filteredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  {searchQuery.trim() ? `${t.noSearchMatch} "${searchQuery}"` : t.emptyStockTitle}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t.emptyStockHint}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = searchQuery.trim();
                    if (/^\d{4,}$/.test(trimmed)) {
                      onOpenNewProduct({ barcode: trimmed });
                    } else {
                      onOpenNewProduct({ name: trimmed });
                    }
                  }}
                  className="mt-4 flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>{searchQuery.trim() ? t.addAsNewProduct : t.addFirstProduct}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5">
                {filteredProducts.map((product) => {
                  const dual = getDualPrices(
                    product.salePrice,
                    product.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const outOfStock = product.stock <= 0;
                  const lowStock = !outOfStock && product.stock < settings.lowStockThreshold;
                  const inCartQty = cart.find((c) => c.productId === product.id)?.quantity || 0;
                  const isWeight = product.unitType === 'weight';

                  return (
                    <div
                      key={product.id}
                      onClick={() => onAddProduct(product)}
                      className={`group relative flex flex-col justify-between text-start rounded-xl border p-3 transition-all cursor-pointer active:scale-[0.98] ${
                        inCartQty > 0
                          ? 'border-teal-600/60 dark:border-teal-500/60 bg-teal-50/40 dark:bg-teal-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] hover:border-teal-600/50 dark:hover:border-teal-500/50'
                      } ${outOfStock ? 'opacity-65' : ''}`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                            {product.name}
                          </h3>
                          <div className="flex items-center gap-1 shrink-0">
                            {inCartQty > 0 && (
                              <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
                                {isWeight ? formatWeight(inCartQty, lang) : `×${inCartQty}`}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleQuickAccess(product);
                              }}
                              title={t.quickAccessManage}
                              aria-label={t.quickAccessManage}
                              className={`rounded p-1 transition-opacity cursor-pointer ${
                                product.isQuickAccess
                                  ? 'text-teal-700 dark:text-teal-400 opacity-100'
                                  : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-teal-600'
                              }`}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {isWeight
                            ? `PLU ${normalizePluCode(product.pluCode || '00101')} · ${t.unitWeight}`
                            : [product.flavor, product.size].filter(Boolean).join(' · ') ||
                              localizeCategory(product.category, lang)}
                        </p>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums"
                            dir="ltr"
                          >
                            {formatUsd(dual.usd)}
                            {isWeight && (
                              <span className="text-[10px] font-normal text-slate-500 ms-0.5">
                                {t.perKgShort}
                              </span>
                            )}
                          </span>
                          <span
                            className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${
                              outOfStock
                                ? 'text-red-600 dark:text-red-400'
                                : lowStock
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {outOfStock
                              ? t.outOfStock
                              : `${t.available} ${isWeight ? formatWeight(product.stock, lang) : product.stock}`}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatLbp(dual.lbp, settings.lbpRounding, lang)}
                          {isWeight ? t.perKgShort : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* End Pane: Active Invoice, LBP / USD / Whish Selector, Cash & Debt Actions */}
        <aside className="w-full lg:w-[410px] xl:w-[440px] flex flex-col bg-white dark:bg-[#121A24] shrink-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {t.currentInvoice}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                · {totals.itemCount} {t.pieces}
              </span>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
              >
                {t.clearCart}
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 min-h-[140px]">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  {t.emptyCartTitle}
                </p>
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  {t.emptyCartHint}
                </p>
              </div>
            ) : (
              cart.map((item, idx) => {
                const dual = getDualPrices(
                  item.unitPrice,
                  item.unitCurrency,
                  settings.exchangeRate,
                  settings.lbpRounding
                );
                const lineUsd = dual.usd * item.quantity;
                const lineLbp = Math.round(dual.lbp * item.quantity);
                const isSelected = selectedCartIndex === idx;
                const isWeight = item.isWeightItem || item.unitType === 'weight';
                const qtyStep = isWeight ? 0.1 : 1;

                return (
                  <div
                    key={item.productId}
                    onClick={() => onSelectCartIndex(idx)}
                    className={`flex items-start justify-between gap-2 px-4 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/80 dark:bg-teal-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </span>
                        <span
                          className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0"
                          dir="ltr"
                        >
                          {formatUsd(lineUsd)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="truncate tabular-nums">
                          {isWeight
                            ? `${formatLbp(dual.lbp, 1, lang)}${t.perKgShort} × ${formatWeight(item.quantity, lang)}`
                            : [item.flavor, item.size].filter(Boolean).join(' · ') ||
                              (lang === 'ar' ? 'وحدة' : 'Unit')}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0">
                          {formatLbp(lineLbp, 1, lang)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateCartQty(item.productId, roundQty3(item.quantity - qtyStep));
                            }}
                            className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            min={isWeight ? '0.001' : '1'}
                            step={isWeight ? '0.01' : '1'}
                            value={isWeight ? Number(item.quantity.toFixed(3)) : item.quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              if (isWeight) {
                                if (Number.isFinite(raw) && raw > 0) {
                                  onUpdateCartQty(item.productId, roundQty3(raw));
                                }
                              } else {
                                const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                                onUpdateCartQty(item.productId, val);
                              }
                            }}
                            className={`${isWeight ? 'w-16' : 'w-10'} text-center bg-transparent font-mono text-xs font-semibold outline-none tabular-nums`}
                            aria-label={t.qtyLabel}
                            dir="ltr"
                          />
                          {isWeight && (
                            <span className="text-[10px] font-semibold text-slate-500 pe-1">
                              {t.kgUnit}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateCartQty(item.productId, roundQty3(item.quantity + qtyStep));
                            }}
                            className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveCartItem(item.productId);
                          }}
                          className="rounded p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          aria-label={t.delete}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Checkout Controls */}
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0E151D] p-4 space-y-3">
            {/* Payment Method Toggle: LBP / USD / Whish */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {t.payMethodLabel}
              </div>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 p-1">
                {(
                  [
                    { id: 'LBP', label: t.payLbp },
                    { id: 'USD', label: t.payUsd },
                    { id: 'WHISH', label: t.payWhish },
                  ] as const
                ).map((m) => {
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(m.id);
                        setPaidUsdStr('');
                        setPaidLbpStr('');
                      }}
                      className={`rounded-lg py-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        active
                          ? m.id === 'WHISH'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'bg-teal-700 text-white shadow-sm'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                      }`}
                    >
                      {m.id === 'WHISH' && <Wallet className="h-3.5 w-3.5" />}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dual Totals Hero */}
            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {paymentMethod === 'LBP' ? t.inLbp : t.totalDue}
                </div>
                <div
                  className={`font-mono text-2xl font-extrabold tabular-nums leading-tight ${
                    paymentMethod === 'WHISH'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                  dir={paymentMethod === 'LBP' ? undefined : 'ltr'}
                >
                  {paymentMethod === 'LBP'
                    ? formatLbp(totals.totalLbp, settings.lbpRounding, lang)
                    : formatUsd(totals.totalUsd)}
                </div>
              </div>
              <div className="text-end">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {paymentMethod === 'LBP' ? t.totalDue : t.inLbp}
                </div>
                <div
                  className="font-mono text-sm font-bold text-teal-800 dark:text-teal-400 tabular-nums"
                  dir={paymentMethod === 'LBP' ? 'ltr' : undefined}
                >
                  {paymentMethod === 'LBP'
                    ? formatUsd(totals.totalUsd)
                    : formatLbp(totals.totalLbp, settings.lbpRounding, lang)}
                </div>
              </div>
            </div>

            {/* Cash Received Inputs (Show Whish QR trigger card when Whish is chosen) */}
            {paymentMethod === 'WHISH' ? (
              <div className="rounded-xl border border-rose-300/70 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 px-3 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {settings.whishQrImage ? (
                    <img
                      src={settings.whishQrImage}
                      alt="Whish QR"
                      className="h-11 w-11 rounded-md bg-white p-0.5 object-contain border border-rose-200 shrink-0"
                    />
                  ) : (
                    <div className="h-11 w-11 rounded-md bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0">
                      <QrCode className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-rose-800 dark:text-rose-300 truncate">
                      {settings.whishAccountName ||
                        (lang === 'ar' ? 'تحويل عبر Whish Money' : 'Whish Money transfer')}
                    </div>
                    <div
                      className="font-mono text-[11px] font-semibold text-rose-700/80 dark:text-rose-300/80 tabular-nums truncate"
                      dir="ltr"
                    >
                      {settings.whishAccountNumber || formatUsd(totals.totalUsd)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWhishModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'عرض QR' : 'Show QR'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {t.paidUsd}
                      </label>
                      {totals.totalUsd > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaidUsdStr(totals.totalUsd.toFixed(2));
                            setPaidLbpStr('');
                          }}
                          className="text-[10px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {t.exactAmount}
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={paidUsdStr}
                      onChange={(e) => setPaidUsdStr(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold outline-none focus:border-teal-600 tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {t.paidLbp}
                      </label>
                      {totals.totalLbp > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaidLbpStr(String(totals.totalLbp));
                            setPaidUsdStr('');
                          }}
                          className="text-[10px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {t.exactAmount}
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={paidLbpStr}
                      onChange={(e) => setPaidLbpStr(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold outline-none focus:border-teal-600 tabular-nums"
                      dir="ltr"
                    />
                  </div>
                </div>

                {hasEnteredPayment && (
                  <div className="text-xs flex items-center justify-between">
                    {isShortPayment ? (
                      <span className="font-semibold text-red-600 dark:text-red-400 tabular-nums">
                        {t.remainingDue} {formatUsd(Math.abs(diffUsd))} ·{' '}
                        {formatLbp(
                          Math.abs(toLbp(diffUsd, 'USD', settings.exchangeRate)),
                          settings.lbpRounding,
                          lang
                        )}
                      </span>
                    ) : (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {t.changeLabel}{' '}
                        {activeCurrency === 'USD'
                          ? `${formatUsd(changeUsd)} (${formatLbp(changeLbp, settings.lbpRounding, lang)})`
                          : `${formatLbp(changeLbp, settings.lbpRounding, lang)} (${formatUsd(changeUsd)})`}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Two Clear Action Buttons: Cash / Whish OR On Debt */}
            <div className="grid grid-cols-5 gap-2 pt-0.5">
              <button
                type="button"
                disabled={cart.length === 0 || isShortPayment}
                onClick={handleCheckoutCashOrWhish}
                className={`col-span-3 flex items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-bold text-white disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors cursor-pointer ${
                  paymentMethod === 'WHISH'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {paymentMethod === 'WHISH' ? (
                  <QrCode className="h-4 w-4 shrink-0" />
                ) : (
                  <Printer className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {paymentMethod === 'WHISH'
                    ? lang === 'ar'
                      ? 'دفع Whish (عرض QR)'
                      : 'Pay Whish (QR)'
                    : t.payCashBtn}
                </span>
              </button>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleOpenDebtModal}
                className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 py-3 text-sm font-bold text-white disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Banknote className="h-4 w-4 shrink-0" />
                <span>{t.payDebtBtn}</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Quick Access Pin Manager Modal */}
      {quickModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t.quickAccessManage}
              </h2>
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder={t.posSearchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-3 text-sm outline-none focus:border-teal-600"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickModalOpen(false);
                  onOpenNewProduct({ quickAccess: true });
                }}
                className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                + {t.newProduct}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredQuickCandidates.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  {t.noSearchMatch}
                </div>
              ) : (
                filteredQuickCandidates.map((p) => (
                  <button
                    key={`pin_${p.id}`}
                    type="button"
                    onClick={() => onToggleQuickAccess(p)}
                    className="w-full px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-start cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {localizeCategory(p.category, lang)}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                        p.isQuickAccess
                          ? 'bg-teal-700 text-white'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Pin className="h-3 w-3" />
                      <span>
                        {p.isQuickAccess
                          ? lang === 'ar'
                            ? 'مثبّت'
                            : 'Pinned'
                          : lang === 'ar'
                          ? 'تثبيت'
                          : 'Pin'}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Debt Checkout Modal: Pick Existing Customer OR Add New Customer */}
      {debtModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleConfirmDebtSale}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.selectOrAddCustomerTitle}
                </h2>
                <p className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                  {formatUsd(totals.totalUsd)} · {formatLbp(totals.totalLbp, settings.lbpRounding, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDebtModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setDebtMode('existing')}
                  className={`rounded-md py-1.5 text-xs font-semibold cursor-pointer ${
                    debtMode === 'existing'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {t.chooseExistingCustomer} ({customers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDebtMode('new')}
                  className={`rounded-md py-1.5 text-xs font-semibold cursor-pointer flex items-center justify-center gap-1 ${
                    debtMode === 'new'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{t.orCreateNewCustomer}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {debtMode === 'existing' ? (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={debtCustomerSearch}
                      onChange={(e) => setDebtCustomerSearch(e.target.value)}
                      placeholder={t.searchCustomerPlaceholder}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-3 text-sm outline-none focus:border-amber-600"
                    />
                  </div>

                  {filteredDebtCustomers.length === 0 ? (
                    <div className="py-6 text-center space-y-2">
                      <p className="text-xs text-slate-500">{t.noDebtsYet}</p>
                      <button
                        type="button"
                        onClick={() => setDebtMode('new')}
                        className="text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        + {t.addCustomerBtn}
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden max-h-56 overflow-y-auto">
                      {filteredDebtCustomers.map((c) => {
                        const selected = selectedCustomerId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedCustomerId(c.id)}
                            className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-start cursor-pointer ${
                              selected
                                ? 'bg-amber-50 dark:bg-amber-950/35'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {c.name}
                              </div>
                              {c.phone && (
                                <div className="text-[11px] font-mono text-slate-500">{c.phone}</div>
                              )}
                            </div>
                            <span
                              className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums shrink-0"
                              dir="ltr"
                            >
                              {formatUsd(c.balanceUsd)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t.customerNameLabel}
                    </label>
                    <input
                      type="text"
                      value={newCustomerName}
                      onChange={(e) => setNewCustomerName(e.target.value)}
                      autoFocus
                      required
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.customerPhoneLabel}
                    </label>
                    <input
                      type="tel"
                      value={newCustomerPhone}
                      onChange={(e) => setNewCustomerPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono outline-none focus:border-amber-600"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.customerNoteLabel}
                    </label>
                    <input
                      type="text"
                      value={newCustomerNote}
                      onChange={(e) => setNewCustomerNote(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-amber-600"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setDebtModalOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  debtMode === 'existing' ? !selectedCustomerId : !newCustomerName.trim()
                }
                className="rounded-lg bg-amber-600 px-5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-40 cursor-pointer"
              >
                {t.confirmDebtSale}
              </button>
            </div>
          </form>
        </div>
      )}
      <WhishQrModal
        isOpen={whishModalOpen}
        language={lang}
        accountName={settings.whishAccountName}
        accountNumber={settings.whishAccountNumber}
        qrImage={settings.whishQrImage}
        totalUsd={totals.totalUsd}
        totalLbp={totals.totalLbp}
        lbpRounding={settings.lbpRounding}
        storeName={settings.storeName}
        onClose={() => setWhishModalOpen(false)}
        onConfirmPaid={completeWhishSale}
        onGoToSettings={() => {
          setWhishModalOpen(false);
          onNavigate('settings');
        }}
      />
    </div>
  );
};
