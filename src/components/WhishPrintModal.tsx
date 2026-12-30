import React, { useEffect, useState } from 'react';
import { Info, Printer, Wallet, X } from 'lucide-react';
import type { Language } from '../types';
import { generateWhishQrFromText } from '../utils/whishQr';

type PosterSize = 'A4' | 'A5' | '80mm';

interface WhishPrintModalProps {
  isOpen: boolean;
  language: Language;
  storeName: string;
  storePhone?: string;
  accountName?: string;
  accountNumber?: string;
  qrImage?: string;
  onClose: () => void;
}

export const WhishPrintModal: React.FC<WhishPrintModalProps> = ({
  isOpen,
  language,
  storeName,
  storePhone,
  accountName,
  accountNumber,
  qrImage,
  onClose,
}) => {
  const isAr = language === 'ar';
  const [posterSize, setPosterSize] = useState<PosterSize>('A4');
  const [generatedQr, setGeneratedQr] = useState('');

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
  const posterClass =
    posterSize === 'A4' ? 'poster-a4' : posterSize === 'A5' ? 'poster-a5' : 'poster-80';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-2xl max-h-[94vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {isAr ? 'طباعة ورقة QR للدفع عبر Whish Money' : 'Print Whish Money Counter QR Sheet'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Size Controls */}
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {isAr ? 'مقاس الورقة:' : 'Paper Size:'}
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {(
                [
                  { id: 'A4', label: isAr ? 'A4 (كبيرة للمحل)' : 'A4 Poster' },
                  { id: 'A5', label: isAr ? 'A5 (كاشير)' : 'A5 Stand' },
                  { id: '80mm', label: isAr ? '80mm حراري' : '80mm Thermal' },
                ] as Array<{ id: PosterSize; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPosterSize(opt.id)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    posterSize === opt.id
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!activeQrSrc}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>{isAr ? 'طباعة الورقة الآن' : 'Print Now'}</span>
          </button>
        </div>

        {/* Printable Preview Area */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-100 dark:bg-slate-950/60 space-y-4">
          <div
            id="whish-qr-print-area"
            className={`${posterClass} mx-auto rounded-2xl border-2 border-rose-600 bg-white text-slate-900 shadow-lg flex flex-col items-center justify-between text-center gap-4 ${
              posterSize === '80mm'
                ? 'max-w-[300px] p-4 border'
                : posterSize === 'A5'
                ? 'max-w-[400px] p-6'
                : 'max-w-[440px] p-8'
            }`}
          >
            {/* Brand Banner */}
            <div className="w-full space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-rose-600 px-4 py-1.5 text-white">
                <Wallet className={posterSize === '80mm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                <span
                  className={`font-display font-extrabold tracking-wide ${
                    posterSize === '80mm' ? 'text-xs' : 'text-sm'
                  }`}
                >
                  WHISH MONEY
                </span>
              </div>
              <h1
                className={`font-display font-extrabold text-slate-900 leading-tight ${
                  posterSize === '80mm' ? 'text-base' : posterSize === 'A5' ? 'text-xl' : 'text-2xl'
                }`}
              >
                {storeName || (isAr ? 'المتجر' : 'Store')}
              </h1>
              <p
                className={`font-semibold text-rose-700 ${
                  posterSize === '80mm' ? 'text-[11px]' : 'text-sm'
                }`}
              >
                {isAr
                  ? 'امسح الرمز للدفع مباشرة عبر Whish Money'
                  : 'Scan to pay directly with Whish Money'}
              </p>
            </div>

            {/* White-framed High-Contrast QR */}
            {activeQrSrc ? (
              <div
                className={`rounded-2xl border-2 border-slate-200 bg-white ${
                  posterSize === '80mm' ? 'p-2' : 'p-4'
                }`}
              >
                <img
                  src={activeQrSrc}
                  alt="Whish Money QR"
                  className={`object-contain block mx-auto ${
                    posterSize === '80mm'
                      ? 'h-44 w-44'
                      : posterSize === 'A5'
                      ? 'h-56 w-56'
                      : 'h-64 w-64'
                  }`}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-6 text-xs text-amber-900">
                {isAr
                  ? 'أضف صورة QR أو رقم Whish من الإعدادات أولاً.'
                  : 'Add a Whish QR image or account number in Settings first.'}
              </div>
            )}

            {/* Account Info */}
            <div className="w-full space-y-1.5 border-t border-slate-200 pt-3">
              {displayName && (
                <div
                  className={`font-bold text-slate-900 ${
                    posterSize === '80mm' ? 'text-xs' : 'text-base'
                  }`}
                >
                  {displayName}
                </div>
              )}
              {cleanNumber && (
                <div
                  className={`font-mono font-extrabold text-rose-700 tracking-wide ${
                    posterSize === '80mm' ? 'text-xs' : 'text-lg'
                  }`}
                  dir="ltr"
                >
                  {cleanNumber}
                </div>
              )}
            </div>

            {/* Steps */}
            <div
              className={`w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-slate-700 ${
                posterSize === '80mm' ? 'text-[10px]' : 'text-xs'
              }`}
            >
              {isAr ? (
                <div className="space-y-0.5 font-medium">
                  <div>1. افتح تطبيق Whish Money واضغط Scan / مسح</div>
                  <div>2. صوّر هذا الرمز وأدخل قيمة الفاتورة</div>
                  <div>3. أكّد التحويل وأظهر إشعار الدفع للكاشير</div>
                </div>
              ) : (
                <div className="space-y-0.5 font-medium">
                  <div>1. Open Whish Money and tap Scan</div>
                  <div>2. Scan this QR and enter the invoice total</div>
                  <div>3. Confirm transfer and show the receipt</div>
                </div>
              )}
            </div>

            <div className="text-[11px] font-medium text-slate-500">
              {storePhone ? `${storePhone} · ` : ''}
              {isAr ? 'شكراً لتسوقكم معنا' : 'Thank you for shopping with us'}
            </div>
          </div>

          {/* Honest Reality Notice (not printed) */}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50/90 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <p>
              {isAr ? (
                <>
                  <strong>ملاحظة مهمة حول الإشعار التلقائي:</strong> رمز QR الثابت المطبوع على الورقة يحوّل المبلغ مباشرة إلى تطبيق <strong>Whish Money</strong> على هاتفك، ولا يرسل إشعاراً تلقائياً إلى شاشة الكاشير إلا عند ربط <strong>حساب Whish التجاري (Merchant API)</strong>. حالياً، بعد أن يظهر إشعار التحويل في تطبيق Whish على هاتفك اضغط زر <strong>«تم استلام الدفع»</strong> لإصدار الفاتورة فوراً.
                </>
              ) : (
                <>
                  <strong>Important note on automatic payment alerts:</strong> A static printed Whish QR sends funds directly to your <strong>Whish Money</strong> phone app and cannot notify this POS automatically without an official <strong>Whish Money Business (Merchant API)</strong> webhook integration. Once you receive the Whish notification on your phone, tap <strong>"Payment received"</strong> to issue the invoice.
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
