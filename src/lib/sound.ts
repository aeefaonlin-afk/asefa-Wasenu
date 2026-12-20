import { useSyncExternalStore } from 'react';

// Web Audio API synthesizer & Sound Effects Controller for NEXAPLAY
export type SoundCueType =
  | 'draw_start'
  | 'ticket_generated'
  | 'ball'
  | 'winner'
  | 'countdown';

export interface SoundControllerState {
  muted: boolean;
  voiceEnabled: boolean;
  volume: number;
  platformEnabled: boolean;
  hasUserOverride: boolean;
  unlocked: boolean;
  lastCue: SoundCueType | null;
}

const controllerState: SoundControllerState = {
  muted: true,
  voiceEnabled: false,
  volume: 0,
  platformEnabled: false,
  hasUserOverride: true,
  unlocked: false,
  lastCue: null,
};

function subscribeSoundState(_listener: () => void): () => void {
  return () => undefined;
}

function getSoundStateSnapshot(): SoundControllerState {
  return controllerState;
}

export function useSoundController(): SoundControllerState {
  return useSyncExternalStore(subscribeSoundState, getSoundStateSnapshot, getSoundStateSnapshot);
}

export function unlockAudioContext(): void {
  // Audio intentionally disabled
}

export function syncSoundPlatformDefaults(_soundEnabled: boolean, _chimeVolume: number): void {
  // Audio intentionally disabled
}

export function setSoundMuted(_muted: boolean): void {
  // Audio intentionally disabled
}

export function toggleSoundMuted(): boolean {
  return true;
}

export function setVoiceEnabled(_voiceEnabled: boolean): void {
  // Voice intentionally disabled
}

export function toggleVoiceEnabled(): boolean {
  return false;
}

export function setSoundVolume(_volume: number): void {
  // Audio intentionally disabled
}

export function isSoundCueActive(_explicitEnabled?: boolean): boolean {
  return false;
}

export function speakEnglishAnnouncement(
  _text: string,
  _options?: {
    dedupeKey?: string;
    dedupeWindowMs?: number;
    interrupt?: boolean;
    rate?: number;
    pitch?: number;
    force?: boolean;
  }
): boolean {
  return false;
}

export function announceGameStart(_options?: {
  drawCode?: string;
  dedupeKey?: string;
  force?: boolean;
}): boolean {
  return false;
}

export function announceBallNumber(
  _ballNumber: number,
  _options?: {
    totalDrawn?: number;
    completed?: boolean;
    winningCount?: number;
    totalPayoutCards?: number;
    dedupeKey?: string;
    force?: boolean;
  }
): boolean {
  return false;
}

export function announceDrawBatch(
  _newBalls: number[],
  _options?: {
    totalDrawn?: number;
    completed?: boolean;
    winningCount?: number;
    totalPayoutCards?: number;
    dedupeKey?: string;
  }
): boolean {
  return false;
}

export function testEnglishVoice(): boolean {
  return false;
}

export function playSoundCue(
  _type: SoundCueType,
  _options?: {
    volumePercent?: number;
    enabled?: boolean;
    dedupeKey?: string;
    dedupeWindowMs?: number;
  }
): boolean {
  return false;
}

export function playBroadcastChime(
  _type: SoundCueType,
  _volumePercent = 0,
  _enabled = false
) {
  // Audio intentionally disabled
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    date = new Date((ts as { seconds: number }).seconds * 1000);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortTime(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    date = new Date(ts);
  } else if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function generateUniqueId(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  const timePart = Date.now().toString(36).toUpperCase();
  return `${prefix}-${timePart}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export {
  MAX_SINGLE_TICKET_PAYOUT_CARDS,
  KENO_PAYOUT_TABLE,
  getPayoutTableForSpot,
  getSpotPayoutTiers,
  calculateKenoPayout,
  evaluateMatchTier,
} from './kenoPayout';
