import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// Allow base64 image payloads up to 15 MB for webcam/uploaded product photos
app.use(express.json({ limit: '15mb' }));

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

// Allow cross-origin LAN requests from the Android APK to the desktop server
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, visionConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

app.get('/api/network-info', (_req, res) => {
  const interfaces = os.networkInterfaces();
  const lanIps: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info && info.family === 'IPv4' && !info.internal) {
        lanIps.push(info.address);
      }
    }
  }
  const preferredHost = lanIps[0] || '127.0.0.1';
  res.json({ lanIps, port: PORT, preferredUrl: `http://${preferredHost}:${PORT}` });
});

app.post('/api/vision/scan-product', async (req, res) => {
  try {
    const { imageBase64, mimeType, deepRead } = req.body ?? {};
    const useDeepRead = Boolean(deepRead);

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'يرجى إرسال صورة صالحة للمنتج.' });
      return;
    }

    const normalizedMime =
      typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    // Strip data URL prefix if present
    const rawBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    if (!rawBase64 || rawBase64.length < 100) {
      res.status(400).json({ error: 'بيانات الصورة غير مكتملة أو صغيرة جداً.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'خدمة تحليل الصور غير مفعلة حالياً لأن مفتاح API غير متوفر في بيئة الخادم.',
      });
      return;
    }

    const systemInstruction = [
      'أنت خبير دقيق جداً في قراءة عبوات منتجات السوبرماركت العربية والعالمية (OCR + التعرّف البصري على المنتجات).',
      'قد تكون الصورة مهزوزة جزئياً، مظلمة، بزاوية مائلة، على غلاف لامع أو منحني، أو ذات خط صغير ومنخفض التباين.',
      'افحص الصورة بعناية فائقة واقرأ كل حرف ورقم ممكن بالعربية والإنجليزية والفرنسية من الواجهة والجوانب والخطوط الصغيرة.',
      'استعن بالشعار وألوان وتصميم العبوة المألوفة لتصحيح الحروف المتضررة جزئياً أو غير الواضحة في الاسم والعلامة التجارية.',
      'أرجع JSON مطابق للمخطط فقط دون أي شرح إضافي.',
    ].join(' ');

    const prompt = [
      'استخرج كل تفاصيل المنتج من الصورة بأقصى دقة حتى لو كانت الصورة غير واضحة تماماً أو بها انعكاس أو اهتزاز:',
      '- barcode: أرقام الباركود أسفل الخطوط إن أمكن قراءتها بوضوح (أرقام فقط، 6 أرقام على الأقل) وإلا "".',
      '- name: الاسم الكامل للمنتج مع العلامة التجارية بالعربية (وممكن ذكر العلامة الأصلية إن لزم)، مثال: "قهوة نجار كلاسيك" أو "شيبس ماستر" أو "حليب المراعي كامل الدسم". لا تترك name فارغاً طالما يمكن التعرّف على نوع أو علامة العبوة.',
      '- size: الوزن أو الحجم أو السعة أو عدد القطع كما يظهر بالعبوة (مثل: "200غ"، "1كغ"، "330مل"، "1.5لتر"، "12 قطعة") حتى لو كان بخط صغير في الزوايا أو أسفل العبوة، وإلا "".',
      '- flavor: النكهة فقط إن كانت المادة ذات نكهة محددة (مثل: ملح وخل، مانجو، شوكولا، فانيليا). اتركها "" للمواد التي ليس لها نكهة (مثل القهوة السادة، الزيت، السكر، الأرز، الطحين، الماء، الحليب السادة).',
      '- category: اختر الأقرب من: مشروبات وعصائر، سناكس وشيبس، ألبان وأجبان، مواد غذائية، معلبات، حلويات وبسكويت، منظفات وعناية، مخبوزات، مجمدات، أخرى.',
      '- details: تفاصيل مختصرة ومفيدة مقروءة من العبوة (مثل: تحميص وسط، خالي من السكر، قليل الدسم، سريع التحضير، بلد المنشأ، النوع، عدد الحصص أو أي ميزة واضحة).',
    ].join('\n');

    const callVisionModel = async (
      model: 'gemini-3.5-flash-lite' | 'gemini-helium',
      thinkingLevel: 'minimal' | 'low'
    ) => {
      const interaction = await ai.interactions.create({
        model,
        input: [
          {
            type: 'image',
            mime_type: normalizedMime,
            data: rawBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              barcode: { type: 'string' },
              name: { type: 'string' },
              size: { type: 'string' },
              flavor: { type: 'string' },
              category: { type: 'string' },
              details: { type: 'string' },
            },
            required: ['barcode', 'name', 'size', 'flavor', 'category', 'details'],
          },
        },
        store: false,
      });

      const rawText = (interaction.output_text || '').trim();
      const cleanedText = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsedObj: {
        name?: string;
        flavor?: string;
        size?: string;
        barcode?: string;
        category?: string;
        details?: string;
        notes?: string;
      } | null = null;

      if (cleanedText) {
        try {
          parsedObj = JSON.parse(cleanedText);
        } catch {
          const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            parsedObj = JSON.parse(jsonMatch[0]);
          }
        }
      }
      return parsedObj;
    };

    let parsed = await callVisionModel(
      'gemini-3.5-flash-lite',
      useDeepRead ? 'low' : 'minimal'
    );

    // If first fast pass returned no name (or user requested deep read and name is still empty),
    // try one gentle fallback pass with gemini-helium (ignoring quota errors if free-tier cap hit)
    if (!parsed || !parsed.name || !parsed.name.trim()) {
      try {
        const retryParsed = await callVisionModel('gemini-helium', 'low');
        if (retryParsed && (retryParsed.name?.trim() || retryParsed.details?.trim())) {
          parsed = retryParsed;
        }
      } catch (fallbackErr: unknown) {
        const fMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        console.warn('[Vision Fallback skipped]:', fMsg.slice(0, 140));
      }
    }

    if (!parsed) {
      res.status(502).json({ error: 'تعذر قراءة استجابة تحليل الصورة. يرجى المحاولة بصورة أوضح.' });
      return;
    }

    const cleanBarcode = typeof parsed.barcode === 'string'
      ? parsed.barcode.replace(/[^\d]/g, '')
      : '';

    res.json({
      name: typeof parsed.name === 'string' ? parsed.name.trim() : '',
      flavor: typeof parsed.flavor === 'string' ? parsed.flavor.trim() : '',
      size: typeof parsed.size === 'string' ? parsed.size.trim() : '',
      barcode: cleanBarcode.length >= 6 ? cleanBarcode : '',
      category: typeof parsed.category === 'string' && parsed.category.trim()
        ? parsed.category.trim()
        : 'أخرى',
      details: typeof parsed.details === 'string' ? parsed.details.trim() : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Vision API Error]:', message);

    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
      res.status(403).json({
        error: 'تعذر المصادقة مع خدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح API في إعدادات المشروع.',
      });
      return;
    }

    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'تم تجاوز حد الطلبات المؤقت لخدمة تحليل الصور. يرجى المحاولة بعد قليل.',
      });
      return;
    }

    res.status(500).json({
      error: 'حدث خطأ أثناء تحليل صورة المنتج. يمكنك المحاولة مرة أخرى أو إدخال البيانات يدوياً.',
    });
  }
});

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}

function parseFlexibleNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  if (typeof val !== 'string') return 0;
  let cleaned = normalizeDigits(val).replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;
  // Handle thousands separators like 1,500,000 or 1,250.50
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  }
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeInvoiceDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = normalizeDigits(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const ymd = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
}

app.post('/api/vision/scan-invoice', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'يرجى إرسال صورة صالحة للفاتورة.' });
      return;
    }

    const normalizedMime =
      typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    const rawBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    if (!rawBase64 || rawBase64.length < 100) {
      res.status(400).json({ error: 'بيانات صورة الفاتورة غير مكتملة أو صغيرة جداً.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'خدمة قراءة الفواتير غير مفعلة حالياً لأن مفتاح API غير متوفر في بيئة الخادم.',
      });
      return;
    }

    const systemInstruction = [
      'أنت محاسب وخبير OCR فائق الدقة في قراءة فواتير الشراء التجارية (المطبوعة والمكتوبة بخط اليد) للسوبرماركت في لبنان والعالم العربي.',
      'تستطيع قراءة الجداول بالعربية والإنجليزية والفرنسية سواء كانت من اليمين لليسار (RTL) أو اليسار لليمين (LTR)، وحتى لو كانت الصورة مائلة قليلاً أو ذات خط صغير أو إضاءة متوسطة.',
      'مهمتك تحويل كل سطر مادة في جدول الفاتورة بدقة كاملة إلى: name (اسم المادة)، unitPrice (سعر الوحدة)، quantity (الكمية)، total (مجموع السطر).',
      'تحقق حسابياً من كل سطر: يجب أن يكون unitPrice × quantity ≈ total (بعد الخصم إن وجد في نفس السطر). إذا كان أحد الأرقام ملتبساً بصرياً (مثل 5/6 أو 8/3 أو 1/7) فاستعمل معادلة الضرب والمجموع النهائي للفاتورة للتأكد من الرقم الصحيح.',
      'لا تدرج صفوف العناوين أو المجاميع الفرعية أو الضريبة أو المجموع النهائي أو التوقيعات ضمن قائمة items.',
      'أرجع JSON مطابق للمخطط فقط دون أي نص أو شرح إضافي.',
    ].join(' ');

    const prompt = [
      'اقرأ صورة فاتورة الشراء هذه بدقة متناهية واستخرج:',
      '1. invoiceNumber: رقم الفاتورة كما يظهر (أو "" إن لم يوجد).',
      '2. invoiceDate: تاريخ الفاتورة بصيغة YYYY-MM-DD (إن كان بصيغة يوم/شهر/سنة حوّله لـ YYYY-MM-DD، وإلا "").',
      '3. currency: عملة الفاتورة "USD" أو "LBP" (إذا كانت المبالغ بالآلاف/الملايين أو كتب ل.ل/LBP/LL اختر "LBP"، وإذا ظهر $ أو USD أو أسعار عشرية صغيرة اختر "USD").',
      '4. supplierName: اسم الشركة/المورد الظاهر في أعلى الفاتورة إن وجد، وإلا "".',
      '5. reportedTotal: المجموع النهائي المكتوب أسفل الفاتورة (رقم فقط بأرقام إنجليزية، 0 إن لم يظهر).',
      '6. items: مصفوفة كل المواد داخل الفاتورة بالترتيب من الأعلى للأسفل، لكل مادة:',
      '   - name: اسم المادة الكامل مع الوزن/العبوة/القياس إن ذُكر (مثال: "زيت دوار الشمس 1.8 لتر" أو "صندوق مياه تنورين 12×1.5ل").',
      '   - unitPrice: سعر الوحدة الواحدة الصافي (رقم فقط بأرقام إنجليزية). إذا ظهر السعر للعلبة/الكرتون كما في الكمية فاستعمله كما هو في الفاتورة.',
      '   - quantity: الكمية (رقم موجب؛ إن كانت غير مذكورة أو فارغة اجعلها 1).',
      '   - total: مجموع هذا السطر (رقم فقط). إذا لم يُذكر total احسبه unitPrice × quantity.',
      'ملاحظات هامة:',
      '- حوّل جميع الأرقام العربية الشرقية (٠١٢٣٤٥٦٧٨٩) إلى أرقام غربية (0123456789).',
      '- انتبه للفواصل العشرية وفواصل الآلاف (مثلاً 1,500,000 ليرة هي 1500000، و 1.50 دولار هي 1.5).',
      '- اقرأ كل سطر حتى لو كانت الفاتورة طويلة أو مكتوبة بخط اليد، ولا تتخطَّ أي مادة.',
    ].join('\n');

    const callInvoiceModel = async (
      model: 'gemini-helium' | 'gemini-3.5-flash-lite',
      thinkingLevel: 'medium' | 'low'
    ) => {
      const interaction = await ai.interactions.create({
        model,
        input: [
          {
            type: 'image',
            mime_type: normalizedMime,
            data: rawBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              invoiceNumber: { type: 'string' },
              invoiceDate: { type: 'string' },
              currency: { type: 'string', enum: ['USD', 'LBP'] },
              supplierName: { type: 'string' },
              reportedTotal: { type: 'number' },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    unitPrice: { type: 'number' },
                    quantity: { type: 'number' },
                    total: { type: 'number' },
                  },
                  required: ['name', 'unitPrice', 'quantity', 'total'],
                },
              },
            },
            required: ['invoiceNumber', 'invoiceDate', 'currency', 'supplierName', 'reportedTotal', 'items'],
          },
        },
        store: false,
      });

      const rawText = (interaction.output_text || '').trim();
      const cleanedText = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (!cleanedText) return null;
      try {
        return JSON.parse(cleanedText) as Record<string, unknown>;
      } catch {
        const match = cleanedText.match(/\{[\s\S]*\}/);
        return match ? (JSON.parse(match[0]) as Record<string, unknown>) : null;
      }
    };

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = await callInvoiceModel('gemini-helium', 'medium');
    } catch (primaryErr: unknown) {
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('403')) {
        throw primaryErr;
      }
      console.warn('[Invoice Vision Primary Fallback]:', msg.slice(0, 140));
      parsed = await callInvoiceModel('gemini-3.5-flash-lite', 'low');
    }

    if (!parsed) {
      res.status(502).json({ error: 'تعذر استخراج جدول الفاتورة من الصورة. يرجى المحاولة بصورة أوضح.' });
      return;
    }

    const currency: 'USD' | 'LBP' = parsed.currency === 'LBP' ? 'LBP' : 'USD';
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

    const items = rawItems
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const row = entry as Record<string, unknown>;
        const name = typeof row.name === 'string' ? row.name.trim().slice(0, 180) : '';
        if (!name) return null;

        let quantity = parseFlexibleNumber(row.quantity);
        let unitPrice = parseFlexibleNumber(row.unitPrice);
        let total = parseFlexibleNumber(row.total);

        if (quantity <= 0) quantity = 1;
        if (unitPrice <= 0 && total > 0) {
          unitPrice = total / quantity;
        }
        if (total <= 0 && unitPrice > 0) {
          total = unitPrice * quantity;
        }

        const roundVal = (n: number) =>
          currency === 'LBP' ? Math.round(n) : Math.round(n * 1000) / 1000;
        const roundTotal = (n: number) =>
          currency === 'LBP' ? Math.round(n) : Math.round(n * 100) / 100;

        return {
          name,
          unitPrice: roundVal(unitPrice),
          quantity: Math.round(quantity * 1000) / 1000,
          total: roundTotal(total),
        };
      })
      .filter((item): item is { name: string; unitPrice: number; quantity: number; total: number } => item !== null);

    const calculatedRaw = items.reduce((sum, item) => sum + item.total, 0);
    const calculatedTotal =
      currency === 'LBP' ? Math.round(calculatedRaw) : Math.round(calculatedRaw * 100) / 100;
    const reportedTotal = parseFlexibleNumber(parsed.reportedTotal);
    const tolerance = currency === 'LBP' ? Math.max(1000, calculatedTotal * 0.01) : Math.max(0.05, calculatedTotal * 0.01);
    const totalMismatch =
      reportedTotal > 0 && Math.abs(reportedTotal - calculatedTotal) > tolerance;

    res.json({
      invoiceNumber:
        typeof parsed.invoiceNumber === 'string' ? parsed.invoiceNumber.trim().slice(0, 80) : '',
      invoiceDate: normalizeInvoiceDate(parsed.invoiceDate),
      currency,
      supplierName:
        typeof parsed.supplierName === 'string' ? parsed.supplierName.trim().slice(0, 160) : '',
      reportedTotal:
        currency === 'LBP' ? Math.round(reportedTotal) : Math.round(reportedTotal * 100) / 100,
      calculatedTotal,
      totalMismatch,
      items,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Invoice Vision Error]:', message);

    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
      res.status(403).json({
        error: 'تعذر المصادقة مع خدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح API في إعدادات المشروع.',
      });
      return;
    }

    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'تم تجاوز حد الطلبات المؤقت لخدمة قراءة الفواتير. يرجى المحاولة بعد قليل.',
      });
      return;
    }

    res.status(500).json({
      error: 'حدث خطأ أثناء قراءة صورة الفاتورة. يرجى المحاولة مرة أخرى أو إدخال البيانات يدوياً.',
    });
  }
});

