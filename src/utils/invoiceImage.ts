/**
 * High-clarity image preprocessor for supplier invoices before AI OCR.
 * Preserves sharp small printed/handwritten numerals (up to 2048px) and applies
 * a gentle contrast/luminance stretch to neutralize dim lighting or shadows.
 */
export async function prepareInvoiceImage(
  source: File | HTMLCanvasElement | Blob
): Promise<{ dataUrl: string; mimeType: string }> {
  let bitmapCanvas: HTMLCanvasElement;

  if (source instanceof HTMLCanvasElement) {
    bitmapCanvas = source;
  } else {
    const url = URL.createObjectURL(source);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load image'));
        el.src = url;
      });
      const maxDim = 2048;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      bitmapCanvas = document.createElement('canvas');
      bitmapCanvas.width = width;
      bitmapCanvas.height = height;
      const ctx = bitmapCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Fit inside 2048px if raw camera canvas was larger
  const maxDim = 2048;
  let targetW = bitmapCanvas.width;
  let targetH = bitmapCanvas.height;
  if (targetW > maxDim || targetH > maxDim) {
    const scale = maxDim / Math.max(targetW, targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: bitmapCanvas.toDataURL('image/jpeg', 0.9),
      mimeType: 'image/jpeg',
    };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  // Mild contrast enhancement improves faint thermal/carbon-copy ink
  ctx.filter = 'contrast(1.12) saturate(0.85) brightness(1.03)';
  ctx.drawImage(bitmapCanvas, 0, 0, targetW, targetH);
  ctx.filter = 'none';

  return {
    dataUrl: out.toDataURL('image/jpeg', 0.9),
    mimeType: 'image/jpeg',
  };
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeSupplierTotals(
  invoices: Array<{ totalUsd: number }>,
  payments: Array<{ amountUsd: number }>
): {
  totalInvoicedUsd: number;
  totalPaidUsd: number;
  remainingUsd: number;
} {
  const totalInvoicedUsd =
    Math.round(invoices.reduce((sum, inv) => sum + (Number(inv.totalUsd) || 0), 0) * 100) / 100;
  const totalPaidUsd =
    Math.round(payments.reduce((sum, pay) => sum + (Number(pay.amountUsd) || 0), 0) * 100) / 100;
  const remainingUsd = Math.round((totalInvoicedUsd - totalPaidUsd) * 100) / 100;
  return { totalInvoicedUsd, totalPaidUsd, remainingUsd };
}
