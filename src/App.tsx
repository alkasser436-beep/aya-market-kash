import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AppView,
  type CartItem,
  type Currency,
  type LabelSettings,
  type PaperSize,
  type PendingScan,
  type Product,
  type SaleItem,
  type SaleRecord,
  type SyncPresence,
  type SyncProductPayload,
} from './types';
import {
  clearAllDataAndReset,
  deletePendingScan,
  deleteProductById,
  initializeDbAndLoad,
  mergeImportedProducts,
  recordSaleAtomic,
  replaceAllData,
  savePendingScan,
  saveProduct,
  saveSettings,
} from './db/indexedDb';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { getDualPrices, roundLbp, toLbp, toUsd } from './utils/currency';
import { exportExcelBackup, exportJsonBackup, parseExcelProducts, parseJsonBackup } from './utils/backup';
import { playMobileArrival, playSaleComplete, playScanError, playScanSuccess } from './utils/sound';
import { TopBar } from './components/TopBar';
import { PosView } from './components/PosView';
import { InventoryView } from './components/InventoryView';
import { BarcodeLabelsView } from './components/BarcodeLabelsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ProductModal } from './components/ProductModal';
import { ReceiptModal } from './components/ReceiptModal';
import { PairMobileModal } from './components/PairMobileModal';
import { MobileScannerView } from './components/MobileScannerView';

const SYNC_ROOM_KEY = 'raseed_sync_room';
const PROCESSED_EVENTS_KEY = 'raseed_processed_mobile_events';

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'RS';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function getOrCreateDesktopRoom(): string {
  try {
    const saved = localStorage.getItem(SYNC_ROOM_KEY);
    if (saved && /^[A-Z0-9]{4,20}$/.test(saved)) return saved;
    const fresh = generateRoomCode();
    localStorage.setItem(SYNC_ROOM_KEY, fresh);
    return fresh;
  } catch {
    return generateRoomCode();
  }
}

function loadProcessedEventIds(): Set<string> {
  try {
    const raw = localStorage.getItem(PROCESSED_EVENTS_KEY);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-300) : []);
  } catch {
    return new Set();
  }
}

