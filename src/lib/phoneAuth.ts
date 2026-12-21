export const PHONE_AUTH_EMAIL_DOMAIN = 'nexaplaykeno.local';

const REPEATED_SUBSCRIBER_RE = /^(\d)\1{7}$/;
const SEQUENTIAL_SUBSCRIBER_SET = new Set([
  '01234567',
  '12345678',
  '23456789',
  '98765432',
  '87654321',
  '76543210',
]);

const WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '654321',
  '7654321',
  '87654321',
  '987654321',
  '012345',
  '0123456',
  '01234567',
  '000000',
  '111111',
  '222222',
  '333333',
  '444444',
  '555555',
  '666666',
  '777777',
  '888888',
  '999999',
  '112233',
  '121212',
  '123123',
  '000111',
  'abcdef',
  'qwerty',
  'password',
  'pass123',
  'admin1',
  'admin123',
]);

/**
 * Normalizes any Ethiopian mobile input format into canonical 12-digit E.164 digits (`251[97]XXXXXXXX`).
 * Supported inputs:
 * - `09XXXXXXXX` / `07XXXXXXXX`
 * - `9XXXXXXXX` / `7XXXXXXXX`
 * - `+2519XXXXXXXX` / `2519XXXXXXXX` / `+2517XXXXXXXX` / `2517XXXXXXXX`
 * - `+25109XXXXXXXX` / `25109XXXXXXXX` / `+25107XXXXXXXX` / `25107XXXXXXXX`
 * - `002519XXXXXXXX` / `002517XXXXXXXX`
 */
export function normalizePhoneDigits(raw: string): string {
  const digits = (raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  const stripped = digits.startsWith('00') ? digits.slice(2) : digits;

  if (
    stripped.length === 13 &&
    stripped.startsWith('2510') &&
    (stripped[4] === '9' || stripped[4] === '7')
  ) {
    return `251${stripped.slice(4)}`;
  }
  if (
    stripped.length === 12 &&
    stripped.startsWith('251') &&
    (stripped[3] === '9' || stripped[3] === '7')
  ) {
    return stripped;
  }
  if (
    stripped.length === 10 &&
    stripped.startsWith('0') &&
    (stripped[1] === '9' || stripped[1] === '7')
  ) {
    return `251${stripped.slice(1)}`;
  }
  if (stripped.length === 9 && (stripped.startsWith('9') || stripped.startsWith('7'))) {
    return `251${stripped}`;
  }
  return stripped.slice(0, 15);
}

export interface PhoneValidationResult {
  valid: boolean;
  canonicalDigits: string;
  localFormat: string;
  error?: string;
}

export function validateEthiopianPhone(raw: string): PhoneValidationResult {
  const cleanedRaw = (raw || '').trim();
  if (!cleanedRaw) {
    return {
      valid: false,
      canonicalDigits: '',
      localFormat: '',
      error: 'Enter your Ethiopian phone number (e.g. 09XXXXXXXX or 07XXXXXXXX).',
    };
  }
  if (/[a-zA-Z]/.test(cleanedRaw)) {
    return {
      valid: false,
      canonicalDigits: '',
      localFormat: '',
      error: 'Phone number must contain digits only.',
    };
  }

  const canonical = normalizePhoneDigits(cleanedRaw);
  if (!/^251[79][0-9]{8}$/.test(canonical)) {
    return {
      valid: false,
      canonicalDigits: '',
      localFormat: '',
      error: 'Enter a valid Ethiopian mobile number starting with 09, 07, or +251.',
    };
  }

  const subscriber = canonical.slice(4); // 8 digits after 2519 / 2517
  if (REPEATED_SUBSCRIBER_RE.test(subscriber) || SEQUENTIAL_SUBSCRIBER_SET.has(subscriber)) {
    return {
      valid: false,
      canonicalDigits: '',
      localFormat: '',
      error: 'Enter your real Ethiopian phone number (not repeated or sequential digits).',
    };
  }

  const localFormat = `0${canonical.slice(3)}`;
  return {
    valid: true,
    canonicalDigits: canonical,
    localFormat,
  };
}

export function isValidPhoneNumber(raw: string): boolean {
  return validateEthiopianPhone(raw).valid;
}

export function formatEthiopianLocalPhone(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  if (/^251[79][0-9]{8}$/.test(digits)) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

export function validateAccountPassword(
  password: string,
  mode: 'register' | 'login'
): { valid: boolean; error?: string } {
  const raw = password || '';
  if (!raw || raw.trim().length === 0) {
    return { valid: false, error: 'Enter your password.' };
  }
  if (raw.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters.' };
  }
  if (raw.length > 64) {
    return { valid: false, error: 'Password must be 64 characters or fewer.' };
  }

  // Keep sign-in permissive for existing accounts created before stricter rules.
  if (mode === 'login') {
    return { valid: true };
  }

  const trimmed = raw.trim();
  if (trimmed.length < 6) {
    return { valid: false, error: 'Password cannot be mostly spaces (min 6 characters).' };
  }

  const lower = trimmed.toLowerCase();
  if (/^(.)\1+$/.test(lower)) {
    return {
      valid: false,
      error: 'Choose a stronger password (do not repeat one character).',
    };
  }
  if (WEAK_PASSWORDS.has(lower)) {
    return {
      valid: false,
      error: 'That password is too easy to guess. Choose a stronger password.',
    };
  }

  let isAscending = true;
  let isDescending = true;
  for (let i = 1; i < lower.length; i += 1) {
    const diff = lower.charCodeAt(i) - lower.charCodeAt(i - 1);
    if (diff !== 1) isAscending = false;
    if (diff !== -1) isDescending = false;
  }
  if (lower.length >= 6 && (isAscending || isDescending)) {
    return {
      valid: false,
      error: 'Choose a stronger password (avoid simple sequences like 123456 or abcdef).',
    };
  }

  return { valid: true };
}

export function phoneToAuthEmail(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  return `${digits}@${PHONE_AUTH_EMAIL_DOMAIN}`;
}

export function isSyntheticPhoneEmail(email?: string | null): boolean {
  if (!email) return false;
  return /^[0-9]{7,15}@nexaplaykeno\.local$/i.test(email.trim());
}

export function extractPhoneFromAuthEmail(email?: string | null): string {
  if (!isSyntheticPhoneEmail(email)) return '';
  return (email || '').split('@')[0].trim();
}

export function formatPhoneDisplay(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  if (!digits) return '';
  if (digits.startsWith('251') && digits.length === 12) {
    return `+251 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return `+${digits}`;
}
