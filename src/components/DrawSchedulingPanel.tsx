import { useMemo, useState } from 'react';
import {
  CalendarClock,
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';
import {
  deleteDrawScheduleRecord,
  saveDrawSchedule,
  toggleDrawScheduleEnabled,
  triggerDrawFromSchedule,
} from '../services/nexaplayService';
import { DrawSchedule, RecurrenceFrequency, ScheduleType } from '../types/nexaplay';

const WEEKDAYS: { index: number; label: string }[] = [
  { index: 0, label: 'Sun' },
  { index: 1, label: 'Mon' },
  { index: 2, label: 'Tue' },
  { index: 3, label: 'Wed' },
  { index: 4, label: 'Thu' },
  { index: 5, label: 'Fri' },
  { index: 6, label: 'Sat' },
];

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function timestampToDate(ts: unknown): Date {
  if (!ts) return new Date(Date.now() + 900_000);
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
    return (ts as { toDate: () => Date }).toDate();
  }
  const d = new Date(String(ts));
  return Number.isNaN(d.getTime()) ? new Date(Date.now() + 900_000) : d;
}

function formatCadenceLabel(schedule: DrawSchedule): string {
  if (schedule.scheduleType === 'one_off') {
    return 'One-Off';
  }
  if (schedule.recurrenceFrequency === 'interval') {
    return `Every ${schedule.intervalMinutes} min`;
  }
  if (schedule.recurrenceFrequency === 'daily') {
    return `Daily · ${schedule.timeOfDay}`;
  }
  if (schedule.recurrenceFrequency === 'weekly') {
    const names = schedule.daysOfWeek
      .map((d) => WEEKDAYS.find((w) => w.index === d)?.label || '')
      .filter(Boolean)
      .join(', ');
    return `Weekly (${names || 'Custom'}) · ${schedule.timeOfDay}`;
  }
  return 'Recurring';
}