// ---- Real-Time Mobile <-> Desktop Sync Engine (Room-Isolated SSE) ----
interface SyncProductPayload {
  clientEventId: string;
  barcode: string;
  barcodeStatus?: 'verified' | 'pending_barcode' | 'generated';
  name: string;
  flavor: string;
  size: string;
  details?: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: 'USD' | 'LBP';
  salePrice: number;
  saleCurrency: 'USD' | 'LBP';
  matchedProductId?: string;
  keepPricing?: boolean;
  receivedAt: number;
}

interface CatalogProductSummary {
  id: string;
  barcode: string;
  name: string;
  flavor: string;
  size: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: 'USD' | 'LBP';
  salePrice: number;
  saleCurrency: 'USD' | 'LBP';
}

interface SyncClient {
  id: string;
  role: 'desktop' | 'mobile';
  res: express.Response;
}

interface SyncRoom {
  clients: Map<string, SyncClient>;
  lastHttpDesktop: number;
  lastHttpMobile: number;
  pendingProducts: SyncProductPayload[];
  catalog: CatalogProductSummary[];
  seenEventIds: Set<string>;
  lastActivity: number;
}

const syncRooms = new Map<string, SyncRoom>();
const MAX_ROOMS = 500;
const MAX_PENDING_PER_ROOM = 100;
const HTTP_PRESENCE_TTL_MS = 12_000;

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

