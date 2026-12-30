import React, { useEffect, useState } from 'react';
import { Check, Copy, Printer, Settings, Wallet, X } from 'lucide-react';
import type { Language } from '../types';
import { formatLbp, formatUsd } from '../utils/currency';
import { generateWhishQrFromText } from '../utils/whishQr';
import { WhishPrintModal } from './WhishPrintModal';

interface WhishQrModalProps {
  isOpen: boolean;
  language: Language;
  accountName?: string;
  accountNumber?: string;
  qrImage?: string;
  totalUsd: number;
  totalLbp: number;
  lbpRounding: number;
  storeName: string;
  onClose: () => void;
  onConfirmPaid: () => void;
  onGoToSettings: () => void;
}

export const WhishQrModal: React.FC<WhishQrModalProps> = ({
  isOpen,
  language,
  accountName,
  accountNumber,
  qrImage,
  totalUsd,
  totalLbp,
  lbpRounding,
  storeName,
  onClose,
  onConfirmPaid,
  onGoToSettings,
}) => {
  const isAr = language === 'ar';
  const [generatedQr, setGeneratedQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  const cleanNumber = (accountNumber || '').trim();
  const displayName = (accountName || storeName || '').trim();

  useEffect(() => {
    if (!isOpen || qrImage || !cleanNumber) {
      setGeneratedQr('');
      return;
    }
    let active = true;
    void generateWhishQrFromText(cleanNumber).then((url) => {
      if (active) setGeneratedQr(url);
    });
    return () => {
      active = false;
    };
  }, [isOpen, qrImage, cleanNumber]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeQrSrc = qrImage || generatedQr;
  const hasWhishConfig = Boolean(activeQrSrc || cleanNumber);

  const handleCopy = async () => {
    if (!cleanNumber) return;
    try {
      await navigator.clipboard.writeText(cleanNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-sm rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between bg-rose-600 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 shrink-0" />
            <h2 className="font-display text-base font-bold">
              {isAr ? 'الدفع عبر Whish Money' : 'Pay with Whish Money'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/20 cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Exact Total Due */}
          <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/25 px-4 py-3 text-center space-y-1">
            <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
              {isAr ? 'المبلغ المطلوب تحويله' : 'Amount to transfer'}
            </div>
            <div
              className="font-mono text-2xl font-extrabold text-rose-700 dark:text-rose-300 tabular-nums"
              dir="ltr"
            >
              {formatUsd(totalUsd)}
            </div>
            <div className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {formatLbp(totalLbp, lbpRounding, language)}
            </div>
          </div>

          {hasWhishConfig ? (
            <div className="flex flex-col items-center gap-3">
              {activeQrSrc && (
                <div className="rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white p-3 shadow-sm">
                  <img
                    src={activeQrSrc}
                    alt="Whish Money QR"
                    className="h-56 w-56 object-contain block"
                  />
                </div>
              )}

              {displayName && (
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 text-center">
                  {displayName}
                </div>
              )}

              {cleanNumber && (
                <div className="w-full flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2">
                  <span
                    className="flex-1 truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-200"
                    dir="ltr"
                  >
                    {cleanNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copied ? (isAr ? 'تم' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                  </button>
                </div>
              )}

              <div className="w-full flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isAr ? 'طباعة ورقة QR للمحل' : 'Print QR Sheet'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                {isAr
                  ? 'اطلب من الزبون مسح الرمز بتطبيق Whish Money، وعند وصول إشعار الدفع على هاتفك اضغط تأكيد لإصدار الفاتورة.'
                  : 'Have the customer scan this QR in Whish Money, then confirm once you see the payment notification on your phone.'}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-400/50 bg-amber-50/80 dark:bg-amber-950/25 p-4 text-center space-y-3">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                {isAr
                  ? 'لم يتم إضافة رمز QR لحساب Whish بعد. أضف صورة QR أو رقم حساب Whish من صفحة الإعدادات.'
                  : 'No Whish QR code is configured yet. Add your Whish QR image or account number in Settings.'}
              </p>
              <button
                type="button"
                onClick={onGoToSettings}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة QR من الإعدادات' : 'Add QR in Settings'}</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onConfirmPaid}
              className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-bold text-white hover:bg-rose-700 transition-colors cursor-pointer"
            >
              {isAr ? 'تم استلام الدفع — إصدار الفاتورة' : 'Payment received — Complete'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isAr ? 'إغلاق' : 'Close'}
            </button>
          </div>
        </div>
      </div>

      <WhishPrintModal
        isOpen={printOpen}
        language={language}
        storeName={storeName}
        accountName={accountName}
        accountNumber={accountNumber}
        qrImage={qrImage}
        onClose={() => setPrintOpen(false)}
      />
    </div>
  );
};
