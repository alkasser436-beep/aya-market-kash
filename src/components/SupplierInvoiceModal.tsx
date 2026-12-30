import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Currency,
  SupplierInvoice,
  SupplierInvoiceItem,
  VisionInvoiceResult,
} from '../types';
import { apiUrl } from '../utils/apiBase';
import { formatLbp, formatUsd, roundLbp, toLbp, toUsd } from '../utils/currency';
import { getTodayIsoDate, prepareInvoiceImage } from '../utils/invoiceImage';

interface SupplierInvoiceModalProps {
  isOpen: boolean;
  supplierName: string;
  initialMode: 'manual' | 'photo';
  editingInvoice: SupplierInvoice | null;
  settings: AppSettings;
  isOnline: boolean;
  onClose: () => void;
  onSave: (invoice: SupplierInvoice) => Promise<void>;
}

interface EditableRow {
  id: string;
  name: string;
  unitPrice: string;
  quantity: string;
  total: string;
  manualTotal?: boolean;
}

function makeEmptyRow(): EditableRow {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    unitPrice: '',
    quantity: '1',
    total: '',
  };
}

function formatNumInput(n: number, currency: Currency): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  if (currency === 'LBP') return String(Math.round(n));
  return String(Math.round(n * 1000) / 1000);
}

export const SupplierInvoiceModal: React.FC<SupplierInvoiceModalProps> = ({
  isOpen,
  supplierName,
  initialMode,
  editingInvoice,
  settings,
  isOnline,
  onClose,
  onSave,
}) => {
  const isAr = (settings.language || 'ar') === 'ar';

  const [mode, setMode] = useState<'manual' | 'photo'>(initialMode);
  const [date, setDate] = useState<string>(getTodayIsoDate());
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<EditableRow[]>([makeEmptyRow()]);
  const [saving, setSaving] = useState(false);

  // Camera & AI OCR states
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [capturedPreview, setCapturedPreview] = useState<string>('');
  const [showRefImage, setShowRefImage] = useState(true);
  const [reportedTotal, setReportedTotal] = useState<number>(0);
  const [formError, setFormError] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    setFormError('');
    setScanError('');
    setCameraError('');
    setCapturedPreview('');
    setReportedTotal(0);
    setShowRefImage(true);

    if (editingInvoice) {
      setMode('manual');
      setDate(editingInvoice.date || getTodayIsoDate());
      setInvoiceNumber(editingInvoice.invoiceNumber || '');
      setCurrency(editingInvoice.currency);
      setNote(editingInvoice.note || '');
      setRows(
        editingInvoice.items.length > 0
          ? editingInvoice.items.map((it) => ({
              id: it.id || `row_${Math.random().toString(36).slice(2, 7)}`,
              name: it.name,
              unitPrice: formatNumInput(it.unitPrice, editingInvoice.currency),
              quantity: String(it.quantity),
              total: formatNumInput(it.total, editingInvoice.currency),
            }))
          : [makeEmptyRow()]
      );
    } else {
      setMode(initialMode);
      setDate(getTodayIsoDate());
      setInvoiceNumber('');
      setCurrency('USD');
      setNote('');
      setRows([makeEmptyRow()]);
    }

    return () => {
      stopCamera();
    };
  }, [isOpen, editingInvoice, initialMode]);

  const startCamera = async () => {
    setCameraError('');
    setScanError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        isAr
          ? 'الكاميرا غير مدعومة هنا — استخدم زر رفع صورة أو كاميرا الهاتف.'
          : 'Camera unavailable here — use upload / phone camera instead.'
      );
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch {
      setCameraError(
        isAr
          ? 'تعذر فتح الكاميرا. اسمح بالوصول للكاميرا أو استخدم زر رفع صورة الفاتورة.'
          : 'Could not open camera. Allow camera permission or upload an invoice image.'
      );
    }
  };

  const analyzeInvoiceImage = async (dataUrl: string, mimeType: string) => {
    if (!isOnline) {
      setScanError(
        isAr
          ? 'قراءة الفواتير بالصورة تتطلب اتصالاً بالإنترنت. يمكنك إدخال البيانات يدوياً الآن.'
          : 'AI invoice reading requires internet. You can enter the rows manually.'
      );
      return;
    }
    setScanning(true);
    setScanError('');
    try {
      const res = await fetch(apiUrl('/api/vision/scan-invoice'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });
      const payload = (await res.json()) as Partial<VisionInvoiceResult> & { error?: string };
      if (!res.ok) {
        throw new Error(
          payload.error ||
            (isAr ? 'تعذر قراءة صورة الفاتورة.' : 'Could not read the invoice photo.')
        );
      }

      const detectedCurrency: Currency = payload.currency === 'LBP' ? 'LBP' : 'USD';
      setCurrency(detectedCurrency);
      if (payload.invoiceDate) setDate(payload.invoiceDate);
      if (payload.invoiceNumber) setInvoiceNumber(payload.invoiceNumber);
      setReportedTotal(Number(payload.reportedTotal) || 0);

      const items = Array.isArray(payload.items) ? payload.items : [];
      if (items.length === 0) {
        setScanError(
          isAr
            ? 'لم نجد صفوف مواد واضحة في الصورة. جرّب تصوير الفاتورة بإضاءة أفضل ومن زاوية مباشرة، أو أدخل المواد يدوياً.'
            : 'No clear line items detected. Try a brighter, straight-on photo or enter items manually.'
        );
        return;
      }

      setRows(
        items.map((it, idx) => ({
          id: `ai_${Date.now()}_${idx}`,
          name: it.name || '',
          unitPrice: formatNumInput(Number(it.unitPrice) || 0, detectedCurrency),
          quantity: String(Number(it.quantity) || 1),
          total: formatNumInput(Number(it.total) || 0, detectedCurrency),
        }))
      );
      setShowRefImage(true);
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : isAr
          ? 'حدث خطأ أثناء تحليل الفاتورة.'
          : 'Error analyzing invoice.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();

    try {
      const prepared = await prepareInvoiceImage(canvas);
      setCapturedPreview(prepared.dataUrl);
      await analyzeInvoiceImage(prepared.dataUrl, prepared.mimeType);
    } catch {
      setScanError(isAr ? 'تعذر تجهيز الصورة.' : 'Could not prepare image.');
    }
  };

  const handleFileChange = async (file: File) => {
    stopCamera();
    try {
      const prepared = await prepareInvoiceImage(file);
      setCapturedPreview(prepared.dataUrl);
      await analyzeInvoiceImage(prepared.dataUrl, prepared.mimeType);
    } catch {
      setScanError(
        isAr ? 'تعذر قراءة ملف الصورة المختار.' : 'Could not read selected image file.'
      );
    }
  };

  const updateRow = (id: string, field: keyof EditableRow, value: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next: EditableRow = { ...row, [field]: value };
        if (field === 'unitPrice' || field === 'quantity') {
          const p = Number(next.unitPrice) || 0;
          const q = Number(next.quantity) || 0;
          const rawTotal = p * q;
          next.manualTotal = false;
          next.total =
            rawTotal > 0
              ? currency === 'LBP'
                ? String(Math.round(rawTotal))
                : String(Math.round(rawTotal * 100) / 100)
              : '';
        } else if (field === 'total') {
          next.manualTotal = true;
        }
        return next;
      })
    );
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== id)));
  };

  const computedTotal = useMemo(() => {
    const sum = rows.reduce((acc, row) => {
      const t = Number(row.total);
      if (Number.isFinite(t) && t > 0) return acc + t;
      const p = Number(row.unitPrice) || 0;
      const q = Number(row.quantity) || 0;
      return acc + p * q;
    }, 0);
    return currency === 'LBP' ? Math.round(sum) : Math.round(sum * 100) / 100;
  }, [rows, currency]);

  const equivalentUsd =
    currency === 'USD'
      ? computedTotal
      : Math.round(toUsd(computedTotal, 'LBP', settings.exchangeRate) * 100) / 100;
  const equivalentLbp =
    currency === 'LBP'
      ? Math.round(computedTotal)
      : roundLbp(toLbp(computedTotal, 'USD', settings.exchangeRate), settings.lbpRounding);

  const mismatchDetected = useMemo(() => {
    if (!reportedTotal || reportedTotal <= 0 || computedTotal <= 0) return false;
    const tol = currency === 'LBP' ? Math.max(1000, computedTotal * 0.01) : Math.max(0.05, computedTotal * 0.01);
    return Math.abs(reportedTotal - computedTotal) > tol;
  }, [reportedTotal, computedTotal, currency]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const validItems: SupplierInvoiceItem[] = rows
      .map((row) => {
        const name = row.name.trim();
        const quantity = Math.max(0, Number(row.quantity) || 0);
        let unitPrice = Math.max(0, Number(row.unitPrice) || 0);
        let total = Math.max(0, Number(row.total) || 0);
        if (!name && unitPrice <= 0 && total <= 0) return null;
        const finalQty = quantity > 0 ? Math.round(quantity * 1000) / 1000 : 1;
        if (total <= 0 && unitPrice > 0) total = unitPrice * finalQty;
        if (unitPrice <= 0 && total > 0) unitPrice = total / finalQty;
        return {
          id: row.id,
          name: name || (isAr ? 'مادة غير مسماة' : 'Unnamed item'),
          unitPrice: currency === 'LBP' ? Math.round(unitPrice) : Math.round(unitPrice * 1000) / 1000,
          quantity: finalQty,
          total: currency === 'LBP' ? Math.round(total) : Math.round(total * 100) / 100,
        };
      })
      .filter((it): it is SupplierInvoiceItem => it !== null);

    if (validItems.length === 0) {
      setFormError(
        isAr
          ? 'يرجى إضافة مادة واحدة على الأقل إلى جدول الفاتورة قبل الحفظ.'
          : 'Please add at least one item row before saving.'
      );
      return;
    }

    const totalAmountRaw = validItems.reduce((sum, it) => sum + it.total, 0);
    const totalAmount =
      currency === 'LBP' ? Math.round(totalAmountRaw) : Math.round(totalAmountRaw * 100) / 100;
    const totalUsd =
      currency === 'USD'
        ? totalAmount
        : Math.round(toUsd(totalAmount, 'LBP', settings.exchangeRate) * 100) / 100;
    const totalLbp =
      currency === 'LBP'
        ? Math.round(totalAmount)
        : roundLbp(toLbp(totalAmount, 'USD', settings.exchangeRate), settings.lbpRounding);

    const now = Date.now();
    const invoice: SupplierInvoice = {
      id: editingInvoice?.id || `sinv_${now}_${Math.random().toString(36).slice(2, 6)}`,
      invoiceNumber: invoiceNumber.trim() || undefined,
      date: date || getTodayIsoDate(),
      currency,
      items: validItems,
      totalAmount,
      totalUsd,
      totalLbp,
      exchangeRate: editingInvoice?.exchangeRate || settings.exchangeRate,
      note: note.trim() || undefined,
      createdAt: editingInvoice?.createdAt || now,
    };

    setSaving(true);
    try {
      await onSave(invoice);
      stopCamera();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[94vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {editingInvoice
                ? isAr
                  ? `تعديل فاتورة — ${supplierName}`
                  : `Edit Invoice — ${supplierName}`
                : isAr
                ? `إدخال فاتورة جديدة — ${supplierName}`
                : `New Invoice — ${supplierName}`}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isAr
                ? 'أدخل الفاتورة كتابةً أو صوّرها لتحويلها تلقائياً إلى جدول (المادة، السعر، الكمية، المجموع)'
                : 'Enter rows manually or capture/upload an invoice photo to extract the table automatically'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-900/40">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => {
                setMode('photo');
              }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'photo'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{isAr ? 'تصوير / رفع صورة الفاتورة' : 'Photo / AI Scan'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setMode('manual');
              }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'manual'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'إدخال كتابةً' : 'Manual Entry'}</span>
            </button>
          </div>

          {capturedPreview && (
            <button
              type="button"
              onClick={() => setShowRefImage((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {showRefImage ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>
                {showRefImage
                  ? isAr
                    ? 'إخفاء صورة الفاتورة'
                    : 'Hide Photo'
                  : isAr
                  ? 'عرض صورة الفاتورة'
                  : 'Show Photo'}
              </span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Photo / AI Scan Zone */}
            {mode === 'photo' && (
              <div className="rounded-xl border border-teal-600/30 bg-teal-50/40 dark:bg-teal-950/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => void startCamera()}
                    className="flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    <span>{isAr ? 'فتح الكاميرا وتصوير الفاتورة' : 'Open Camera'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-2 rounded-lg border border-teal-700/40 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{isAr ? 'رفع صورة / كاميرا الهاتف' : 'Upload / Phone Camera'}</span>
                  </button>
                  {capturedPreview && !scanning && (
                    <button
                      type="button"
                      onClick={() => void analyzeInvoiceImage(capturedPreview, 'image/jpeg')}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{isAr ? 'إعادة قراءة الصورة' : 'Re-scan Image'}</span>
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileChange(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                {cameraActive && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-black max-w-xl mx-auto">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full max-h-80 object-contain bg-black"
                    />
                    <div className="p-3 bg-slate-900/90 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleCaptureFrame()}
                        className="flex items-center gap-2 rounded-lg bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-500 cursor-pointer"
                      >
                        <Camera className="h-4 w-4" />
                        <span>{isAr ? 'التقاط وتحويل إلى جدول' : 'Capture & Convert'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                      >
                        {isAr ? 'إغلاق الكاميرا' : 'Close'}
                      </button>
                    </div>
                  </div>
                )}

                {scanning && (
                  <div className="flex items-center gap-2.5 rounded-lg bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 px-4 py-3 text-xs font-semibold text-teal-800 dark:text-teal-300">
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    <span>
                      {isAr
                        ? 'جاري قراءة الفاتورة بدقة عالية وتحويلها إلى جدول (المادة، السعر، الكمية، المجموع)...'
                        : 'Reading invoice and converting to table (Item, Price, Qty, Total)...'}
                    </span>
                  </div>
                )}

                {cameraError && (
                  <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-800 rounded-lg px-3 py-2">
                    {cameraError}
                  </div>
                )}

                {scanError && (
                  <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-300/60 dark:border-red-800 rounded-lg px-3 py-2">
                    {scanError}
                  </div>
                )}

                {!capturedPreview && !cameraActive && !scanning && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    {isAr
                      ? 'نصيحة لأدق قراءة: ضع الفاتورة على سطح مستوٍ بإضاءة جيدة وصوّرها كاملة بشكل مستقيم ليُقرأ كل سطر ومجموع تلقائياً.'
                      : 'Tip for best accuracy: lay the invoice flat in bright light and shoot straight-on so every row and total reads cleanly.'}
                  </p>
                )}
              </div>
            )}

            {/* Invoice Metadata Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'تاريخ الفاتورة *' : 'Invoice Date *'}
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'رقم الفاتورة (اختياري)' : 'Invoice # (optional)'}
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder={isAr ? 'مثال: 10452' : 'e.g. 10452'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'عملة الفاتورة' : 'Currency'}
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setCurrency('USD')}
                    className={`rounded-md py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      currency === 'USD'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    USD ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrency('LBP')}
                    className={`rounded-md py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      currency === 'LBP'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    LBP (ل.ل)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={isAr ? 'مثال: تسليم الصباح' : 'Optional note'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            {mismatchDetected && (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-400/70 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div>
                  {isAr ? (
                    <>
                      مجموع الجدول الحالي{' '}
                      <strong className="font-mono tabular-nums" dir="ltr">
                        {currency === 'USD'
                          ? formatUsd(computedTotal)
                          : formatLbp(computedTotal, 1, 'ar')}
                      </strong>{' '}
                      يختلف عن المجموع المكتوب على الفاتورة{' '}
                      <strong className="font-mono tabular-nums" dir="ltr">
                        {currency === 'USD'
                          ? formatUsd(reportedTotal)
                          : formatLbp(reportedTotal, 1, 'ar')}
                      </strong>
                      . يرجى مراجعة الأسطر للتأكد (قد يوجد خصم أو ضريبة أو رقم يحتاج تعديل).
                    </>
                  ) : (
                    <>
                      Table sum ({currency === 'USD' ? formatUsd(computedTotal) : formatLbp(computedTotal, 1, 'en')}) differs from the printed invoice total ({currency === 'USD' ? formatUsd(reportedTotal) : formatLbp(reportedTotal, 1, 'en')}). Please verify the rows (discount, tax, or a digit correction).
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Split view: Optional Reference Image + Editable Items Table */}
            <div className={`grid grid-cols-1 gap-4 ${capturedPreview && showRefImage ? 'lg:grid-cols-12' : ''}`}>
              {capturedPreview && showRefImage && (
                <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-2 flex flex-col gap-2">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-1">
                    {isAr ? 'صورة الفاتورة للمراجعة السريعة' : 'Captured Invoice Reference'}
                  </div>
                  <img
                    src={capturedPreview}
                    alt="Invoice preview"
                    className="w-full max-h-[420px] object-contain rounded-lg bg-white border border-slate-200 dark:border-slate-700"
                  />
                </div>
              )}

              <div className={capturedPreview && showRefImage ? 'lg:col-span-8 space-y-2' : 'space-y-2'}>
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
                      <tr>
                        <th className="py-2.5 px-2 text-center w-9 font-semibold">#</th>
                        <th className="py-2.5 px-2 text-start font-semibold min-w-[180px]">
                          {isAr ? 'المادة' : 'Item'}
                        </th>
                        <th className="py-2.5 px-2 text-start font-semibold w-28">
                          {isAr ? `السعر (${currency === 'USD' ? '$' : 'ل.ل'})` : `Price (${currency})`}
                        </th>
                        <th className="py-2.5 px-2 text-start font-semibold w-24">
                          {isAr ? 'الكمية' : 'Qty'}
                        </th>
                        <th className="py-2.5 px-2 text-start font-semibold w-28">
                          {isAr ? `المجموع (${currency === 'USD' ? '$' : 'ل.ل'})` : `Total (${currency})`}
                        </th>
                        <th className="py-2.5 px-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map((row, idx) => (
                        <tr key={row.id} className="bg-white dark:bg-[#121A24]">
                          <td className="py-1.5 px-2 text-center font-mono text-[11px] text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-1.5">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) => updateRow(row.id, 'name', e.target.value)}
                              placeholder={isAr ? 'اسم المادة...' : 'Item name...'}
                              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                            />
                          </td>
                          <td className="py-1.5 px-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              value={row.unitPrice}
                              onChange={(e) => updateRow(row.id, 'unitPrice', e.target.value)}
                              placeholder="0"
                              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                              dir="ltr"
                            />
                          </td>
                          <td className="py-1.5 px-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              value={row.quantity}
                              onChange={(e) => updateRow(row.id, 'quantity', e.target.value)}
                              placeholder="1"
                              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                              dir="ltr"
                            />
                          </td>
                          <td className="py-1.5 px-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              value={row.total}
                              onChange={(e) => updateRow(row.id, 'total', e.target.value)}
                              placeholder="0"
                              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-2 py-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                              dir="ltr"
                            />
                          </td>
                          <td className="py-1.5 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(row.id)}
                              className="rounded p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              aria-label={isAr ? 'حذف السطر' : 'Remove row'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRows((prev) => [...prev, makeEmptyRow()])}
                    className="flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isAr ? 'إضافة سطر مادة' : 'Add Item Row'}</span>
                  </button>

                  <div className="text-end space-y-0.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr ? 'مجموع الفاتورة النهائي' : 'Invoice Total'}
                    </div>
                    <div className="flex items-center gap-3 justify-end">
                      <span className="font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400 tabular-nums" dir="ltr">
                        {formatUsd(equivalentUsd)}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums" dir="ltr">
                        {formatLbp(equivalentLbp, 1, isAr ? 'ar' : 'en')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {formError && (
              <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 shrink-0">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving || scanning}
              className="flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              <span>
                {editingInvoice
                  ? isAr
                    ? 'حفظ تعديلات الفاتورة'
                    : 'Save Changes'
                  : isAr
                  ? 'حفظ الفاتورة'
                  : 'Save Invoice'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
