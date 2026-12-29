import React, { useRef, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  ScanLine,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, PaperSize, PendingScan } from '../types';
import { formatDateTime } from '../utils/currency';

interface SettingsViewProps {
  settings: AppSettings;
  pendingScans: PendingScan[];
  productCount: number;
  saleCount: number;
  isOnline: boolean;
  onSaveSettings: (next: AppSettings) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onExportExcel: () => void;
  onImportExcel: (file: File) => void;
  onAnalyzePendingScan: (scan: PendingScan) => void;
  onDeletePendingScan: (id: string) => void;
  onResetAllData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  pendingScans,
  productCount,
  saleCount,
  isOnline,
  onSaveSettings,
  onExportJson,
  onImportJson,
  onExportExcel,
  onImportExcel,
  onAnalyzePendingScan,
  onDeletePendingScan,
  onResetAllData,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savedFlag, setSavedFlag] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...draft,
      exchangeRate: Math.max(1, Math.round(Number(draft.exchangeRate) || 89500)),
      lowStockThreshold: Math.max(1, Math.round(Number(draft.lowStockThreshold) || 5)),
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2200);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          الإعدادات والنسخ الاحتياطي
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          تُحفظ جميع بياناتك محلياً على هذا الجهاز ({productCount} منتج · {saleCount} فاتورة).
        </p>
      </div>

      {/* Store & Receipt Settings Form */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-5"
      >
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-3">
          بيانات المتجر والعملة والطباعة
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              اسم المتجر (يظهر على الفاتورة)
            </label>
            <input
              type="text"
              value={draft.storeName}
              onChange={(e) => setDraft({ ...draft, storeName: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              رقم الهاتف
            </label>
            <input
              type="text"
              value={draft.storePhone}
              onChange={(e) => setDraft({ ...draft, storePhone: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
              dir="ltr"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              العنوان
            </label>
            <input
              type="text"
              value={draft.storeAddress}
              onChange={(e) => setDraft({ ...draft, storeAddress: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              رسالة تذييل الفاتورة
            </label>
            <input
              type="text"
              value={draft.receiptFooter}
              onChange={(e) => setDraft({ ...draft, receiptFooter: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              سعر الصرف اليومي (1$ = ل.ل)
            </label>
            <input
              type="number"
              min="1"
              step="100"
              value={draft.exchangeRate}
              onChange={(e) => setDraft({ ...draft, exchangeRate: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              مقاس ورق الطابعة الحرارية
            </label>
            <select
              value={draft.paperSize}
              onChange={(e) => setDraft({ ...draft, paperSize: e.target.value as PaperSize })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            >
              <option value="80mm">طابعة حرارية 80mm (قياسي)</option>
              <option value="58mm">طابعة حرارية 58mm (صغير)</option>
              <option value="A5">ورق عادي A5</option>
              <option value="A4">ورق عادي A4</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              تقريب الليرة اللبنانية
            </label>
            <select
              value={draft.lbpRounding}
              onChange={(e) => setDraft({ ...draft, lbpRounding: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            >
              <option value={1000}>لأقرب 1,000 ل.ل</option>
              <option value={500}>لأقرب 500 ل.ل</option>
              <option value={0}>بدون تقريب</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              حد تنبيه نقص المخزون
            </label>
            <input
              type="number"
              min="1"
              max="100"
              value={draft.lowStockThreshold}
              onChange={(e) => setDraft({ ...draft, lowStockThreshold: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2">
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.soundEnabled}
              onChange={(e) => setDraft({ ...draft, soundEnabled: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span>تفعيل صوت مسح الباركود والتنبيهات</span>
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoPrintOnSale}
              onChange={(e) => setDraft({ ...draft, autoPrintOnSale: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span>فتح أمر الطباعة تلقائياً عند إتمام البيع</span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          {savedFlag && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              تم حفظ الإعدادات بنجاح
            </span>
          )}
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            حفظ الإعدادات
          </button>
        </div>
      </form>

      {/* Backup & Restore Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <DatabaseBackup className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            النسخ الاحتياطي ونقل البيانات (JSON / Excel)
          </h2>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          احتفظ بنسخة احتياطية دورية على جهاز الكمبيوتر أو فلاشة USB لضمان أمان جميع المنتجات والفواتير وسعر الصرف.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onExportJson}
            className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-sm font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>تصدير نسخة كاملة (JSON)</span>
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            <span>استعادة نسخة (JSON)</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center justify-center gap-2 rounded-lg border border-emerald-700/30 bg-emerald-600/10 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>تصدير المخزون والفواتير (Excel)</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            <span>استيراد منتجات من Excel</span>
          </button>
        </div>

        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportJson(file);
            e.target.value = '';
          }}
        />
        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportExcel(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* Pending Offline AI Vision Queue */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ScanLine className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              صور بانتظار التحليل عند عودة الإنترنت ({pendingScans.length})
            </h2>
          </div>
        </div>

        {pendingScans.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد صور محفوظة بالانتظار. عند التقاط صورة منتج بدون اتصال، يمكنك حفظها هنا لتحليلها لاحقاً.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pendingScans.map((scan) => (
              <div
                key={scan.id}
                className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 p-2.5"
              >
                <img
                  src={scan.imageBase64}
                  alt={scan.note || 'صورة منتج معلقة'}
                  className="h-16 w-16 rounded-md object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {scan.note || 'منتج غير محلل'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDateTime(scan.createdAt)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => onAnalyzePendingScan(scan)}
                      className="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                    >
                      تحليل وإضافة
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePendingScan(scan.id)}
                      className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="حذف الصورة"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Danger Zone */}
      <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#121A24] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            تصفير قاعدة البيانات المحلية
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            يحذف جميع المنتجات والفواتير من هذا الجهاز. تأكد من تصدير نسخة احتياطية أولاً.
          </p>
        </div>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="rounded-lg border border-red-300 dark:border-red-800 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            مسح جميع البيانات
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                onResetAllData();
              }}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              تأكيد المسح النهائي
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
