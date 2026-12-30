import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_LABEL_SETTINGS,
  DEFAULT_SETTINGS,
  type AppSettings,
  type BarcodeStatus,
  type Currency,
  type CustomerDebt,
  type CustomerLedgerEntry,
  type LabelSettings,
  type PaymentMethod,
  type PriceHistoryEntry,
  type Product,
  type SaleItem,
  type SaleRecord,
  type Supplier,
  type SupplierInvoice,
  type SupplierPayment,
  type UnitType,
} from '../types';

const LAST_SYNC_KEY_PREFIX = 'raseed_cloud_last_sync_';
const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  if (cleaned.length >= 1 && VALID_ID_RE.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(raw: unknown, max: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.slice(0, max);
}

function finiteNum(raw: unknown, fallback = 0, min?: number, max?: number): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
  let out = n;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !('_methodName' in (v as Record<string, unknown>))) {
        out[k] = stripUndefined(v);
      } else if (Array.isArray(v)) {
        out[k] = v.map((item) => stripUndefined(item));
      } else {
        out[k] = v;
      }
    }
    return out as T;
  }
  return obj;
}

function normalizeLabelSettings(raw: Partial<LabelSettings> | undefined): LabelSettings {
  const merged = { ...DEFAULT_LABEL_SETTINGS, ...(raw || {}) };
  return {
    widthCm: finiteNum(merged.widthCm, 5, 1, 30),
    heightCm: finiteNum(merged.heightCm, 3, 1, 30),
    marginMm: finiteNum(merged.marginMm, 2, 0, 20),
    align: merged.align === 'right' || merged.align === 'left' ? merged.align : 'center',
    printMode: merged.printMode === 'a4-grid' ? 'a4-grid' : 'thermal',
    barcodeFormat: merged.barcodeFormat === 'CODE128' ? 'CODE128' : 'EAN13',
    barcodeHeightPx: finiteNum(merged.barcodeHeightPx, 42, 10, 200),
    fontSizePt: finiteNum(merged.fontSizePt, 9, 4, 36),
    showName: Boolean(merged.showName),
    showFlavor: Boolean(merged.showFlavor),
    showPriceUsd: Boolean(merged.showPriceUsd),
    showPriceLbp: Boolean(merged.showPriceLbp),
    showBarcodeNumber: Boolean(merged.showBarcodeNumber),
    showStoreName: Boolean(merged.showStoreName),
    showBorderPreview: Boolean(merged.showBorderPreview),
  };
}

