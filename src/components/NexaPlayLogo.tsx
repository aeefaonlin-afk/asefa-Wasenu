import { useId } from 'react';
import { LogoVariant } from '../types/nexaplay';

interface NexaPlayLogoProps {
  brandName?: string;
  variant?: LogoVariant;
  size?: 'sm' | 'md' | 'lg' | 'tv' | 'hero';
  layout?: 'inline' | 'stacked';
  accentColor?: string;
  goldColor?: string;
  lightPrint?: boolean;
}

export function NexaPlayLogo({
  brandName = 'NexaPlayKeno',
  variant = 'hexagon',
  size = 'md',
  layout = 'inline',
  accentColor = '#10B981',
  goldColor = '#FACC15',
  lightPrint = false,
}: NexaPlayLogoProps) {
  const uid = useId().replace(/:/g, '');
  const goldGradId = `nxp-gold-${uid}`;
  const jewelGradId = `nxp-jewel-${uid}`;
  const haloGradId = `nxp-halo-${uid}`;
  const coreGradId = `nxp-core-${uid}`;
  const faceGradId = `nxp-face-${uid}`;
  const shineGradId = `nxp-shine-${uid}`;

  const dims =
    size === 'hero'
      ? 'w-24 h-24 sm:w-28 sm:h-28'
      : size === 'tv'
        ? 'w-16 h-16 lg:w-20 lg:h-20'
        : size === 'lg'
          ? 'w-14 h-14 sm:w-16 sm:h-16'
          : size === 'sm'
            ? 'w-9 h-9'
            : 'w-11 h-11 sm:w-12 sm:h-12';

  const haloDims =
    size === 'hero'
      ? 'w-32 h-32 sm:w-36 sm:h-36'
      : size === 'tv'
        ? 'w-24 h-24 lg:w-28 lg:h-28'
        : size === 'lg'
          ? 'w-20 h-20 sm:w-22 sm:h-22'
          : size === 'sm'
            ? 'w-12 h-12'
            : 'w-14 h-14 sm:w-16 sm:h-16';

  const textClass =
    size === 'hero'
      ? 'text-4xl sm:text-5xl tracking-[-0.03em] leading-none'
      : size === 'tv'
        ? 'text-3xl sm:text-4xl lg:text-5xl tracking-[-0.025em] leading-none'
        : size === 'lg'
          ? 'text-2xl sm:text-3xl tracking-[-0.025em] leading-none'
          : size === 'sm'
            ? 'text-lg tracking-tight leading-none'
            : 'text-xl sm:text-2xl tracking-[-0.02em] leading-none';

  const isStacked = layout === 'stacked';
  const rawBrand = (brandName || 'NexaPlayKeno').trim();
  const compactBrand = rawBrand.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanBrand =
    !rawBrand ||
    (compactBrand.includes('nexaplay') && !compactBrand.includes('keno')) ||
    compactBrand === 'nexaplaykeno'
      ? 'NexaPlayKeno'
      : rawBrand;
  const spaceIdx = cleanBrand.indexOf(' ');
  const splitAt =
    cleanBrand === 'NexaPlayKeno'
      ? 8
      : spaceIdx > 0
        ? spaceIdx + 1
        : Math.ceil(cleanBrand.length / 2);
  const firstHalf = cleanBrand.slice(0, splitAt);
  const secondHalf = cleanBrand.slice(splitAt);
  const resolvedGold = goldColor || '#FACC15';
  const resolvedAccent = accentColor || '#10B981';

  return (
    <div
      className={`inline-flex ${
        isStacked ? 'flex-col items-center justify-center gap-2.5 text-center' : 'items-center gap-3'
      } select-none whitespace-nowrap shrink-0`}
    >
      <div className="relative inline-flex items-center justify-center shrink-0">
        {!lightPrint && (
          <div
            aria-hidden="true"
            className={`nxp-logo-halo-pulse pointer-events-none absolute rounded-full ${haloDims}`}
            style={{
              background:
                'radial-gradient(circle, rgba(254, 240, 138, 0.52) 0%, rgba(16, 185, 129, 0.36) 42%, rgba(34, 211, 238, 0.16) 66%, transparent 76%)',
              filter: 'blur(10px)',
            }}
          />
        )}

        <div className={`relative ${lightPrint ? '' : 'nxp-logo-shine'}`}>
          <svg
            viewBox="0 0 80 80"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={`${dims} shrink-0`}
            aria-hidden="true"
          >
            <defs>
              <radialGradient id={haloGradId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.6" />
                <stop offset="45%" stopColor={resolvedGold} stopOpacity="0.28" />
                <stop offset="78%" stopColor={resolvedAccent} stopOpacity="0.16" />
                <stop offset="100%" stopColor="#22D3EE" stopOpacity="0" />
              </radialGradient>
              <radialGradient id={faceGradId} cx="50%" cy="28%" r="72%">
                <stop offset="0%" stopColor={lightPrint ? '#2D210A' : '#13322A'} />
                <stop offset="58%" stopColor={lightPrint ? '#1C1406' : '#0B1719'} />
                <stop offset="100%" stopColor="#05090B" />
              </radialGradient>
              <linearGradient id={goldGradId} x1="8" y1="8" x2="72" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="22%" stopColor="#FEF08A" />
                <stop offset="52%" stopColor={resolvedGold} />
                <stop offset="82%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#B45309" />
              </linearGradient>
              <linearGradient id={jewelGradId} x1="12" y1="62" x2="68" y2="18" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#00E676" />
                <stop offset="36%" stopColor="#22D3EE" />
                <stop offset="68%" stopColor="#FEF08A" />
                <stop offset="100%" stopColor="#FB7185" />
              </linearGradient>
              <linearGradient id={coreGradId} x1="40" y1="18" x2="40" y2="60" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="52%" stopColor="#FEF9C3" />
                <stop offset="100%" stopColor="#FACC15" />
              </linearGradient>
              <linearGradient id={shineGradId} x1="16" y1="10" x2="64" y2="40" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
                <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Bright Ambient Aura */}
            <circle cx="40" cy="40" r="38" fill={`url(#${haloGradId})`} />

            {/* Crown Star Crest */}
            <path
              d="M40 2.5L42.8 8.2L48.5 9L43.2 10.6L40 15L36.8 10.6L31.5 9L37.2 8.2L40 2.5Z"
              fill={`url(#${goldGradId})`}
            />
            <circle cx="24" cy="11" r="2.2" fill="#22D3EE" />
            <circle cx="56" cy="11" r="2.2" fill="#FDE047" />
            <circle cx="10" cy="40" r="1.6" fill="#34D399" />
            <circle cx="70" cy="40" r="1.6" fill="#34D399" />

            {variant === 'diamond' && (
              <>
                <polygon
                  points="40,6 74,40 40,74 6,40"
                  fill={`url(#${faceGradId})`}
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
                <polygon
                  points="40,14 66,40 40,66 14,40"
                  fill={`url(#${shineGradId})`}
                  stroke={`url(#${jewelGradId})`}
                  strokeWidth="2"
                  strokeOpacity="0.92"
                />
              </>
            )}

            {variant === 'ring' && (
              <>
                <circle
                  cx="40"
                  cy="40"
                  r="31"
                  fill={`url(#${faceGradId})`}
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="4"
                />
                <circle
                  cx="40"
                  cy="40"
                  r="24.5"
                  fill={`url(#${shineGradId})`}
                  stroke={`url(#${jewelGradId})`}
                  strokeWidth="2.1"
                  strokeDasharray="8 4"
                  strokeOpacity="0.92"
                />
              </>
            )}

            {variant === 'hexagon' && (
              <>
                <polygon
                  points="40,7 69,23.5 69,56.5 40,73 11,56.5 11,23.5"
                  fill={`url(#${faceGradId})`}
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
                <polygon
                  points="40,14 62.5,27 62.5,53 40,66 17.5,53 17.5,27"
                  fill={`url(#${shineGradId})`}
                  stroke={`url(#${jewelGradId})`}
                  strokeWidth="2"
                  strokeOpacity="0.92"
                  strokeLinejoin="round"
                />
              </>
            )}

            {/* Luminous Royal Gold N-Prism Emblem */}
            <path
              d="M25 54V26L40 44L55 26V54"
              stroke={`url(#${coreGradId})`}
              strokeWidth="5.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M25 54L40 34.5L55 54"
              stroke={`url(#${jewelGradId})`}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Bright Gem Nodes */}
            <circle cx="25" cy="26" r="3.6" fill="#00E676" stroke="#FFFFFF" strokeWidth="1.2" />
            <circle cx="55" cy="26" r="3.6" fill="#FDE047" stroke="#FFFFFF" strokeWidth="1.2" />
            <circle cx="40" cy="34.5" r="3.5" fill="#22D3EE" stroke="#FFFFFF" strokeWidth="1.2" />
            <circle cx="40" cy="59.5" r="3.2" fill="#FB7185" stroke="#FEF9C3" strokeWidth="1.2" />

            {/* Crisp Light Sparkles */}
            <path d="M64 17L65.2 20L68.2 21.2L65.2 22.4L64 25.4L62.8 22.4L59.8 21.2L62.8 20L64 17Z" fill="#FFFFFF" opacity="0.92" />
            <path d="M16 56L16.9 58.2L19.1 59.1L16.9 60L16 62.2L15.1 60L12.9 59.1L15.1 58.2L16 56Z" fill="#FEF08A" opacity="0.88" />
          </svg>
        </div>
      </div>

      <span className={`font-display font-black italic ${textClass} flex items-baseline`}>
        <span
          style={
            lightPrint
              ? { color: '#78350F' }
              : {
                  backgroundImage: `linear-gradient(180deg, #FFFFFF 0%, #FEF9C3 42%, ${resolvedGold} 100%)`,
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter:
                    'drop-shadow(0 0 14px rgba(254, 240, 138, 0.58)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.55))',
                }
          }
        >
          {firstHalf}
        </span>
        {secondHalf && (
          <span
            style={{
              backgroundImage: `linear-gradient(90deg, ${resolvedGold} 0%, #5EEAD4 34%, #22D3EE 66%, #00E676 100%)`,
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              filter: lightPrint
                ? undefined
                : 'drop-shadow(0 0 16px rgba(16, 185, 129, 0.7)) drop-shadow(0 0 28px rgba(34, 211, 238, 0.45))',
            }}
          >
            {secondHalf}
          </span>
        )}
      </span>
    </div>
  );
}
