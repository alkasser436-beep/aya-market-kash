export interface EnhanceOptions {
  maxDim?: number;
  quality?: number;
  strong?: boolean;
}

/**
 * Computes a fast Laplacian-style edge energy score on a small grayscale buffer
 * to reject motion-blurred camera frames during auto-capture.
 */
export function computeFrameSharpness(
  gray: Uint8Array,
  width: number,
  height: number
): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - 1] +
        gray[idx + 1] +
        gray[idx - width] +
        gray[idx + width] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/**
 * Enhances a canvas in-place for OCR & barcode readability:
 * 1) Auto brightness lift for dim/shadowed supermarket photos
 * 2) Gentle percentile contrast stretch for faded/low-contrast labels
 * 3) Light unsharp mask to sharpen soft/blurry Arabic & English text
 */
function enhanceCanvasPixels(canvas: HTMLCanvasElement, strong: boolean) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  if (width < 16 || height < 16) return;

  // Compute exposure & contrast stats from a fast downsampled probe
  const probeW = Math.min(160, width);
  const probeH = Math.max(16, Math.round((height * probeW) / width));
  const probe = document.createElement('canvas');
  probe.width = probeW;
  probe.height = probeH;
  const pCtx = probe.getContext('2d', { willReadFrequently: true });
  if (!pCtx) return;
  pCtx.drawImage(canvas, 0, 0, probeW, probeH);
  const pData = pCtx.getImageData(0, 0, probeW, probeH).data;

  const hist = new Uint32Array(256);
  const probeGray = new Uint8Array(probeW * probeH);
  let lumSum = 0;
  const totalPixels = probeW * probeH;
  for (let i = 0, p = 0; i < pData.length; i += 4, p += 1) {
    const lum = Math.min(
      255,
      Math.max(0, Math.round(pData[i] * 0.299 + pData[i + 1] * 0.587 + pData[i + 2] * 0.114))
    );
    probeGray[p] = lum;
    hist[lum] += 1;
    lumSum += lum;
  }

  const sharpness = computeFrameSharpness(probeGray, probeW, probeH);
  const meanLum = lumSum / totalPixels;
  const lowCut = Math.floor(totalPixels * (strong ? 0.02 : 0.01));
  const highCut = Math.floor(totalPixels * (strong ? 0.98 : 0.99));

  let acc = 0;
  let lowVal = 0;
  let highVal = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowCut) {
      lowVal = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highCut) {
      highVal = v;
      break;
    }
  }

  // Only stretch contrast gently when photo is actually washed-out / faded
  const range = highVal - lowVal;
  const shouldStretch = range > 25 && range < (strong ? 235 : 205);
  const effectiveLow = shouldStretch ? Math.min(lowVal, 50) : 0;
  const effectiveHigh = shouldStretch ? Math.max(highVal, 200) : 255;
  const scale = effectiveHigh > effectiveLow ? 255 / (effectiveHigh - effectiveLow) : 1;

  // Lift dim photos gently using gamma (< 1 brightens midtones without clipping whites)
  let gamma = 1;
  if (meanLum < 85) gamma = strong ? 0.7 : 0.76;
  else if (meanLum < 108) gamma = strong ? 0.82 : 0.88;
  else if (meanLum > 210) gamma = 1.1; // Mild glare recovery on overexposed labels

  const needsTone = shouldStretch || gamma !== 1;
  const needsSharpen = strong || sharpness < 140;

  if (!needsTone && !needsSharpen) {
    return;
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  const src = imgData.data;

  // First pass: apply tone LUT only if exposure/contrast needs recovery
  if (needsTone) {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      let n = (v - effectiveLow) * scale;
      n = Math.min(255, Math.max(0, n));
      if (gamma !== 1) {
        n = Math.pow(n / 255, gamma) * 255;
      }
      lut[v] = Math.min(255, Math.max(0, Math.round(n)));
    }
    for (let i = 0; i < src.length; i += 4) {
      src[i] = lut[src[i]];
      src[i + 1] = lut[src[i + 1]];
      src[i + 2] = lut[src[i + 2]];
    }
  }

  // Second pass: light 3x3 unsharp mask ONLY on soft/blurry photos (prevents halos on sharp Arabic text)
  if (needsSharpen) {
    const amount = strong ? 0.45 : 0.28;
    const copy = new Uint8ClampedArray(src);
    const rowStride = width * 4;

    for (let y = 1; y < height - 1; y++) {
      const rowOff = y * rowStride;
      for (let x = 1; x < width - 1; x++) {
        const idx = rowOff + x * 4;
        for (let c = 0; c < 3; c++) {
          const center = copy[idx + c];
          const neighbors =
            copy[idx + c - 4] +
            copy[idx + c + 4] +
            copy[idx + c - rowStride] +
            copy[idx + c + rowStride];
          const highPass = center - neighbors * 0.25;
          if (highPass > 4 || highPass < -4) {
            const out = center + highPass * amount;
            src[idx + c] = out < 0 ? 0 : out > 255 ? 255 : out;
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

async function drawOrientedSource(
  source: Blob | string,
  maxDim: number,
  quality: number,
  strong: boolean
): Promise<{ base64: string; mimeType: string } | null> {
  let bitmap: ImageBitmap | null = null;
  try {
    const blob =
      typeof source === 'string'
        ? await fetch(source).then((r) => r.blob())
        : source;
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createImageBitmap(blob);
      }
      let { width, height } = bitmap;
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
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      enhanceCanvasPixels(canvas, strong);
      return {
        base64: canvas.toDataURL('image/jpeg', quality),
        mimeType: 'image/jpeg',
      };
    }
  } catch {
    return null;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
  return null;
}

/**
 * Resizes and adaptively enhances an image File/Blob with EXIF rotation support.
 */
export async function enhanceImageFile(
  file: Blob,
  options: EnhanceOptions = {}
): Promise<{ base64: string; mimeType: string; rawDataUrl: string }> {
  const maxDim = options.maxDim ?? 1280;
  const quality = options.quality ?? 0.86;
  const strong = Boolean(options.strong);

  const rawDataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });

  const oriented = await drawOrientedSource(file, maxDim, quality, strong);
  if (oriented) {
    return { ...oriented, rawDataUrl: rawDataUrl || oriented.base64 };
  }

  const fallback = await enhanceImageDataUrl(rawDataUrl, options);
  return { ...fallback, rawDataUrl: rawDataUrl || fallback.base64 };
}

/**
 * Resizes and adaptively enhances an image data URL for crisp OCR & Vision reading.
 */
export async function enhanceImageDataUrl(
  dataUrl: string,
  options: EnhanceOptions = {}
): Promise<{ base64: string; mimeType: string }> {
  const maxDim = options.maxDim ?? 1280;
  const quality = options.quality ?? 0.86;
  const strong = Boolean(options.strong);

  const oriented = await drawOrientedSource(dataUrl, maxDim, quality, strong);
  if (oriented) return oriented;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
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
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        enhanceCanvasPixels(canvas, strong);
        resolve({
          base64: canvas.toDataURL('image/jpeg', quality),
          mimeType: 'image/jpeg',
        });
      } catch {
        resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
      }
    };
    img.onerror = () => resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

/**
 * Captures a high-resolution raw frame from a <video> element AND produces
 * an adaptively enhanced JPEG optimized for blurry/low-light label reading.
 */
export function captureAndEnhanceVideoFrame(
  video: HTMLVideoElement,
  options: EnhanceOptions = {}
): { rawBase64: string; enhancedBase64: string; mimeType: string } | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const maxDim = options.maxDim ?? 1280;
  const quality = options.quality ?? 0.86;
  const strong = Boolean(options.strong);

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, 0, 0, width, height);

  const rawBase64 = canvas.toDataURL('image/jpeg', 0.92);
  try {
    enhanceCanvasPixels(canvas, strong);
  } catch {
    return { rawBase64, enhancedBase64: rawBase64, mimeType: 'image/jpeg' };
  }
  const enhancedBase64 = canvas.toDataURL('image/jpeg', quality);
  return { rawBase64, enhancedBase64, mimeType: 'image/jpeg' };
}