function buildSettingsPayload(uid: string, settings: AppSettings, isCreate: boolean) {
  const base: Record<string, unknown> = {
    language: settings.language === 'en' ? 'en' : 'ar',
    exchangeRate: finiteNum(settings.exchangeRate, 89500, 1, 100000000),
    storeName: clampStr(settings.storeName, 160),
    storePhone: clampStr(settings.storePhone, 60),
    storeAddress: clampStr(settings.storeAddress, 240),
    receiptFooter: clampStr(settings.receiptFooter, 400),
    paperSize:
      settings.paperSize === '58mm' || settings.paperSize === 'A4' || settings.paperSize === 'A5'
        ? settings.paperSize
        : '80mm',
    soundEnabled: Boolean(settings.soundEnabled),
    theme: settings.theme === 'dark' ? 'dark' : 'light',
    autoPrintOnSale: Boolean(settings.autoPrintOnSale),
    lbpRounding: finiteNum(settings.lbpRounding, 1000, 0, 100000),
    lowStockThreshold: finiteNum(settings.lowStockThreshold, 5, 0, 10000),
    labelSettings: normalizeLabelSettings(settings.labelSettings),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  base.whishAccountName = clampStr(settings.whishAccountName || '', 160);
  base.whishAccountNumber = clampStr(settings.whishAccountNumber || '', 200);
  base.whishQrImage =
    typeof settings.whishQrImage === 'string' && settings.whishQrImage.length <= 200000
      ? settings.whishQrImage
      : '';
  return isCreate
    ? { ownerId: uid, ...base, createdAt: serverTimestamp() }
    : base;
}

function buildProductPayload(uid: string, p: Product, isCreate: boolean) {
  const safeId = sanitizeId(p.id, 'p');
  const base: Record<string, unknown> = {
    barcode: clampStr(p.barcode, 80),
    name: clampStr(p.name || 'منتج', 200, 'منتج'),
    flavor: clampStr(p.flavor, 120),
    size: clampStr(p.size, 120),
    category: clampStr(p.category || 'أخرى', 120, 'أخرى'),
    stock: finiteNum(p.stock, 0, 0, 10000000),
    costPrice: finiteNum(p.costPrice, 0, 0, 10000000000),
    costCurrency: (p.costCurrency === 'LBP' ? 'LBP' : 'USD') as Currency,
    salePrice: finiteNum(p.salePrice, 0, 0, 10000000000),
    saleCurrency: (p.saleCurrency === 'LBP' ? 'LBP' : 'USD') as Currency,
    createdAtMs: finiteNum(p.createdAt, Date.now(), 0),
    updatedAtMs: finiteNum(p.updatedAt, Date.now(), 0),
    updatedAt: serverTimestamp(),
  };
  if (p.barcodeStatus && ['verified', 'pending_barcode', 'generated'].includes(p.barcodeStatus)) {
    base.barcodeStatus = p.barcodeStatus as BarcodeStatus;
  }
  if (typeof p.details === 'string' && p.details.length > 0) {
    base.details = clampStr(p.details, 500);
  }
  if (Array.isArray(p.priceHistory)) {
    base.priceHistory = p.priceHistory.slice(0, 100).map((h: PriceHistoryEntry) => stripUndefined(h));
  }
  if (p.unitType === 'piece' || p.unitType === 'weight') {
    base.unitType = p.unitType as UnitType;
  }
  if (typeof p.pluCode === 'string' && p.pluCode.length > 0) {
    base.pluCode = clampStr(p.pluCode, 20);
  }
  if (typeof p.isQuickAccess === 'boolean') {
    base.isQuickAccess = p.isQuickAccess;
  }
  return isCreate
    ? { ownerId: uid, id: safeId, ...base, createdAt: serverTimestamp() }
    : base;
}

function buildSalePayload(uid: string, s: SaleRecord) {
  const safeId = sanitizeId(s.id, 'sale');
  const payload: Record<string, unknown> = {
    ownerId: uid,
    id: safeId,
    invoiceNumber: clampStr(s.invoiceNumber || safeId, 80, safeId),
    items: (s.items || []).slice(0, 200).map((it: SaleItem) => stripUndefined(it)),
    itemCount: finiteNum(s.itemCount, 0, 0),
    totalUsd: finiteNum(s.totalUsd, 0, 0),
    totalLbp: finiteNum(s.totalLbp, 0, 0),
    profitUsd: finiteNum(s.profitUsd, 0),
    exchangeRate: finiteNum(s.exchangeRate, 89500, 1),
    paidUsd: finiteNum(s.paidUsd, 0, 0),
    paidLbp: finiteNum(s.paidLbp, 0, 0),
    totalPaidUsd: finiteNum(s.totalPaidUsd, 0, 0),
    changeCurrency: (s.changeCurrency === 'LBP' ? 'LBP' : 'USD') as Currency,
    changeUsd: finiteNum(s.changeUsd, 0, 0),
    changeLbp: finiteNum(s.changeLbp, 0, 0),
    createdAtMs: finiteNum(s.createdAt, Date.now(), 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (s.paymentMethod && ['LBP', 'USD', 'WHISH', 'DEBT'].includes(s.paymentMethod)) {
    payload.paymentMethod = s.paymentMethod as PaymentMethod;
  }
  if (typeof s.customerId === 'string' && VALID_ID_RE.test(s.customerId)) {
    payload.customerId = clampStr(s.customerId, 128);
  }
  if (typeof s.customerName === 'string' && s.customerName.length > 0) {
    payload.customerName = clampStr(s.customerName, 160);
  }
  return payload;
}

function buildCustomerPayload(uid: string, c: CustomerDebt, isCreate: boolean) {
  const safeId = sanitizeId(c.id, 'cust');
  const base: Record<string, unknown> = {
    name: clampStr(c.name || 'زبون', 160, 'زبون'),
    balanceUsd: finiteNum(c.balanceUsd, 0, 0),
    entries: (c.entries || []).slice(0, 500).map((e: CustomerLedgerEntry) => stripUndefined(e)),
    createdAtMs: finiteNum(c.createdAt, Date.now(), 0),
    updatedAtMs: finiteNum(c.updatedAt, Date.now(), 0),
    updatedAt: serverTimestamp(),
  };
  if (typeof c.phone === 'string' && c.phone.length > 0) {
    base.phone = clampStr(c.phone, 60);
  }
  if (typeof c.note === 'string' && c.note.length > 0) {
    base.note = clampStr(c.note, 500);
  }
  return isCreate
    ? { ownerId: uid, id: safeId, ...base, createdAt: serverTimestamp() }
    : base;
}

function buildSupplierPayload(uid: string, sup: Supplier, isCreate: boolean) {
  const safeId = sanitizeId(sup.id, 'sup');
  const base: Record<string, unknown> = {
    name: clampStr(sup.name || 'شركة', 160, 'شركة'),
    invoices: (sup.invoices || []).slice(0, 200).map((inv: SupplierInvoice) =>
      stripUndefined({
        ...inv,
        items: (inv.items || []).slice(0, 200).map((it) => stripUndefined(it)),
      })
    ),
    payments: (sup.payments || []).slice(0, 500).map((pay: SupplierPayment) => stripUndefined(pay)),
    createdAtMs: finiteNum(sup.createdAt, Date.now(), 0),
    updatedAtMs: finiteNum(sup.updatedAt, Date.now(), 0),
    updatedAt: serverTimestamp(),
  };
  if (typeof sup.phone === 'string' && sup.phone.length > 0) {
    base.phone = clampStr(sup.phone, 60);
  }
  if (typeof sup.note === 'string' && sup.note.length > 0) {
    base.note = clampStr(sup.note, 500);
  }
  return isCreate
    ? { ownerId: uid, id: safeId, ...base, createdAt: serverTimestamp() }
    : base;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  const msg = (err as { message?: string }).message || '';
  return code === 'not-found' || msg.includes('No document to update');
}

export function loadLastSyncAt(uid: string): number | null {
  try {
    const raw = localStorage.getItem(`${LAST_SYNC_KEY_PREFIX}${uid}`);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveLastSyncAt(uid: string, at: number = Date.now()): void {
  try {
    localStorage.setItem(`${LAST_SYNC_KEY_PREFIX}${uid}`, String(at));
  } catch {
    // ignore
  }
}

export async function upsertSettingsToCloud(uid: string, settings: AppSettings): Promise<void> {
  const path = `users/${uid}/settings/app`;
  const ref = doc(db, 'users', uid, 'settings', 'app');
  try {
    try {
      await updateDoc(ref, buildSettingsPayload(uid, settings, false));
    } catch (err) {
      if (isNotFoundError(err)) {
        await setDoc(ref, buildSettingsPayload(uid, settings, true));
      } else {
        throw err;
      }
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertProductToCloud(uid: string, product: Product): Promise<void> {
  const safeId = sanitizeId(product.id, 'p');
  const path = `users/${uid}/products/${safeId}`;
  const ref = doc(db, 'users', uid, 'products', safeId);
  try {
    try {
      await updateDoc(ref, buildProductPayload(uid, product, false));
    } catch (err) {
      if (isNotFoundError(err)) {
        await setDoc(ref, buildProductPayload(uid, product, true));
      } else {
        throw err;
      }
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteProductFromCloud(uid: string, productId: string): Promise<void> {
  const safeId = sanitizeId(productId, 'p');
  const path = `users/${uid}/products/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'products', safeId));
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveSaleToCloud(uid: string, sale: SaleRecord): Promise<void> {
  const safeId = sanitizeId(sale.id, 'sale');
  const path = `users/${uid}/sales/${safeId}`;
  const ref = doc(db, 'users', uid, 'sales', safeId);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, buildSalePayload(uid, sale));
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function upsertCustomerToCloud(uid: string, customer: CustomerDebt): Promise<void> {
  const safeId = sanitizeId(customer.id, 'cust');
  const path = `users/${uid}/customers/${safeId}`;
  const ref = doc(db, 'users', uid, 'customers', safeId);
  try {
    try {
      await updateDoc(ref, buildCustomerPayload(uid, customer, false));
    } catch (err) {
      if (isNotFoundError(err)) {
        await setDoc(ref, buildCustomerPayload(uid, customer, true));
      } else {
        throw err;
      }
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCustomerFromCloud(uid: string, customerId: string): Promise<void> {
  const safeId = sanitizeId(customerId, 'cust');
  const path = `users/${uid}/customers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customers', safeId));
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertSupplierToCloud(uid: string, supplier: Supplier): Promise<void> {
  const safeId = sanitizeId(supplier.id, 'sup');
  const path = `users/${uid}/suppliers/${safeId}`;
  const ref = doc(db, 'users', uid, 'suppliers', safeId);
  try {
    try {
      await updateDoc(ref, buildSupplierPayload(uid, supplier, false));
    } catch (err) {
      if (isNotFoundError(err)) {
        await setDoc(ref, buildSupplierPayload(uid, supplier, true));
      } else {
        throw err;
      }
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSupplierFromCloud(uid: string, supplierId: string): Promise<void> {
  const safeId = sanitizeId(supplierId, 'sup');
  const path = `users/${uid}/suppliers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'suppliers', safeId));
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface CloudSnapshotData {
  products: Product[];
  sales: SaleRecord[];
  customers: CustomerDebt[];
  suppliers: Supplier[];
  settings: AppSettings | null;
}

export async function fetchAllFromCloud(uid: string): Promise<CloudSnapshotData> {
  const settingsPath = `users/${uid}/settings/app`;
  const productsPath = `users/${uid}/products`;
  const salesPath = `users/${uid}/sales`;
  const customersPath = `users/${uid}/customers`;
  const suppliersPath = `users/${uid}/suppliers`;

  let settings: AppSettings | null = null;
  try {
    const sSnap = await getDoc(doc(db, 'users', uid, 'settings', 'app'));
    if (sSnap.exists()) {
      const d = sSnap.data();
      settings = {
        ...DEFAULT_SETTINGS,
        language: d.language === 'en' ? 'en' : 'ar',
        exchangeRate: finiteNum(d.exchangeRate, DEFAULT_SETTINGS.exchangeRate, 1),
        storeName: clampStr(d.storeName, 160, DEFAULT_SETTINGS.storeName),
        storePhone: clampStr(d.storePhone, 60, DEFAULT_SETTINGS.storePhone),
        storeAddress: clampStr(d.storeAddress, 240, DEFAULT_SETTINGS.storeAddress),
        receiptFooter: clampStr(d.receiptFooter, 400, DEFAULT_SETTINGS.receiptFooter),
        paperSize:
          d.paperSize === '58mm' || d.paperSize === 'A4' || d.paperSize === 'A5'
            ? d.paperSize
            : '80mm',
        soundEnabled: Boolean(d.soundEnabled),
        theme: d.theme === 'dark' ? 'dark' : 'light',
        autoPrintOnSale: Boolean(d.autoPrintOnSale),
        lbpRounding: finiteNum(d.lbpRounding, 1000, 0),
        lowStockThreshold: finiteNum(d.lowStockThreshold, 5, 0),
        labelSettings: normalizeLabelSettings(d.labelSettings as Partial<LabelSettings>),
        whishAccountName: typeof d.whishAccountName === 'string' ? d.whishAccountName : undefined,
        whishAccountNumber: typeof d.whishAccountNumber === 'string' ? d.whishAccountNumber : undefined,
        whishQrImage: typeof d.whishQrImage === 'string' ? d.whishQrImage : undefined,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, settingsPath);
  }

  let products: Product[] = [];
  try {
    const pQ = query(
      collection(db, 'users', uid, 'products'),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const pSnap = await getDocs(pQ);
    products = pSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        barcode: String(d.barcode || ''),
        barcodeStatus: d.barcodeStatus as BarcodeStatus | undefined,
        name: String(d.name || ''),
        flavor: String(d.flavor || ''),
        size: String(d.size || ''),
        details: typeof d.details === 'string' ? d.details : undefined,
        category: String(d.category || 'أخرى'),
        stock: finiteNum(d.stock, 0, 0),
        costPrice: finiteNum(d.costPrice, 0, 0),
        costCurrency: d.costCurrency === 'LBP' ? 'LBP' : 'USD',
        salePrice: finiteNum(d.salePrice, 0, 0),
        saleCurrency: d.saleCurrency === 'LBP' ? 'LBP' : 'USD',
        priceHistory: Array.isArray(d.priceHistory) ? (d.priceHistory as PriceHistoryEntry[]) : undefined,
        unitType: d.unitType === 'weight' ? 'weight' : d.unitType === 'piece' ? 'piece' : undefined,
        pluCode: typeof d.pluCode === 'string' ? d.pluCode : undefined,
        isQuickAccess: typeof d.isQuickAccess === 'boolean' ? d.isQuickAccess : undefined,
        createdAt: finiteNum(d.createdAtMs, Date.now(), 0),
        updatedAt: finiteNum(d.updatedAtMs, Date.now(), 0),
      };
    });
    products.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, productsPath);
  }

  let sales: SaleRecord[] = [];
  try {
    const sQ = query(
      collection(db, 'users', uid, 'sales'),
      where('ownerId', '==', uid),
      limit(1500)
    );
    const sSnap = await getDocs(sQ);
    sales = sSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        invoiceNumber: String(d.invoiceNumber || ''),
        items: Array.isArray(d.items) ? (d.items as SaleItem[]) : [],
        itemCount: finiteNum(d.itemCount, 0, 0),
        totalUsd: finiteNum(d.totalUsd, 0, 0),
        totalLbp: finiteNum(d.totalLbp, 0, 0),
        profitUsd: finiteNum(d.profitUsd, 0),
        exchangeRate: finiteNum(d.exchangeRate, 89500, 1),
        paidUsd: finiteNum(d.paidUsd, 0, 0),
        paidLbp: finiteNum(d.paidLbp, 0, 0),
        totalPaidUsd: finiteNum(d.totalPaidUsd, 0, 0),
        changeCurrency: d.changeCurrency === 'LBP' ? 'LBP' : 'USD',
        changeUsd: finiteNum(d.changeUsd, 0, 0),
        changeLbp: finiteNum(d.changeLbp, 0, 0),
        paymentMethod: d.paymentMethod as PaymentMethod | undefined,
        customerId: typeof d.customerId === 'string' ? d.customerId : undefined,
        customerName: typeof d.customerName === 'string' ? d.customerName : undefined,
        createdAt: finiteNum(d.createdAtMs, Date.now(), 0),
      };
    });
    sales.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, salesPath);
  }

  let customers: CustomerDebt[] = [];
  try {
    const cQ = query(
      collection(db, 'users', uid, 'customers'),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const cSnap = await getDocs(cQ);
    customers = cSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || ''),
        phone: typeof d.phone === 'string' ? d.phone : undefined,
        note: typeof d.note === 'string' ? d.note : undefined,
        balanceUsd: finiteNum(d.balanceUsd, 0, 0),
        entries: Array.isArray(d.entries) ? (d.entries as CustomerLedgerEntry[]) : [],
        createdAt: finiteNum(d.createdAtMs, Date.now(), 0),
        updatedAt: finiteNum(d.updatedAtMs, Date.now(), 0),
      };
    });
    customers.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, customersPath);
  }

  let suppliers: Supplier[] = [];
  try {
    const supQ = query(
      collection(db, 'users', uid, 'suppliers'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const supSnap = await getDocs(supQ);
    suppliers = supSnap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || ''),
        phone: typeof d.phone === 'string' ? d.phone : undefined,
        note: typeof d.note === 'string' ? d.note : undefined,
        invoices: Array.isArray(d.invoices) ? (d.invoices as SupplierInvoice[]) : [],
        payments: Array.isArray(d.payments) ? (d.payments as SupplierPayment[]) : [],
        createdAt: finiteNum(d.createdAtMs, Date.now(), 0),
        updatedAt: finiteNum(d.updatedAtMs, Date.now(), 0),
      };
    });
    suppliers.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, suppliersPath);
  }

  saveLastSyncAt(uid);
  return { products, sales, customers, suppliers, settings };
}

export function mergeLocalAndCloudData(
  local: {
    products: Product[];
    sales: SaleRecord[];
    customers: CustomerDebt[];
    suppliers: Supplier[];
    settings: AppSettings;
  },
  cloud: CloudSnapshotData
): {
  products: Product[];
  sales: SaleRecord[];
  customers: CustomerDebt[];
  suppliers: Supplier[];
  settings: AppSettings;
  productsToPush: Product[];
  salesToPush: SaleRecord[];
  customersToPush: CustomerDebt[];
  suppliersToPush: Supplier[];
  pushSettings: boolean;
} {
  const productMap = new Map<string, Product>();
  const cloudProductMap = new Map(cloud.products.map((p) => [p.id, p]));
  const productsToPush: Product[] = [];

  for (const cp of cloud.products) productMap.set(cp.id, cp);
  for (const lp of local.products) {
    const cp = cloudProductMap.get(lp.id);
    if (!cp || lp.updatedAt > cp.updatedAt) {
      productMap.set(lp.id, lp);
      productsToPush.push(lp);
    }
  }
  const products = Array.from(productMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

  const saleMap = new Map<string, SaleRecord>();
  const cloudSaleIds = new Set(cloud.sales.map((s) => s.id));
  const salesToPush: SaleRecord[] = [];
  for (const cs of cloud.sales) saleMap.set(cs.id, cs);
  for (const ls of local.sales) {
    if (!cloudSaleIds.has(ls.id)) {
      saleMap.set(ls.id, ls);
      salesToPush.push(ls);
    }
  }
  const sales = Array.from(saleMap.values()).sort((a, b) => b.createdAt - a.createdAt);

  const customerMap = new Map<string, CustomerDebt>();
  const cloudCustomerMap = new Map(cloud.customers.map((c) => [c.id, c]));
  const customersToPush: CustomerDebt[] = [];
  for (const cc of cloud.customers) customerMap.set(cc.id, cc);
  for (const lc of local.customers) {
    const cc = cloudCustomerMap.get(lc.id);
    if (!cc || lc.updatedAt > cc.updatedAt) {
      customerMap.set(lc.id, lc);
      customersToPush.push(lc);
    }
  }
  const customers = Array.from(customerMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

  const supplierMap = new Map<string, Supplier>();
  const cloudSupplierMap = new Map(cloud.suppliers.map((sup) => [sup.id, sup]));
  const suppliersToPush: Supplier[] = [];
  for (const csup of cloud.suppliers) supplierMap.set(csup.id, csup);
  for (const lsup of local.suppliers) {
    const csup = cloudSupplierMap.get(lsup.id);
    if (!csup || lsup.updatedAt > csup.updatedAt) {
      supplierMap.set(lsup.id, lsup);
      suppliersToPush.push(lsup);
    }
  }
  const suppliers = Array.from(supplierMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);

  const hasLocalData =
    local.products.length > 0 ||
    local.sales.length > 0 ||
    local.customers.length > 0 ||
    local.suppliers.length > 0;
  const hasCloudSettings = cloud.settings !== null;
  const settings = hasCloudSettings && !hasLocalData ? cloud.settings! : local.settings;
  const pushSettings = !hasCloudSettings || hasLocalData;

  return {
    products,
    sales,
    customers,
    suppliers,
    settings,
    productsToPush,
    salesToPush,
    customersToPush,
    suppliersToPush,
    pushSettings,
  };
}

export async function pushItemsToCloud(
  uid: string,
  payload: {
    products?: Product[];
    sales?: SaleRecord[];
    customers?: CustomerDebt[];
    suppliers?: Supplier[];
    settings?: AppSettings;
    existingProductIds?: Set<string>;
    existingSaleIds?: Set<string>;
    existingCustomerIds?: Set<string>;
    existingSupplierIds?: Set<string>;
    hasExistingSettings?: boolean;
  }
): Promise<void> {
  try {
    // Chunk into Firestore batches (max 400 ops per batch for safety)
    type BatchOp = () => void;
    const ops: BatchOp[] = [];
    let batch = writeBatch(db);
    let count = 0;

    const flushIfFull = async () => {
      if (count >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    };

    if (payload.settings) {
      const ref = doc(db, 'users', uid, 'settings', 'app');
      if (payload.hasExistingSettings) {
        batch.update(ref, buildSettingsPayload(uid, payload.settings, false));
      } else {
        batch.set(ref, buildSettingsPayload(uid, payload.settings, true));
      }
      count++;
      await flushIfFull();
    }

    for (const p of payload.products || []) {
      const safeId = sanitizeId(p.id, 'p');
      const ref = doc(db, 'users', uid, 'products', safeId);
      if (payload.existingProductIds?.has(safeId)) {
        batch.update(ref, buildProductPayload(uid, p, false));
      } else {
        batch.set(ref, buildProductPayload(uid, p, true));
      }
      count++;
      await flushIfFull();
    }

    for (const s of payload.sales || []) {
      const safeId = sanitizeId(s.id, 'sale');
      if (payload.existingSaleIds?.has(safeId)) continue; // sales are immutable
      const ref = doc(db, 'users', uid, 'sales', safeId);
      batch.set(ref, buildSalePayload(uid, s));
      count++;
      await flushIfFull();
    }

    for (const c of payload.customers || []) {
      const safeId = sanitizeId(c.id, 'cust');
      const ref = doc(db, 'users', uid, 'customers', safeId);
      if (payload.existingCustomerIds?.has(safeId)) {
        batch.update(ref, buildCustomerPayload(uid, c, false));
      } else {
        batch.set(ref, buildCustomerPayload(uid, c, true));
      }
      count++;
      await flushIfFull();
    }

    for (const sup of payload.suppliers || []) {
      const safeId = sanitizeId(sup.id, 'sup');
      const ref = doc(db, 'users', uid, 'suppliers', safeId);
      if (payload.existingSupplierIds?.has(safeId)) {
        batch.update(ref, buildSupplierPayload(uid, sup, false));
      } else {
        batch.set(ref, buildSupplierPayload(uid, sup, true));
      }
      count++;
      await flushIfFull();
    }

    void ops;
    if (count > 0) {
      await batch.commit();
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function clearAllCloudData(uid: string): Promise<void> {
  try {
    const cloud = await fetchAllFromCloud(uid);
    let batch = writeBatch(db);
    let count = 0;

    const flushIfFull = async () => {
      if (count >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    };

    for (const p of cloud.products) {
      batch.delete(doc(db, 'users', uid, 'products', sanitizeId(p.id, 'p')));
      count++;
      await flushIfFull();
    }
    for (const s of cloud.sales) {
      batch.delete(doc(db, 'users', uid, 'sales', sanitizeId(s.id, 'sale')));
      count++;
      await flushIfFull();
    }
    for (const c of cloud.customers) {
      batch.delete(doc(db, 'users', uid, 'customers', sanitizeId(c.id, 'cust')));
      count++;
      await flushIfFull();
    }
    for (const sup of cloud.suppliers) {
      batch.delete(doc(db, 'users', uid, 'suppliers', sanitizeId(sup.id, 'sup')));
      count++;
      await flushIfFull();
    }
    if (cloud.settings) {
      batch.delete(doc(db, 'users', uid, 'settings', 'app'));
      count++;
    }
    if (count > 0) {
      await batch.commit();
    }
    saveLastSyncAt(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}