function getOrCreateRoom(roomId: string): SyncRoom {
  let room = syncRooms.get(roomId);
  if (!room) {
    if (syncRooms.size >= MAX_ROOMS) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, r] of syncRooms.entries()) {
        if (r.clients.size === 0 && r.lastActivity < oldestTime) {
          oldestTime = r.lastActivity;
          oldestKey = k;
        }
      }
      if (oldestKey) syncRooms.delete(oldestKey);
    }
    room = {
      clients: new Map(),
      lastHttpDesktop: 0,
      lastHttpMobile: 0,
      pendingProducts: [],
      catalog: [],
      seenEventIds: new Set(),
      lastActivity: Date.now(),
    };
    syncRooms.set(roomId, room);
  }
  room.lastActivity = Date.now();
  return room;
}

function getRoomPresence(room: SyncRoom) {
  let desktopCount = 0;
  let mobileCount = 0;
  for (const client of room.clients.values()) {
    if (client.role === 'desktop') desktopCount += 1;
    else mobileCount += 1;
  }
  const now = Date.now();
  if (desktopCount === 0 && now - room.lastHttpDesktop < HTTP_PRESENCE_TTL_MS) {
    desktopCount = 1;
  }
  if (mobileCount === 0 && now - room.lastHttpMobile < HTTP_PRESENCE_TTL_MS) {
    mobileCount = 1;
  }
  return { desktopCount, mobileCount };
}

