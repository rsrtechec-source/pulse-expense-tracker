const os = require('node:os');

const MONTH_MAP = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const TOTAL_KEYWORDS = [
  'grand total',
  'net total',
  'net payable',
  'total payable',
  'amount payable',
  'amount paid',
  'paid amount',
  'bill amount',
  'invoice total',
  'total amount',
  'net amt',
  'total amt',
  'total',
  'paid',
  'amount',
];

const IGNORE_LINE_KEYWORDS = [
  'gstin',
  'gst no',
  'invoice no',
  'inv no',
  'bill no',
  'receipt no',
  'order id',
  'txn id',
  'transaction id',
  'utr',
  'ref no',
  'phone',
  'mob',
  'mobile',
  'tel',
  'pin',
  'ifsc',
  'hsn',
  'cgst',
  'sgst',
  'igst',
  'qty',
];

function extractNumericCandidates(line) {
  const results = [];
  // Matches formats like 1,50,000.00 | 1250.50 | 840 | ₹1,200 | Rs. 450.00
  const regex = /(?:(?:₹|rs\.?|inr)\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{1,7}(?:\.\d{1,2})?)/gi;
  let match;
  while ((match = regex.exec(line)) !== null) {
    const full = match[0];
    const numStr = match[1].replace(/,/g, '');
    const value = Number(numStr);
    if (!Number.isFinite(value) || value <= 0 || value > 10000000) continue;

    // Skip likely phone numbers (10 digits, no decimal) or 4-digit years alone
    const rawDigits = numStr.replace(/\.\d+$/, '');
    if (!numStr.includes('.') && rawDigits.length >= 9) continue;
    if (!numStr.includes('.') && value >= 2020 && value <= 2035 && !/(₹|rs|inr)/i.test(full)) continue;

    // Skip percentages like 18% or 9.0%
    const after = line.slice(match.index + full.length, match.index + full.length + 2);
    if (after.trim().startsWith('%')) continue;

    const hasCurrency = /(?:₹|rs\.?|inr)/i.test(full);
    const hasDecimal = /\.\d{2}$/.test(numStr);
    results.push({ value: Math.round(value * 100) / 100, hasCurrency, hasDecimal });
  }
  return results;
}

