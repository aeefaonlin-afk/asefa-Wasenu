import { useMemo } from 'react';
import { CalendarClock, Clock, Tv } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import {
  getRoundTargetMs,
  toTimestampMs,
  useSyncedNowMs,
} from '../lib/serverClock';
import { formatTimestamp } from '../lib/sound';

interface LiveDrawCountdownProps {
  compact?: boolean;
  playerOnly?: boolean;
}

interface CountdownTarget {
  label: string;
  code: string;
  title: string;
  targetMs: number;
  statusText: string;
  scheduledAtSource: unknown;
}

export function LiveDrawCountdown({ compact = false, playerOnly = false }: LiveDrawCountdownProps) {
  const { draws, drawSchedules, setActiveSection } = useNexaPlay();
  const nowMs = useSyncedNowMs();

  const nextTarget = useMemo<CountdownTarget | null>(() => {
    const candidates: CountdownTarget[] = [];

    // 1. Check scheduled draws with a valid scheduledAt or countdown window
    for (const d of draws) {
      if (d.status !== 'scheduled') continue;
      const schedMs = toTimestampMs(d.scheduledAt);
      const createdMs = toTimestampMs(d.createdAt);
      let targetMs = schedMs;
      if ((!targetMs || targetMs <= nowMs) && createdMs && d.countdownSeconds > 0) {
        const derived = createdMs + d.countdownSeconds * 1000;
        if (derived > nowMs) targetMs = derived;
      }
      if (targetMs) {
        candidates.push({
          label: 'Next Scheduled Draw',
          code: d.drawCode,
          title: d.title,
          targetMs,
          statusText: targetMs > nowMs ? 'Scheduled' : 'Ready to Start',
          scheduledAtSource: d.scheduledAt,
        });
      }
    }

    // 2. Check active recurring/one-off drawSchedules with upcoming nextRunAt
    for (const sch of drawSchedules) {
      if (!sch.isEnabled) continue;
      const runMs = toTimestampMs(sch.nextRunAt) ?? toTimestampMs(sch.scheduledDateTime);
      if (runMs) {
        candidates.push({
          label: 'Next Scheduled Run',
          code: sch.drawCodePrefix,
          title: sch.title,
          targetMs: runMs,
          statusText: runMs > nowMs ? 'Scheduled' : 'Due Now',
          scheduledAtSource: sch.nextRunAt || sch.scheduledDateTime,
        });
      }
    }

    if (candidates.length > 0) {
      const future = candidates.filter((c) => c.targetMs > nowMs).sort((a, b) => a.targetMs - b.targetMs);
      if (future.length > 0) return future[0];
      return candidates.sort((a, b) => b.targetMs - a.targetMs)[0];
    }

    // 3. Fallback to an active live draw if no future scheduled draw exists
    const liveDraw = draws.find((d) => d.status === 'live');
    if (liveDraw) {
      const hasCommittedBets = (liveDraw.totalTickets ?? 0) > 0;
      const targetMs =
        getRoundTargetMs(liveDraw, true) ??
        nowMs + (60_000 - (nowMs % 60_000));
      return {
        label: hasCommittedBets ? 'Live Session' : 'Waiting for Players',
        code: liveDraw.drawCode,
        title: liveDraw.title,
        targetMs,
        statusText: hasCommittedBets ? 'Live Now' : 'Standby',
        scheduledAtSource: liveDraw.scheduledAt,
      };
    }

    return null;
  }, [draws, drawSchedules, nowMs]);

  const remaining = useMemo(() => {
    if (!nextTarget) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, totalSeconds: 0 };
    }
    const diffSec = Math.max(0, Math.floor((nextTarget.targetMs - nowMs) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hours = Math.floor((diffSec % 86400) / 3600);
    const minutes = Math.floor((diffSec % 3600) / 60);
    const seconds = diffSec % 60;
    return { days, hours, minutes, seconds, totalSeconds: diffSec };
  }, [nextTarget, nowMs]);

  const segments = useMemo(() => {
    const base = [
      { key: 'hrs', label: 'Hours', value: String(remaining.hours).padStart(2, '0') },
      { key: 'min', label: 'Min', value: String(remaining.minutes).padStart(2, '0') },
      { key: 'sec', label: 'Sec', value: String(remaining.seconds).padStart(2, '0') },
    ];
    if (remaining.days > 0) {
      return [
        { key: 'days', label: 'Days', value: String(remaining.days).padStart(2, '0') },
        ...base,
      ];
    }
    return base;
  }, [remaining]);

  if (!nextTarget) {
    return (
      <section className="rounded-xl border border-white/10 bg-[#071316] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-slate-400" />
          </div>
          <div>
            <p className="text-xs text-slate-400">Next Draw</p>
            <p className="text-sm font-semibold text-white">No scheduled draws</p>
          </div>
        </div>
        {!playerOnly && (
        <button
          type="button"
          onClick={() => setActiveSection('draws')}
          className="px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
        >
          Draws
        </button>
        )}
      </section>
    );
  }

  return (
    <section
      className={`rounded-xl border border-cyan-400/20 bg-[#071316] ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      } flex flex-col lg:flex-row lg:items-center justify-between gap-5`}
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <CalendarClock className="w-4 h-4 text-cyan-300 shrink-0" />
          <span className="text-cyan-300 font-medium">{nextTarget.label}</span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="font-mono text-[#D4AF37] font-semibold">{nextTarget.code}</span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="text-emerald-400 font-medium">{nextTarget.statusText}</span>
        </div>

        <h2 className="text-base sm:text-lg font-display font-bold text-white truncate">
          {nextTarget.title}
        </h2>

        <p className="text-xs text-slate-400 tabular-nums">
          {formatTimestamp(nextTarget.scheduledAtSource)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
        {/* Live Segmented Countdown Readout */}
        <div className="flex items-center gap-2" aria-live="polite">
          {segments.map((seg, idx) => (
            <div key={seg.key} className="flex items-center gap-2">
              <div className="min-w-[58px] rounded-xl border border-white/15 bg-[#040D10]/90 px-3 py-2 text-center">
                <p className="text-xl sm:text-2xl font-mono font-extrabold text-[#D4AF37] tabular-nums leading-none">
                  {seg.value}
                </p>
                <p className="text-[10px] text-slate-400 mt-1">{seg.label}</p>
              </div>
              {idx < segments.length - 1 && (
                <span className="text-lg font-mono font-bold text-slate-500">:</span>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSection('tv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/5 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <Tv className="w-3.5 h-3.5 text-cyan-300" />
            <span>TV</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export default LiveDrawCountdown;