function writeSseEvent(res: express.Response, eventName: string, data: unknown) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Ignore writes to closed sockets
  }
}

function broadcastPresence(room: SyncRoom) {
  const presence = getRoomPresence(room);
  for (const client of room.clients.values()) {
    writeSseEvent(client.res, 'presence', presence);
  }
}

app.get('/api/sync/stream', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  const role: 'desktop' | 'mobile' = req.query.role === 'mobile' ? 'mobile' : 'desktop';

  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const room = getOrCreateRoom(roomId);
  const clientId = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  room.clients.set(clientId, { id: clientId, role, res });

  const presence = getRoomPresence(room);
  writeSseEvent(res, 'init', {
    roomId,
    presence,
    pendingProducts: role === 'desktop' ? room.pendingProducts : [],
    catalog: role === 'mobile' ? room.catalog : [],
  });
  broadcastPresence(room);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    room.clients.delete(clientId);
    room.lastActivity = Date.now();
    broadcastPresence(room);
  });
});

app.post('/api/sync/catalog', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const incoming = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
  const room = getOrCreateRoom(roomId);
  room.catalog = incoming.slice(0, 5000).map((item: Record<string, unknown>) => ({
    id: typeof item.id === 'string' ? item.id.slice(0, 80) : '',
    barcode: typeof item.barcode === 'string' ? item.barcode.trim().slice(0, 64) : '',
    name: typeof item.name === 'string' ? item.name.trim().slice(0, 140) : '',
    flavor: typeof item.flavor === 'string' ? item.flavor.trim().slice(0, 100) : '',
    size: typeof item.size === 'string' ? item.size.trim().slice(0, 60) : '',
    category: typeof item.category === 'string' ? item.category.trim().slice(0, 60) : 'أخرى',
    stock: Math.max(0, Math.round(Number(item.stock) || 0)),
    costPrice: Math.max(0, Number(item.costPrice) || 0),
    costCurrency: item.costCurrency === 'LBP' ? 'LBP' : 'USD',
    salePrice: Math.max(0, Number(item.salePrice) || 0),
    saleCurrency: item.saleCurrency === 'LBP' ? 'LBP' : 'USD',
  }));
  room.lastActivity = Date.now();

  // Push fresh catalog to connected mobile scanners in real time
  for (const client of room.clients.values()) {
    if (client.role === 'mobile') {
      writeSseEvent(client.res, 'catalog:updated', { catalog: room.catalog });
    }
  }
  res.json({ ok: true, count: room.catalog.length });
});

