// Canonical standalone public application origin (never points to AI Studio workspace or private ais-dev editor preview)
const CANONICAL_PUBLIC_ORIGIN =
  'https://ais-pre-oqlmnhnhpbisgwvkxouwsa-516392503454.europe-west2.run.app';

export function getPublicAppOrigin(): string {
  if (typeof window === 'undefined') return CANONICAL_PUBLIC_ORIGIN;
  const origin = window.location.origin;

  if (!origin || origin.includes('aistudio.google.com')) {
    return CANONICAL_PUBLIC_ORIGIN;
  }
  if (origin.includes('//ais-dev-')) {
    return origin.replace('//ais-dev-', '//ais-pre-');
  }
  if (
    origin.includes('localhost') ||
    origin.includes('127.0.0.1') ||
    origin.includes('0.0.0.0')
  ) {
    return CANONICAL_PUBLIC_ORIGIN;
  }
  return origin;
}

export function getCurrentLiveAppOrigin(): string {
  if (typeof window === 'undefined') return CANONICAL_PUBLIC_ORIGIN;
  const origin = window.location.origin;
  if (
    !origin ||
    origin.includes('aistudio.google.com') ||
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

export function buildLivePlayerLink(clientId?: string | null): string {
  const origin = getCurrentLiveAppOrigin();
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

export function buildLiveApproveLink(): string {
  return `${getCurrentLiveAppOrigin()}/?view=approve`;
}

export function buildAdminConsoleLink(): string {
  return `${getPublicAppOrigin()}/?view=admin`;
}

export function buildLiveAdminConsoleLink(): string {
  return `${getCurrentLiveAppOrigin()}/?view=admin`;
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
  if (cleaned.includes('aistudio.google.com')) {
    return buildTicketVerifyLink(ticketCode, clientId);
  }
  if (cleaned.includes('//ais-dev-')) {
    return cleaned.replace('//ais-dev-', '//ais-pre-');
  }
  return cleaned;
}

export function isDevPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.origin || '';
  return host.includes('//ais-dev-') || host.includes('aistudio.google.com');
}

export function validateShareUrl(url: string, allowDevPreview = false): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return false;
  if (/\s/.test(trimmed)) return false;
  if (trimmed.includes('aistudio.google.com')) return false;
  if (!allowDevPreview && trimmed.includes('//ais-dev-')) return false;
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
  const store = buildStoreLink(params.clientId);
  const tv = buildTvLink(params.clientId);
  const broadcast = buildBroadcastLink(params.clientId);
  const player = buildPlayerLink(params.clientId);
  const approve = buildApproveLink();
  return [
    `${brand} — ${branch}`,
    `Store / PC Counter: ${store}`,
    `Hall Wall TV (1–80): ${tv}`,
    `Broadcast Studio TV: ${broadcast}`,
    `Player Phone (1–80): ${player}`,
    `Payment Approve: ${approve}`,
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
