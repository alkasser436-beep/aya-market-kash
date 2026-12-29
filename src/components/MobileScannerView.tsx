import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  Moon,
  RefreshCw,
  Send,
  Sun,
  Upload,
  WifiOff,
} from 'lucide-react';
import type { Currency, SyncPresence, ThemeMode, VisionProductResult } from '../types';
import { generateUniqueBarcode } from '../utils/barcode';
import { playScanError, playScanSuccess } from '../utils/sound';
import { BarcodeSvg } from './BarcodeSvg';

const OUTBOX_KEY = 'raseed_mobile_outbox';

interface OutboxEntry {
  clientEventId: string;
  room: string;
  product: {
    barcode: string;
    name: string;
    flavor: string;
    size: string;
    category: string;
    stock: number;
    costPrice: number;
    costCurrency: Currency;
    salePrice: number;
    saleCurrency: Currency;
  };
}

interface MobileScannerViewProps {
  initialRoomId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onExitToDesktop: () => void;
}

function loadOutbox(): OutboxEntry[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function saveOutbox(items: OutboxEntry[]) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function compressImageDataUrl(
  dataUrl: string,
  maxDim: number = 1024
): Promise<{ base64: string; mimeType: string }> {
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
        resolve({ base64: canvas.toDataURL('image/jpeg', 0.84), mimeType: 'image/jpeg' });
        return;
      }
      resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

export const MobileScannerView: React.FC<MobileScannerViewProps> = ({
  initialRoomId,
  theme,
  onToggleTheme,
  onExitToDesktop,
}) => {
  const [roomId, setRoomId] = useState(initialRoomId.toUpperCase());
  const [editingRoom, setEditingRoom] = useState(false);
  const [roomDraft, setRoomDraft] = useState(initialRoomId.toUpperCase());
  const [presence, setPresence] = useState<SyncPresence>({ desktopCount: 0, mobileCount: 1 });
  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Camera & photo capture state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [visionNote, setVisionNote] = useState('');
  const [visionError, setVisionError] = useState('');

  // Extracted product data + strictly required 3 entry fields
  const [name, setName] = useState('');
  const [flavor, setFlavor] = useState('');
  const [size, setSize] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('أخرى');

  const [stock, setStock] = useState('1');
  const [costPrice, setCostPrice] = useState('');
  const [costCurrency, setCostCurrency] = useState<Currency>('USD');
  const [salePrice, setSalePrice] = useState('');
  const [saleCurrency, setSaleCurrency] = useState<Currency>('USD');

  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sentBanner, setSentBanner] = useState('');
  const [sentCount, setSentCount] = useState(0);
  const [outboxCount, setOutboxCount] = useState<number>(() => loadOutbox().length);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    setVisionError('');
    setSendError('');
    setPreviewUrl(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('اضغط زر رفع صورة أو افتح الكاميرا من المتصفح.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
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
      setCameraError('تعذر فتح الكاميرا مباشرة. استخدم زر «التقاط / رفع صورة».');
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Flush offline outbox when online
  const flushOutbox = useCallback(async () => {
    const items = loadOutbox();
    if (items.length === 0) return;

    const remaining: OutboxEntry[] = [];
    for (const entry of items) {
      try {
        const res = await fetch('/api/sync/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
        });
        if (res.ok) {
          setSentCount((c) => c + 1);
        } else {
          remaining.push(entry);
        }
      } catch {
        remaining.push(entry);
      }
    }
    saveOutbox(remaining);
    setOutboxCount(remaining.length);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void flushOutbox();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOutbox]);

  // Subscribe to SSE room presence
  useEffect(() => {
    if (!roomId || roomId.length < 4) return;
    const es = new EventSource(`/api/sync/stream?room=${encodeURIComponent(roomId)}&role=mobile`);

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { presence: SyncPresence };
        setPresence(data.presence);
        setConnected(true);
      } catch {
        // Ignore parse errors
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as SyncPresence;
        setPresence(data);
      } catch {
        // Ignore parse errors
      }
    });

    return () => {
      es.close();
      setConnected(false);
    };
  }, [roomId]);

  const analyzeImage = async (dataUrl: string, mimeType: string) => {
    setAnalyzing(true);
    setVisionError('');
    setVisionNote('');

    try {
      const res = await fetch('/api/vision/scan-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });

      const payload = (await res.json()) as Partial<VisionProductResult> & { error?: string };
      if (!res.ok) {
        setVisionError(payload.error || 'تعذر تحليل الصورة. أدخل اسم المنتج يدوياً.');
        playScanError(true);
        return;
      }

      setName(payload.name || '');
      setFlavor(payload.flavor || '');
      setSize(payload.size || '');
      setBarcode(payload.barcode || '');
      setCategory(payload.category || 'أخرى');
      setVisionNote(
        payload.barcode
          ? 'تم استخراج البيانات والباركود تلقائياً.'
          : 'تم استخراج البيانات. يمكنك توليد باركود تلقائي إن لم يكن موجوداً.'
      );
      playScanSuccess(true);

      // Focus quantity input immediately for rapid workflow
      window.setTimeout(() => {
        stockInputRef.current?.focus();
        stockInputRef.current?.select();
      }, 120);
    } catch {
      setVisionError('لا يوجد اتصال بخدمة التحليل حالياً. أدخل البيانات يدوياً.');
      playScanError(true);
    } finally {
      setAnalyzing(false);
    }
  };

  const captureSnapshot = async () => {
    const video = videoRef.current;
    if (!video) return;
    const vw = video.videoWidth || 1024;
    const vh = video.videoHeight || 768;
    const scale = Math.min(1, 1024 / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    setPreviewUrl(dataUrl);
    await analyzeImage(dataUrl, 'image/jpeg');
  };

  const handleFileChange = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = async () => {
      const { base64, mimeType } = await compressImageDataUrl(String(reader.result || ''), 1024);
      setPreviewUrl(base64);
      await analyzeImage(base64, mimeType);
    };
    reader.readAsDataURL(file);
  };

  const resetFormAndReopenCamera = () => {
    setPreviewUrl(null);
    setName('');
    setFlavor('');
    setSize('');
    setBarcode('');
    setCategory('أخرى');
    setStock('1');
    setCostPrice('');
    setSalePrice('');
    setVisionNote('');
    setVisionError('');
    setSendError('');
    void startCamera();
  };

  const handleSendToDesktop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendError('');
    setSentBanner('');

    const cleanName = name.trim();
    if (!cleanName) {
      setSendError('صوّر المنتج أولاً أو أدخل اسمه قبل الإرسال.');
      return;
    }

    const saleNum = Number(salePrice);
    if (!Number.isFinite(saleNum) || saleNum <= 0) {
      setSendError('أدخل سعر البيع أولاً.');
      return;
    }

    const entry: OutboxEntry = {
      clientEventId: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      room: roomId,
      product: {
        barcode: barcode.trim(),
        name: cleanName,
        flavor: flavor.trim(),
        size: size.trim(),
        category,
        stock: Math.max(0, parseInt(stock, 10) || 1),
        costPrice: Math.max(0, Number(costPrice) || 0),
        costCurrency,
        salePrice: saleNum,
        saleCurrency,
      },
    };

    setSending(true);
    try {
      const res = await fetch('/api/sync/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string; deliveredToDesktop?: boolean };
      if (!res.ok) {
        setSendError(data.error || 'تعذر الإرسال إلى الكمبيوتر.');
        return;
      }

      playScanSuccess(true);
      setSentCount((c) => c + 1);
      setSentBanner(
        data.deliveredToDesktop
          ? `تم إرسال «${cleanName}» مباشرة إلى الكمبيوتر`
          : `تم حفظ «${cleanName}» وسيصل للكمبيوتر فور اتصاله`
      );
      window.setTimeout(() => setSentBanner(''), 3500);
      resetFormAndReopenCamera();
    } catch {
      // Queue locally offline so zero work is lost
      const next = [...loadOutbox(), entry];
      saveOutbox(next);
      setOutboxCount(next.length);
      setSentBanner(`تم حفظ «${cleanName}» مؤقتاً وسيُرسل فور عودة الإنترنت`);
      window.setTimeout(() => setSentBanner(''), 4000);
      resetFormAndReopenCamera();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      {/* Minimal Mobile Top Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-4 py-3">
        <div className="min-w-0">
          <div className="font-display text-base font-bold leading-tight truncate">
            رصيد — ماسح الجوال
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
            {!editingRoom ? (
              <button
                type="button"
                onClick={() => {
                  setRoomDraft(roomId);
                  setEditingRoom(true);
                }}
                className="font-mono font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                dir="ltr"
              >
                {roomId}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = roomDraft.toUpperCase().replace(/[^A-Z0-9]/g, '');
                  if (clean.length >= 4) setRoomId(clean);
                  setEditingRoom(false);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  value={roomDraft}
                  onChange={(e) => setRoomDraft(e.target.value)}
                  className="w-20 rounded border border-teal-600 bg-transparent px-1 font-mono text-[11px] outline-none"
                  dir="ltr"
                  autoFocus
                />
                <button
                  type="submit"
                  className="rounded bg-teal-700 px-1.5 py-0.5 text-[10px] text-white cursor-pointer"
                >
                  ربط
                </button>
              </form>
            )}
            <span>·</span>
            <span
              className={
                presence.desktopCount > 0
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-amber-700 dark:text-amber-400'
              }
            >
              {presence.desktopCount > 0
                ? 'متصل بالكمبيوتر'
                : connected
                ? 'بانتظار فتح الكمبيوتر'
                : 'جارٍ الاتصال...'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="تبديل المظهر"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onExitToDesktop}
            className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            title="العودة لواجهة الكمبيوتر"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>الكمبيوتر</span>
          </button>
        </div>
      </header>

      {/* Single Focused Mobile Screen */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-5 space-y-5">
        {!isOnline && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>أنت بدون إنترنت — ستُحفظ المنتجات مؤقتاً وتُرسل تلقائياً فور الاتصال.</span>
          </div>
        )}

        {sentBanner && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{sentBanner}</span>
          </div>
        )}

        {/* Camera Stage / Huge Capture Button */}
        <section className="space-y-3">
          {cameraActive ? (
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3] border border-slate-800 flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => void captureSnapshot()}
                  className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-teal-700 py-3.5 text-base font-bold text-white hover:bg-teal-800 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Camera className="h-5 w-5" />
                  <span>التقاط الصورة</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] py-3.5 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {previewUrl && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-2 flex items-center gap-3">
                  <img
                    src={previewUrl}
                    alt="صورة المنتج"
                    className="h-20 w-20 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    {analyzing ? (
                      <div className="flex items-center gap-2 font-semibold text-teal-700 dark:text-teal-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>جاري قراءة العبوة بالذكاء الاصطناعي...</span>
                      </div>
                    ) : visionError ? (
                      <p className="text-amber-700 dark:text-amber-400 font-medium">{visionError}</p>
                    ) : (
                      <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {visionNote || 'تم التقاط الصورة بنجاح.'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Huge Primary Capture Button */}
              <button
                type="button"
                onClick={() => void startCamera()}
                className="w-full flex items-center justify-center gap-3 rounded-2xl bg-slate-900 dark:bg-slate-100 py-5 text-lg font-bold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white active:scale-[0.99] transition-all shadow-sm cursor-pointer"
              >
                <Camera className="h-6 w-6" />
                <span>{previewUrl ? 'تصوير المنتج من جديد' : 'تصوير المنتج بالكاميرا'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] py-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>أو رفع صورة / كاميرا الهاتف</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileChange(file);
                  e.target.value = '';
                }}
              />

              {cameraError && (
                <p className="text-xs text-center text-amber-700 dark:text-amber-400">{cameraError}</p>
              )}
            </div>
          )}
        </section>

        {/* Extracted Fields + Strictly Quantity / Purchase Price / Sale Price */}
        <form
          onSubmit={(e) => void handleSendToDesktop(e)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4 space-y-4"
        >
          {/* Compact Auto-Filled Product Details */}
          <div className="space-y-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                اسم المنتج (تلقائي من الصورة)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="يُملأ تلقائياً بعد التصوير"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  النكهة / الطعمة
                </label>
                <input
                  type="text"
                  value={flavor}
                  onChange={(e) => setFlavor(e.target.value)}
                  placeholder="اختياري"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  الحجم / الوزن
                </label>
                <input
                  type="text"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  placeholder="اختياري"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  الباركود
                </label>
                <button
                  type="button"
                  onClick={() => setBarcode(generateUniqueBarcode('EAN13'))}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>توليد باركود تلقائي</span>
                </button>
              </div>
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="يُقرأ تلقائياً أو يُولّد"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                dir="ltr"
              />
              {barcode.trim().length >= 4 && (
                <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2 flex justify-center">
                  <BarcodeSvg value={barcode.trim()} format="EAN13" height={34} width={1.4} fontSize={11} margin={1} />
                </div>
              )}
            </div>
          </div>

          {/* 3 Clear Entry Fields: Quantity, Purchase Price, Sale Price */}
          <div>
            <label className="block text-sm font-bold text-slate-900 dark:text-slate-100 mb-1.5">
              الكمية
            </label>
            <input
              ref={stockInputRef}
              type="number"
              inputMode="numeric"
              min="1"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="w-full rounded-xl border-2 border-teal-600/50 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-xl font-bold text-center text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-bold text-slate-900 dark:text-slate-100">
                سعر الشراء (اختياري)
              </label>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                {(['USD', 'LBP'] as Currency[]).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCostCurrency(cur)}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      costCurrency === cur
                        ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              placeholder={costCurrency === 'USD' ? '0.00' : '0'}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-bold text-slate-900 dark:text-slate-100">
                سعر البيع *
              </label>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                {(['USD', 'LBP'] as Currency[]).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setSaleCurrency(cur)}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      saleCurrency === cur
                        ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              placeholder={saleCurrency === 'USD' ? '0.00' : '0'}
              className="w-full rounded-xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>

          {sendError && (
            <p className="text-xs font-semibold text-red-600 dark:text-red-400 text-center">
              {sendError}
            </p>
          )}

          {/* Giant Send to PC Button */}
          <button
            type="submit"
            disabled={sending || analyzing}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-teal-700 py-4 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-[0.99] transition-all cursor-pointer"
          >
            {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            <span>{sending ? 'جاري الإرسال...' : 'إرسال إلى الكمبيوتر'}</span>
          </button>

          {(sentCount > 0 || outboxCount > 0) && (
            <div className="flex items-center justify-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {sentCount > 0 && <span>تم إرسال: {sentCount}</span>}
              {outboxCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  بانتظار الإرسال: {outboxCount}
                </span>
              )}
            </div>
          )}
        </form>
      </main>
    </div>
  );
};