app.get('/api/sync/status', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const room = syncRooms.get(roomId);
  if (!room) {
    res.json({ roomId, desktopCount: 0, mobileCount: 0, pendingCount: 0 });
    return;
  }
  const presence = getRoomPresence(room);
  res.json({
    roomId,
    ...presence,
    pendingCount: room.pendingProducts.length,
  });
});

app.get('/api/sync/poll', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  const role: 'desktop' | 'mobile' = req.query.role === 'mobile' ? 'mobile' : 'desktop';
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const room = getOrCreateRoom(roomId);
  if (role === 'desktop') room.lastHttpDesktop = Date.now();
  else room.lastHttpMobile = Date.now();
  const presence = getRoomPresence(room);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    roomId,
    presence,
    pendingProducts: role === 'desktop' ? room.pendingProducts : [],
    catalog: role === 'mobile' ? room.catalog : [],
  });
});

app.post('/api/sync/products', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط مع الكمبيوتر غير صالح.' });
    return;
  }

  const raw = req.body?.product ?? {};
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
  if (!name) {
    res.status(400).json({ error: 'يرجى إدخال اسم المنتج قبل الإرسال.' });
    return;
  }

  const keepPricing = Boolean(raw.keepPricing);
  const salePrice = Number(raw.salePrice);
  if (!keepPricing && (!Number.isFinite(salePrice) || salePrice <= 0)) {
    res.status(400).json({ error: 'يرجى إدخال سعر بيع صحيح أكبر من صفر.' });
    return;
  }

  const clientEventId =
    typeof req.body?.clientEventId === 'string' && req.body.clientEventId.trim()
      ? req.body.clientEventId.trim().slice(0, 80)
      : `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const room = getOrCreateRoom(roomId);

  // Idempotency guard against duplicate retries
  if (room.seenEventIds.has(clientEventId)) {
    const presence = getRoomPresence(room);
    res.json({ ok: true, duplicate: true, deliveredToDesktop: presence.desktopCount > 0, eventId: clientEventId });
    return;
  }

  const barcodeStatus =
    raw.barcodeStatus === 'pending_barcode' || raw.barcodeStatus === 'generated'
      ? raw.barcodeStatus
      : 'verified';

  const eventPayload: SyncProductPayload = {
    clientEventId,
    barcode: typeof raw.barcode === 'string' ? raw.barcode.trim().slice(0, 64) : '',
    barcodeStatus,
    name,
    flavor: typeof raw.flavor === 'string' ? raw.flavor.trim().slice(0, 100) : '',
    size: typeof raw.size === 'string' ? raw.size.trim().slice(0, 60) : '',
    details: typeof raw.details === 'string' ? raw.details.trim().slice(0, 200) : '',
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 60) : 'أخرى',
    stock: Math.max(0, Math.round(Number(raw.stock) || 0)),
    costPrice: Math.max(0, Number(raw.costPrice) || 0),
    costCurrency: raw.costCurrency === 'LBP' ? 'LBP' : 'USD',
    salePrice: Number.isFinite(salePrice) && salePrice > 0 ? salePrice : 0,
    saleCurrency: raw.saleCurrency === 'LBP' ? 'LBP' : 'USD',
    matchedProductId: typeof raw.matchedProductId === 'string' ? raw.matchedProductId.slice(0, 80) : undefined,
    keepPricing,
    receivedAt: Date.now(),
  };

  room.seenEventIds.add(clientEventId);
  if (room.seenEventIds.size > 500) {
    const first = room.seenEventIds.values().next().value;
    if (first) room.seenEventIds.delete(first);
  }

  room.pendingProducts.push(eventPayload);
  if (room.pendingProducts.length > MAX_PENDING_PER_ROOM) {
    room.pendingProducts.shift();
  }

  // Broadcast immediately to all desktop clients in this room
  let deliveredCount = 0;
  for (const client of room.clients.values()) {
    if (client.role === 'desktop') {
      writeSseEvent(client.res, 'product:incoming', eventPayload);
      deliveredCount += 1;
    }
  }

  res.json({
    ok: true,
    duplicate: false,
    deliveredToDesktop: deliveredCount > 0,
    desktopCount: deliveredCount,
    eventId: clientEventId,
  });
});

app.post('/api/sync/ack', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  const eventIds = Array.isArray(req.body?.eventIds) ? req.body.eventIds : [];
  if (roomId.length < 4 || eventIds.length === 0) {
    res.json({ ok: true });
    return;
  }
  const room = syncRooms.get(roomId);
  if (room) {
    const ackSet = new Set(eventIds.filter((id: unknown): id is string => typeof id === 'string'));
    room.pendingProducts = room.pendingProducts.filter((p) => !ackSet.has(p.clientEventId));
    room.lastActivity = Date.now();
  }
  res.json({ ok: true });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        ws: enableHmr ? undefined : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    if (!enableHmr) {
      app.get('/@vite/client', async (req, res, next) => {
        try {
          const result = await vite.transformRequest(req.originalUrl || '/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code
            .replace(
              /transport\.connect\(createHMRHandler\(handleMessage\)\);?/,
              '/* HMR disabled: WebSocket connection skipped */'
            )
            .replace(
              /throw new SendBeforeConnectError\(["']send was called before connect["']\);?/,
              'return;'
            )
            .replace(
              /throw new SendBeforeConnectError\(["']invoke was called before connect["']\);?/,
              'return undefined;'
            )
            .replace(
              /wsTransport\.send\(data\);?/,
              '/* HMR disabled: skipped send */'
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patched);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'المسار غير موجود' });
          return;
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Raseed POS server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