function saveProcessedEventIds(set: Set<string>) {
  try {
    localStorage.setItem(PROCESSED_EVENTS_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // Ignore quota errors
  }
}

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [loaded, setLoaded] = useState(false);
  const [activeView, setActiveView] = useState<AppView>('pos');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [pendingScans, setPendingScans] = useState<PendingScan[]>([]);

  // POS Cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCartIndex, setSelectedCartIndex] = useState<number | null>(null);
  const [completeTriggerCount, setCompleteTriggerCount] = useState(0);

  // Modals state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productPrefill, setProductPrefill] = useState<{ barcode?: string; name?: string } | null>(null);
  const [modalOpenVision, setModalOpenVision] = useState(false);
  const [modalPendingScan, setModalPendingScan] = useState<PendingScan | null>(null);

  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [labelTargetProductId, setLabelTargetProductId] = useState<string | null>(null);

  // Separate Mobile <-> Desktop Mode & Real-Time Sync State
  const initialParams = useMemo(() => {
    if (typeof window === 'undefined') return { mobile: false, room: '' };
    const sp = new URLSearchParams(window.location.search);
    return {
      mobile: sp.get('mode') === 'mobile',
      room: (sp.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    };
  }, []);

  const [isMobileMode, setIsMobileMode] = useState<boolean>(initialParams.mobile);
  const [roomId, setRoomId] = useState<string>(() =>
    initialParams.room.length >= 4 ? initialParams.room : getOrCreateDesktopRoom()
  );
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [syncConnected, setSyncConnected] = useState(false);
  const [syncPresence, setSyncPresence] = useState<SyncPresence>({ desktopCount: 1, mobileCount: 0 });
  const [mobileReceivedCount, setMobileReceivedCount] = useState(0);
  const processedEventsRef = useRef<Set<string>>(loadProcessedEventIds());
  const productsRef = useRef<Product[]>([]);
  productsRef.current = products;

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: 'info' | 'success' | 'error' = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        tone,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, action ? 6000 : 3200);
    },
    []
  );

  // Initial IndexedDB Load
  useEffect(() => {
    initializeDbAndLoad()
      .then((data) => {
        setProducts(data.products);
        setSales(data.sales);
        setSettings(data.settings);
        setPendingScans(data.pendingScans);
        setLoaded(true);
      })
      .catch((err) => {
        console.error('IndexedDB load failed:', err);
        setLoaded(true);
      });
  }, []);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  // Process incoming product pushed from paired Mobile Scanner (idempotent!)
  const ingestMobileProduct = useCallback(
    async (incoming: SyncProductPayload) => {
      if (processedEventsRef.current.has(incoming.clientEventId)) {
        return false;
      }
      processedEventsRef.current.add(incoming.clientEventId);
      saveProcessedEventIds(processedEventsRef.current);

      const now = Date.now();
      const existing = incoming.barcode
        ? productsRef.current.find((p) => p.barcode && p.barcode === incoming.barcode)
        : undefined;

      let savedProd: Product;
      if (existing) {
        savedProd = {
          ...existing,
          name: incoming.name || existing.name,
          flavor: incoming.flavor || existing.flavor,
          size: incoming.size || existing.size,
          category: incoming.category || existing.category,
          stock: existing.stock + (incoming.stock || 0),
          costPrice: incoming.costPrice > 0 ? incoming.costPrice : existing.costPrice,
          costCurrency: incoming.costPrice > 0 ? incoming.costCurrency : existing.costCurrency,
          salePrice: incoming.salePrice > 0 ? incoming.salePrice : existing.salePrice,
          saleCurrency: incoming.salePrice > 0 ? incoming.saleCurrency : existing.saleCurrency,
          updatedAt: now,
        };
      } else {
        savedProd = {
          id: `mob_${now}_${Math.random().toString(36).slice(2, 6)}`,
          barcode: incoming.barcode,
          name: incoming.name,
          flavor: incoming.flavor,
          size: incoming.size,
          category: incoming.category || 'أخرى',
          stock: Math.max(0, incoming.stock || 0),
          costPrice: Math.max(0, incoming.costPrice || 0),
          costCurrency: incoming.costCurrency,
          salePrice: incoming.salePrice,
          saleCurrency: incoming.saleCurrency,
          createdAt: now,
          updatedAt: now,
        };
      }

      await saveProduct(savedProd);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === savedProd.id);
        if (exists) return prev.map((p) => (p.id === savedProd.id ? savedProd : p));
        return [savedProd, ...prev];
      });
      setMobileReceivedCount((c) => c + 1);
      playMobileArrival(settings.soundEnabled);

      showToast(
        existing
          ? `وارد من الموبايل: تم تحديث «${savedProd.name}» (+${incoming.stock} قطعة)`
          : `وارد من الموبايل: تمت إضافة «${savedProd.name}» (${incoming.stock} قطعة)`,
        'success',
        {
          label: 'عرض في المخزون',
          onClick: () => setActiveView('inventory'),
        }
      );
      return true;
    },
    [settings.soundEnabled, showToast]
  );

  // Subscribe desktop to real-time SSE room
  useEffect(() => {
    if (!loaded || isMobileMode || !roomId || roomId.length < 4) return;

    const es = new EventSource(`/api/sync/stream?room=${encodeURIComponent(roomId)}&role=desktop`);
    es.onopen = () => setSyncConnected(true);
    es.onerror = () => setSyncConnected(false);

    const ackIds = (eventIds: string[]) => {
      if (eventIds.length === 0) return;
      void fetch('/api/sync/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: roomId, eventIds }),
      }).catch(() => {});
    };

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          presence: SyncPresence;
          pendingProducts?: SyncProductPayload[];
        };
        setSyncConnected(true);
        setSyncPresence(data.presence);
        const pending = Array.isArray(data.pendingProducts) ? data.pendingProducts : [];
        if (pending.length > 0) {
          void (async () => {
            const ids: string[] = [];
            for (const p of pending) {
              await ingestMobileProduct(p);
              ids.push(p.clientEventId);
            }
            ackIds(ids);
          })();
        }
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as SyncPresence;
        setSyncPresence(data);
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('product:incoming', (ev) => {
      try {
        const incoming = JSON.parse((ev as MessageEvent).data) as SyncProductPayload;
        void ingestMobileProduct(incoming).then(() => {
          ackIds([incoming.clientEventId]);
        });
      } catch {
        // Ignore parse error
      }
    });

    return () => {
      es.close();
      setSyncConnected(false);
    };
  }, [loaded, isMobileMode, roomId, ingestMobileProduct]);

  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    void saveSettings(next);
  }, []);

  const openNewProductModal = useCallback(
    (opts?: { barcode?: string; name?: string; openVision?: boolean; pendingScan?: PendingScan }) => {
      setEditingProduct(null);
      setProductPrefill(opts?.barcode || opts?.name ? { barcode: opts?.barcode, name: opts?.name } : null);
      setModalOpenVision(Boolean(opts?.openVision));
      setModalPendingScan(opts?.pendingScan || null);
      setProductModalOpen(true);
    },
    []
  );

  const addProductToCart = useCallback(
    (product: Product) => {
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.productId === product.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            quantity: updated[idx].quantity + 1,
          };
          setSelectedCartIndex(idx);
          return updated;
        }
        const nextItem: CartItem = {
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          flavor: product.flavor,
          size: product.size,
          quantity: 1,
          maxStock: product.stock,
          unitPrice: product.salePrice,
          unitCurrency: product.saleCurrency,
          unitCost: product.costPrice,
          costCurrency: product.costCurrency,
        };
        setSelectedCartIndex(prev.length);
        return [...prev, nextItem];
      });
      playScanSuccess(settings.soundEnabled);
    },
    [settings.soundEnabled]
  );

  const handleBarcodeScanned = useCallback(
    (barcode: string) => {
      // If product modal is open, fill barcode directly into the product modal instead!
      if (productModalOpen) return;

      const match = products.find((p) => p.barcode && p.barcode === barcode);
      if (match) {
        if (activeView !== 'pos') setActiveView('pos');
        addProductToCart(match);
        showToast(`تمت إضافة «${match.name}» إلى الفاتورة`, 'success');
      } else {
        playScanError(settings.soundEnabled);
        showToast(`الباركود ${barcode} غير مسجل في المخزون`, 'error', {
          label: 'إضافته كمنتج جديد',
          onClick: () => openNewProductModal({ barcode }),
        });
      }
    },
    [products, activeView, productModalOpen, addProductToCart, settings.soundEnabled, showToast, openNewProductModal]
  );

  // Global USB / Bluetooth Barcode Scanner listener (desktop mode only)
  useBarcodeScanner(
    handleBarcodeScanned,
    !isMobileMode && !productModalOpen && !receiptSale && !deleteTarget && !pairModalOpen
  );

  const handleUpdateCartQty = useCallback((productId: string, newQty: number) => {
    if (newQty <= 0) {
      setCart((prev) => prev.filter((c) => c.productId !== productId));
      setSelectedCartIndex(null);
      return;
    }
    setCart((prev) =>
      prev.map((c) => (c.productId === productId ? { ...c, quantity: newQty } : c))
    );
  }, []);

  const handleRemoveCartItem = useCallback((productId: string) => {
    setCart((prev) => {
      const next = prev.filter((c) => c.productId !== productId);
      setSelectedCartIndex(next.length > 0 ? Math.max(0, next.length - 1) : null);
      return next;
    });
  }, []);

  // Global Desktop Keyboard Shortcuts (F1, F2, F9, Delete)
  useEffect(() => {
    if (isMobileMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setActiveView('pos');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 40);
      } else if (e.key === 'F2') {
        e.preventDefault();
        openNewProductModal();
      } else if (e.key === 'F9') {
        if (activeView === 'pos' && cart.length > 0 && !productModalOpen && !receiptSale) {
          e.preventDefault();
          setCompleteTriggerCount((c) => c + 1);
        }
      } else if (e.key === 'Delete') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (activeView === 'pos' && cart.length > 0 && !productModalOpen && !receiptSale) {
          e.preventDefault();
          const idx = selectedCartIndex !== null && cart[selectedCartIndex] ? selectedCartIndex : cart.length - 1;
          const item = cart[idx];
          if (item) handleRemoveCartItem(item.productId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, cart, selectedCartIndex, productModalOpen, receiptSale, openNewProductModal, handleRemoveCartItem]);

  const handleCompleteSale = useCallback(
    async (payment: {
      paidUsd: number;
      paidLbp: number;
      changeCurrency: Currency;
      changeUsd: number;
      changeLbp: number;
    }) => {
      if (cart.length === 0) return;

      const now = Date.now();
      const seq = String(sales.length + 1).padStart(4, '0');
      const datePart = new Date(now).toISOString().slice(2, 10).replace(/-/g, '');
      const invoiceNumber = `INV-${datePart}-${seq}`;

      let totalUsd = 0;
      let totalLbp = 0;
      let profitUsd = 0;
      let itemCount = 0;

      const saleItems: SaleItem[] = cart.map((item) => {
        const saleDual = getDualPrices(
          item.unitPrice,
          item.unitCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const costDual = getDualPrices(
          item.unitCost,
          item.costCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const lineUsd = saleDual.usd * item.quantity;
        const lineLbp = saleDual.lbp * item.quantity;
        const lineProfit = item.unitCost > 0 ? (saleDual.usd - costDual.usd) * item.quantity : 0;

        totalUsd += lineUsd;
        totalLbp += lineLbp;
        profitUsd += lineProfit;
        itemCount += item.quantity;

        return {
          productId: item.productId,
          barcode: item.barcode,
          name: item.name,
          flavor: item.flavor,
          size: item.size,
          quantity: item.quantity,
          unitPriceUsd: saleDual.usd,
          unitPriceLbp: saleDual.lbp,
          lineTotalUsd: lineUsd,
          lineTotalLbp: lineLbp,
          lineProfitUsd: lineProfit,
        };
      });

      const roundedTotalLbp = roundLbp(totalLbp, settings.lbpRounding);
      const totalPaidUsd = payment.paidUsd + toUsd(payment.paidLbp, 'LBP', settings.exchangeRate);

      const saleRecord: SaleRecord = {
        id: `sale_${now}_${Math.random().toString(36).slice(2, 6)}`,
        invoiceNumber,
        items: saleItems,
        itemCount,
        totalUsd,
        totalLbp: roundedTotalLbp,
        profitUsd,
        exchangeRate: settings.exchangeRate,
        paidUsd: payment.paidUsd,
        paidLbp: payment.paidLbp,
        totalPaidUsd,
        changeCurrency: payment.changeCurrency,
        changeUsd: payment.changeUsd,
        changeLbp: roundLbp(
          payment.changeLbp || toLbp(payment.changeUsd, 'USD', settings.exchangeRate),
          settings.lbpRounding
        ),
        createdAt: now,
      };

      const updatedProducts = await recordSaleAtomic(
        saleRecord,
        cart.map((c) => ({ productId: c.productId, quantity: c.quantity }))
      );

      const updatedMap = new Map(updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      setSales((prev) => [saleRecord, ...prev]);
      setCart([]);
      setSelectedCartIndex(null);

      playSaleComplete(settings.soundEnabled);
      setReceiptAutoPrint(settings.autoPrintOnSale);
      setReceiptSale(saleRecord);
      showToast(`تم تسجيل الفاتورة ${invoiceNumber} وخصم الكمية من المخزون`, 'success');
    },
    [cart, sales.length, settings, showToast]
  );

  const handleSaveProduct = useCallback(
    async (product: Product, resolvedPendingScanId?: string) => {
      await saveProduct(product);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === product.id);
        if (exists) return prev.map((p) => (p.id === product.id ? product : p));
        return [product, ...prev];
      });
      if (resolvedPendingScanId) {
        await deletePendingScan(resolvedPendingScanId);
        setPendingScans((prev) => prev.filter((ps) => ps.id !== resolvedPendingScanId));
      }
      showToast(`تم حفظ «${product.name}» بنجاح`, 'success');
    },
    [showToast]
  );

  const handleAdjustStock = useCallback(async (product: Product, delta: number) => {
    const next: Product = {
      ...product,
      stock: Math.max(0, product.stock + delta),
      updatedAt: Date.now(),
    };
    await saveProduct(next);
    setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }, []);

  const handleConfirmDeleteProduct = useCallback(async () => {
    if (!deleteTarget) return;
    await deleteProductById(deleteTarget.id);
    setProducts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    setCart((prev) => prev.filter((c) => c.productId !== deleteTarget.id));
    showToast(`تم حذف «${deleteTarget.name}» من المخزون`, 'info');
    setDeleteTarget(null);
  }, [deleteTarget, showToast]);

  const handleSavePendingScan = useCallback(
    async (imageBase64: string, mimeType: string, note?: string) => {
      const scan: PendingScan = {
        id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        imageBase64,
        mimeType,
        createdAt: Date.now(),
        note,
      };
      await savePendingScan(scan);
      setPendingScans((prev) => [scan, ...prev]);
      showToast('تم حفظ الصورة في قائمة الانتظار لتحليلها لاحقاً عند عودة الإنترنت', 'info');
    },
    [showToast]
  );

  const handleDeletePendingScan = useCallback(async (id: string) => {
    await deletePendingScan(id);
    setPendingScans((prev) => prev.filter((ps) => ps.id !== id));
  }, []);

  const handleExportJson = useCallback(() => {
    exportJsonBackup(products, sales, settings, pendingScans);
    showToast('تم تصدير النسخة الاحتياطية (JSON) بنجاح', 'success');
  }, [products, sales, settings, pendingScans, showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const data = await parseJsonBackup(file);
        await replaceAllData(data);
        setProducts(data.products);
        setSales(data.sales);
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.pendingScans) setPendingScans(data.pendingScans);
        showToast(`تمت استعادة ${data.products.length} منتج و ${data.sales.length} فاتورة`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية', 'error');
      }
    },
    [showToast]
  );

  const handleExportExcel = useCallback(() => {
    exportExcelBackup(products, sales, settings);
    showToast('تم تصدير ملف Excel بنجاح', 'success');
  }, [products, sales, settings, showToast]);

  const handleImportExcel = useCallback(
    async (file: File) => {
      try {
        const incoming = await parseExcelProducts(file);
        const merged = await mergeImportedProducts(incoming);
        setProducts(merged);
        showToast(`تم استيراد ودمج ${incoming.length} منتج من ملف Excel`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر استيراد ملف Excel', 'error');
      }
    },
    [showToast]
  );

  const handleResetAllData = useCallback(async () => {
    await clearAllDataAndReset();
    setProducts([]);
    setSales([]);
    setPendingScans([]);
    setCart([]);
    setSettings(DEFAULT_SETTINGS);
    showToast('تم مسح جميع البيانات المحلية وإعادة التهيئة', 'info');
  }, [showToast]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock < settings.lowStockThreshold).length,
    [products, settings.lowStockThreshold]
  );

  const existingBarcodes = useMemo(
    () => new Set(products.map((p) => p.barcode).filter(Boolean)),
    [products]
  );

  const handleSaveProductBarcode = useCallback(
    async (product: Product, newBarcode: string) => {
      const next: Product = {
        ...product,
        barcode: newBarcode,
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(`تم توليد باركود جديد (${newBarcode}) للمنتج «${product.name}»`, 'success');
    },
    [showToast]
  );

  const handleUpdateLabelSettings = useCallback(
    (nextLabelSettings: LabelSettings) => {
      updateSettings({ ...settings, labelSettings: nextLabelSettings });
    },
    [settings, updateSettings]
  );

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B1117]">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            رصيد POS
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جاري تحميل قاعدة البيانات المحلية...
          </p>
        </div>
      </div>
    );
  }

  if (isMobileMode) {
    return (
      <MobileScannerView
        initialRoomId={roomId}
        theme={settings.theme}
        onToggleTheme={() =>
          updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        onExitToDesktop={() => {
          setIsMobileMode(false);
          try {
            window.history.replaceState({}, '', '/');
          } catch {
            // Ignore history error
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      <TopBar
        activeView={activeView}
        onViewChange={setActiveView}
        settings={settings}
        onUpdateExchangeRate={(rate) => {
          updateSettings({ ...settings, exchangeRate: rate });
          showToast(`تم تحديث سعر الصرف إلى 1$ = ${rate.toLocaleString('en-US')} ل.ل`, 'success');
        }}
        onToggleTheme={() =>
          updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        onToggleSound={() =>
          updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
        }
        onQuickBackupJson={handleExportJson}
        onOpenPairMobile={() => setPairModalOpen(true)}
        mobileConnectedCount={syncPresence.mobileCount}
        lowStockCount={lowStockCount}
        pendingScanCount={pendingScans.length}
        isOnline={isOnline}
      />

      <main className="flex-1 min-h-0">
        {activeView === 'pos' && (
          <PosView
            products={products}
            cart={cart}
            selectedCartIndex={selectedCartIndex}
            onSelectCartIndex={setSelectedCartIndex}
            settings={settings}
            searchInputRef={searchInputRef}
            onAddProduct={addProductToCart}
            onBarcodeSubmit={handleBarcodeScanned}
            onUpdateCartQty={handleUpdateCartQty}
            onRemoveCartItem={handleRemoveCartItem}
            onClearCart={() => {
              setCart([]);
              setSelectedCartIndex(null);
            }}
            onOpenNewProduct={(prefill) => openNewProductModal(prefill)}
            onCompleteSale={(payment) => void handleCompleteSale(payment)}
            completeTriggerCount={completeTriggerCount}
          />
        )}

        {activeView === 'inventory' && (
          <InventoryView
            products={products}
            settings={settings}
            onAddNew={(openVision) => openNewProductModal({ openVision })}
            onEdit={(product) => {
              setEditingProduct(product);
              setProductPrefill(null);
              setModalOpenVision(false);
              setModalPendingScan(null);
              setProductModalOpen(true);
            }}
            onDelete={(product) => setDeleteTarget(product)}
            onAdjustStock={(product, delta) => void handleAdjustStock(product, delta)}
            onPrintBarcode={(product) => {
              setLabelTargetProductId(product.id);
              setActiveView('labels');
            }}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeView === 'labels' && (
          <BarcodeLabelsView
            products={products}
            settings={settings}
            preselectedProductId={labelTargetProductId}
            onUpdateLabelSettings={handleUpdateLabelSettings}
            onSaveProductBarcode={handleSaveProductBarcode}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            sales={sales}
            settings={settings}
            onReprintSale={(sale) => {
              setReceiptAutoPrint(false);
              setReceiptSale(sale);
            }}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeView === 'settings' && (
          <SettingsView
            settings={settings}
            pendingScans={pendingScans}
            productCount={products.length}
            saleCount={sales.length}
            isOnline={isOnline}
            onSaveSettings={(next) => {
              updateSettings(next);
              showToast('تم حفظ الإعدادات بنجاح', 'success');
            }}
            onExportJson={handleExportJson}
            onImportJson={(file) => void handleImportJson(file)}
            onExportExcel={handleExportExcel}
            onImportExcel={(file) => void handleImportExcel(file)}
            onAnalyzePendingScan={(scan) => openNewProductModal({ pendingScan: scan, openVision: true })}
            onDeletePendingScan={(id) => void handleDeletePendingScan(id)}
            onResetAllData={() => void handleResetAllData()}
          />
        )}
      </main>

      {/* Add/Edit Product + AI Vision Modal */}
      <ProductModal
        isOpen={productModalOpen}
        editingProduct={editingProduct}
        existingBarcodes={existingBarcodes}
        prefill={productPrefill}
        initialPendingScan={modalPendingScan}
        initialOpenVision={modalOpenVision}
        settings={settings}
        isOnline={isOnline}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
          setProductPrefill(null);
          setModalPendingScan(null);
          setModalOpenVision(false);
        }}
        onSave={handleSaveProduct}
        onSavePendingScan={handleSavePendingScan}
      />

      {/* Thermal Receipt Preview & Print Modal */}
      <ReceiptModal
        sale={receiptSale}
        settings={settings}
        autoPrint={receiptAutoPrint}
        onClose={() => {
          setReceiptSale(null);
          setReceiptAutoPrint(false);
        }}
        onPaperSizeChange={(size: PaperSize) => updateSettings({ ...settings, paperSize: size })}
      />

      {/* In-app Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              تأكيد حذف المنتج
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              هل تريد حذف <strong>«{deleteTarget.name}»</strong> نهائياً من المخزون؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteProduct()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                حذف المنتج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Pairing Modal for Real-Time Mobile Scanner */}
      <PairMobileModal
        isOpen={pairModalOpen}
        roomId={roomId}
        presence={syncPresence}
        syncConnected={syncConnected}
        receivedCount={mobileReceivedCount}
        onClose={() => setPairModalOpen(false)}
        onRegenerateRoom={() => {
          const fresh = generateRoomCode();
          setRoomId(fresh);
          try {
            localStorage.setItem(SYNC_ROOM_KEY, fresh);
          } catch {
            // Ignore
          }
          showToast(`تم إنشاء رمز ربط جديد: ${fresh}`, 'info');
        }}
        onOpenMobilePreview={() => {
          setPairModalOpen(false);
          setIsMobileMode(true);
        }}
      />

      {/* Offline Floating Indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg sm:hidden">
          <WifiOff className="h-3.5 w-3.5" />
          <span>وضع عدم الاتصال — البيانات محفوظة محلياً</span>
        </div>
      )}

      {/* Toast Notifications */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg max-w-md ${
            toast.tone === 'error'
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/90 text-red-800 dark:text-red-200'
              : toast.tone === 'success'
              ? 'border-teal-300 dark:border-teal-800 bg-white dark:bg-[#121A24] text-slate-900 dark:text-slate-100'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] text-slate-900 dark:text-slate-100'
          }`}
        >
          <span className="leading-snug">{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="إغلاق التنبيه"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
