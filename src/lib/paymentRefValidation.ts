export type PaymentChannelKey = 'telebirr' | 'cbe' | 'awash';

export interface BankRefValidationResult {
  valid: boolean;
  channel: PaymentChannelKey;
  normalizedRef: string;
  error?: string;
}

const OBVIOUS_JUNK_WORDS = new Set([
  'TEST',
  'TESTING',
  'FAKE',
  'NONE',
  'NULL',
  'PAID',
  'DONE',
  'SENT',
  'SEND',
  'MONEY',
  'BIRR',
  'HELLO',
  'ASDF',
  'ASDFGH',
  'ASDFGHJK',
  'QWERTY',
  'QWERTYUI',
  'ADMIN',
  'SAMPLE',
  'DEMO',
  'CHECK',
  'OKAY',
  'PLEASE',
  'THANKS',
  'BANK',
  'DEPOSIT',
  'PAYMENT',
  'RECEIPT',
]);

const SEQUENTIAL_SUBSTRINGS = [
  '01234567',
  '12345678',
  '23456789',
  '98765432',
  '87654321',
  '76543210',
  'ABCDEFGH',
  'HGFEDCBA',
];

export function resolvePaymentChannelKey(channelLabelOrId: string): PaymentChannelKey {
  const lower = (channelLabelOrId || '').trim().toLowerCase();
  if (lower.includes('cbe')) return 'cbe';
  if (lower.includes('awash')) return 'awash';
  return 'telebirr';
}

export function getPaymentRefFormatHint(channel: PaymentChannelKey): string {
  if (channel === 'cbe') {
    return 'CBE FT code starts with FT (e.g. FT25014ABCD9) or paste CBE receipt link';
  }
  if (channel === 'awash') {
    return 'Awash reference code (10–24 letters/digits with numbers) or receipt link';
  }
  return 'Telebirr receipt ID (10–16 letters & digits, e.g. CGE48X9P2K) or receipt link';
}

function isEthiopianPhoneLike(value: string): boolean {
  const compact = value.replace(/[\s\-+()]/g, '');
  return /^(0[79]\d{8}|251[79]\d{8}|[79]\d{8})$/.test(compact);
}

function hasExcessiveRepetition(code: string): boolean {
  if (/^(.)\1+$/.test(code)) return true;
  if (/(.)\1{4,}/.test(code)) return true;
  const distinct = new Set(code.split('')).size;
  if (code.length >= 10 && distinct < 4) return true;
  // Detect simple repeating 2-char patterns like ABABABABAB or 1212121212
  if (/^(.{2})\1{3,}$/.test(code)) return true;
  return false;
}

function hasSequentialRun(code: string): boolean {
  return SEQUENTIAL_SUBSTRINGS.some((seq) => code.includes(seq));
}

function countDigits(code: string): number {
  const matches = code.match(/\d/g);
  return matches ? matches.length : 0;
}

function countLetters(code: string): number {
  const matches = code.match(/[A-Z]/g);
  return matches ? matches.length : 0;
}

function extractCbeRef(raw: string): string {
  const idMatch = raw.match(/[?&](?:id|ref|tx|txn|reference)=([A-Za-z0-9]{10,20})/i);
  if (idMatch && /^FT/i.test(idMatch[1])) {
    return idMatch[1].toUpperCase();
  }
  const tokenMatch = raw.match(/\b(FT[A-Za-z0-9]{10,14})\b/i);
  if (tokenMatch) {
    return tokenMatch[1].toUpperCase();
  }
  return raw.replace(/\s+/g, '').toUpperCase();
}

