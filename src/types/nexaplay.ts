export type UserRole = 'user' | 'admin' | 'owner';
export type AccountStatus = 'active' | 'suspended' | 'pending';
export type DrawStatus = 'scheduled' | 'live' | 'completed' | 'cancelled';
export type TicketStatus = 'active' | 'evaluated' | 'voided';
export type ClientStatus = 'active' | 'maintenance' | 'suspended';
export type LicenseStatus = 'active' | 'expired' | 'revoked' | 'trial';
export type SupportPriority = 'low' | 'normal' | 'high' | 'critical';
export type SupportStatus = 'open' | 'in_progress' | 'resolved';
export type LogoVariant = 'hexagon' | 'diamond' | 'ring';
export type ScheduleType = 'one_off' | 'recurring';
export type RecurrenceFrequency = 'none' | 'interval' | 'daily' | 'weekly';

export type NavSection =
  | 'dashboard'
  | 'store'
  | 'approve'
  | 'tv'
  | 'broadcast'
  | 'ticket'
  | 'print'
  | 'users'
  | 'draws'
  | 'results'
  | 'admin'
  | 'owner'
  | 'settings';

export interface UserProfile {
  uid: string;
  userCode: string;
  username: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  clientId: string;
  ticketsCount?: number;
  rewardBalance?: number;
  totalWinningsCards?: number;
  entryLinkType?: 'play' | 'tv' | 'broadcast' | 'store' | 'direct';
  entryLinkClientId?: string;
  lastLinkSeenAt?: string;
  registeredAt: unknown;
  lastActiveAt: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  notes?: string;
  updatedAt: unknown;
}

export interface ClientPlatform {
  id: string;
  name: string;
  region: string;
  brandName: string;
  accentHex?: string;
  status: ClientStatus;
  adminEmail?: string;
  adminUid?: string;
  softwareVersion: string;
  cardBalance?: number;
  totalCardsLoaded?: number;
  totalCardsUsed?: number;
  totalCashPaid?: number;
  cardRatePerEtb?: number;
  commissionRatePercent?: number;
  lastVoidedTicketId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface WalletTopup {
  id: string;
  clientId: string;
  clientName: string;
  cashPaidEtb: number;
  cardsAdded: number;
  ratePerEtb: number;
  previousBalance: number;
  newBalance: number;
  note?: string;
  loadedByUid: string;
  loadedByName: string;
  createdAt: unknown;
}

export interface PublicBetFeedItem {
  id: string;
  drawId: string;
  drawCode: string;
  clientId: string;
  maskedPlayer: string;
  selectedNumbers: number[];
  stakeCards: number;
  status: 'Waiting' | 'Evaluated' | 'Voided';
  visibility: 'public';
  createdAt: unknown;
}

export interface SoftwareLicense {
  id: string;
  clientId: string;
  clientName: string;
  licenseKey: string;
  softwareVersion: string;
  activationStatus: LicenseStatus;
  maxTerminals: number;
  issuedAt: unknown;
  expiresAt: unknown;
  updatedAt: unknown;
}

export interface DrawRecord {
  id: string;
  drawCode: string;
  clientId: string;
  title: string;
  status: DrawStatus;
  visibility: 'public';
  scheduledAt: unknown;
  completedAt?: string;
  drawnNumbers: number[];
  bonusNumber?: number;
  countdownSeconds: number;
  totalTickets: number;
  matchedOutcomes: number;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DrawSchedule {
  id: string;
  title: string;
  drawCodePrefix: string;
  clientId: string;
  scheduleType: ScheduleType;
  recurrenceFrequency: RecurrenceFrequency;
  intervalMinutes: number;
  daysOfWeek: number[];
  timeOfDay: string;
  scheduledDateTime: unknown;
  nextRunAt: unknown;
  countdownSeconds: number;
  autoLaunch: boolean;
  isEnabled: boolean;
  visibility: 'public';
  lastTriggeredAt?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DrawResult {
  id: string;
  drawId: string;
  drawCode: string;
  clientId: string;
  drawnNumbers: number[];
  bonusNumber?: number;
  verifiedByUid: string;
  verifiedByName: string;
  outcomeSummary: string;
  matchedTicketsCount: number;
  topMatchTier: string;
  totalPayoutCards?: number;
  serverValidationHash?: string;
  visibility: 'public';
  recordedAt: unknown;
}

export interface DigitalTicket {
  id: string;
  ticketCode: string;
  userId: string;
  username: string;
  drawId: string;
  drawCode: string;
  clientId: string;
  selectedNumbers: number[];
  spotCount: number;
  stakeCards?: number;
  fundingSource?: 'user' | 'client';
  matchedNumbers: number[];
  matchCount: number;
  outcomeLabel: string;
  payoutMultiplier?: number;
  payoutCards?: number;
  validatedByServer?: boolean;
  validationHash?: string;
  autoCredited?: boolean;
  redeemed?: boolean;
  redeemedAt?: string;
  redeemedByUid?: string;
  redeemedByName?: string;
  status: TicketStatus;
  qrPayload: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  scope: 'user' | 'broadcast' | 'admin';
  category: 'draw' | 'ticket' | 'system' | 'license';
  title: string;
  message: string;
  isRead: boolean;
  createdAt: unknown;
}

export interface ActivityLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  category: 'auth' | 'draw' | 'ticket' | 'wallet' | 'user' | 'admin' | 'owner' | 'settings' | 'backup';
  targetId: string;
  details: string;
  createdAt: unknown;
}

export interface PlatformSetting {
  id: string;
  scope: 'public' | 'admin';
  brandName?: string;
  tagline?: string;
  logoVariant?: LogoVariant;
  accentColor?: string;
  goldColor?: string;
  cardThemeId?: string;
  requireLinkApproval?: boolean;
  soundEnabled?: boolean;
  chimeVolume?: number;
  tvGridSize?: number;
  autoAdvanceSeconds?: number;
  showTicker?: boolean;
  autoPrintTicket?: boolean;
  adminPinHash?: string;
  softwareVersion?: string;
  releaseChannel?: string;
  maintenanceMode?: boolean;
  paymentAccountName?: string;
  paymentAccountNumber?: string;
  paymentAwashName?: string;
  paymentAwashNumber?: string;
  paymentTelebirrName?: string;
  paymentTelebirrNumber?: string;
  paymentInstructions?: string;
  updatedBy: string;
  updatedAt: unknown;
}

export interface SupportTicket {
  id: string;
  clientId: string;
  clientName: string;
  submittedByUid: string;
  submittedByName: string;
  subject: string;
  message: string;
  priority: SupportPriority;
  status: SupportStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SystemBackup {
  id: string;
  createdByUid: string;
  createdByName: string;
  summary: string;
  recordCount: number;
  checksum: string;
  createdAt: unknown;
}
