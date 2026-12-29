export type ReceiptChannelId = 'telebirr' | 'cbe' | 'awash';

export interface ReceiptCheckItem {
  key:
    | 'receipt'
    | 'status'
    | 'provider'
    | 'amount'
    | 'datetime'
    | 'receiver'
    | 'txid'
    | 'duplicate'
    | 'tamper';
  label: string;
  passed: boolean;
  detail: string;
}

export interface ReceiptVerificationExtracted {
  isPaymentReceiptScreenshot: boolean;
  isCompletedSuccess: boolean;
  detectedProvider: string;
  detectedAmountEtb: number | null;
  detectedReceiverName: string;
  detectedReceiverAccount: string;
  detectedTransactionId: string;
  detectedDateTimeText: string;
  detectedDateTimeIso: string | null;
  suspectedTampering: boolean;
  tamperingNotes: string;
}

export interface ReceiptVerificationResult {
  approved: boolean;
  reason?: string;
  summary: string;
  verificationToken?: string;
  verifiedTag?: string;
  imageHashShort?: string;
  checks: ReceiptCheckItem[];
  extracted?: ReceiptVerificationExtracted;
  serverTimeIso?: string;
}

export interface ParsedVerifiedScreenshotTag {
  verified: boolean;
  dateTimeText: string;
  hashShort: string;
  rawTag: string;
}

export function parseVerifiedScreenshotTag(message: string): ParsedVerifiedScreenshotTag | null {
  if (!message) return null;
  const match = message.match(/Verified:\s*Screenshot OK\s*\(([^)]+)\)/i);
  if (!match) return null;
  const inner = match[1].trim();
  const parts = inner.split('·').map((s) => s.trim());
  const dateTimeText = parts[0] || inner;
  const hashPart = parts.find((p) => p.startsWith('#')) || '';
  return {
    verified: true,
    dateTimeText,
    hashShort: hashPart,
    rawTag: match[0],
  };
}

/**
 * Resizes and compresses a phone payment screenshot client-side into JPEG base64
 * (max edge 1400px, quality 0.85) so uploads are fast on mobile networks while
 * keeping transaction IDs, dates, times, and amounts crisp for verification.
 */
export async function compressReceiptImageToBase64(
  file: File
): Promise<{ base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; previewUrl: string }> {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const fileType = (file.type || '').toLowerCase();
  if (!fileType.startsWith('image/')) {
    throw new Error('Please upload a real payment screenshot image (JPG, PNG, or WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is too large (max 15 MB).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  // Resize via canvas for crisp, fast uploads on 3G/4G
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image appears corrupted or unreadable.'));
      el.src = dataUrl;
    });

    const maxEdge = 1400;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas unavailable.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const commaIdx = compressedDataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? compressedDataUrl.slice(commaIdx + 1) : compressedDataUrl;
    if (!base64 || base64.length < 100) {
      throw new Error('Image could not be processed.');
    }
    return {
      base64,
      mimeType: 'image/jpeg',
      previewUrl: compressedDataUrl,
    };
  } catch (err) {
    // Fallback to raw bytes if canvas fails (only when format is allowlisted and <= 6 MB)
    if (allowedTypes.has(fileType) && file.size <= 6 * 1024 * 1024) {
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      if (base64.length > 100) {
        return {
          base64,
          mimeType: fileType as 'image/jpeg' | 'image/png' | 'image/webp',
          previewUrl: dataUrl,
        };
      }
    }
    throw err instanceof Error ? err : new Error('Could not process the screenshot image.');
  }
}
