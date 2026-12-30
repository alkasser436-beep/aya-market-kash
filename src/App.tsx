import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AppView,
  type BarcodeStatus,
  type CartItem,
  type CatalogProductSummary,
  type Currency,
  type CustomerDebt,
  type CustomerLedgerEntry,
  type LabelSettings,
  type PaperSize,
  type PaymentMethod,
  type PendingScan,
  type PriceHistoryEntry,
  type Product,
  type SaleItem,
  type SaleRecord,
  type Supplier,
  type SupplierInvoice,
  type SupplierPayment,
  type SyncPresence,
  type SyncProductPayload,
  type UnitType,
} from './types';
import { getInitialLanguage, persistLanguage, STRINGS } from './i18n/translations';
import {
  clearAllDataAndReset,
  deleteCustomerById,
  deletePendingScan,
  deleteProductById,
  deleteSupplierById,
  initializeDbAndLoad,
  mergeImportedProducts,
  recordSaleAtomic,
  replaceAllData,
  saveCustomer,
  savePendingScan,
  saveProduct,
  saveSettings,
  saveSupplier,
} from './db/indexedDb';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { isNativePlatform } from './utils/apiBase';
import { formatLbp, formatUsd, getDualPrices, roundLbp, toLbp, toUsd } from './utils/currency';
import {
  formatWeight,
  generateUniquePlu,
  normalizePluCode,
  parseWeightBarcode,
  roundQty3,
} from './utils/barcode';
import { exportExcelBackup, exportJsonBackup, parseExcelProducts, parseJsonBackup } from './utils/backup';
import { playMobileArrival, playSaleComplete, playScanError, playScanSuccess } from './utils/sound';
import { TopBar } from './components/TopBar';
import { PosView } from './components/PosView';
import { DebtsView } from './components/DebtsView';
import { SuppliersView } from './components/SuppliersView';
import { InventoryView } from './components/InventoryView';
import { ScaleView } from './components/ScaleView';
import { BarcodeLabelsView } from './components/BarcodeLabelsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ProductModal } from './components/ProductModal';
import { ReceiptModal } from './components/ReceiptModal';
import { PairMobileModal } from './components/PairMobileModal';
import { MobileScannerView } from './components/MobileScannerView';
import type { User } from 'firebase/auth';
import { signInWithGoogle, signOutFromGoogle, subscribeToAuth, testConnection } from './firebase';
import {
  deleteCustomerFromCloud,
  deleteProductFromCloud,
  deleteSupplierFromCloud,
  fetchAllFromCloud,
  loadLastSyncAt,
  mergeLocalAndCloudData,
  pushItemsToCloud,
  saveSaleToCloud,
  upsertCustomerToCloud,
  upsertProductToCloud,
  upsertSettingsToCloud,
  upsertSupplierToCloud,
} from './services/cloudSync';
import {
  clearCloudOutbox,
  enqueueSyncOp,
  loadCloudOutbox,
  saveCloudOutbox,
  type SyncOpType,
} from './services/syncQueue';
import type { CloudSyncState } from './components/CloudAccountCard';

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
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    language: getInitialLanguage(),
  }));
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerDebt[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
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
  const [modalInitialUnitType, setModalInitialUnitType] = useState<UnitType>('piece');
  const [modalInitialQuickAccess, setModalInitialQuickAccess] = useState(false);

  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [labelTargetProductId, setLabelTargetProductId] = useState<string | null>(null);
  const [scaleTargetProductId, setScaleTargetProductId] = useState<string | null>(null);

  // Separate Mobile <-> Desktop Mode & Real-Time Sync State
  const initialParams = useMemo(() => {
    if (typeof window === 'undefined') return { mobile: false, room: '' };
    const sp = new URLSearchParams(window.location.search);
    return {
      mobile: sp.get('mode') === 'mobile',
      room: (sp.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    };
  }, []);

  const [isMobileMode, setIsMobileMode] = useState<boolean>(
    () => initialParams.mobile || isNativePlatform()
  );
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
  const salesRef = useRef<SaleRecord[]>([]);
  salesRef.current = sales;
  const customersRef = useRef<CustomerDebt[]>([]);
  customersRef.current = customers;
  const suppliersRef = useRef<Supplier[]>([]);
  suppliersRef.current = suppliers;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  // Google Cloud Sync state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudAuthLoading, setCloudAuthLoading] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [cloudPendingCount, setCloudPendingCount] = useState<number>(() => loadCloudOutbox().length);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<number | null>(null);
  const cloudUserRef = useRef<User | null>(null);
  cloudUserRef.current = cloudUser;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const flushingRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const initialSyncedUidRef = useRef<string | null>(null);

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
        setCustomers(data.customers || []);
        setSuppliers(data.suppliers || []);
        setSettings(data.settings);
        setPendingScans(data.pendingScans);
        setLoaded(true);
      })
      .catch((err) => {
        console.error('IndexedDB load failed:', err);
        setLoaded(true);
      });
    void testConnection();
  }, []);

  // Flush persistent offline cloud sync queue whenever online & signed in
  const flushCloudOutbox = useCallback(async () => {
    const uid = cloudUserRef.current?.uid;
    if (!uid || !navigator.onLine || flushingRef.current) return;
    const ops = loadCloudOutbox();
    if (ops.length === 0) {
      setCloudPendingCount(0);
      return;
    }

    flushingRef.current = true;
    setCloudSyncing(true);
    setCloudError('');
    const remaining: typeof ops = [];

    try {
      for (const op of ops) {
        try {
          if (op.type === 'upsert_product') {
            const p = productsRef.current.find((item) => item.id === op.entityId);
            if (p) await upsertProductToCloud(uid, p);
          } else if (op.type === 'delete_product') {
            await deleteProductFromCloud(uid, op.entityId);
          } else if (op.type === 'create_sale') {
            const s = salesRef.current.find((item) => item.id === op.entityId);
            if (s) await saveSaleToCloud(uid, s);
          } else if (op.type === 'upsert_customer') {
            const c = customersRef.current.find((item) => item.id === op.entityId);
            if (c) await upsertCustomerToCloud(uid, c);
          } else if (op.type === 'delete_customer') {
            await deleteCustomerFromCloud(uid, op.entityId);
          } else if (op.type === 'upsert_supplier') {
            const sup = suppliersRef.current.find((item) => item.id === op.entityId);
            if (sup) await upsertSupplierToCloud(uid, sup);
          } else if (op.type === 'delete_supplier') {
            await deleteSupplierFromCloud(uid, op.entityId);
          } else if (op.type === 'upsert_settings') {
            await upsertSettingsToCloud(uid, settingsRef.current);
          }
        } catch (err) {
          remaining.push(op);
          if (err instanceof Error) {
            setCloudError(
              settingsRef.current.language === 'ar'
                ? 'تعذرت مزامنة بعض التعديلات مؤقتاً — ستُعاد المحاولة تلقائياً.'
                : 'Some changes could not sync yet — will retry automatically.'
            );
          }
        }
      }

      // Preserve any new ops queued while flushing
      const currentAfter = loadCloudOutbox();
      const processedIds = new Set(ops.map((o) => o.id));
      const newlyAdded = currentAfter.filter((o) => !processedIds.has(o.id));
      const mergedQueue = [...remaining, ...newlyAdded];
      saveCloudOutbox(mergedQueue);
      setCloudPendingCount(mergedQueue.length);
      if (remaining.length === 0) {
        setCloudLastSyncAt(Date.now());
      }
    } finally {
      flushingRef.current = false;
      setCloudSyncing(false);
    }
  }, []);

  const scheduleOutboxFlush = useCallback(
    (delayMs: number = 400) => {
      if (flushTimerRef.current !== null) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        void flushCloudOutbox();
      }, delayMs);
    },
    [flushCloudOutbox]
  );

  const queueCloudSync = useCallback(
    (type: SyncOpType, entityId: string, delayMs: number = 400) => {
      const next = enqueueSyncOp(type, entityId);
      setCloudPendingCount(next.length);
      if (cloudUserRef.current && isOnlineRef.current) {
        scheduleOutboxFlush(delayMs);
      }
    },
    [scheduleOutboxFlush]
  );

  // Smart two-way merge on sign-in / new PC auto-restore
  const runSmartCloudSync = useCallback(
    async (user: User, isInitial: boolean = false) => {
      if (!navigator.onLine) return;
      setCloudSyncing(true);
      setCloudError('');
      try {
        // First flush any pending local edits queued before sync
        if (!isInitial && loadCloudOutbox().length > 0) {
          await flushCloudOutbox();
        }
        const cloud = await fetchAllFromCloud(user.uid);
        const localEmpty =
          productsRef.current.length === 0 &&
          salesRef.current.length === 0 &&
          customersRef.current.length === 0 &&
          suppliersRef.current.length === 0;
        const cloudHasData =
          cloud.products.length > 0 ||
          cloud.sales.length > 0 ||
          cloud.customers.length > 0 ||
          cloud.suppliers.length > 0 ||
          cloud.settings !== null;

        const merged = mergeLocalAndCloudData(
          {
            products: productsRef.current,
            sales: salesRef.current,
            customers: customersRef.current,
            suppliers: suppliersRef.current,
            settings: settingsRef.current,
          },
          cloud
        );

        if (cloudHasData) {
          await replaceAllData({
            products: merged.products,
            sales: merged.sales,
            customers: merged.customers,
            suppliers: merged.suppliers,
            settings: merged.settings,
          });
          setProducts(merged.products);
          setSales(merged.sales);
          setCustomers(merged.customers);
          setSuppliers(merged.suppliers);
          setSettings(merged.settings);
        }

        const existingProductIds = new Set(cloud.products.map((p) => p.id));
        const existingSaleIds = new Set(cloud.sales.map((s) => s.id));
        const existingCustomerIds = new Set(cloud.customers.map((c) => c.id));
        const existingSupplierIds = new Set(cloud.suppliers.map((sup) => sup.id));

        if (
          merged.productsToPush.length > 0 ||
          merged.salesToPush.length > 0 ||
          merged.customersToPush.length > 0 ||
          merged.suppliersToPush.length > 0 ||
          merged.pushSettings
        ) {
          await pushItemsToCloud(user.uid, {
            products: merged.productsToPush,
            sales: merged.salesToPush,
            customers: merged.customersToPush,
            suppliers: merged.suppliersToPush,
            settings: merged.pushSettings ? merged.settings : undefined,
            existingProductIds,
            existingSaleIds,
            existingCustomerIds,
            existingSupplierIds,
            hasExistingSettings: cloud.settings !== null,
          });
        }

        clearCloudOutbox();
        setCloudPendingCount(0);
        setCloudLastSyncAt(Date.now());

        if (isInitial) {
          const isAr = (settingsRef.current.language || 'ar') === 'ar';
          if (localEmpty && cloudHasData) {
            showToast(
              isAr
                ? `تمت استعادة بياناتك من Google (${merged.products.length} منتج · ${merged.sales.length} فاتورة)`
                : `Restored your data from Google (${merged.products.length} products · ${merged.sales.length} invoices)`,
              'success'
            );
          } else {
            showToast(
              isAr ? 'تمت المزامنة مع حساب Google بنجاح' : 'Synced with your Google account',
              'success'
            );
          }
        }
      } catch (err) {
        console.error('Cloud sync failed:', err);
        setCloudError(
          settingsRef.current.language === 'ar'
            ? 'تعذرت المزامنة مع حساب Google. تأكد من الإنترنت وحاول مجدداً.'
            : 'Failed to sync with Google account. Check connection and try again.'
        );
      } finally {
        setCloudSyncing(false);
      }
    },
    [flushCloudOutbox, showToast]
  );

  // Subscribe to Firebase Google Auth state
  useEffect(() => {
    const unsub = subscribeToAuth((user) => {
      setCloudUser(user);
      if (user) {
        setCloudLastSyncAt(loadLastSyncAt(user.uid));
      } else {
        setCloudLastSyncAt(null);
        initialSyncedUidRef.current = null;
      }
    });
    return unsub;
  }, []);

  // Run initial smart sync / new-PC auto-restore once local DB is loaded and user is signed in
  useEffect(() => {
    if (!loaded || !cloudUser || !isOnline || isMobileMode) return;
    if (initialSyncedUidRef.current === cloudUser.uid) return;
    initialSyncedUidRef.current = cloudUser.uid;
    void runSmartCloudSync(cloudUser, true);
  }, [loaded, cloudUser, isOnline, isMobileMode, runSmartCloudSync]);

  // Auto-flush offline queue on reconnect, tab focus, and lightweight retry interval (only when queue non-empty)
  useEffect(() => {
    if (isMobileMode) return;
    const onOnline = () => {
      if (cloudUserRef.current && loadCloudOutbox().length > 0) {
        void flushCloudOutbox();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && cloudUserRef.current && navigator.onLine && loadCloudOutbox().length > 0) {
        void flushCloudOutbox();
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    const retryTimer = window.setInterval(() => {
      if (cloudUserRef.current && navigator.onLine && loadCloudOutbox().length > 0) {
        void flushCloudOutbox();
      }
    }, 25000);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(retryTimer);
    };
  }, [isMobileMode, flushCloudOutbox]);

  const handleCloudSignIn = useCallback(async () => {
    setCloudAuthLoading(true);
    setCloudError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setCloudError(
        settingsRef.current.language === 'ar'
          ? 'تم إلغاء تسجيل الدخول أو حُظرت النافذة المنبثقة. حاول مجدداً.'
          : 'Sign-in was cancelled or pop-up blocked. Please try again.'
      );
    } finally {
      setCloudAuthLoading(false);
    }
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    await signOutFromGoogle();
    setCloudError('');
    showToast(
      settingsRef.current.language === 'ar'
        ? 'تم فصل حساب Google — بياناتك المحلية محفوظة على الجهاز'
        : 'Google account disconnected — local data stays safe on this device',
      'info'
    );
  }, [showToast]);

  const handleCloudRestore = useCallback(async () => {
    if (!cloudUser) return;
    setCloudSyncing(true);
    setCloudError('');
    try {
      const cloud = await fetchAllFromCloud(cloudUser.uid);
      const nextSettings = cloud.settings || settingsRef.current;
      await replaceAllData({
        products: cloud.products,
        sales: cloud.sales,
        customers: cloud.customers,
        suppliers: cloud.suppliers,
        settings: nextSettings,
      });
      setProducts(cloud.products);
      setSales(cloud.sales);
      setCustomers(cloud.customers);
      setSuppliers(cloud.suppliers);
      setSettings(nextSettings);
      clearCloudOutbox();
      setCloudPendingCount(0);
      setCloudLastSyncAt(Date.now());
      showToast(
        settingsRef.current.language === 'ar'
          ? `تمت استعادة ${cloud.products.length} منتج و ${cloud.sales.length} فاتورة من السحابة`
          : `Restored ${cloud.products.length} products and ${cloud.sales.length} invoices from cloud`,
        'success'
      );
    } catch (err) {
      console.error('Cloud restore failed:', err);
      setCloudError(
        settingsRef.current.language === 'ar'
          ? 'تعذرت الاستعادة من السحابة. تحقق من الاتصال وحاول مجدداً.'
          : 'Restore from cloud failed. Check connection and try again.'
      );
    } finally {
      setCloudSyncing(false);
    }
  }, [cloudUser, showToast]);

  const handleCloudPushAll = useCallback(async () => {
    if (!cloudUser) return;
    setCloudSyncing(true);
    setCloudError('');
    try {
      const cloud = await fetchAllFromCloud(cloudUser.uid);
      await pushItemsToCloud(cloudUser.uid, {
        products: productsRef.current,
        sales: salesRef.current,
        customers: customersRef.current,
        suppliers: suppliersRef.current,
        settings: settingsRef.current,
        existingProductIds: new Set(cloud.products.map((p) => p.id)),
        existingSaleIds: new Set(cloud.sales.map((s) => s.id)),
        existingCustomerIds: new Set(cloud.customers.map((c) => c.id)),
        existingSupplierIds: new Set(cloud.suppliers.map((sup) => sup.id)),
        hasExistingSettings: cloud.settings !== null,
      });
      clearCloudOutbox();
      setCloudPendingCount(0);
      setCloudLastSyncAt(Date.now());
      showToast(
        settingsRef.current.language === 'ar'
          ? 'تم رفع جميع بيانات هذا الجهاز إلى حساب Google بنجاح'
          : 'Uploaded all device data to Google Cloud',
        'success'
      );
    } catch (err) {
      console.error('Cloud upload failed:', err);
      setCloudError(
        settingsRef.current.language === 'ar'
          ? 'تعذر رفع البيانات للسحابة. تحقق من الاتصال وحاول مجدداً.'
          : 'Upload to cloud failed. Check connection and try again.'
      );
    } finally {
      setCloudSyncing(false);
    }
  }, [cloudUser, showToast]);

  const cloudSyncState: CloudSyncState = useMemo(() => {
    if (!cloudUser) return 'signed_out';
    if (cloudSyncing) return 'syncing';
    if (!isOnline) return 'offline_pending';
    if (cloudError) return 'error';
    if (cloudPendingCount > 0) return 'offline_pending';
    return 'synced';
  }, [cloudUser, cloudSyncing, isOnline, cloudError, cloudPendingCount]);

  const lang = settings.language || 'ar';
  const t = STRINGS[lang];

  // Sync Tailwind dark class AND dynamic RTL/LTR direction on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    persistLanguage(lang);
  }, [lang]);

  // Process incoming product pushed from paired Mobile Scanner (idempotent!)
  const ingestMobileProduct = useCallback(
    async (incoming: SyncProductPayload) => {
      if (processedEventsRef.current.has(incoming.clientEventId)) {
        return false;
      }
      processedEventsRef.current.add(incoming.clientEventId);
      saveProcessedEventIds(processedEventsRef.current);

      const now = Date.now();
      const existing =
        (incoming.matchedProductId
          ? productsRef.current.find((p) => p.id === incoming.matchedProductId)
          : undefined) ||
        (incoming.barcode
          ? productsRef.current.find((p) => p.barcode && p.barcode === incoming.barcode)
          : undefined);

      const addedQty = Math.max(0, incoming.stock || 0);
      let priceUpdated = false;
      let savedProd: Product;

      if (existing) {
        const shouldKeep = incoming.keepPricing === true;
        const nextCostPrice = shouldKeep
          ? existing.costPrice
          : incoming.costPrice > 0
          ? incoming.costPrice
          : existing.costPrice;
        const nextCostCurrency = shouldKeep
          ? existing.costCurrency
          : incoming.costPrice > 0
          ? incoming.costCurrency
          : existing.costCurrency;
        const nextSalePrice = shouldKeep
          ? existing.salePrice
          : incoming.salePrice > 0
          ? incoming.salePrice
          : existing.salePrice;
        const nextSaleCurrency = shouldKeep
          ? existing.saleCurrency
          : incoming.salePrice > 0
          ? incoming.saleCurrency
          : existing.saleCurrency;

        priceUpdated =
          !shouldKeep &&
          (nextCostPrice !== existing.costPrice ||
            nextCostCurrency !== existing.costCurrency ||
            nextSalePrice !== existing.salePrice ||
            nextSaleCurrency !== existing.saleCurrency);

        const nextHistory: PriceHistoryEntry[] = existing.priceHistory
          ? [...existing.priceHistory]
          : [];
        if (priceUpdated) {
          nextHistory.unshift({
            at: now,
            exchangeRate: settings.exchangeRate,
            oldCostPrice: existing.costPrice,
            oldCostCurrency: existing.costCurrency,
            newCostPrice: nextCostPrice,
            newCostCurrency: nextCostCurrency,
            oldSalePrice: existing.salePrice,
            oldSaleCurrency: existing.saleCurrency,
            newSalePrice: nextSalePrice,
            newSaleCurrency: nextSaleCurrency,
            addedStock: addedQty,
            source: 'mobile',
          });
        }

        const resolvedBarcode = existing.barcode || incoming.barcode || '';
        const resolvedStatus: BarcodeStatus =
          existing.barcodeStatus && existing.barcode
            ? existing.barcodeStatus
            : resolvedBarcode
            ? incoming.barcodeStatus || 'verified'
            : 'pending_barcode';

        savedProd = {
          ...existing,
          barcode: resolvedBarcode,
          barcodeStatus: resolvedStatus,
          name: existing.name || incoming.name,
          flavor: existing.flavor || incoming.flavor,
          size: existing.size || incoming.size,
          details: incoming.details || existing.details,
          category: incoming.category || existing.category,
          stock: existing.stock + addedQty,
          costPrice: nextCostPrice,
          costCurrency: nextCostCurrency,
          salePrice: nextSalePrice,
          saleCurrency: nextSaleCurrency,
          priceHistory: nextHistory.length > 0 ? nextHistory.slice(0, 50) : undefined,
          updatedAt: now,
        };
      } else {
        const resolvedBarcode = (incoming.barcode || '').trim();
        const resolvedStatus: BarcodeStatus = resolvedBarcode
          ? incoming.barcodeStatus === 'generated'
            ? 'generated'
            : 'verified'
          : 'pending_barcode';

        savedProd = {
          id: `mob_${now}_${Math.random().toString(36).slice(2, 6)}`,
          barcode: resolvedBarcode,
          barcodeStatus: resolvedStatus,
          name: incoming.name,
          flavor: incoming.flavor,
          size: incoming.size,
          details: incoming.details || undefined,
          category: incoming.category || 'أخرى',
          stock: addedQty,
          costPrice: Math.max(0, incoming.costPrice || 0),
          costCurrency: incoming.costCurrency,
          salePrice: incoming.salePrice,
          saleCurrency: incoming.saleCurrency,
          createdAt: now,
          updatedAt: now,
        };
      }

      await saveProduct(savedProd);
      queueCloudSync('upsert_product', savedProd.id);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === savedProd.id);
        if (exists) return prev.map((p) => (p.id === savedProd.id ? savedProd : p));
        return [savedProd, ...prev];
      });
      setMobileReceivedCount((c) => c + 1);
      playMobileArrival(settings.soundEnabled);

      showToast(
        existing
          ? lang === 'ar'
            ? `وارد من الموبايل: تم تحديث «${savedProd.name}» (+${addedQty})${priceUpdated ? ' وتحديث التسعير' : ''}`
            : `From Mobile: updated "${savedProd.name}" (+${addedQty})${priceUpdated ? ' with new pricing' : ''}`
          : lang === 'ar'
          ? `وارد من الموبايل: تمت إضافة «${savedProd.name}» (${addedQty})`
          : `From Mobile: added "${savedProd.name}" (${addedQty})`,
        'success',
        {
          label: lang === 'ar' ? 'عرض في المخزون' : 'View Inventory',
          onClick: () => setActiveView('inventory'),
        }
      );
      return true;
    },
    [lang, queueCloudSync, settings.exchangeRate, settings.soundEnabled, showToast]
  );

  // Subscribe desktop to real-time SSE room
  useEffect(() => {
    if (!loaded || isMobileMode || isNativePlatform() || !roomId || roomId.length < 4) return;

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

    const pollOnce = () => {
      void fetch(`/api/sync/poll?room=${encodeURIComponent(roomId)}&role=desktop`, {
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              presence?: SyncPresence;
              pendingProducts?: SyncProductPayload[];
            } | null
          ) => {
            if (!data) return;
            setSyncConnected(true);
            if (data.presence) setSyncPresence(data.presence);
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
          }
        )
        .catch(() => {});
    };

    pollOnce();
    const pollTimer = window.setInterval(pollOnce, 1500);

    return () => {
      window.clearInterval(pollTimer);
      es.close();
      setSyncConnected(false);
    };
  }, [loaded, isMobileMode, roomId, ingestMobileProduct]);

  // Push Desktop product catalog summary to SSE room so Mobile can match existing items instantly
  useEffect(() => {
    if (!loaded || isMobileMode || isNativePlatform() || !roomId || roomId.length < 4) return;
    const timer = window.setTimeout(() => {
      const catalog: CatalogProductSummary[] = products.map((p) => ({
        id: p.id,
        barcode: p.barcode,
        name: p.name,
        flavor: p.flavor,
        size: p.size,
        category: p.category,
        stock: p.stock,
        costPrice: p.costPrice,
        costCurrency: p.costCurrency,
        salePrice: p.salePrice,
        saleCurrency: p.saleCurrency,
        unitType: p.unitType,
        pluCode: p.pluCode,
      }));
      void fetch('/api/sync/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: roomId, catalog }),
      }).catch(() => {});
    }, 100);
    return () => window.clearTimeout(timer);
  }, [loaded, isMobileMode, roomId, products]);

  const updateSettings = useCallback(
    (next: AppSettings) => {
      setSettings(next);
      void saveSettings(next);
      queueCloudSync('upsert_settings', 'app', 1200);
    },
    [queueCloudSync]
  );

  const toggleLanguage = useCallback(() => {
    const nextLang = (settings.language || 'ar') === 'ar' ? 'en' : 'ar';
    updateSettings({ ...settings, language: nextLang });
  }, [settings, updateSettings]);

  const openNewProductModal = useCallback(
    (opts?: {
      barcode?: string;
      name?: string;
      openVision?: boolean;
      pendingScan?: PendingScan;
      unitType?: UnitType;
      quickAccess?: boolean;
    }) => {
      setEditingProduct(null);
      setProductPrefill(opts?.barcode || opts?.name ? { barcode: opts?.barcode, name: opts?.name } : null);
      setModalOpenVision(Boolean(opts?.openVision));
      setModalPendingScan(opts?.pendingScan || null);
      setModalInitialUnitType(opts?.unitType || 'piece');
      setModalInitialQuickAccess(Boolean(opts?.quickAccess));
      setProductModalOpen(true);
    },
    []
  );

  const addWeightedItemToCart = useCallback(
    (product: Product, weightKg: number, labelBarcode?: string) => {
      const safeWeight = roundQty3(Math.max(0.001, weightKg));
      const addedGrams = Math.round(safeWeight * 1000);
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.productId === product.id);
        if (idx >= 0) {
          const nextQty = roundQty3(prev[idx].quantity + safeWeight);
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            quantity: nextQty,
            unitType: 'weight',
            isWeightItem: true,
            weightGrams: Math.round(nextQty * 1000),
          };
          setSelectedCartIndex(idx);
          return updated;
        }
        const nextItem: CartItem = {
          productId: product.id,
          barcode: labelBarcode || product.barcode,
          name: product.name,
          flavor: product.flavor,
          size: product.size,
          quantity: safeWeight,
          maxStock: product.stock,
          unitPrice: product.salePrice,
          unitCurrency: product.saleCurrency,
          unitCost: product.costPrice,
          costCurrency: product.costCurrency,
          unitType: 'weight',
          isWeightItem: true,
          weightGrams: addedGrams,
        };
        setSelectedCartIndex(prev.length);
        return [...prev, nextItem];
      });
      playScanSuccess(settings.soundEnabled);
    },
    [settings.soundEnabled]
  );

  const addProductToCart = useCallback(
    (product: Product) => {
      if (product.unitType === 'weight') {
        addWeightedItemToCart(product, 1);
        return;
      }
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
          unitType: 'piece',
          isWeightItem: false,
        };
        setSelectedCartIndex(prev.length);
        return [...prev, nextItem];
      });
      playScanSuccess(settings.soundEnabled);
    },
    [addWeightedItemToCart, settings.soundEnabled]
  );

  const handleBarcodeScanned = useCallback(
    (barcode: string) => {
      // If product modal is open, fill barcode directly into the product modal instead!
      if (productModalOpen) return;

      // 1) Check EAN-13 variable-weight scale barcode first (prefix 20 + 5-digit PLU + 5-digit grams + check digit)
      const parsedWeight = parseWeightBarcode(barcode);
      if (parsedWeight) {
        const weightMatch = products.find(
          (p) =>
            p.unitType === 'weight' &&
            normalizePluCode(p.pluCode || '') === parsedWeight.pluCode
        );
        if (weightMatch) {
          if (activeView !== 'pos') setActiveView('pos');
          addWeightedItemToCart(weightMatch, parsedWeight.weightKg, barcode);
          const dual = getDualPrices(
            weightMatch.salePrice,
            weightMatch.saleCurrency,
            settings.exchangeRate,
            settings.lbpRounding
          );
          const exactLbp = Math.round(dual.lbp * parsedWeight.weightKg);
          showToast(
            lang === 'ar'
              ? `${weightMatch.name} — ${formatWeight(parsedWeight.weightKg, lang)} = ${formatLbp(exactLbp, 1, lang)}`
              : `${weightMatch.name} — ${formatWeight(parsedWeight.weightKg, lang)} = ${formatLbp(exactLbp, 1, lang)}`,
            'success'
          );
          return;
        }
        playScanError(settings.soundEnabled);
        showToast(
          lang === 'ar'
            ? `لم يتم العثور على مادة موزونة برمز PLU ${parsedWeight.pluCode}`
            : `No weight item found for PLU ${parsedWeight.pluCode}`,
          'error',
          {
            label: lang === 'ar' ? 'إضافة مادة للميزان' : 'Add weight item',
            onClick: () => openNewProductModal({ unitType: 'weight' }),
          }
        );
        return;
      }

      // 2) Standard piece barcode lookup
      const match = products.find((p) => p.barcode && p.barcode === barcode);
      if (match) {
        if (activeView !== 'pos') setActiveView('pos');
        addProductToCart(match);
        showToast(
          lang === 'ar'
            ? `تمت إضافة «${match.name}» إلى الفاتورة`
            : `Added "${match.name}" to invoice`,
          'success'
        );
      } else {
        playScanError(settings.soundEnabled);
        showToast(
          lang === 'ar'
            ? `الباركود ${barcode} غير مسجل في المخزون`
            : `Barcode ${barcode} not found in inventory`,
          'error',
          {
            label: lang === 'ar' ? 'إضافته كمنتج جديد' : 'Add as new product',
            onClick: () => openNewProductModal({ barcode }),
          }
        );
      }
    },
    [
      products,
      activeView,
      productModalOpen,
      addProductToCart,
      addWeightedItemToCart,
      settings.exchangeRate,
      settings.lbpRounding,
      settings.soundEnabled,
      showToast,
      openNewProductModal,
      lang,
    ]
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
      paymentMethod: PaymentMethod;
      customerId?: string;
      newCustomer?: { name: string; phone?: string; note?: string };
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
        const isWeight = item.isWeightItem || item.unitType === 'weight';
        const lineUsd = saleDual.usd * item.quantity;
        const lineLbp = Math.round(saleDual.lbp * item.quantity);
        const lineProfit = item.unitCost > 0 ? (saleDual.usd - costDual.usd) * item.quantity : 0;

        totalUsd += lineUsd;
        totalLbp += lineLbp;
        profitUsd += lineProfit;
        itemCount += isWeight ? 1 : item.quantity;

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
          unitType: item.unitType,
          isWeightItem: isWeight,
          weightGrams: isWeight ? Math.round(item.quantity * 1000) : undefined,
        };
      });

      const roundedTotalLbp = roundLbp(totalLbp, settings.lbpRounding);
      const roundedTotalUsd = Math.round(totalUsd * 100) / 100;
      const totalPaidUsd = payment.paidUsd + toUsd(payment.paidLbp, 'LBP', settings.exchangeRate);
      const saleId = `sale_${now}_${Math.random().toString(36).slice(2, 6)}`;

      let resolvedCustomerId: string | undefined;
      let resolvedCustomerName: string | undefined;

      if (payment.paymentMethod === 'DEBT') {
        const existingCustomer = payment.customerId
          ? customers.find((c) => c.id === payment.customerId)
          : undefined;
        const entry: CustomerLedgerEntry = {
          id: `led_${now}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'debt',
          amountUsd: roundedTotalUsd,
          amountLbp: roundedTotalLbp,
          currency: 'USD',
          exchangeRate: settings.exchangeRate,
          invoiceNumber,
          saleId,
          note:
            lang === 'ar'
              ? `فاتورة بيع بالدين (${saleItems.length} صنف)`
              : `Credit invoice (${saleItems.length} items)`,
          createdAt: now,
        };

        let nextCustomer: CustomerDebt;
        if (existingCustomer) {
          nextCustomer = {
            ...existingCustomer,
            balanceUsd: Math.max(
              0,
              Math.round((existingCustomer.balanceUsd + roundedTotalUsd) * 100) / 100
            ),
            entries: [entry, ...existingCustomer.entries],
            updatedAt: now,
          };
          resolvedCustomerId = nextCustomer.id;
          resolvedCustomerName = nextCustomer.name;
          await saveCustomer(nextCustomer);
          queueCloudSync('upsert_customer', nextCustomer.id);
          setCustomers((prev) => prev.map((c) => (c.id === nextCustomer.id ? nextCustomer : c)));
        } else {
          const cleanName = (payment.newCustomer?.name || '').trim() || (lang === 'ar' ? 'زبون' : 'Customer');
          nextCustomer = {
            id: `cust_${now}_${Math.random().toString(36).slice(2, 6)}`,
            name: cleanName,
            phone: payment.newCustomer?.phone?.trim() || undefined,
            note: payment.newCustomer?.note?.trim() || undefined,
            balanceUsd: Math.max(0, roundedTotalUsd),
            entries: [entry],
            createdAt: now,
            updatedAt: now,
          };
          resolvedCustomerId = nextCustomer.id;
          resolvedCustomerName = nextCustomer.name;
          await saveCustomer(nextCustomer);
          queueCloudSync('upsert_customer', nextCustomer.id);
          setCustomers((prev) => [nextCustomer, ...prev]);
        }
      }

      const saleRecord: SaleRecord = {
        id: saleId,
        invoiceNumber,
        items: saleItems,
        itemCount,
        totalUsd: roundedTotalUsd,
        totalLbp: roundedTotalLbp,
        profitUsd,
        exchangeRate: settings.exchangeRate,
        paymentMethod: payment.paymentMethod,
        customerId: resolvedCustomerId,
        customerName: resolvedCustomerName,
        paidUsd: payment.paymentMethod === 'DEBT' ? 0 : payment.paidUsd,
        paidLbp: payment.paymentMethod === 'DEBT' ? 0 : payment.paidLbp,
        totalPaidUsd: payment.paymentMethod === 'DEBT' ? 0 : totalPaidUsd,
        changeCurrency: payment.changeCurrency,
        changeUsd: payment.paymentMethod === 'DEBT' ? 0 : payment.changeUsd,
        changeLbp:
          payment.paymentMethod === 'DEBT'
            ? 0
            : roundLbp(
                payment.changeLbp || toLbp(payment.changeUsd, 'USD', settings.exchangeRate),
                settings.lbpRounding
              ),
        createdAt: now,
      };

      const updatedProducts = await recordSaleAtomic(
        saleRecord,
        cart.map((c) => ({ productId: c.productId, quantity: c.quantity }))
      );

      queueCloudSync('create_sale', saleRecord.id);
      for (const up of updatedProducts) {
        queueCloudSync('upsert_product', up.id);
      }

      const updatedMap = new Map(updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      setSales((prev) => [saleRecord, ...prev]);
      setCart([]);
      setSelectedCartIndex(null);

      playSaleComplete(settings.soundEnabled);
      setReceiptAutoPrint(settings.autoPrintOnSale);
      setReceiptSale(saleRecord);
      showToast(
        payment.paymentMethod === 'DEBT' && resolvedCustomerName
          ? lang === 'ar'
            ? `تم تسجيل الفاتورة ${invoiceNumber} بالدين على حساب «${resolvedCustomerName}»`
            : `Invoice ${invoiceNumber} added to ${resolvedCustomerName}'s debt account`
          : lang === 'ar'
          ? `تم تسجيل الفاتورة ${invoiceNumber} وخصم الكمية من المخزون`
          : `Invoice ${invoiceNumber} recorded and stock updated`,
        'success'
      );
    },
    [cart, customers, sales.length, settings, showToast, lang, queueCloudSync]
  );

  const handleToggleQuickAccess = useCallback(
    async (product: Product) => {
      const next: Product = {
        ...product,
        isQuickAccess: !product.isQuickAccess,
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      queueCloudSync('upsert_product', next.id);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(
        next.isQuickAccess
          ? lang === 'ar'
            ? `تم تثبيت «${next.name}» في الوصول السريع`
            : `Pinned "${next.name}" to quick access`
          : lang === 'ar'
          ? `تمت إزالة «${next.name}» من الوصول السريع`
          : `Removed "${next.name}" from quick access`,
        'info'
      );
    },
    [queueCloudSync, showToast, lang]
  );

  const handleAddCustomer = useCallback(
    async (data: { name: string; phone?: string; note?: string }): Promise<CustomerDebt> => {
      const now = Date.now();
      const customer: CustomerDebt = {
        id: `cust_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: data.name.trim(),
        phone: data.phone?.trim() || undefined,
        note: data.note?.trim() || undefined,
        balanceUsd: 0,
        entries: [],
        createdAt: now,
        updatedAt: now,
      };
      await saveCustomer(customer);
      queueCloudSync('upsert_customer', customer.id);
      setCustomers((prev) => [customer, ...prev]);
      showToast(
        lang === 'ar'
          ? `تم إضافة الزبون «${customer.name}»`
          : `Added customer "${customer.name}"`,
        'success'
      );
      return customer;
    },
    [queueCloudSync, showToast, lang]
  );

  const handleRecordDebtPayment = useCallback(
    async (data: { customerId: string; amount: number; currency: Currency; note?: string }) => {
      const target = customers.find((c) => c.id === data.customerId);
      if (!target || data.amount <= 0) return;

      const now = Date.now();
      const amountUsd =
        data.currency === 'USD'
          ? Math.round(data.amount * 100) / 100
          : Math.round(toUsd(data.amount, 'LBP', settings.exchangeRate) * 100) / 100;
      const amountLbp =
        data.currency === 'LBP'
          ? Math.round(data.amount)
          : roundLbp(toLbp(data.amount, 'USD', settings.exchangeRate), settings.lbpRounding);
      const nextBalanceUsd = Math.max(
        0,
        Math.round((target.balanceUsd - amountUsd) * 100) / 100
      );

      const entry: CustomerLedgerEntry = {
        id: `led_${now}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'payment',
        amountUsd,
        amountLbp,
        currency: data.currency,
        exchangeRate: settings.exchangeRate,
        note: data.note?.trim() || undefined,
        createdAt: now,
      };

      const nextCustomer: CustomerDebt = {
        ...target,
        balanceUsd: nextBalanceUsd,
        entries: [entry, ...target.entries],
        updatedAt: now,
      };

      await saveCustomer(nextCustomer);
      queueCloudSync('upsert_customer', nextCustomer.id);
      setCustomers((prev) => prev.map((c) => (c.id === nextCustomer.id ? nextCustomer : c)));
      showToast(
        lang === 'ar'
          ? `تم تسجيل دفعة لـ «${nextCustomer.name}» — المتبقي: ${formatUsd(nextBalanceUsd)}`
          : `Payment recorded for "${nextCustomer.name}" — Remaining: ${formatUsd(nextBalanceUsd)}`,
        'success'
      );
    },
    [customers, queueCloudSync, settings.exchangeRate, settings.lbpRounding, showToast, lang]
  );

  const handleAddManualDebt = useCallback(
    async (data: { customerId: string; amount: number; currency: Currency; note?: string }) => {
      const target = customers.find((c) => c.id === data.customerId);
      if (!target || data.amount <= 0) return;

      const now = Date.now();
      const amountUsd =
        data.currency === 'USD'
          ? Math.round(data.amount * 100) / 100
          : Math.round(toUsd(data.amount, 'LBP', settings.exchangeRate) * 100) / 100;
      const amountLbp =
        data.currency === 'LBP'
          ? Math.round(data.amount)
          : roundLbp(toLbp(data.amount, 'USD', settings.exchangeRate), settings.lbpRounding);
      const nextBalanceUsd = Math.max(
        0,
        Math.round((target.balanceUsd + amountUsd) * 100) / 100
      );

      const entry: CustomerLedgerEntry = {
        id: `led_${now}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'debt',
        amountUsd,
        amountLbp,
        currency: data.currency,
        exchangeRate: settings.exchangeRate,
        note: data.note?.trim() || undefined,
        createdAt: now,
      };

      const nextCustomer: CustomerDebt = {
        ...target,
        balanceUsd: nextBalanceUsd,
        entries: [entry, ...target.entries],
        updatedAt: now,
      };

      await saveCustomer(nextCustomer);
      queueCloudSync('upsert_customer', nextCustomer.id);
      setCustomers((prev) => prev.map((c) => (c.id === nextCustomer.id ? nextCustomer : c)));
      showToast(
        lang === 'ar'
          ? `تم إضافة دين لـ «${nextCustomer.name}» — الرصيد: ${formatUsd(nextBalanceUsd)}`
          : `Added debt for "${nextCustomer.name}" — Balance: ${formatUsd(nextBalanceUsd)}`,
        'info'
      );
    },
    [customers, queueCloudSync, settings.exchangeRate, settings.lbpRounding, showToast, lang]
  );

  const handleDeleteCustomer = useCallback(
    async (customerId: string) => {
      await deleteCustomerById(customerId);
      queueCloudSync('delete_customer', customerId);
      setCustomers((prev) => prev.filter((c) => c.id !== customerId));
      showToast(lang === 'ar' ? 'تم حذف حساب الزبون' : 'Customer account deleted', 'info');
    },
    [queueCloudSync, showToast, lang]
  );

  // ---- Suppliers & Purchase Invoices Handlers ----
  const handleAddSupplier = useCallback(
    async (data: { name: string; phone?: string; note?: string }): Promise<Supplier> => {
      const now = Date.now();
      const supplier: Supplier = {
        id: `sup_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: data.name.trim(),
        phone: data.phone?.trim() || undefined,
        note: data.note?.trim() || undefined,
        invoices: [],
        payments: [],
        createdAt: now,
        updatedAt: now,
      };
      await saveSupplier(supplier);
      queueCloudSync('upsert_supplier', supplier.id);
      setSuppliers((prev) => [supplier, ...prev]);
      showToast(
        lang === 'ar' ? `تمت إضافة الشركة «${supplier.name}»` : `Added company "${supplier.name}"`,
        'success'
      );
      return supplier;
    },
    [queueCloudSync, showToast, lang]
  );

  const handleUpdateSupplier = useCallback(
    async (supplierId: string, data: { name: string; phone?: string; note?: string }) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      const next: Supplier = {
        ...target,
        name: data.name.trim(),
        phone: data.phone?.trim() || undefined,
        note: data.note?.trim() || undefined,
        updatedAt: Date.now(),
      };
      await saveSupplier(next);
      queueCloudSync('upsert_supplier', next.id);
      setSuppliers((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      showToast(lang === 'ar' ? 'تم تحديث بيانات الشركة' : 'Company updated', 'success');
    },
    [suppliers, queueCloudSync, showToast, lang]
  );

  const handleDeleteSupplier = useCallback(
    async (supplierId: string) => {
      await deleteSupplierById(supplierId);
      queueCloudSync('delete_supplier', supplierId);
      setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
      showToast(lang === 'ar' ? 'تم حذف الشركة وفواتيرها' : 'Company deleted', 'info');
    },
    [queueCloudSync, showToast, lang]
  );

  const handleSaveSupplierInvoice = useCallback(
    async (supplierId: string, invoice: SupplierInvoice) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      const exists = target.invoices.some((inv) => inv.id === invoice.id);
      const nextInvoices = exists
        ? target.invoices.map((inv) => (inv.id === invoice.id ? invoice : inv))
        : [invoice, ...target.invoices];
      const next: Supplier = {
        ...target,
        invoices: nextInvoices,
        updatedAt: Date.now(),
      };
      await saveSupplier(next);
      queueCloudSync('upsert_supplier', next.id);
      setSuppliers((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      showToast(
        lang === 'ar'
          ? exists
            ? `تم تحديث فاتورة تاريخ ${invoice.date}`
            : `تم حفظ فاتورة تاريخ ${invoice.date} ضمن «${target.name}»`
          : exists
          ? `Updated invoice (${invoice.date})`
          : `Saved invoice (${invoice.date}) for "${target.name}"`,
        'success'
      );
    },
    [suppliers, queueCloudSync, showToast, lang]
  );

  const handleDeleteSupplierInvoice = useCallback(
    async (supplierId: string, invoiceId: string) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      const next: Supplier = {
        ...target,
        invoices: target.invoices.filter((inv) => inv.id !== invoiceId),
        updatedAt: Date.now(),
      };
      await saveSupplier(next);
      queueCloudSync('upsert_supplier', next.id);
      setSuppliers((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      showToast(lang === 'ar' ? 'تم حذف الفاتورة' : 'Invoice deleted', 'info');
    },
    [suppliers, queueCloudSync, showToast, lang]
  );

  const handleRecordSupplierPayment = useCallback(
    async (
      supplierId: string,
      payment: { amount: number; currency: Currency; date: string; note?: string }
    ) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target || payment.amount <= 0) return;
      const now = Date.now();
      const amountUsd =
        payment.currency === 'USD'
          ? Math.round(payment.amount * 100) / 100
          : Math.round(toUsd(payment.amount, 'LBP', settings.exchangeRate) * 100) / 100;
      const amountLbp =
        payment.currency === 'LBP'
          ? Math.round(payment.amount)
          : roundLbp(toLbp(payment.amount, 'USD', settings.exchangeRate), settings.lbpRounding);
      const entry: SupplierPayment = {
        id: `spay_${now}_${Math.random().toString(36).slice(2, 6)}`,
        amount: payment.amount,
        currency: payment.currency,
        amountUsd,
        amountLbp,
        exchangeRate: settings.exchangeRate,
        date: payment.date,
        note: payment.note?.trim() || undefined,
        createdAt: now,
      };
      const next: Supplier = {
        ...target,
        payments: [entry, ...target.payments],
        updatedAt: now,
      };
      await saveSupplier(next);
      queueCloudSync('upsert_supplier', next.id);
      setSuppliers((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      showToast(
        lang === 'ar'
          ? `تم خصم دفعة (${payment.currency === 'USD' ? formatUsd(payment.amount) : formatLbp(payment.amount, 1, 'ar')}) من حساب «${target.name}»`
          : `Deducted payment from "${target.name}"`,
        'success'
      );
    },
    [suppliers, queueCloudSync, settings.exchangeRate, settings.lbpRounding, showToast, lang]
  );

  const handleDeleteSupplierPayment = useCallback(
    async (supplierId: string, paymentId: string) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      const next: Supplier = {
        ...target,
        payments: target.payments.filter((p) => p.id !== paymentId),
        updatedAt: Date.now(),
      };
      await saveSupplier(next);
      queueCloudSync('upsert_supplier', next.id);
      setSuppliers((prev) => prev.map((s) => (s.id === next.id ? next : s)));
      showToast(lang === 'ar' ? 'تم حذف الدفعة وإعادتها للرصيد' : 'Payment removed', 'info');
    },
    [suppliers, queueCloudSync, showToast, lang]
  );

  const handleSaveProduct = useCallback(
    async (product: Product, resolvedPendingScanId?: string) => {
      await saveProduct(product);
      queueCloudSync('upsert_product', product.id);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === product.id);
        if (exists) return prev.map((p) => (p.id === product.id ? product : p));
        return [product, ...prev];
      });
      if (resolvedPendingScanId) {
        await deletePendingScan(resolvedPendingScanId);
        setPendingScans((prev) => prev.filter((ps) => ps.id !== resolvedPendingScanId));
      }
      showToast(
        lang === 'ar' ? `تم حفظ «${product.name}» بنجاح` : `Saved "${product.name}"`,
        'success'
      );
    },
    [queueCloudSync, showToast, lang]
  );

  const handleAdjustStock = useCallback(
    async (product: Product, delta: number) => {
      const next: Product = {
        ...product,
        stock: Math.max(0, product.stock + delta),
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      queueCloudSync('upsert_product', next.id);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
    },
    [queueCloudSync]
  );

  const handleConfirmDeleteProduct = useCallback(async () => {
    if (!deleteTarget) return;
    await deleteProductById(deleteTarget.id);
    queueCloudSync('delete_product', deleteTarget.id);
    setProducts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    setCart((prev) => prev.filter((c) => c.productId !== deleteTarget.id));
    showToast(
      lang === 'ar'
        ? `تم حذف «${deleteTarget.name}» من المخزون`
        : `Deleted "${deleteTarget.name}" from inventory`,
      'info'
    );
    setDeleteTarget(null);
  }, [deleteTarget, queueCloudSync, showToast, lang]);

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
      showToast(
        lang === 'ar'
          ? 'تم حفظ الصورة في قائمة الانتظار لتحليلها لاحقاً عند عودة الإنترنت'
          : 'Image saved to queue for later analysis when back online',
        'info'
      );
    },
    [showToast, lang]
  );

  const handleDeletePendingScan = useCallback(async (id: string) => {
    await deletePendingScan(id);
    setPendingScans((prev) => prev.filter((ps) => ps.id !== id));
  }, []);

  const handleExportJson = useCallback(() => {
    exportJsonBackup(products, sales, settings, pendingScans, customers, suppliers);
    showToast(
      lang === 'ar' ? 'تم تصدير النسخة الاحتياطية (JSON) بنجاح' : 'JSON backup exported',
      'success'
    );
  }, [products, sales, settings, pendingScans, customers, suppliers, showToast, lang]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const data = await parseJsonBackup(file);
        await replaceAllData(data);
        setProducts(data.products);
        setSales(data.sales);
        setCustomers(data.customers || []);
        setSuppliers(data.suppliers || []);
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.pendingScans) setPendingScans(data.pendingScans);
        for (const p of data.products) enqueueSyncOp('upsert_product', p.id);
        for (const s of data.sales) enqueueSyncOp('create_sale', s.id);
        for (const c of data.customers || []) enqueueSyncOp('upsert_customer', c.id);
        for (const sup of data.suppliers || []) enqueueSyncOp('upsert_supplier', sup.id);
        const queued = enqueueSyncOp('upsert_settings', 'app');
        setCloudPendingCount(queued.length);
        if (cloudUserRef.current && isOnlineRef.current) {
          scheduleOutboxFlush(500);
        }
        showToast(
          lang === 'ar'
            ? `تمت استعادة ${data.products.length} منتج و ${data.sales.length} فاتورة`
            : `Restored ${data.products.length} products and ${data.sales.length} invoices`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : lang === 'ar'
            ? 'تعذر قراءة ملف النسخة الاحتياطية'
            : 'Could not read backup file',
          'error'
        );
      }
    },
    [scheduleOutboxFlush, showToast, lang]
  );

  const handleExportExcel = useCallback(() => {
    exportExcelBackup(products, sales, settings);
    showToast(
      lang === 'ar' ? 'تم تصدير ملف Excel بنجاح' : 'Excel file exported',
      'success'
    );
  }, [products, sales, settings, showToast, lang]);

  const handleImportExcel = useCallback(
    async (file: File) => {
      try {
        const incoming = await parseExcelProducts(file);
        const merged = await mergeImportedProducts(incoming);
        setProducts(merged);
        for (const p of merged) enqueueSyncOp('upsert_product', p.id);
        setCloudPendingCount(loadCloudOutbox().length);
        if (cloudUserRef.current && isOnlineRef.current) {
          scheduleOutboxFlush(500);
        }
        showToast(
          lang === 'ar'
            ? `تم استيراد ودمج ${incoming.length} منتج من ملف Excel`
            : `Imported and merged ${incoming.length} products from Excel`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : lang === 'ar'
            ? 'تعذر استيراد ملف Excel'
            : 'Could not import Excel file',
          'error'
        );
      }
    },
    [scheduleOutboxFlush, showToast, lang]
  );

  const handleResetAllData = useCallback(async () => {
    await clearAllDataAndReset();
    setProducts([]);
    setSales([]);
    setCustomers([]);
    setSuppliers([]);
    setPendingScans([]);
    setCart([]);
    setSettings(DEFAULT_SETTINGS);
    showToast(
      lang === 'ar' ? 'تم مسح جميع البيانات المحلية وإعادة التهيئة' : 'All local data cleared and reset',
      'info'
    );
  }, [showToast, lang]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock < settings.lowStockThreshold).length,
    [products, settings.lowStockThreshold]
  );

  const existingBarcodes = useMemo(
    () => new Set(products.map((p) => p.barcode).filter(Boolean)),
    [products]
  );

  const existingPlus = useMemo(
    () =>
      new Set(
        products
          .filter((p) => p.unitType === 'weight' && p.pluCode)
          .map((p) => normalizePluCode(p.pluCode || ''))
      ),
    [products]
  );

  const handleConvertToWeight = useCallback(
    async (product: Product): Promise<Product> => {
      const nextPlu = product.pluCode
        ? normalizePluCode(product.pluCode)
        : generateUniquePlu(existingPlus);
      const next: Product = {
        ...product,
        unitType: 'weight',
        pluCode: nextPlu,
        barcodeStatus: 'verified',
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      queueCloudSync('upsert_product', next.id);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(
        lang === 'ar'
          ? `تم تحويل «${next.name}» إلى الميزان (PLU ${nextPlu})`
          : `Converted "${next.name}" to scale (PLU ${nextPlu})`,
        'success'
      );
      return next;
    },
    [existingPlus, queueCloudSync, showToast, lang]
  );

  const handleSaveProductBarcode = useCallback(
    async (product: Product, newBarcode: string) => {
      const next: Product = {
        ...product,
        barcode: newBarcode,
        barcodeStatus: 'generated',
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      queueCloudSync('upsert_product', next.id);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(
        lang === 'ar'
          ? `تم توليد باركود جديد (${newBarcode}) للمنتج «${product.name}»`
          : `Generated barcode (${newBarcode}) for "${product.name}"`,
        'success'
      );
    },
    [queueCloudSync, showToast, lang]
  );

  const handleUpdateLabelSettings = useCallback(
    (nextLabelSettings: LabelSettings) => {
      updateSettings({ ...settings, labelSettings: nextLabelSettings });
    },
    [settings, updateSettings]
  );

  const handleUpdateExchangeRate = useCallback(
    (rate: number) => {
      updateSettings({ ...settings, exchangeRate: rate });
      showToast(
        lang === 'ar'
          ? `تم تحديث سعر الصرف إلى 1$ = ${rate.toLocaleString('en-US')} ل.ل`
          : `Exchange rate updated to 1$ = ${rate.toLocaleString('en-US')} LBP`,
        'success'
      );
    },
    [settings, updateSettings, showToast, lang]
  );

  const handleToggleTheme = useCallback(() => {
    updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' });
  }, [settings, updateSettings]);

  const handleToggleSound = useCallback(() => {
    updateSettings({ ...settings, soundEnabled: !settings.soundEnabled });
  }, [settings, updateSettings]);

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B1117]">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.brand}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'جاري تحميل قاعدة البيانات المحلية...' : 'Loading local database...'}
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
        language={lang}
        exchangeRate={settings.exchangeRate}
        onToggleTheme={() =>
          updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        onToggleLanguage={toggleLanguage}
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
      {activeView !== 'pos' && (
        <TopBar
          activeView={activeView}
          onViewChange={setActiveView}
          settings={settings}
          onUpdateExchangeRate={handleUpdateExchangeRate}
          onToggleTheme={handleToggleTheme}
          onToggleSound={handleToggleSound}
          onToggleLanguage={toggleLanguage}
          onQuickBackupJson={handleExportJson}
          onOpenPairMobile={() => setPairModalOpen(true)}
          mobileConnectedCount={syncPresence.mobileCount}
          lowStockCount={lowStockCount}
          pendingScanCount={pendingScans.length}
          isOnline={isOnline}
          cloudSyncState={cloudSyncState}
          cloudPendingCount={cloudPendingCount}
          cloudEmail={cloudUser?.email}
        />
      )}

      <main className="flex-1 min-h-0">
        {activeView === 'pos' && (
          <PosView
            products={products}
            customers={customers}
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
            onToggleQuickAccess={(product) => void handleToggleQuickAccess(product)}
            onOpenNewProduct={(prefill) => openNewProductModal(prefill)}
            onCompleteSale={(payment) => void handleCompleteSale(payment)}
            onNavigate={setActiveView}
            onUpdateExchangeRate={handleUpdateExchangeRate}
            onToggleTheme={handleToggleTheme}
            onToggleSound={handleToggleSound}
            onToggleLanguage={toggleLanguage}
            onQuickBackupJson={handleExportJson}
            onOpenPairMobile={() => setPairModalOpen(true)}
            mobileConnectedCount={syncPresence.mobileCount}
            lowStockCount={lowStockCount}
            completeTriggerCount={completeTriggerCount}
            cloudSyncState={cloudSyncState}
            cloudPendingCount={cloudPendingCount}
            cloudEmail={cloudUser?.email}
          />
        )}

        {activeView === 'debts' && (
          <DebtsView
            customers={customers}
            settings={settings}
            onAddCustomer={handleAddCustomer}
            onRecordPayment={handleRecordDebtPayment}
            onAddManualDebt={handleAddManualDebt}
            onDeleteCustomer={handleDeleteCustomer}
          />
        )}

        {activeView === 'suppliers' && (
          <SuppliersView
            suppliers={suppliers}
            settings={settings}
            isOnline={isOnline}
            onAddSupplier={handleAddSupplier}
            onUpdateSupplier={handleUpdateSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            onSaveInvoice={handleSaveSupplierInvoice}
            onDeleteInvoice={handleDeleteSupplierInvoice}
            onRecordPayment={handleRecordSupplierPayment}
            onDeletePayment={handleDeleteSupplierPayment}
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
              setModalInitialQuickAccess(false);
              setProductModalOpen(true);
            }}
            onDelete={(product) => setDeleteTarget(product)}
            onAdjustStock={(product, delta) => void handleAdjustStock(product, delta)}
            onPrintBarcode={(product) => {
              setLabelTargetProductId(product.id);
              setActiveView('labels');
            }}
            onWeighProduct={(product) => {
              setScaleTargetProductId(product.id);
              setActiveView('scale');
            }}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeView === 'scale' && (
          <ScaleView
            products={products}
            settings={settings}
            preselectedProductId={scaleTargetProductId}
            onAddNewWeightProduct={() => openNewProductModal({ unitType: 'weight' })}
            onConvertToWeight={handleConvertToWeight}
            onAddWeightedItemToCart={(product, weightKg, labelBarcode) => {
              addWeightedItemToCart(product, weightKg, labelBarcode);
              setActiveView('pos');
              showToast(
                lang === 'ar'
                  ? `تمت إضافة «${product.name}» (${formatWeight(weightKg, lang)}) إلى الكاشير`
                  : `Added "${product.name}" (${formatWeight(weightKg, lang)}) to POS`,
                'success'
              );
            }}
            onEditProduct={(product) => {
              setEditingProduct(product);
              setProductPrefill(null);
              setModalOpenVision(false);
              setModalPendingScan(null);
              setModalInitialUnitType('weight');
              setProductModalOpen(true);
            }}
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
              showToast(
                lang === 'ar' ? 'تم حفظ الإعدادات بنجاح' : 'Settings saved',
                'success'
              );
            }}
            onExportJson={handleExportJson}
            onImportJson={(file) => void handleImportJson(file)}
            onExportExcel={handleExportExcel}
            onImportExcel={(file) => void handleImportExcel(file)}
            onAnalyzePendingScan={(scan) => openNewProductModal({ pendingScan: scan, openVision: true })}
            onDeletePendingScan={(id) => void handleDeletePendingScan(id)}
            onResetAllData={() => void handleResetAllData()}
            cloudUser={cloudUser}
            cloudAuthLoading={cloudAuthLoading}
            cloudSyncState={cloudSyncState}
            cloudPendingCount={cloudPendingCount}
            cloudLastSyncAt={cloudLastSyncAt}
            cloudError={cloudError}
            onCloudSignIn={() => void handleCloudSignIn()}
            onCloudSignOut={() => void handleCloudSignOut()}
            onCloudSyncNow={() => {
              if (cloudUser) void runSmartCloudSync(cloudUser, false);
            }}
            onCloudRestore={() => void handleCloudRestore()}
            onCloudPushAll={() => void handleCloudPushAll()}
          />
        )}
      </main>

      {/* Add/Edit Product + AI Vision Modal */}
      <ProductModal
        isOpen={productModalOpen}
        editingProduct={editingProduct}
        existingBarcodes={existingBarcodes}
        existingPlus={existingPlus}
        prefill={productPrefill}
        initialPendingScan={modalPendingScan}
        initialOpenVision={modalOpenVision}
        initialUnitType={modalInitialUnitType}
        initialQuickAccess={modalInitialQuickAccess}
        settings={settings}
        isOnline={isOnline}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
          setProductPrefill(null);
          setModalPendingScan(null);
          setModalOpenVision(false);
          setModalInitialUnitType('piece');
          setModalInitialQuickAccess(false);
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
              {lang === 'ar' ? 'تأكيد حذف المنتج' : 'Confirm Product Deletion'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {lang === 'ar' ? (
                <>
                  هل تريد حذف <strong>«{deleteTarget.name}»</strong> نهائياً من المخزون؟ لا يمكن التراجع عن هذا الإجراء.
                </>
              ) : (
                <>
                  Delete <strong>"{deleteTarget.name}"</strong> permanently from inventory? This cannot be undone.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteProduct()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                {t.delete}
              </button>
            </div>
          </div>
        </div>
      )}

      <PairMobileModal
        isOpen={pairModalOpen}
        roomId={roomId}
        language={lang}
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
          showToast(
            lang === 'ar' ? `تم إنشاء رمز ربط جديد: ${fresh}` : `New pairing code: ${fresh}`,
            'info'
          );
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
          <span>{lang === 'ar' ? 'وضع عدم الاتصال — البيانات محفوظة محلياً' : 'Offline mode — data saved locally'}</span>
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
            aria-label={t.close}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
