import React, { useMemo, useState } from 'react';
import {
  Barcode,
  FileSpreadsheet,
  Pencil,
  Plus,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  type AppSettings,
  type Product,
} from '../types';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';

interface InventoryViewProps {
  products: Product[];
  settings: AppSettings;
  onAddNew: (openVision?: boolean) => void;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onAdjustStock: (product: Product, delta: number) => void;
  onPrintBarcode: (product: Product) => void;
  onExportExcel: () => void;
}

type StockFilter = 'all' | 'low' | 'out';

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  settings,
  onAddNew,
  onEdit,
  onDelete,
  onAdjustStock,
  onPrintBarcode,
  onExportExcel,
}) => {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('الكل');

  const stats = useMemo(() => {
    let totalUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalRetailValueUsd = 0;

    for (const p of products) {
      totalUnits += p.stock;
      if (p.stock <= 0) outOfStockCount += 1;
      else if (p.stock < settings.lowStockThreshold) lowStockCount += 1;

      const saleDual = getDualPrices(p.salePrice, p.saleCurrency, settings.exchangeRate, settings.lbpRounding);
      totalRetailValueUsd += saleDual.usd * p.stock;
    }

    return {
      skuCount: products.length,
      totalUnits,
      lowStockCount,
      outOfStockCount,
      totalRetailValueUsd,
      totalRetailValueLbp: totalRetailValueUsd * settings.exchangeRate,
    };
  }, [products, settings.exchangeRate, settings.lbpRounding, settings.lowStockThreshold]);

  const categories = useMemo(() => {
    const s = new Set<string>(PRODUCT_CATEGORIES);
    products.forEach((p) => {
      if (p.category) s.add(p.category);
    });
    return ['الكل', ...Array.from(s)];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'low' && (p.stock <= 0 || p.stock >= settings.lowStockThreshold)) return false;
      if (stockFilter === 'out' && p.stock > 0) return false;
      if (categoryFilter !== 'الكل' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.flavor.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter, categoryFilter, settings.lowStockThreshold]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المخزون والمنتجات
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            جميع الأسعار محسوبة تلقائياً بالدولار والليرة اللبنانية وفق سعر الصرف اليومي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>تصدير Excel</span>
          </button>

          <button
            type="button"
            onClick={() => onAddNew(true)}
            className="flex items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-600/10 px-3.5 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ScanLine className="h-4 w-4" />
            <span>إدخال بالصورة</span>
          </button>

          <button
            type="button"
            onClick={() => onAddNew(false)}
            className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>منتج جديد (F2)</span>
          </button>
        </div>
      </div>

      {/* Summary Strip (clean single-elevation hairline row) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">عدد الأصناف</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.skuCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            إجمالي القطع: {stats.totalUnits}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">قيمة المخزون (سعر البيع)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
            {formatUsd(stats.totalRetailValueUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.totalRetailValueLbp, settings.lbpRounding)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            قاربت على النفاد (أقل من {settings.lowStockThreshold})
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {stats.lowStockCount}
          </div>
          <button
            type="button"
            onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
            className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {stockFilter === 'low' ? 'عرض الكل' : 'تصفية الآن'}
          </button>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">نفدت من المخزون</div>
          <div className="mt-1 font-mono text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums">
            {stats.outOfStockCount}
          </div>
          <button
            type="button"
            onClick={() => setStockFilter(stockFilter === 'out' ? 'all' : 'out')}
            className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {stockFilter === 'out' ? 'عرض الكل' : 'عرض النافذة'}
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم، النكهة، أو الباركود..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] py-2 pr-9 pl-8 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="مسح البحث"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3 py-2 text-sm text-slate-700 dark:text-slate-200 outline-none focus:border-teal-600"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 self-start">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'low', label: `أقل من ${settings.lowStockThreshold} قطع` },
              { id: 'out', label: 'نفدت الكمية' },
            ] as Array<{ id: StockFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStockFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                stockFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24]">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4">المنتج والتفاصيل</th>
                <th className="py-3 px-4">الباركود</th>
                <th className="py-3 px-4">التصنيف</th>
                <th className="py-3 px-4 text-center">الكمية</th>
                <th className="py-3 px-4">سعر التكلفة</th>
                <th className="py-3 px-4">سعر البيع</th>
                <th className="py-3 px-4">الربح / قطعة</th>
                <th className="py-3 px-4 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    لا توجد منتجات مطابقة للتصفية الحالية.
                  </td>
                </tr>
              ) : (
                filtered.map((product) => {
                  const saleDual = getDualPrices(
                    product.salePrice,
                    product.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const costDual = getDualPrices(
                    product.costPrice,
                    product.costCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const profitUsd = product.costPrice > 0 ? saleDual.usd - costDual.usd : null;
                  const out = product.stock <= 0;
                  const low = !out && product.stock < settings.lowStockThreshold;

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {product.name}
                        </div>
                        {(product.flavor || product.size) && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {[product.flavor, product.size].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums" dir="ltr">
                        {product.barcode || '—'}
                      </td>

                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {product.category}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAdjustStock(product, -1)}
                            disabled={product.stock <= 0}
                            className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="إنقاص 1"
                          >
                            -
                          </button>
                          <span
                            className={`min-w-[3.5rem] text-center font-mono text-xs font-bold tabular-nums ${
                              out
                                ? 'text-red-600 dark:text-red-400'
                                : low
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {product.stock}
                            {out ? ' (نفد)' : low ? ' (منخفض)' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustStock(product, 1)}
                            className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="إضافة 1"
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {product.costPrice > 0 ? (
                          <div>
                            <div className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums" dir="ltr">
                              {formatUsd(costDual.usd)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatLbp(costDual.lbp, settings.lbpRounding)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                          {formatUsd(saleDual.usd)}
                        </div>
                        <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                          {formatLbp(saleDual.lbp, settings.lbpRounding)}
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {profitUsd !== null ? (
                          <span
                            className={
                              profitUsd >= 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-red-600 dark:text-red-400 font-semibold'
                            }
                            dir="ltr"
                          >
                            {formatUsd(profitUsd)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onPrintBarcode(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                            title="طباعة ملصق باركود"
                            aria-label="طباعة ملصق باركود"
                          >
                            <Barcode className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                            title="تعديل المنتج"
                            aria-label="تعديل"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                            title="حذف المنتج"
                            aria-label="حذف"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
