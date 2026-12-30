import QRCode from 'qrcode';

/**
 * Optimizes an uploaded Whish QR screenshot/photo onto a crisp square-friendly canvas
 * so it scans reliably from customer phones and stays compact for offline & cloud sync (< 180 KB).
 */
export async function optimizeWhishQrImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Invalid image file'));
    img.src = dataUrl;
  });

  const tryEncode = (maxDim: number, quality: number, mime: 'image/webp' | 'image/jpeg'): string => {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL(mime, quality);
  };

  let out = tryEncode(480, 0.85, 'image/webp');
  if (out.length > 180000) out = tryEncode(420, 0.78, 'image/jpeg');
  if (out.length > 180000) out = tryEncode(340, 0.72, 'image/jpeg');
  return out;
}

/**
 * Generates a crisp scannable QR code data URL from a Whish payment link or account number.
 */
export async function generateWhishQrFromText(value: string): Promise<string> {
  const clean = value.trim();
  if (!clean) return '';
  try {
    return await QRCode.toDataURL(clean, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });
  } catch {
    return '';
  }
}
