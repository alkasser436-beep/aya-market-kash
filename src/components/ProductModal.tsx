import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanLine,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  type AppSettings,
  type BarcodeFormat,
  type Currency,
  type PendingScan,
  type Product,
  type VisionProductResult,
} from '../types';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import { generateUniqueBarcode } from '../utils/barcode';
import { BarcodeSvg } from './BarcodeSvg';

interface ProductModalProps {
  isOpen: boolean;
  editingProduct: Product | null;
  existingBarcodes: Set<string>;
  prefill?: { barcode?: string; name?: string } | null;
  initialPendingScan?: PendingScan | null;
  initialOpenVision?: boolean;
  settings: AppSettings;
  isOnline: boolean;
  onClose: () => void;
  onSave: (product: Product, resolvedPendingScanId?: string) => Promise<void>;
  onSavePendingScan: (imageBase64: string, mimeType: string, note?: string) => Promise<void>;
}

function compressImageDataUrl(dataUrl: string, maxDim: number = 1024): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.84);
        resolve({ base64: compressed, mimeType: 'image/jpeg' });
        return;
      }
      resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  editingProduct,
  existingBarcodes,
  prefill,
  initialPendingScan,
  initialOpenVision = false,
  settings,
  isOnline,
  onClose,
  onSave,
  onSavePendingScan,
}) => {
  const [name, setName] = useState('');
  const [flavor, setFlavor] = useState('');
  const [size, setSize] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormat>(
    settings.labelSettings?.barcodeFormat || 'EAN13'
  );
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [stock, setStock] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [costCurrency, setCostCurrency] = useState<Currency>('USD');
  const [salePrice, setSalePrice] = useState('');
  const [saleCurrency, setSaleCurrency] = useState<Currency>('USD');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Vision scanner state
  const [showVision, setShowVision] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('image/jpeg');
  const [analyzing, setAnalyzing] = useState(false);
  const [visionError, setVisionError] = useState('');
  const [visionSuccess, setVisionSuccess] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [savingOfflineQueue, setSavingOfflineQueue] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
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
    setVisionError('');
    setVisionSuccess('');
    setCameraError('');
    setQueuedNotice(false);
    setPreviewDataUrl(null);
    stopCamera();

    if (editingProduct) {
      setName(editingProduct.name);
      setFlavor(editingProduct.flavor);
      setSize(editingProduct.size);
      setBarcode(editingProduct.barcode);
      setCategory(editingProduct.category || PRODUCT_CATEGORIES[0]);
      setStock(String(editingProduct.stock));
      setCostPrice(editingProduct.costPrice > 0 ? String(editingProduct.costPrice) : '');
      setCostCurrency(editingProduct.costCurrency);
      setSalePrice(editingProduct.salePrice > 0 ? String(editingProduct.salePrice) : '');
      setSaleCurrency(editingProduct.saleCurrency);
      setShowVision(false);
    } else {
      setName(prefill?.name || '');
      setFlavor('');
      setSize('');
      setBarcode(prefill?.barcode || '');
      setCategory(PRODUCT_CATEGORIES[0]);
      setStock('');
      setCostPrice('');
      setCostCurrency('USD');
      setSalePrice('');
      setSaleCurrency('USD');
      setShowVision(initialOpenVision || Boolean(initialPendingScan));
    }

    const focusTimer = window.setTimeout(() => {
      if (editingProduct) {
        stockInputRef.current?.focus();
      } else if (!initialOpenVision && !initialPendingScan) {
        nameInputRef.current?.focus();
      }
    }, 80);

    return () => {
      window.clearTimeout(focusTimer);
      stopCamera();
    };
  }, [isOpen, editingProduct, prefill, initialPendingScan, initialOpenVision]);

  // If opened from a queued offline image, auto-load & analyze when online
  useEffect(() => {
    if (!isOpen || !initialPendingScan) return;
    setPreviewDataUrl(initialPendingScan.imageBase64);
    setPreviewMime(initialPendingScan.mimeType || 'image/jpeg');
    if (isOnline) {
      void analyzeImage(initialPendingScan.imageBase64, initialPendingScan.mimeType || 'image/jpeg');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPendingScan]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const startCamera = async () => {
    setCameraError('');
    setVisionError('');
    setQueuedNotice(false);
    setPreviewDataUrl(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('الكاميرا غير مدعومة في هذا المتصفح. يمكنك رفع صورة من جهازك.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 30);
    } catch {
      setCameraError('تعذر الوصول إلى الكاميرا. يرجى السماح بالصلاحية من المتصفح أو رفع صورة من الجهاز.');
      setCameraActive(false);
    }
  };

  const captureSnapshot = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const vw = video.videoWidth || 1024;
    const vh = video.videoHeight || 768;
    const scale = Math.min(1, 1024 / Math.max(vw, vh));
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    setPreviewDataUrl(dataUrl);
    setPreviewMime('image/jpeg');
    if (isOnline) {
      await analyzeImage(dataUrl, 'image/jpeg');
    } else {
      setVisionError('أنت غير متصل بالإنترنت حالياً. يمكنك حفظ الصورة لتحليلها لاحقاً أو إدخال البيانات يدوياً.');
    }
  };

  const handleFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setVisionError('يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP).');
      return;
    }
    setVisionError('');
    setVisionSuccess('');
    setQueuedNotice(false);
    stopCamera();

    const reader = new FileReader();
    reader.onload = async () => {
      const rawUrl = String(reader.result || '');
      const { base64, mimeType } = await compressImageDataUrl(rawUrl, 1024);
      setPreviewDataUrl(base64);
      setPreviewMime(mimeType);
      if (isOnline) {
        await analyzeImage(base64, mimeType);
      } else {
        setVisionError('أنت غير متصل بالإنترنت حالياً. يمكنك حفظ الصورة للتحليل لاحقاً عند عودة الاتصال.');
      }
    };
    reader.readAsDataURL(file);
  };

  const analyzeImage = async (dataUrl: string, mimeType: string) => {
    setAnalyzing(true);
    setVisionError('');
    setVisionSuccess('');
    setQueuedNotice(false);

    try {
      const res = await fetch('/api/vision/scan-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });

      const payload = (await res.json()) as Partial<VisionProductResult> & { error?: string };

      if (!res.ok) {
        setVisionError(payload.error || 'تعذر تحليل الصورة. يمكنك إدخال البيانات يدوياً أو إعادة المحاولة.');
        return;
      }

      if (payload.name) setName(payload.name);
      if (payload.flavor !== undefined) setFlavor(payload.flavor);
      if (payload.size !== undefined) setSize(payload.size);
      if (payload.barcode) setBarcode(payload.barcode);
      if (payload.category) setCategory(payload.category);

      const parts = [
        payload.name ? `المنتج: ${payload.name}` : '',
        payload.flavor ? `النكهة: ${payload.flavor}` : '',
        payload.size ? `الحجم: ${payload.size}` : '',
        payload.barcode ? `الباركود: ${payload.barcode}` : '',
      ].filter(Boolean);

      setVisionSuccess(
        parts.length > 0
          ? `تمت قراءة العبوة بنجاح (${parts.join(' · ')}). أكمل الكمية والسعر ثم اضغط Enter.`
          : 'تم تحليل الصورة. يرجى مراجعة الحقول وإكمال الكمية والسعر.'
      );

      // Move cursor directly to stock quantity field for rapid data entry!
      window.setTimeout(() => {
        stockInputRef.current?.focus();
        stockInputRef.current?.select();
      }, 100);
    } catch {
      setVisionError(
        'تعذر الاتصال بخدمة تحليل الصور. يمكنك حفظ الصورة محلياً لتحليلها عند عودة الإنترنت أو الإدخال يدوياً.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleQueueOffline = async () => {
    if (!previewDataUrl) return;
    setSavingOfflineQueue(true);
    try {
      await onSavePendingScan(previewDataUrl, previewMime, name.trim() || undefined);
      setQueuedNotice(true);
    } finally {
      setSavingOfflineQueue(false);
    }
  };

  const saleNum = Math.max(0, Number(salePrice) || 0);
  const costNum = Math.max(0, Number(costPrice) || 0);
  const saleDual = getDualPrices(saleNum, saleCurrency, settings.exchangeRate, settings.lbpRounding);
  const costDual = getDualPrices(costNum, costCurrency, settings.exchangeRate, settings.lbpRounding);
  const unitProfitUsd = costNum > 0 ? saleDual.usd - costDual.usd : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('يرجى إدخال اسم المنتج.');
      nameInputRef.current?.focus();
      return;
    }

    if (saleNum <= 0) {
      setFormError('يرجى إدخال سعر بيع أكبر من صفر.');
      return;
    }

    const stockNum = Math.max(0, parseInt(stock, 10) || 0);
    const now = Date.now();
    const product: Product = {
      id: editingProduct?.id || `prod_${now}_${Math.random().toString(36).slice(2, 7)}`,
      barcode: barcode.trim(),
      name: cleanName,
      flavor: flavor.trim(),
      size: size.trim(),
      category: category.trim() || 'أخرى',
      stock: stockNum,
      costPrice: costNum,
      costCurrency,
      salePrice: saleNum,
      saleCurrency,
      createdAt: editingProduct?.createdAt || now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSave(product, initialPendingScan?.id);
      stopCamera();
      onClose();
    } catch {
      setFormError('حدث خطأ أثناء حفظ المنتج محلياً.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {editingProduct ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد'}
            </h2>
            {!editingProduct && (
              <button
                type="button"
                onClick={() => {
                  if (showVision) {
                    stopCamera();
                    setShowVision(false);
                  } else {
                    setShowVision(true);
                  }
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showVision
                    ? 'bg-teal-700 text-white'
                    : 'bg-teal-600/10 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300 hover:bg-teal-600/20'
                }`}
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>إدخال سريع بالصورة</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* AI Vision Scanner Section */}
          {showVision && (
            <div className="rounded-xl border border-dashed border-teal-600/50 dark:border-teal-500/40 bg-teal-50/30 dark:bg-teal-950/15 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    قراءة بيانات العبوة بالصورة
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    صوّر المنتج بالكاميرا أو ارفع صورة لاستخراج الاسم، النكهة، الحجم، والباركود تلقائياً.
                  </p>
                </div>

                {!isOnline && (
                  <span className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>بدون إنترنت</span>
                  </span>
                )}
              </div>

              {/* Camera Live Feed */}
              {cameraActive && (
                <div className="space-y-2">
                  <div className="relative overflow-hidden rounded-lg bg-black aspect-video max-h-64 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void captureSnapshot()}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                    >
                      <Camera className="h-4 w-4" />
                      <span>التقاط الصورة وتحليلها</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {/* Upload / Dropzone or Preview */}
              {!cameraActive && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFileSelected(file);
                  }}
                  className={`flex flex-col sm:flex-row items-center gap-4 rounded-lg border p-3.5 transition-colors ${
                    isDragging
                      ? 'border-teal-600 bg-teal-100/50 dark:bg-teal-900/30'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70'
                  }`}
                >
                  {previewDataUrl ? (
                    <img
                      src={previewDataUrl}
                      alt="معاينة صورة المنتج"
                      className="h-24 w-24 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : null}

                  <div className="flex-1 text-center sm:text-right space-y-2">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>التقاط بالكاميرا</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>رفع صورة (Drag & Drop)</span>
                      </button>

                      {previewDataUrl && isOnline && !analyzing && (
                        <button
                          type="button"
                          onClick={() => void analyzeImage(previewDataUrl, previewMime)}
                          className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
                        >
                          <ScanLine className="h-3.5 w-3.5" />
                          <span>إعادة التحليل</span>
                        </button>
                      )}
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileSelected(file);
                        e.target.value = '';
                      }}
                    />

                    {!previewDataUrl && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        اسحب صورة العبوة وأفلتها هنا (كيس شيبس، عصير، معلبات...) أو افتح الكاميرا.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Vision Status Messages */}
              {analyzing && (
                <div className="flex items-center gap-2 text-xs font-medium text-teal-800 dark:text-teal-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جاري تحليل صورة المنتج واستخراج البيانات...</span>
                </div>
              )}

              {cameraError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{cameraError}</p>
              )}

              {visionSuccess && (
                <div className="flex items-start gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{visionSuccess}</span>
                </div>
              )}

              {visionError && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{visionError}</p>
                  {previewDataUrl && !queuedNotice && !initialPendingScan && (
                    <button
                      type="button"
                      disabled={savingOfflineQueue}
                      onClick={() => void handleQueueOffline()}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      {savingOfflineQueue ? 'جاري الحفظ...' : 'حفظ الصورة للتحليل لاحقاً عند عودة الإنترنت'}
                    </button>
                  )}
                  {queuedNotice && (
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      تم حفظ الصورة في قائمة الانتظار (الإعدادات) لتحليلها لاحقاً عند توفر الإنترنت.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Main Product Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                اسم المنتج *
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: شيبس ماستر، عصير مراعي"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                النكهة / الطعمة
              </label>
              <input
                type="text"
                value={flavor}
                onChange={(e) => setFlavor(e.target.value)}
                placeholder="مثال: ملح وخل، مانجو، كامل الدسم"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                الحجم / الوزن
              </label>
              <input
                type="text"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="مثال: 150غ، 1 لتر، 330مل"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  رقم الباركود (امسحه بالقارئ أو ولّده تلقائياً)
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={barcodeFormat}
                    onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                    className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 outline-none"
                    aria-label="تنسيق الباركود"
                  >
                    <option value="EAN13">EAN-13</option>
                    <option value="CODE128">Code128</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setBarcode(generateUniqueBarcode(barcodeFormat, existingBarcodes))}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-600/40 bg-teal-600/10 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>توليد باركود تلقائي</span>
                  </button>
                </div>
              </div>
              <input
                data-barcode-input="true"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="5283001001012"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400 tabular-nums"
                dir="ltr"
              />
              {barcode.trim().length >= 4 && (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2.5">
                  <BarcodeSvg
                    value={barcode.trim()}
                    format={barcodeFormat}
                    height={36}
                    width={1.5}
                    fontSize={11}
                    margin={2}
                  />
                  <span className="text-[11px] text-slate-500 text-left leading-snug">
                    جاهز للمسح
                    <br />
                    والطباعة
                  </span>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                التصنيف
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              >
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                {!PRODUCT_CATEGORIES.includes(category as typeof PRODUCT_CATEGORIES[number]) && (
                  <option value={category}>{category}</option>
                )}
              </select>
            </div>
          </div>

          {/* Ready-to-type Stock & Dual Currency Pricing */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-teal-800 dark:text-teal-300 mb-1">
                الكمية المتوفرة (المخزون)
              </label>
              <input
                ref={stockInputRef}
                type="number"
                min="0"
                step="1"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-teal-600/50 dark:border-teal-500/50 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                dir="ltr"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                سعر التكلفة (اختياري)
              </label>
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden focus-within:border-teal-600 dark:focus-within:border-teal-400">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="0"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none tabular-nums"
                  dir="ltr"
                />
                <select
                  value={costCurrency}
                  onChange={(e) => setCostCurrency(e.target.value as Currency)}
                  className="border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                </select>
              </div>
              {costNum > 0 && (
                <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {costCurrency === 'USD'
                    ? formatLbp(costDual.lbp, settings.lbpRounding)
                    : formatUsd(costDual.usd)}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                سعر البيع *
              </label>
              <div className="flex rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 overflow-hidden focus-within:border-teal-600 dark:focus-within:border-teal-400">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  placeholder="0"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none tabular-nums"
                  dir="ltr"
                />
                <select
                  value={saleCurrency}
                  onChange={(e) => setSaleCurrency(e.target.value as Currency)}
                  className="border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                </select>
              </div>
              {saleNum > 0 && (
                <p className="mt-1 font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                  {saleCurrency === 'USD'
                    ? formatLbp(saleDual.lbp, settings.lbpRounding)
                    : formatUsd(saleDual.usd)}
                </p>
              )}
            </div>
          </div>

          {unitProfitUsd !== null && saleNum > 0 && (
            <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 tabular-nums">
              <span>صافي الربح للقطعة:</span>
              <strong
                className={
                  unitProfitUsd >= 0
                    ? 'font-mono text-emerald-700 dark:text-emerald-400'
                    : 'font-mono text-red-600 dark:text-red-400'
                }
                dir="ltr"
              >
                {formatUsd(unitProfitUsd)}
              </strong>
              <span>·</span>
              <span className="font-mono">
                {formatLbp(unitProfitUsd * settings.exchangeRate, settings.lbpRounding)}
              </span>
            </div>
          )}

          {formError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingProduct ? 'حفظ التعديلات' : 'حفظ المنتج (Enter)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