function parseDateFromReceiptText(text) {
  const isoMatch = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const dmyMatch = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const textMonthMatch = text.match(
    /\b(\d{1,2})\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)[,\s]+(20\d{2})\b/i,
  );
  if (textMonthMatch) {
    const d = Number(textMonthMatch[1]);
    const m = MONTH_MAP[textMonthMatch[2].toLowerCase()];
    const y = Number(textMonthMatch[3]);
    if (m && d >= 1 && d <= 31) {
      return `${y}-${m}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

function inferPaymentType(text) {
  const lower = text.toLowerCase();
  if (/(upi|gpay|google pay|phonepe|paytm|bhim|@ok|@ybl|@ibl)/.test(lower)) return 'UPI';
  if (/(credit card|debit card|visa|mastercard|rupay|card no|pos txn)/.test(lower)) return 'Card';
  if (/\bcash\b/.test(lower)) return 'CASH';
  if (/(neft|rtgs|imps|bank transfer)/.test(lower)) return 'Bank Transfer';
  return null;
}

function inferVendor(lines) {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.trim();
    if (line.length < 3 || line.length > 60) continue;
    if (/^(tax invoice|invoice|receipt|bill|cash memo|welcome|thank you|paid to)$/i.test(line)) continue;
    if (/^\d+$/.test(line.replace(/[\s\-/:.]/g, ''))) continue;
    if (/(gstin|phone|mobile|tel|date|time|invoice|bill no|upi|txn)/i.test(line)) continue;
    if (/[a-zA-Z]{3,}/.test(line)) {
      return line.replace(/[^a-zA-Z0-9\s&.,'()-]/g, '').trim();
    }
  }
  return null;
}

/**
 * Extract structured receipt fields (amount, date, vendor, paymentType) from OCR plain text.
 */
function parseReceiptText(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { amount: null, date: null, vendor: null, paymentType: null, confidence: 'none' };
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let bestAmount = null;
  let bestScore = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lower = line.toLowerCase();

    if (IGNORE_LINE_KEYWORDS.some((kw) => lower.includes(kw)) && !lower.includes('total')) {
      continue;
    }

    const candidates = extractNumericCandidates(line);
    if (!candidates.length) continue;

    let keywordBonus = 0;
    for (let k = 0; k < TOTAL_KEYWORDS.length; k += 1) {
      if (lower.includes(TOTAL_KEYWORDS[k])) {
        keywordBonus = Math.max(keywordBonus, 100 - k * 4);
        break;
      }
    }
    if (lower.includes('sub total') || lower.includes('subtotal')) {
      keywordBonus = Math.min(keywordBonus, 40);
    }

    for (const c of candidates) {
      let score = keywordBonus;
      if (c.hasCurrency) score += 35;
      if (c.hasDecimal) score += 20;
      if (i > lines.length * 0.4) score += 5; // Totals typically appear in lower half

      if (score > bestScore || (score === bestScore && c.value > (bestAmount || 0))) {
        bestScore = score;
        bestAmount = c.value;
      }
    }
  }

  const confidence = bestScore >= 100 ? 'high' : bestScore >= 35 ? 'medium' : bestAmount ? 'low' : 'none';

  return {
    amount: bestAmount,
    date: parseDateFromReceiptText(cleanText),
    vendor: inferVendor(lines),
    paymentType: inferPaymentType(cleanText),
    confidence,
  };
}

async function scanWithGemini(buffer, mimeType) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_OCR_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt =
    'Extract expense receipt fields as strict JSON with keys: {"amount": number|null, "date": "YYYY-MM-DD"|null, "vendor": string|null, "paymentType": "UPI"|"CASH"|"Card"|"Bank Transfer"|null}. Use the grand total paid amount in INR.';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: buffer.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini OCR returned status ${response.status}`);
  }

  const payload = await response.json();
  const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawJson);
  const amt = Number(parsed.amount);
  return {
    amount: Number.isFinite(amt) && amt > 0 ? Math.round(amt * 100) / 100 : null,
    date: typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null,
    vendor: typeof parsed.vendor === 'string' && parsed.vendor.trim() ? parsed.vendor.trim() : null,
    paymentType: typeof parsed.paymentType === 'string' ? parsed.paymentType : null,
    confidence: Number.isFinite(amt) && amt > 0 ? 'high' : 'none',
    source: 'gemini-vision',
  };
}

async function scanWithTesseract(buffer) {
  const { createWorker } = require('tesseract.js');
  const worker = await createWorker('eng', 1, {
    cachePath: os.tmpdir(),
    logger: () => {},
  });
  try {
    const res = await worker.recognize(buffer);
    const text = res?.data?.text || '';
    const parsed = parseReceiptText(text);
    return {
      ...parsed,
      rawText: text.slice(0, 1200),
      source: 'tesseract-ocr',
    };
  } finally {
    await worker.terminate().catch(() => {});
  }
}

async function extractReceiptDetails(buffer, mimeType) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Receipt file is empty.');
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      const aiResult = await scanWithGemini(buffer, mimeType);
      if (aiResult && aiResult.amount) return aiResult;
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Receipt OCR] Gemini fallback to Tesseract:', err.message);
      }
    }
  }

  if (mimeType === 'application/pdf') {
    return {
      amount: null,
      date: null,
      vendor: null,
      paymentType: null,
      confidence: 'none',
      source: 'unsupported-pdf-ocr',
      message: 'Auto-scan supports JPG, PNG, and WEBP receipt images. Please enter the PDF amount manually.',
    };
  }

  return scanWithTesseract(buffer);
}

module.exports = {
  parseReceiptText,
  parseDateFromReceiptText,
  extractReceiptDetails,
};
