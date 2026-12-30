import React, { useEffect, useRef, useState } from 'react';
import { Check, Info, Printer, QrCode, Trash2, Upload, Wallet } from 'lucide-react';
import type { AppSettings } from '../types';
import { generateWhishQrFromText, optimizeWhishQrImage } from '../utils/whishQr';
import { WhishPrintModal } from './WhishPrintModal';

interface WhishSettingsCardProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => void;
}

export const WhishSettingsCard: React.FC<WhishSettingsCardProps> = ({
  settings,
  onSaveSettings,
}) => {
  const isAr = (settings.language || 'ar') === 'ar';
  const [accountName, setAccountName] = useState(settings.whishAccountName || '');
  const [accountNumber, setAccountNumber] = useState(settings.whishAccountNumber || '');
  const [qrImage, setQrImage] = useState(settings.whishQrImage || '');
  const [previewGenerated, setPreviewGenerated] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [savedFlag, setSavedFlag] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAccountName(settings.whishAccountName || '');
    setAccountNumber(settings.whishAccountNumber || '');
    setQrImage(settings.whishQrImage || '');
  }, [settings.whishAccountName, settings.whishAccountNumber, settings.whishQrImage]);

  useEffect(() => {
    if (qrImage || !accountNumber.trim()) {
      setPreviewGenerated('');
      return;
    }
    let active = true;
    void generateWhishQrFromText(accountNumber).then((url) => {
      if (active) setPreviewGenerated(url);
    });
    return () => {
      active = false;
    };
  }, [qrImage, accountNumber]);

  const handleUploadQr = async (file: File) => {
    setUploadError('');
    if (!file.type.startsWith('image/')) {
      setUploadError(isAr ? 'يرجى اختيار ملف صورة صالح.' : 'Please choose a valid image file.');
      return;
    }
    try {
      const optimized = await optimizeWhishQrImage(file);
      setQrImage(optimized);
      onSaveSettings({
        ...settings,
        whishAccountName: accountName.trim(),
        whishAccountNumber: accountNumber.trim(),
        whishQrImage: optimized,
      });
      setSavedFlag(true);
      window.setTimeout(() => setSavedFlag(false), 2000);
    } catch {
      setUploadError(
        isAr ? 'تعذرت قراءة الصورة. جرّب صورة أوضح.' : 'Could not read image. Try another file.'
      );
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...settings,
      whishAccountName: accountName.trim(),
      whishAccountNumber: accountNumber.trim(),
      whishQrImage: qrImage,
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2200);
  };

  const handleRemoveQr = () => {
    setQrImage('');
    onSaveSettings({
      ...settings,
      whishAccountName: accountName.trim(),
      whishAccountNumber: accountNumber.trim(),
      whishQrImage: '',
    });
  };

  const activePreview = qrImage || previewGenerated;

  return (
    <form
      onSubmit={handleSave}
      className="rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-white dark:bg-[#121A24] p-5 space-y-4"
    >
      <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <Wallet className="h-4 w-4 text-rose-600 dark:text-rose-400" />
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
          {isAr ? 'إعدادات الدفع عبر Whish Money ورمز QR' : 'Whish Money Account & QR Code'}
        </h2>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        {isAr
          ? 'ارفع صورة رمز QR من تطبيق Whish Money أو أدخل رقم حساب Whish، وسيظهر تلقائياً عند الضغط على زر دفع Whish في صفحة الكاشير.'
          : 'Upload your Whish Money QR screenshot or enter your Whish account number. It will appear automatically when clicking Whish payment on the POS screen.'}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
        <div className="md:col-span-2 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'اسم حساب Whish (اختياري)' : 'Whish Account Name (optional)'}
            </label>
            <input
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder={settings.storeName || (isAr ? 'اسم المتجر أو صاحب الحساب' : 'Store or owner name')}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-rose-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? 'رقم حساب Whish أو رابط الدفع (اختياري)' : 'Whish Number / Payment Link (optional)'}
            </label>
            <input
              type="text"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder={isAr ? 'مثال: 70123456 أو رابط Whish' : 'e.g. 70123456 or Whish link'}
              dir="ltr"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-rose-500"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {isAr
                ? 'إذا لم ترفع صورة QR، سيولّد التطبيق رمز QR تلقائياً من الرقم أو الرابط أعلاه.'
                : 'If no QR image is uploaded, a QR code is generated automatically from the number or link above.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>
                {qrImage
                  ? isAr
                    ? 'تغيير صورة QR Whish'
                    : 'Replace Whish QR image'
                  : isAr
                  ? 'رفع صورة رمز QR من Whish'
                  : 'Upload Whish QR image'}
              </span>
            </button>

            {activePreview && (
              <button
                type="button"
                onClick={() => setPrintOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{isAr ? 'طباعة ورقة QR للمحل' : 'Print Counter QR Sheet'}</span>
              </button>
            )}

            {qrImage && (
              <button
                type="button"
                onClick={handleRemoveQr}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isAr ? 'حذف الصورة' : 'Remove image'}</span>
              </button>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadQr(file);
                e.target.value = '';
              }}
            />
          </div>

          {uploadError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{uploadError}</p>
          )}
        </div>

        {/* Live QR Preview */}
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 min-h-[190px]">
          {activePreview ? (
            <>
              <div className="rounded-xl bg-white p-2 border border-slate-200 shadow-sm">
                <img
                  src={activePreview}
                  alt="Whish QR Preview"
                  className="h-36 w-36 object-contain block"
                />
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {qrImage
                  ? isAr
                    ? 'صورة QR المرفوعة'
                    : 'Uploaded QR image'
                  : isAr
                  ? 'QR مولّد تلقائياً من الرقم'
                  : 'Auto-generated from number'}
              </span>
            </>
          ) : (
            <div className="text-center space-y-1.5 text-slate-400 dark:text-slate-500">
              <QrCode className="h-10 w-10 mx-auto opacity-60" />
              <div className="text-xs">
                {isAr ? 'لم يتم إضافة رمز QR بعد' : 'No QR added yet'}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-900/50 px-3 py-2.5 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>
          {isAr
            ? 'عند مسح الزبون لورقة الـ QR يصل إشعار التحويل مباشرة إلى تطبيق Whish Money على هاتفك. للظهور التلقائي الفوري على شاشة الكاشير يلزم ربط حساب Whish التجاري (Merchant API) مع رابط Webhook.'
            : 'Scanning the printed QR notifies your Whish Money phone app directly. Automatic on-screen POS confirmation requires an official Whish Money Business (Merchant API) webhook.'}
        </span>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-3">
        {savedFlag && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" />
            <span>{isAr ? 'تم حفظ بيانات Whish' : 'Whish settings saved'}</span>
          </span>
        )}
        <button
          type="submit"
          className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
        >
          {isAr ? 'حفظ بيانات Whish' : 'Save Whish settings'}
        </button>
      </div>

      <WhishPrintModal
        isOpen={printOpen}
        language={settings.language || 'ar'}
        storeName={settings.storeName}
        storePhone={settings.storePhone}
        accountName={accountName}
        accountNumber={accountNumber}
        qrImage={qrImage}
        onClose={() => setPrintOpen(false)}
      />
    </form>
  );
};
