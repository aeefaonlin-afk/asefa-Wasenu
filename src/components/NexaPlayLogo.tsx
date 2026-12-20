import { useId } from 'react';
import { LogoVariant } from '../types/nexaplay';

interface NexaPlayLogoProps {
  brandName?: string;
  variant?: LogoVariant;
  size?: 'sm' | 'md' | 'lg' | 'tv' | 'hero';
  accentColor?: string;
  goldColor?: string;
  lightPrint?: boolean;
}

export function NexaPlayLogo({
  brandName = 'NexaPlayKeno',
  variant = 'hexagon',
  size = 'md',
  accentColor = '#10B981',
  goldColor = '#D4AF37',
  lightPrint = false,
}: NexaPlayLogoProps) {
  const uid = useId().replace(/:/g, '');
  const goldGradId = `nxp-gold-${uid}`;
  const jewelGradId = `nxp-jewel-${uid}`;
  const haloGradId = `nxp-halo-${uid}`;
  const coreGradId = `nxp-core-${uid}`;

  const dims =
    size === 'hero'
      ? 'w-14 h-14 sm:w-16 sm:h-16'
      : size === 'tv'
        ? 'w-14 h-14'
        : size === 'lg'
          ? 'w-11 h-11'
          : size === 'sm'
            ? 'w-8 h-8'
            : 'w-9 h-9';

  const textClass =
    size === 'hero'
      ? 'text-2xl sm:text-3xl tracking-tight'
      : size === 'tv'
        ? 'text-3xl tracking-tight'
        : size === 'lg'
          ? 'text-2xl tracking-tight'
          : size === 'sm'
            ? 'text-base tracking-tight'
            : 'text-xl tracking-tight';

  const bgFill = lightPrint ? '#1C1406' : '#0B0F0D';
  const rawBrand = (brandName || 'NexaPlayKeno').trim();
  const compactBrand = rawBrand.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanBrand =
    !rawBrand || (compactBrand.includes('nexaplay') && !compactBrand.includes('keno')) || compactBrand === 'nexaplaykeno'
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
    <div className="inline-flex items-center gap-3 select-none whitespace-nowrap shrink-0">
      <div
        className="relative inline-flex items-center justify-center shrink-0"
        style={
          lightPrint
            ? undefined
            : {
                filter: `drop-shadow(0 0 12px rgba(250, 204, 21, 0.55)) drop-shadow(0 0 4px rgba(16, 185, 129, 0.35))`,
              }
        }
      >
        <svg
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${dims} shrink-0`}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={haloGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.45" />
              <stop offset="55%" stopColor={resolvedGold} stopOpacity="0.18" />
              <stop offset="100%" stopColor={resolvedAccent} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={goldGradId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFBEB" />
              <stop offset="28%" stopColor="#FDE047" />
              <stop offset="58%" stopColor={resolvedGold} />
              <stop offset="85%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id={jewelGradId} x1="12" y1="48" x2="52" y2="16" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={resolvedAccent} />
              <stop offset="35%" stopColor="#22D3EE" />
              <stop offset="70%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#FB7185" />
            </linearGradient>
            <linearGradient id={coreGradId} x1="32" y1="14" x2="32" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#FEF9C3" />
              <stop offset="100%" stopColor="#FACC15" />
            </linearGradient>
          </defs>

          {/* Radiant Gold Halo */}
          <circle cx="32" cy="32" r="30" fill={`url(#${haloGradId})`} />

          {/* Crown Crest Rays */}
          <path
            d="M32 3L34.5 7.5H29.5L32 3Z"
            fill={`url(#${goldGradId})`}
          />
          <circle cx="21" cy="7.5" r="1.5" fill="#22D3EE" />
          <circle cx="43" cy="7.5" r="1.5" fill="#FB7185" />

          {variant === 'diamond' && (
            <>
              <polygon
                points="32,5 59,32 32,59 5,32"
                fill={bgFill}
                stroke={`url(#${goldGradId})`}
                strokeWidth="3.2"
              />
              <polygon
                points="32,12 52,32 32,52 12,32"
                fill="none"
                stroke={`url(#${jewelGradId})`}
                strokeWidth="1.5"
                strokeOpacity="0.85"
              />
            </>
          )}

          {variant === 'ring' && (
            <>
              <circle
                cx="32"
                cy="32"
                r="25.5"
                fill={bgFill}
                stroke={`url(#${goldGradId})`}
                strokeWidth="3.2"
              />
              <circle
                cx="32"
                cy="32"
                r="20"
                fill="none"
                stroke={`url(#${jewelGradId})`}
                strokeWidth="1.6"
                strokeDasharray="6 3"
                strokeOpacity="0.85"
              />
            </>
          )}

          {variant === 'hexagon' && (
            <>
              <polygon
                points="32,5 56,18.5 56,45.5 32,59 8,45.5 8,18.5"
                fill={bgFill}
                stroke={`url(#${goldGradId})`}
                strokeWidth="3.2"
                strokeLinejoin="round"
              />
              <polygon
                points="32,11.5 50,21.5 50,42.5 32,52.5 14,42.5 14,21.5"
                fill="none"
                stroke={`url(#${jewelGradId})`}
                strokeWidth="1.5"
                strokeOpacity="0.8"
              />
            </>
          )}

          {/* Luminous Royal Gold N-Prism Emblem */}
          <path
            d="M20 43V21L32 34.5L44 21V43"
            stroke={`url(#${coreGradId})`}
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 43L32 28L44 43"
            stroke={`url(#${jewelGradId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Multi-Color Jewel Nodes */}
          <circle cx="20" cy="21" r="2.9" fill={resolvedAccent} stroke="#FFFBEB" strokeWidth="0.9" />
          <circle cx="44" cy="21" r="2.9" fill="#FACC15" stroke="#FFFBEB" strokeWidth="0.9" />
          <circle cx="32" cy="28" r="2.8" fill="#22D3EE" stroke="#FFFFFF" strokeWidth="0.9" />
          <circle cx="32" cy="46.5" r="2.6" fill="#F43F5E" stroke="#FEF08A" strokeWidth="0.9" />
        </svg>
      </div>

      <span className={`font-display font-black ${textClass} flex items-center`}>
        <span
          style={
            lightPrint
              ? { color: '#78350F' }
              : {
                  backgroundImage: `linear-gradient(180deg, #FFFFFF 0%, #FEF08A 48%, ${resolvedGold} 100%)`,
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  filter: 'drop-shadow(0 0 10px rgba(250, 204, 21, 0.35))',
                }
          }
        >
          {firstHalf}
        </span>
        {secondHalf && (
          <span
            style={{
              backgroundImage: `linear-gradient(90deg, ${resolvedGold} 0%, #FDE047 32%, #22D3EE 68%, ${resolvedAccent} 100%)`,
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              filter: lightPrint ? undefined : 'drop-shadow(0 0 8px rgba(34, 211, 238, 0.25))',
            }}
          >
            {secondHalf}
          </span>
        )}
      </span>
    </div>
  );
}