function extractTelebirrRef(raw: string): string {
  const urlMatch = raw.match(/receipt\/([A-Za-z0-9]{10,16})/i);
  if (urlMatch) {
    return urlMatch[1].toUpperCase();
  }
  const paramMatch = raw.match(/[?&](?:id|ref|tx|txn|receipt|reference)=([A-Za-z0-9]{10,16})/i);
  if (paramMatch) {
    return paramMatch[1].toUpperCase();
  }
  const labeledMatch = raw.match(
    /(?:transaction\s*(?:number|no\.?|id)|ref(?:\.|erence)?\s*(?:no\.?|id)?|tx\s*id)\s*[:#-]?\s*([A-Za-z0-9]{10,16})/i
  );
  if (labeledMatch) {
    return labeledMatch[1].toUpperCase();
  }
  return raw.replace(/\s+/g, '').toUpperCase();
}

function extractAwashRef(raw: string): string {
  const paramMatch = raw.match(/[?&](?:id|ref|tx|txn|reference)=([A-Za-z0-9_-]{10,24})/i);
  if (paramMatch) {
    return paramMatch[1].toUpperCase();
  }
  const labeledMatch = raw.match(
    /(?:transaction\s*(?:number|no\.?|id)|ref(?:\.|erence)?\s*(?:no\.?|id)?|ft\s*(?:no\.?|code)?)\s*[:#-]?\s*([A-Za-z0-9_-]{10,24})/i
  );
  if (labeledMatch) {
    return labeledMatch[1].toUpperCase();
  }
  return raw.replace(/\s+/g, '').toUpperCase();
}

/**
 * Validates and normalizes Ethiopian bank / mobile-money transaction reference codes.
 * Blocks obvious random/fake/empty text immediately before submission.
 * Note: format validation cannot confirm actual bank settlement; Admin must still verify the bank SMS/receipt.
 */
export function validateBankTransactionRef(
  rawInput: string,
  channelLabelOrId: string
): BankRefValidationResult {
  const channel = resolvePaymentChannelKey(channelLabelOrId);
  const raw = (rawInput || '').trim();

  if (!raw) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: `Enter the real ${channel === 'cbe' ? 'CBE FT' : channel === 'awash' ? 'Awash' : 'Telebirr'} transaction code.`,
    };
  }

  if (isEthiopianPhoneLike(raw)) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: 'That looks like a phone number. Paste the bank FT / transaction code instead.',
    };
  }

  const candidate =
    channel === 'cbe'
      ? extractCbeRef(raw)
      : channel === 'awash'
        ? extractAwashRef(raw)
        : extractTelebirrRef(raw);

  if (isEthiopianPhoneLike(candidate)) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: 'That looks like a phone number. Paste the bank FT / transaction code instead.',
    };
  }

  const alphaOnly = candidate.replace(/[^A-Z]/g, '');
  if (OBVIOUS_JUNK_WORDS.has(candidate) || (alphaOnly.length === candidate.length && candidate.length > 0)) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: 'Invalid transaction code. Random words are not accepted — paste the real bank receipt code.',
    };
  }

  if (channel === 'cbe') {
    if (!/^FT[A-Z0-9]{10,14}$/.test(candidate)) {
      return {
        valid: false,
        channel,
        normalizedRef: '',
        error: 'Invalid CBE code. It must start with "FT" followed by 10–14 letters/digits (e.g. FT25014ABCD9).',
      };
    }
    const body = candidate.slice(2);
    if (
      countDigits(body) < 4 ||
      hasExcessiveRepetition(body) ||
      hasSequentialRun(body)
    ) {
      return {
        valid: false,
        channel,
        normalizedRef: '',
        error: 'This CBE FT code looks fake or invalid. Copy the exact FT code from your CBE receipt or SMS.',
      };
    }
    return { valid: true, channel, normalizedRef: candidate };
  }

  if (channel === 'telebirr') {
    if (!/^[A-Z0-9]{10,16}$/.test(candidate)) {
      return {
        valid: false,
        channel,
        normalizedRef: '',
        error: 'Invalid Telebirr code. It must be 10–16 letters and digits (e.g. CGE48X9P2K) or a Telebirr receipt link.',
      };
    }
    if (
      countLetters(candidate) < 2 ||
      countDigits(candidate) < 2 ||
      hasExcessiveRepetition(candidate) ||
      hasSequentialRun(candidate)
    ) {
      return {
        valid: false,
        channel,
        normalizedRef: '',
        error: 'This Telebirr transaction ID looks fake or invalid. Copy the exact ID from your Telebirr SMS.',
      };
    }
    return { valid: true, channel, normalizedRef: candidate };
  }

  // Awash Bank / AwashBirr
  if (!/^[A-Z0-9_-]{10,24}$/.test(candidate)) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: 'Invalid Awash code. Enter the 10–24 character transaction reference from your Awash SMS or receipt.',
    };
  }
  const core = candidate.replace(/[_-]/g, '');
  if (
    core.length < 10 ||
    countDigits(core) < 4 ||
    new Set(core.split('')).size < 5 ||
    hasExcessiveRepetition(core) ||
    hasSequentialRun(core)
  ) {
    return {
      valid: false,
      channel,
      normalizedRef: '',
      error: 'This Awash reference looks fake or invalid. Copy the exact code from your Awash receipt.',
    };
  }

  return { valid: true, channel, normalizedRef: candidate };
}
