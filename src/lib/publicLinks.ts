// Single canonical production website origin (never exposes AI Studio / ais-dev / old ais-pre links)
export const CANONICAL_PUBLIC_ORIGIN =
  'https://nexaplay-digital-draw-platform.vercel.app';

export function getPublicAppOrigin(): string {
  if (typeof window === 'undefined') return CANONICAL_PUBLIC_ORIGIN;
  const origin = window.location.origin;

  if (
    !origin ||
    origin.includes('aistudio.google.com') ||
    origin.includes('//ais-dev-') ||
    origin.includes('//ais-pre-') ||
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin.includes('0.0.0.0')
  ) {
    return CANONICAL_PUBLIC_ORIGIN;
  }
  return origin;
}

export function buildPlayerLink(clientId?: string | null): string {
  const origin = getPublicAppOrigin();
  const slug = encodeURIComponent(clientId || 'client-nexaplay-hq');
  return `${origin}/?view=play&client=${slug}`;
}

export function buildStoreLink(clientId?: string | null): string {
  const origin = getPublicAppOrigin();
  const slug = encodeURIComponent(clientId || 'client-nexaplay-hq');
  return `${origin}/?view=store&client=${slug}`;
}

export function buildBroadcastLink(clientId?: string | null): string {
  const origin = getPublicAppOrigin();
  const slug = encodeURIComponent(clientId || 'client-nexaplay-hq');
  return `${origin}/?view=broadcast&client=${slug}`;
}

export function buildTvLink(clientId?: string | null): string {
  const origin = getPublicAppOrigin();
  const slug = encodeURIComponent(clientId || 'client-nexaplay-hq');
  return `${origin}/?view=tv&client=${slug}`;
}

export function buildApproveLink(): string {
  return `${getPublicAppOrigin()}/?view=approve`;
}

export function buildAdminConsoleLink(): string {
  return `${getPublicAppOrigin()}/?view=admin`;
}

export function buildTicketVerifyLink(
  ticketCode: string,
  clientId?: string | null
): string {
  const origin = getPublicAppOrigin();
  const code = encodeURIComponent(ticketCode);
  const slug = encodeURIComponent(clientId || 'client-nexaplay-hq');
  return `${origin}/?verify=${code}&client=${slug}`;
}

export function normalizePublicShareUrl(
  rawUrl: string | undefined | null,
  ticketCode: string,
  clientId?: string | null
): string {
  if (!rawUrl || !rawUrl.startsWith('http')) {
    return buildTicketVerifyLink(ticketCode, clientId);
  }
  let cleaned = rawUrl;
  if (cleaned.includes('google.com/url')) {
    try {
      const parsed = new URL(cleaned);
      const qTarget = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (qTarget && qTarget.startsWith('http')) {
        cleaned = qTarget;
      }
    } catch {
      // Keep original if malformed
    }
  }
  if (
    cleaned.includes('aistudio.google.com') ||
    cleaned.includes('//ais-dev-') ||
    cleaned.includes('//ais-pre-')
  ) {
    return buildTicketVerifyLink(ticketCode, clientId);
  }
  return cleaned;
}

export function validateShareUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return false;
  if (/\s/.test(trimmed)) return false;
  if (
    trimmed.includes('aistudio.google.com') ||
    trimmed.includes('//ais-dev-') ||
    trimmed.includes('//ais-pre-')
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.hostname && parsed.protocol.startsWith('http'));
  } catch {
    return false;
  }
}

export const BRAND_DISPLAY_NAME = 'NexaPlayKeno';

export function formatBrandName(raw?: string | null): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return BRAND_DISPLAY_NAME;
  const compact = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (compact === 'nexaplay' || compact === 'nexaplaykeno') {
    return BRAND_DISPLAY_NAME;
  }
  return cleaned;
}

export function buildAllBranchLinksText(params: {
  brandName: string;
  branchName: string;
  clientId?: string | null;
}): string {
  const brand = formatBrandName(params.brandName);
  const branch = (params.branchName || 'Main Hall').trim();
  const player = buildPlayerLink(params.clientId);
  const store = buildStoreLink(params.clientId);
  const tv = buildTvLink(params.clientId);
  const broadcast = buildBroadcastLink(params.clientId);
  const approve = buildApproveLink();
  const admin = buildAdminConsoleLink();
  return [
    `${brand} — ${branch}`,
    `Player Phone (1–80): ${player}`,
    `Store / PC Counter: ${store}`,
    `Hall Wall TV (1–80): ${tv}`,
    `Broadcast Studio TV: ${broadcast}`,
    `Payment Approve: ${approve}`,
    `Admin Console: ${admin}`,
  ].join('\n');
}

export async function copyTextReliable(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy (works in iframes & mobile webviews)
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 100) || 'links.txt';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

