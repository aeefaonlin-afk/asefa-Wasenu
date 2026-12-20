export const PHONE_AUTH_EMAIL_DOMAIN = 'nexaplaykeno.local';

export function normalizePhoneDigits(raw: string): string {
  const digits = (raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    return digits.slice(2, 17);
  }
  if (digits.length === 10 && digits.startsWith('0')) {
    return `251${digits.slice(1)}`;
  }
  if (digits.length === 9 && (digits.startsWith('9') || digits.startsWith('7'))) {
    return `251${digits}`;
  }
  return digits.slice(0, 15);
}

export function isValidPhoneNumber(raw: string): boolean {
  const digits = normalizePhoneDigits(raw);
  return digits.length >= 7 && digits.length <= 15 && /^[0-9]+$/.test(digits);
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
