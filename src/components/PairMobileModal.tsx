import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import type { SyncPresence } from '../types';

interface PairMobileModalProps {
  isOpen: boolean;
  roomId: string;
  presence: SyncPresence;
  syncConnected: boolean;
  receivedCount: number;
  onClose: () => void;
  onRegenerateRoom: () => void;
  onOpenMobilePreview: () => void;
}

export const PairMobileModal: React.FC<PairMobileModalProps> = ({
  isOpen,
  roomId,
  presence,
  syncConnected,
  receivedCount,
  onClose,
  onRegenerateRoom,
  onOpenMobilePreview,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const mobileUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=mobile&room=${roomId}`
      : `/?mode=mobile&room=${roomId}`;

  useEffect(() => {
    if (!isOpen) return;
    QRCode.toDataURL(mobileUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [isOpen, mobileUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(mobileUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              ربط كاميرا الموبايل (QR)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed text-center">
            امسح رمز QR بكاميرا هاتفك لفتح <strong>واجهة الموبايل المخصصة للتصوير</strong> وإرسال المواد فوراً إلى شاشة الكمبيوتر.
          </p>

          {/* QR Code Stage */}
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-3">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="رمز QR لربط الموبايل"
                  className="h-52 w-52 block"
                />
              ) : (
                <div className="h-52 w-52 flex items-center justify-center text-xs text-slate-400">
                  جاري توليد الرمز...
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="text-slate-500 dark:text-slate-400">رمز الربط:</span>
              <span
                className="font-mono text-base font-bold tracking-widest text-slate-900 dark:text-slate-100 tabular-nums"
                dir="ltr"
              >
                {roomId}
              </span>
              <button
                type="button"
                onClick={onRegenerateRoom}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title="إنشاء رمز ربط جديد"
                aria-label="تجديد الرمز"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Live Connection State (text-based, no pulsing dots) */}
          <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2.5 text-xs">
            <span className="text-slate-600 dark:text-slate-400">حالة الاتصال المباشر</span>
            <span
              className={`font-semibold ${
                presence.mobileCount > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : syncConnected
                  ? 'text-slate-700 dark:text-slate-300'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {presence.mobileCount > 0
                ? `متصل (${presence.mobileCount} موبايل)`
                : syncConnected
                ? 'جاهز — في انتظار مسح الرمز'
                : 'جاري إعادة الاتصال...'}
            </span>
          </div>

          {receivedCount > 0 && (
            <p className="text-center text-xs text-teal-700 dark:text-teal-400 font-medium tabular-nums">
              تم استقبال {receivedCount} مادة من الموبايل في هذه الجلسة
            </p>
          )}

          {/* Direct Link Copy & Preview */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2">
              <span
                className="flex-1 truncate font-mono text-[11px] text-slate-600 dark:text-slate-300"
                dir="ltr"
              >
                {mobileUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="flex items-center gap-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenMobilePreview}
              className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
            >
              فتح واجهة الموبايل للتجربة الآن
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
