import type { BarcodeFormat } from '../types';

/**
 * Calculates GS1 standard EAN-13 check digit from the first 12 numeric digits.
 */
export function computeEan13CheckDigit(digits12: string): string {
  const clean = digits12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const num = Number(clean[i]);
    sum += i % 2 === 0 ? num : num * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

/**
 * Validates whether a string is a valid 13-digit EAN-13 barcode.
 */
export function isValidEan13(code: string): boolean {
  const clean = code.trim();
  if (!/^\d{13}$/.test(clean)) return false;
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12];
}

/**
 * Generates a unique internal-store barcode (EAN-13 with GS1 prefix 200 for in-store items, or Code128).
 */
export function generateUniqueBarcode(
  format: BarcodeFormat = 'EAN13',
  existingBarcodes: Set<string> = new Set()
): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (format === 'EAN13') {
      // GS1 internal-use prefix "200" + 9 random/timestamp digits + check digit
      const timePart = String(Date.now()).slice(-5);
      const randPart = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      const base12 = `200${timePart}${randPart}`;
      const code = `${base12}${computeEan13CheckDigit(base12)}`;
      if (!existingBarcodes.has(code)) return code;
    } else {
      const timePart = String(Date.now()).slice(-5);
      const randPart = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      const code = `RS${timePart}${randPart}`;
      if (!existingBarcodes.has(code)) return code;
    }
  }
  // Guaranteed fallback
  const fallbackBase = `200${String(Date.now()).slice(-9).padStart(9, '0')}`;
  return `${fallbackBase}${computeEan13CheckDigit(fallbackBase)}`;
}