interface DrawSchedulingPanelProps {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function DrawSchedulingPanel({ onNotice, onError }: DrawSchedulingPanelProps) {
  const { profile, role, clients, drawSchedules } = useNexaPlay();
  const isSystemOwner = role === 'owner';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('Prime Evening Draw');
  const [drawCodePrefix, setDrawCodePrefix] = useState('NXP-PRIME');
  const [clientId, setClientId] = useState(clients[0]?.id || 'client-nexaplay-hq');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<RecurrenceFrequency>('daily');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 3, 5]);
  const [timeOfDay, setTimeOfDay] = useState('20:00');
  const [scheduledDateTimeIso, setScheduledDateTimeIso] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 30 * 60_000))
  );
  const [countdownSeconds, setCountdownSeconds] = useState(60);
  const [autoLaunch, setAutoLaunch] = useState(true);
  const [isEnabled, setIsEnabled] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const clientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    clients.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [clients]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('Prime Evening Draw');
    setDrawCodePrefix('NXP-PRIME');
    setClientId(clients[0]?.id || 'client-nexaplay-hq');
    setScheduleType('recurring');
    setRecurrenceFrequency('daily');
    setIntervalMinutes(60);
    setDaysOfWeek([1, 3, 5]);
    setTimeOfDay('20:00');
    setScheduledDateTimeIso(toLocalDateTimeInputValue(new Date(Date.now() + 30 * 60_000)));
    setCountdownSeconds(60);
    setAutoLaunch(true);
    setIsEnabled(true);
  };

  const handleLoadEdit = (s: DrawSchedule) => {
    setEditingId(s.id);
    setTitle(s.title);
    setDrawCodePrefix(s.drawCodePrefix);
    setClientId(s.clientId);
    setScheduleType(s.scheduleType);
    setRecurrenceFrequency(s.recurrenceFrequency);
    setIntervalMinutes(s.intervalMinutes || 60);
    setDaysOfWeek(s.daysOfWeek.length > 0 ? s.daysOfWeek : [1, 3, 5]);
    setTimeOfDay(s.timeOfDay || '20:00');
    setScheduledDateTimeIso(toLocalDateTimeInputValue(timestampToDate(s.scheduledDateTime)));
    setCountdownSeconds(s.countdownSeconds);
    setAutoLaunch(s.autoLaunch);
    setIsEnabled(s.isEnabled);
  };

  const toggleWeekday = (dayIdx: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isSystemOwner) return;
    if (scheduleType === 'recurring' && recurrenceFrequency === 'weekly' && daysOfWeek.length === 0) {
      onError('Select at least one day of the week for a weekly draw schedule.');
      return;
    }

    setBusyId('save');
    onError('');
    try {
      await saveDrawSchedule(profile, {
        id: editingId || undefined,
        title,
        drawCodePrefix,
        clientId: clientId || 'client-nexaplay-hq',
        scheduleType,
        recurrenceFrequency: scheduleType === 'one_off' ? 'none' : recurrenceFrequency,
        intervalMinutes,
        daysOfWeek,
        timeOfDay,
        scheduledDateTimeIso,
        countdownSeconds: 60,
        autoLaunch,
        isEnabled,
      });
      onNotice(editingId ? `Updated draw schedule "${title}".` : `Saved new ${scheduleType} draw schedule "${title}".`);
      resetForm();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save draw schedule.');
    } finally {
      setBusyId(null);
    }
  };

  const applyPreset = (preset: 'hourly' | 'daily' | 'weekend') => {
    setEditingId(null);
    if (preset === 'hourly') {
      setTitle('Hourly Express Draw');
      setDrawCodePrefix('NXP-HRLY');
      setScheduleType('recurring');
      setRecurrenceFrequency('interval');
      setIntervalMinutes(60);
      setCountdownSeconds(60);
      setAutoLaunch(true);
      setIsEnabled(true);
    } else if (preset === 'daily') {
      setTitle('Daily Prime Broadcast');
      setDrawCodePrefix('NXP-DAILY');
      setScheduleType('recurring');
      setRecurrenceFrequency('daily');
      setTimeOfDay('20:00');
      setCountdownSeconds(60);
      setAutoLaunch(true);
      setIsEnabled(true);
    } else {
      setTitle('Weekend Gold Feature');
      setDrawCodePrefix('NXP-WKND');
      setScheduleType('recurring');
      setRecurrenceFrequency('weekly');
      setDaysOfWeek([5, 6, 0]);
      setTimeOfDay('21:30');
      setCountdownSeconds(60);
      setAutoLaunch(true);
      setIsEnabled(true);
    }
  };

  return (
    <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
      <div className="px-6 py-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#D4AF37]" />
            <h2 className="text-base font-display font-semibold text-white">Draw Scheduling</h2>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
          <span>{drawSchedules.filter((s) => s.isEnabled).length} Active</span>
          <span aria-hidden="true">·</span>
          <span>{drawSchedules.length} Total Schedules</span>
        </div>
      </div>

      {/* System Owner Configuration Form */}
      {isSystemOwner ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 border-b border-white/10 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#060A08] border border-white/10 w-fit">
              <button
                type="button"
                onClick={() => {
                  setScheduleType('recurring');
                  if (recurrenceFrequency === 'none') setRecurrenceFrequency('daily');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  scheduleType === 'recurring'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Recurring</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduleType('one_off');
                  setRecurrenceFrequency('none');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  scheduleType === 'one_off'
                    ? 'bg-[#D4AF37] text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>One-Off</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Templates:</span>
              <button
                type="button"
                onClick={() => applyPreset('hourly')}
                className="px-2.5 py-1 rounded border border-white/10 hover:bg-white/5 text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                Hourly Express
              </button>
              <button
                type="button"
                onClick={() => applyPreset('daily')}
                className="px-2.5 py-1 rounded border border-white/10 hover:bg-white/5 text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                Daily 20:00
              </button>
              <button
                type="button"
                onClick={() => applyPreset('weekend')}
                className="px-2.5 py-1 rounded border border-white/10 hover:bg-white/5 text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                Weekend Prime
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-400 block">Schedule Name</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={2}
                maxLength={100}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-slate-400 block">Draw Code Prefix</span>
              <input
                type="text"
                value={drawCodePrefix}
                onChange={(e) => setDrawCodePrefix(e.target.value.toUpperCase())}
                required
                minLength={2}
                maxLength={20}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-slate-400 block">Target Studio</span>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
              >
                {clients.length === 0 ? (
                  <option value="client-nexaplay-hq">Main Studio</option>
                ) : (
                  clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-slate-400 block">Countdown (Fixed 60s)</span>
              <input
                type="number"
                value={60}
                readOnly
                className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono tabular-nums opacity-80"
              />
            </label>
          </div>

          {scheduleType === 'one_off' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="text-slate-400 block">Scheduled Date & Time</span>
                <input
                  type="datetime-local"
                  value={scheduledDateTimeIso}
                  onChange={(e) => setScheduledDateTimeIso(e.target.value)}
                  required
                  className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono tabular-nums"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <label className="space-y-1.5">
                  <span className="text-slate-400 block">Recurrence Pattern</span>
                  <select
                    value={recurrenceFrequency}
                    onChange={(e) => setRecurrenceFrequency(e.target.value as RecurrenceFrequency)}
                    className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white"
                  >
                    <option value="interval">Every N Minutes</option>
                    <option value="daily">Daily at Fixed Time</option>
                    <option value="weekly">Weekly on Selected Days</option>
                  </select>
                </label>

                {recurrenceFrequency === 'interval' ? (
                  <label className="space-y-1.5">
                    <span className="text-slate-400 block">Interval (Minutes)</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={5}
                        max={10080}
                        value={intervalMinutes}
                        onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                        required
                        className="w-28 rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono tabular-nums"
                      />
                      {[15, 30, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setIntervalMinutes(m)}
                          className={`px-2.5 py-2 rounded-lg border cursor-pointer tabular-nums ${
                            intervalMinutes === m
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                              : 'border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
                  </label>
                ) : (
                  <label className="space-y-1.5">
                    <span className="text-slate-400 block">Draw Time (24h)</span>
                    <input
                      type="time"
                      value={timeOfDay}
                      onChange={(e) => setTimeOfDay(e.target.value)}
                      required
                      className="w-full rounded-lg bg-[#060A08] border border-white/15 px-3 py-2 text-white font-mono tabular-nums"
                    />
                  </label>
                )}

                <div className="flex items-end gap-5 pb-2">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLaunch}
                      onChange={(e) => setAutoLaunch(e.target.checked)}
                      className="rounded border-white/20 bg-[#060A08] accent-emerald-500"
                    />
                    <span>Auto-open draw</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={(e) => setIsEnabled(e.target.checked)}
                      className="rounded border-white/20 bg-[#060A08] accent-emerald-500"
                    />
                    <span>Enabled</span>
                  </label>
                </div>
              </div>

              {recurrenceFrequency === 'weekly' && (
                <div className="space-y-1.5">
                  <span className="text-slate-400 block">Active Days</span>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => {
                      const active = daysOfWeek.includes(day.index);
                      return (
                        <button
                          key={day.index}
                          type="button"
                          onClick={() => toggleWeekday(day.index)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                              : 'bg-[#060A08] border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={busyId === 'save'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {busyId === 'save'
                  ? 'Saving Schedule...'
                  : editingId
                    ? 'Update Draw Schedule'
                    : 'Save Draw Schedule'}
              </span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="px-6 py-4 border-b border-white/10 bg-[#080E0B] flex items-center gap-2.5 text-xs text-slate-300">
          <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <span>System Owner only.</span>
        </div>
      )}

      {/* Schedules Table */}
      {drawSchedules.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-sm font-medium text-white">No schedules.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-3 px-5 font-medium">Schedule</th>
                <th className="py-3 px-4 font-medium">Cadence</th>
                <th className="py-3 px-4 font-medium">Studio</th>
                <th className="py-3 px-4 font-medium">Next Run</th>
                <th className="py-3 px-4 font-medium">Status</th>
                {isSystemOwner && <th className="py-3 px-5 font-medium text-right">Controls</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {drawSchedules.map((s) => (
                <tr key={s.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-5">
                    <p className="font-medium text-white">{s.title}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                      {s.drawCodePrefix} · {s.countdownSeconds}s countdown
                    </p>
                  </td>
                  <td className="py-3 px-4 text-slate-200 tabular-nums">{formatCadenceLabel(s)}</td>
                  <td className="py-3 px-4 text-slate-300">
                    {clientNameMap.get(s.clientId) || s.clientId}
                  </td>
                  <td className="py-3 px-4 font-mono text-emerald-300 tabular-nums whitespace-nowrap">
                    {formatTimestamp(s.nextRunAt)}
                  </td>
                  <td className="py-3 px-4">
                    <span className={s.isEnabled ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
                      {s.isEnabled ? 'Active' : 'Paused'}
                    </span>
                    <span className="text-slate-500"> · {s.autoLaunch ? 'Auto' : 'Manual'}</span>
                  </td>
                  {isSystemOwner && profile && (
                    <td className="py-3 px-5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={async () => {
                          setBusyId(s.id);
                          onError('');
                          try {
                            await triggerDrawFromSchedule(profile, s, 'scheduled');
                            onNotice(`Triggered draw session from schedule "${s.title}".`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Failed to trigger scheduled draw.');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Launch</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={async () => {
                          setBusyId(s.id);
                          try {
                            await toggleDrawScheduleEnabled(profile, s);
                            onNotice(`${s.isEnabled ? 'Paused' : 'Activated'} schedule "${s.title}".`);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-slate-200 hover:bg-white/5 cursor-pointer"
                      >
                        {s.isEnabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        <span>{s.isEnabled ? 'Pause' : 'Resume'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadEdit(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-slate-200 hover:bg-white/5 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={async () => {
                          setBusyId(s.id);
                          try {
                            await deleteDrawScheduleRecord(profile, s);
                            onNotice(`Removed schedule "${s.title}".`);
                            if (editingId === s.id) resetForm();
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/30 text-red-300 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
