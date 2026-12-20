export type TicketColorThemeId =
  | 'emerald'
  | 'gold'
  | 'sapphire'
  | 'ruby'
  | 'violet'
  | 'aurora'
  | 'obsidian'
  | 'royal_spectrum'
  | 'coral_gold'
  | 'cyan_aurora'
  | 'crimson_royal'
  | 'neon_jade';

export interface TicketColorTheme {
  id: TicketColorThemeId;
  name: string;
  swatchHex: string;
  accentHex: string;
  secondaryHex: string;
  tertiaryHex: string;
  qrFgColor: string;
  qrFrameBorder: string;
  headerGradient: string;
  cardBorder: string;
  badgeBg: string;
  badgeText: string;
  surfaceTint: string;
}

export const TICKET_COLOR_THEMES: TicketColorTheme[] = [
  {
    id: 'emerald',
    name: 'Emerald Prism',
    swatchHex: '#10B981',
    accentHex: '#10B981',
    secondaryHex: '#06B6D4',
    tertiaryHex: '#FBBF24',
    qrFgColor: '#064E3B',
    qrFrameBorder: '#10B981',
    headerGradient: 'linear-gradient(135deg, #064E3B 0%, #0D9488 52%, #0891B2 100%)',
    cardBorder: '#10B981',
    badgeBg: 'rgba(16, 185, 129, 0.14)',
    badgeText: '#047857',
    surfaceTint: 'rgba(16, 185, 129, 0.05)',
  },
  {
    id: 'gold',
    name: 'Royal Gold',
    swatchHex: '#D4AF37',
    accentHex: '#D97706',
    secondaryHex: '#FBBF24',
    tertiaryHex: '#FDE68A',
    qrFgColor: '#78350F',
    qrFrameBorder: '#D4AF37',
    headerGradient: 'linear-gradient(135deg, #1C1917 0%, #92400E 50%, #D97706 100%)',
    cardBorder: '#D4AF37',
    badgeBg: 'rgba(217, 119, 6, 0.16)',
    badgeText: '#92400E',
    surfaceTint: 'rgba(212, 175, 55, 0.06)',
  },
  {
    id: 'sapphire',
    name: 'Sapphire Cyan',
    swatchHex: '#0EA5E9',
    accentHex: '#0284C7',
    secondaryHex: '#22D3EE',
    tertiaryHex: '#38BDF8',
    qrFgColor: '#0C4A6E',
    qrFrameBorder: '#0EA5E9',
    headerGradient: 'linear-gradient(135deg, #0F172A 0%, #0369A1 50%, #06B6D4 100%)',
    cardBorder: '#0EA5E9',
    badgeBg: 'rgba(14, 165, 233, 0.15)',
    badgeText: '#0369A1',
    surfaceTint: 'rgba(14, 165, 233, 0.05)',
  },
  {
    id: 'ruby',
    name: 'Ruby Ember',
    swatchHex: '#E11D48',
    accentHex: '#E11D48',
    secondaryHex: '#FB923C',
    tertiaryHex: '#FACC15',
    qrFgColor: '#881337',
    qrFrameBorder: '#E11D48',
    headerGradient: 'linear-gradient(135deg, #2D0A18 0%, #BE123C 52%, #EA580C 100%)',
    cardBorder: '#E11D48',
    badgeBg: 'rgba(225, 29, 72, 0.14)',
    badgeText: '#9F1239',
    surfaceTint: 'rgba(225, 29, 72, 0.05)',
  },
  {
    id: 'violet',
    name: 'Violet Luxe',
    swatchHex: '#8B5CF6',
    accentHex: '#7C3AED',
    secondaryHex: '#EC4899',
    tertiaryHex: '#22D3EE',
    qrFgColor: '#4C1D95',
    qrFrameBorder: '#8B5CF6',
    headerGradient: 'linear-gradient(135deg, #1E1B4B 0%, #6D28D9 52%, #DB2777 100%)',
    cardBorder: '#8B5CF6',
    badgeBg: 'rgba(139, 92, 246, 0.15)',
    badgeText: '#5B21B6',
    surfaceTint: 'rgba(139, 92, 246, 0.06)',
  },
  {
    id: 'aurora',
    name: 'Aurora Festival',
    swatchHex: '#06B6D4',
    accentHex: '#059669',
    secondaryHex: '#06B6D4',
    tertiaryHex: '#F59E0B',
    qrFgColor: '#0F172A',
    qrFrameBorder: '#06B6D4',
    headerGradient: 'linear-gradient(135deg, #065F46 0%, #0891B2 42%, #7C3AED 78%, #D97706 100%)',
    cardBorder: '#06B6D4',
    badgeBg: 'rgba(6, 182, 212, 0.14)',
    badgeText: '#0E7490',
    surfaceTint: 'rgba(6, 182, 212, 0.06)',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Gold',
    swatchHex: '#1E293B',
    accentHex: '#0F172A',
    secondaryHex: '#10B981',
    tertiaryHex: '#D4AF37',
    qrFgColor: '#0F172A',
    qrFrameBorder: '#334155',
    headerGradient: 'linear-gradient(135deg, #090D0B 0%, #1E293B 58%, #047857 100%)',
    cardBorder: '#334155',
    badgeBg: 'rgba(15, 23, 42, 0.1)',
    badgeText: '#0F172A',
    surfaceTint: 'rgba(15, 23, 42, 0.04)',
  },
  {
    id: 'royal_spectrum',
    name: 'Royal Spectrum',
    swatchHex: 'linear-gradient(135deg, #6366F1, #EC4899, #F59E0B)',
    accentHex: '#6366F1',
    secondaryHex: '#EC4899',
    tertiaryHex: '#FBBF24',
    qrFgColor: '#312E81',
    qrFrameBorder: '#EC4899',
    headerGradient: 'linear-gradient(135deg, #312E81 0%, #7C3AED 38%, #DB2777 72%, #D97706 100%)',
    cardBorder: '#A855F7',
    badgeBg: 'rgba(168, 85, 247, 0.16)',
    badgeText: '#6B21A8',
    surfaceTint: 'rgba(168, 85, 247, 0.07)',
  },
  {
    id: 'coral_gold',
    name: 'Coral Sunset',
    swatchHex: 'linear-gradient(135deg, #F97316, #F43F5E, #FACC15)',
    accentHex: '#F97316',
    secondaryHex: '#F43F5E',
    tertiaryHex: '#FACC15',
    qrFgColor: '#7C2D12',
    qrFrameBorder: '#F97316',
    headerGradient: 'linear-gradient(135deg, #450A0A 0%, #E11D48 45%, #EA580C 78%, #CA8A04 100%)',
    cardBorder: '#FB923C',
    badgeBg: 'rgba(249, 115, 22, 0.16)',
    badgeText: '#9A3412',
    surfaceTint: 'rgba(249, 115, 22, 0.06)',
  },
  {
    id: 'cyan_aurora',
    name: 'Oceanic Prism',
    swatchHex: 'linear-gradient(135deg, #06B6D4, #2563EB, #10B981)',
    accentHex: '#0891B2',
    secondaryHex: '#2563EB',
    tertiaryHex: '#34D399',
    qrFgColor: '#164E63',
    qrFrameBorder: '#22D3EE',
    headerGradient: 'linear-gradient(135deg, #0F172A 0%, #1D4ED8 42%, #0891B2 74%, #059669 100%)',
    cardBorder: '#22D3EE',
    badgeBg: 'rgba(34, 211, 238, 0.15)',
    badgeText: '#0E7490',
    surfaceTint: 'rgba(34, 211, 238, 0.06)',
  },
  {
    id: 'crimson_royal',
    name: 'Imperial Crimson',
    swatchHex: 'linear-gradient(135deg, #B91C1C, #D4AF37, #1E1B4B)',
    accentHex: '#DC2626',
    secondaryHex: '#D4AF37',
    tertiaryHex: '#FDE047',
    qrFgColor: '#7F1D1D',
    qrFrameBorder: '#D4AF37',
    headerGradient: 'linear-gradient(135deg, #1E1B4B 0%, #991B1B 52%, #B45309 100%)',
    cardBorder: '#EF4444',
    badgeBg: 'rgba(220, 38, 38, 0.15)',
    badgeText: '#991B1B',
    surfaceTint: 'rgba(220, 38, 38, 0.06)',
  },
  {
    id: 'neon_jade',
    name: 'Jade Carnival',
    swatchHex: 'linear-gradient(135deg, #10B981, #84CC16, #0EA5E9)',
    accentHex: '#059669',
    secondaryHex: '#84CC16',
    tertiaryHex: '#06B6D4',
    qrFgColor: '#064E3B',
    qrFrameBorder: '#84CC16',
    headerGradient: 'linear-gradient(135deg, #064E3B 0%, #059669 40%, #65A30D 75%, #0284C7 100%)',
    cardBorder: '#34D399',
    badgeBg: 'rgba(132, 204, 22, 0.15)',
    badgeText: '#3F6212',
    surfaceTint: 'rgba(16, 185, 129, 0.06)',
  },
];

const STORAGE_KEY = 'nexaplay_card_theme_id';

export function getStoredCardThemeId(): TicketColorThemeId {
  try {
    const val = localStorage.getItem(STORAGE_KEY) as TicketColorThemeId | null;
    if (val && TICKET_COLOR_THEMES.some((t) => t.id === val)) {
      return val;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'emerald';
}

export function setStoredCardThemeId(id: TicketColorThemeId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Ignore storage restriction
  }
}

export function getTicketTheme(id: TicketColorThemeId): TicketColorTheme {
  return TICKET_COLOR_THEMES.find((t) => t.id === id) || TICKET_COLOR_THEMES[0];
}
