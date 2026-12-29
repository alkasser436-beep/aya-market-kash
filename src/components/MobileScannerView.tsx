import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Moon,
  PackageCheck,
  RefreshCw,
  Send,
  Sun,
  Upload,
  WifiOff,
} from 'lucide-react';
import type {
  BarcodeStatus,
  CatalogProductSummary,
  Currency,
  Language,
  SyncPresence,
  ThemeMode,
  VisionProductResult,
} from '../types';
import { STRINGS } from '../i18n/translations';
import { apiUrl, getApiBase, isNativePlatform, setApiBase } from '../utils/apiBase';
import { generateUniqueBarcode } from '../utils/barcode';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import {
  detectBarcodeFromCanvas,
  detectBarcodeLocally,
  findCatalogMatch,
} from '../utils/localBarcode';
import { playScanError, playScanSuccess } from '../utils/sound';
import { BarcodeSvg } from './BarcodeSvg';

const OUTBOX_KEY = 'raseed_mobile_outbox';

interface OutboxEntry {
  clientEventId: string;
  room: string;
  product: {
    barcode: string;
    barcodeStatus?: BarcodeStatus;
    name: string;
    flavor: string;
    size: string;
    details?: string;
    category: string;
    stock: number;
    costPrice: number;
    costCurrency: Currency;
    salePrice: number;
    saleCurrency: Currency;
    matchedProductId?: string;
    keepPricing?: boolean;
  };
}

interface MobileScannerViewProps {
  initialRoomId: string;
  theme: ThemeMode;
  language: Language;
  exchangeRate: number;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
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

function loadCachedCatalog(roomId: string): CatalogProductSummary[] {
  try {
    const raw = localStorage.getItem(`raseed_mobile_catalog_${roomId}`);
    return raw ? (JSON.parse(raw) as CatalogProductSummary[]) : [];
  } catch {
    return [];
  }
}

function saveCachedCatalog(roomId: string, items: CatalogProductSummary[]) {
  try {
    localStorage.setItem(`raseed_mobile_catalog_${roomId}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function compressImageDataUrl(
  dataUrl: string,
  maxDim: number = 1100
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
        resolve({ base64: canvas.toDataURL('image/jpeg', 0.72), mimeType: 'image/jpeg' });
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
  language,
  exchangeRate,
  onToggleTheme,
  onToggleLanguage,
  onExitToDesktop,
}) => {
  const t = STRINGS[language];
  const isRtl = language === 'ar';

  const [roomId, setRoomId] = useState(() => {
    const cleanInitial = initialRoomId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try {
      const hasUrlRoom = new URLSearchParams(window.location.search).get('room');
      if (hasUrlRoom && cleanInitial.length >= 4) {
        localStorage.setItem('raseed_mobile_room', cleanInitial);
        return cleanInitial;
      }
      const saved = (localStorage.getItem('raseed_mobile_room') || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      if (saved.length >= 4) return saved;
    } catch {
      // Ignore storage errors
    }
    return cleanInitial;
  });
  const [editingRoom, setEditingRoom] = useState(false);
  const [roomDraft, setRoomDraft] = useState(roomId);
  const [serverUrl, setServerUrl] = useState<string>(() => getApiBase());
  const [serverDraft, setServerDraft] = useState<string>(() => getApiBase());
  const isNative = isNativePlatform();
  const [presence, setPresence] = useState<SyncPresence>({ desktopCount: 0, mobileCount: 1 });
  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [catalog, setCatalog] = useState<CatalogProductSummary[]>(() =>
    loadCachedCatalog(roomId)
  );

  // Camera & analysis state
  const [cameraActive, setCameraActive] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [autoProgress, setAutoProgress] = useState(0);
  const [autoStatus, setAutoStatus] = useState<'scanning' | 'holding' | 'detected'>('scanning');
  const [showFlavorField, setShowFlavorField] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [visionNote, setVisionNote] = useState('');
  const [visionError, setVisionError] = useState('');
  const [nameUnclear, setNameUnclear] = useState(false);

  // Match detection state
  const [matchedProduct, setMatchedProduct] = useState<CatalogProductSummary | null>(null);
  const [matchType, setMatchType] = useState<'barcode' | 'attributes' | null>(null);
  const [keepPricing, setKeepPricing] = useState<boolean>(true);

  // Form fields
  const [name, setName] = useState('');
  const [flavor, setFlavor] = useState('');
  const [size, setSize] = useState('');
  const [details, setDetails] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState<BarcodeStatus>('verified');
  const [category, setCategory] = useState('أخرى');

  const [stock, setStock] = useState('1');
  const [costPrice, setCostPrice] = useState('');
  const [costCurrency, setCostCurrency] = useState<Currency>('USD');
  const [salePrice, set
