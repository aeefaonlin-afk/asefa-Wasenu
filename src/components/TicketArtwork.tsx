import { useId } from 'react';
import { TicketColorTheme } from '../lib/ticketThemes';

interface ArtworkProps {
  theme: TicketColorTheme;
  ticketCode?: string;
}

/**
 * Bespoke SVG graphical header artwork with guilloché security waves,
 * prism facets, and numbered draw ball geometry for NEXAPLAY distribution tickets.
 */
export function TicketSecurityBannerSvg({ theme }: ArtworkProps) {
  const uid = useId().replace(/:/g, '');
  const meshId = `nxp-mesh-${uid}`;
  const waveId = `nxp-wave-${uid}`;
  const prismId = `nxp-prism-${uid}`;

  return (
    <svg
      viewBox="0 0 420 96"
      preserveAspectRatio="none"
      xmlns="http://www.w3.org/2000/svg"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={meshId} x1="0" y1="0" x2="420" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.accentHex} stopOpacity="0.92" />
          <stop offset="50%" stopColor={theme.secondaryHex} stopOpacity="0.82" />
          <stop offset="100%" stopColor={theme.tertiaryHex} stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={waveId} x1="0" y1="48" x2="420" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id={prismId} x1="290" y1="0" x2="420" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {/* Rich Vibrant Multi-Tone Base */}
      <rect width="420" height="96" fill={`url(#${meshId})`} />
      <rect width="420" height="96" fill="#04100E" fillOpacity="0.28" />

      {/* Geometric Prism Facets */}
      <polygon points="240,0 365,0 315,96 195,96" fill={`url(#${prismId})`} />
      <polygon points="335,0 420,0 420,96 290,96" fill="#FFFFFF" fillOpacity="0.07" />

      {/* Guilloché Security Wave Lines */}
      <path
        d="M0 64 Q 70 22, 140 58 T 280 54 T 420 46"
        fill="none"
        stroke={`url(#${waveId})`}
        strokeWidth="1.5"
      />
      <path
        d="M0 74 Q 70 32, 140 68 T 280 64 T 420 56"
        fill="none"
        stroke={`url(#${waveId})`}
        strokeWidth="1"
        strokeDasharray="4 3"
      />
      <path
        d="M0 54 Q 70 12, 140 48 T 280 44 T 420 36"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="0.9"
      />

      {/* Stylized Draw Ball Constellation */}
      <circle cx="352" cy="48" r="30" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.2" />
      <circle cx="352" cy="48" r="20" fill="none" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="1" strokeDasharray="3 3" />
      <circle cx="322" cy="24" r="4" fill={theme.tertiaryHex} fillOpacity="0.55" />
      <circle cx="386" cy="70" r="3.5" fill="#FFFFFF" fillOpacity="0.4" />
    </svg>
  );
}

/**
 * Subtle security guilloché lattice watermark rendered behind ticket card content.
 */
export function TicketWatermarkPatternSvg({ theme }: { theme: TicketColorTheme }) {
  const uid = useId().replace(/:/g, '');
  const patId = `nxp-grid-${uid}`;

  return (
    <svg
      viewBox="0 0 360 180"
      preserveAspectRatio="none"
      xmlns="http://www.w3.org/2000/svg"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <pattern id={patId} width="36" height="36" patternUnits="userSpaceOnUse">
          <path
            d="M18 2 L32 10 L32 26 L18 34 L4 26 L4 10 Z"
            fill="none"
            stroke={theme.accentHex}
            strokeWidth="0.65"
            strokeOpacity="0.1"
          />
          <circle cx="18" cy="18" r="1.4" fill={theme.secondaryHex} fillOpacity="0.12" />
        </pattern>
      </defs>
      <rect width="360" height="180" fill={theme.surfaceTint} />
      <rect width="360" height="180" fill={`url(#${patId})`} />
    </svg>
  );
}

/**
 * Prismatic Holographic Distribution Seal SVG for NEXAPLAY passes.
 */
export function TicketHoloSealSvg({
  theme,
  size = 44,
}: {
  theme: TicketColorTheme;
  size?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const foilId = `nxp-foil-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 select-none"
      aria-label="NEXAPLAY Official Seal"
    >
      <defs>
        <linearGradient id={foilId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={theme.accentHex} />
          <stop offset="45%" stopColor={theme.secondaryHex} />
          <stop offset="100%" stopColor={theme.tertiaryHex} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill="#071316" stroke={`url(#${foilId})`} strokeWidth="2.5" />
      <circle
        cx="32"
        cy="32"
        r="24"
        fill="none"
        stroke={`url(#${foilId})`}
        strokeWidth="1"
        strokeDasharray="2.5 2.5"
      />
      <polygon
        points="32,12 49,22 49,42 32,52 15,42 15,22"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.28"
        strokeWidth="1.1"
      />
      <path
        d="M23 40V24L32 34L41 24V40"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="23" cy="24" r="2" fill={theme.accentHex} />
      <circle cx="41" cy="24" r="2" fill={theme.tertiaryHex} />
      <circle cx="32" cy="43" r="1.8" fill={theme.secondaryHex} />
    </svg>
  );
}
