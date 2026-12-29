import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  DatabaseBackup,
  Moon,
  Pencil,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { AppSettings, AppView } from '../types';
import { formatRate } from '../utils/currency';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeView: AppView;
  onViewChange: (view: AppView) => void;
  settings: AppSettings;
  onUpdateExchangeRate: (rate: number) => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onQuickBackupJson: () => void;
  onOpenPairMobile: () => void;
  mobileConnectedCount: number;
  lowStockCount: number;
  pendingScanCount: number;
  isOnline: boolean;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'pos', label: 'نقطة البيع' },
  { id: 'inventory', label: 'المخزون' },
  { id: 'labels', label: 'الباركود' },
  { id: 'reports', label: 'التقارير' },
  { id: 'settings', label: 'الإعدادات' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onViewChange,
  settings,
  onUpdateExchangeRate,
  onToggleTheme,
  onToggleSound,
  onQuickBackupJson,
  onOpenPairMobile,
  mobileConnectedCount,
  lowStockCount,
  pendingScanCount,
  isOnline,
}) => {
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState(String(settings.exchangeRate));
  const rateInputRef = useRef<HTMLInputElement>(null);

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

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-4 lg:px-6 flex items-center justify-between gap-4">
      {/* Zone 1: Brand Wordmark + Primary Nav */}
      <div className="flex items-center gap-6 lg:gap-8 min-w-0">
        <button
          type="button"
          onClick={() => onViewChange('pos')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          رصيد POS
        </button>

        <nav className="flex items-center gap-1" aria-label="التنقل الرئيسي">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            const showLowStockHint = item.id === 'inventory' && lowStockCount > 0;
            const showPendingHint = item.id === 'settings' && pendingScanCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onViewChange(item.id)}
                className={`relative px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-teal-700/10 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span>{item.label}</span>
                {showLowStockHint && (
                  <span className="mr-1.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                    ({lowStockCount})
                  </span>
                )}
                {showPendingHint && (
                  <span className="mr-1.5 font-mono text-[11px] font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                    ({pendingScanCount})
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Zone 2: Daily Exchange Rate & Quick Controls */}
      <div className="flex items-center gap-2 shrink-0">
        {!isOnline && (
          <span
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-medium whitespace-nowrap shrink-0"
            title="البرنامج يعمل محلياً بدون اتصال بالإنترنت"
          >
            <WifiOff className="h-3.5 w-3.5" />
            <span>وضع محلي</span>
          </span>
        )}

        {/* Editable Daily Exchange Rate */}
        <div className="relative">
          {!editingRate ? (
            <button
              type="button"
              onClick={() => setEditingRate(true)}
              className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-1.5 text-xs hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="اضغط لتعديل سعر الصرف اليومي"
            >
              <span className="text-slate-500 dark:text-slate-400">الصرف:</span>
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
              className="flex items-center gap-1.5 rounded-lg border border-teal-600 dark:border-teal-400 bg-white dark:bg-slate-900 px-2 py-1"
            >
              <span className="text-xs text-slate-500 whitespace-nowrap" dir="ltr">
                1$ =
              </span>
              <input
                ref={rateInputRef}
                type="number"
                inputMode="numeric"
                min="1"
                step="100"
                value={rateDraft}
                onChange={(e) => setRateDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setRateDraft(String(settings.exchangeRate));
                    setEditingRate(false);
                  }
                }}
                className="w-24 bg-transparent font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 outline-none tabular-nums"
                dir="ltr"
                aria-label="سعر الصرف الجديد"
              />
              <button
                type="submit"
                className="rounded p-1 bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                title="حفظ سعر الصرف"
                aria-label="حفظ"
              >
                <Check className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRateDraft(String(settings.exchangeRate));
                  setEditingRate(false);
                }}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="إلغاء"
                aria-label="إلغاء"
              >
                <X className="h-3 w-3" />
              </button>
            </form>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenPairMobile}
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mobileConnectedCount > 0
              ? 'border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-400/15 dark:text-emerald-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="ربط كاميرا الموبايل عبر رمز QR لإرسال المواد لحظياً"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">ربط الموبايل</span>
          <span className="xl:hidden">QR</span>
          {mobileConnectedCount > 0 && (
            <span className="font-mono text-[11px] font-bold tabular-nums">
              ({mobileConnectedCount})
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onQuickBackupJson}
          className="hidden lg:flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="تصدير نسخة احتياطية JSON"
        >
          <DatabaseBackup className="h-3.5 w-3.5" />
          <span>نسخة احتياطية</span>
        </button>

        <PWAInstallButton />

        <button
          type="button"
          onClick={onToggleSound}
          className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          title={settings.soundEnabled ? 'كتم الأصوات' : 'تفعيل أصوات الباركود'}
          aria-label="تبديل الصوت"
        >
          {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          title={settings.theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
          aria-label="تبديل المظهر"
        >
          {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );
};
