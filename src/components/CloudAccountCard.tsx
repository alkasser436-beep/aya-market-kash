import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { Language } from '../types';
import { formatDateTime } from '../utils/currency';
import { GoogleSignInButton } from './GoogleSignInButton';

export type CloudSyncState = 'signed_out' | 'syncing' | 'synced' | 'offline_pending' | 'error';

interface CloudAccountCardProps {
  language: Language;
  user: User | null;
  authLoading: boolean;
  syncState: CloudSyncState;
  pendingCount: number;
  lastSyncAt: number | null;
  isOnline: boolean;
  errorMessage?: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onRestoreFromCloud: () => void;
  onPushAllToCloud: () => void;
}

export const CloudAccountCard: React.FC<CloudAccountCardProps> = ({
  language,
  user,
  authLoading,
  syncState,
  pendingCount,
  lastSyncAt,
  isOnline,
  errorMessage,
  onSignIn,
  onSignOut,
  onSyncNow,
  onRestoreFromCloud,
  onPushAllToCloud,
}) => {
  const isAr = language === 'ar';
  const [confirmAction, setConfirmAction] = useState<'restore' | 'push' | null>(null);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          {user && isOnline ? (
            <Cloud className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          ) : (
            <CloudOff className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          )}
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {isAr ? 'النسخ الاحتياطي والمزامنة السحابية (Google)' : 'Google Cloud Backup & Sync'}
          </h2>
        </div>

        {user && (
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-lg ${
              syncState === 'syncing'
                ? 'bg-teal-500/15 text-teal-800 dark:text-teal-300'
                : syncState === 'synced'
                ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                : syncState === 'offline_pending'
                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : syncState === 'error'
                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {syncState === 'syncing'
              ? isAr
                ? 'جاري المزامنة...'
                : 'Syncing...'
              : syncState === 'synced'
              ? isAr
                ? 'متزامن مع السحابة'
                : 'Synced to cloud'
              : syncState === 'offline_pending'
              ? isAr
                ? pendingCount > 0
                  ? `بانتظار الإنترنت (${pendingCount} تعديل محفوظ)`
                  : 'وضع عدم الاتصال — سيُزامن تلقائياً'
                : pendingCount > 0
                ? `Waiting for internet (${pendingCount} queued)`
                : 'Offline — will auto-sync'
              : syncState === 'error'
              ? isAr
                ? 'تعذرت المزامنة مؤقتاً'
                : 'Sync paused'
              : ''}
          </span>
        )}
      </div>

      {!user ? (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isAr
              ? 'اربط حساب Google الخاص بك داخل التطبيق لحفظ جميع المنتجات والفواتير وديون الزبائن والإعدادات سحابياً. يعمل البرنامج دون إنترنت بشكل كامل، وبمجرد توفر الإنترنت تُزامَن كل المبيعات والتعديلات تلقائياً لتنتقل بياناتك فوراً عند تغيير الكمبيوتر أو تعرّضه لعطل.'
              : 'Connect your Google account inside the app to keep all products, invoices, customer debts, and settings safely backed up in the cloud. The POS keeps working fully offline and automatically syncs every sale and edit once internet returns.'}
          </p>

          {pendingCount > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300">
              {isAr
                ? `يوجد ${pendingCount} عملية/تعديل محفوظ محلياً بانتظار ربط حساب Google لمزامنتها.`
                : `${pendingCount} local change(s) queued — connect your Google account to sync them.`}
            </div>
          )}

          {errorMessage && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMessage}</p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <GoogleSignInButton
              label={isAr ? 'ربط وتسجيل الدخول بحساب Google' : 'Connect & Sign in with Google'}
              loading={authLoading}
              onClick={onSignIn}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || user.email || 'Google'}
                  className="h-9 w-9 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-teal-700 text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {(user.email || 'G')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {user.displayName || (isAr ? 'حساب Google متصل' : 'Connected Google Account')}
                </div>
                <div
                  className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate"
                  dir="ltr"
                >
                  {user.email}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isAr ? 'فصل الحساب' : 'Sign out'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {isAr
                ? 'المزامنة التلقائية مفعّلة دائماً — كل بيع أو تعديل دون نت يُحفظ في الطابور ويُرفع فور عودة الاتصال.'
                : 'Auto-sync is always on — offline sales and edits queue locally and upload once online.'}
            </span>
            {lastSyncAt && (
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {isAr ? 'آخر مزامنة:' : 'Last sync:'} {formatDateTime(lastSyncAt, language)}
              </span>
            )}
          </div>

          {errorMessage && (
            <div className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={!isOnline || syncState === 'syncing'}
              onClick={onSyncNow}
              className="flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {syncState === 'syncing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>
                {isAr
                  ? pendingCount > 0
                    ? `مزامنة الآن (${pendingCount})`
                    : 'مزامنة الآن'
                  : pendingCount > 0
                  ? `Sync now (${pendingCount})`
                  : 'Sync now'}
              </span>
            </button>

            <button
              type="button"
              disabled={!isOnline || syncState === 'syncing'}
              onClick={() => setConfirmAction('restore')}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              <span>{isAr ? 'استعادة من السحابة' : 'Restore from cloud'}</span>
            </button>

            <button
              type="button"
              disabled={!isOnline || syncState === 'syncing'}
              onClick={() => setConfirmAction('push')}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              <span>{isAr ? 'رفع نسخة هذا الجهاز' : 'Upload this device'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for destructive/overwrite cloud operations */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {confirmAction === 'restore'
                ? isAr
                  ? 'تأكيد الاستعادة من السحابة'
                  : 'Confirm Cloud Restore'
                : isAr
                ? 'تأكيد رفع بيانات هذا الجهاز'
                : 'Confirm Upload to Cloud'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {confirmAction === 'restore'
                ? isAr
                  ? 'سيتم استبدال البيانات المحلية على هذا الجهاز بالنسخة المحفوظة في حساب Google الخاص بك (المنتجات والفواتير والديون والإعدادات). هل تريد المتابعة؟'
                  : 'This will replace local data on this device with the backup saved in your Google account (products, invoices, debts, and settings). Continue?'
                : isAr
                ? 'سيتم رفع وتحديث جميع المنتجات والفواتير والديون والإعدادات الموجودة على هذا الجهاز إلى حساب Google السحابي الخاص بك. هل تريد المتابعة؟'
                : 'This will upload and update all products, invoices, debts, and settings from this device to your Google cloud account. Continue?'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'restore') onRestoreFromCloud();
                  else onPushAllToCloud();
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {confirmAction === 'restore'
                  ? isAr
                    ? 'نعم، استعد البيانات'
                    : 'Yes, restore'
                  : isAr
                  ? 'نعم، ارفع البيانات'
                  : 'Yes, upload'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
