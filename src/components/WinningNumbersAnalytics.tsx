import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Award, BarChart3, Calendar } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';
import { formatTimestamp } from '../lib/sound';

type RangeWindow = '30d' | '7d' | 'all';
type ChartView = 'all80' | 'top20' | 'daily';

interface VerifiedDrawSnapshot {
  drawId: string;
  drawCode: string;
  drawnNumbers: number[];
  bonusNumber?: number;
  timestampMs: number;
  timestampSource: unknown;
}

interface NumberBarItem {
  number: number;
  label: string;
  shortLabel: string;
  count: number;
  ratePct: number;
  tier: 'hot' | 'active' | 'zero';
  lastDrawnAt: unknown;
}

function toTimestampMs(ts: unknown): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts.getTime();
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof ts === 'object' && ts !== null) {
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      const d = (ts as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return (ts as { seconds: number }).seconds * 1000;
    }
  }
  return null;
}

function toDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function WinningNumbersAnalytics({ showDeniedNotice = false }: { showDeniedNotice?: boolean }) {
  const { role, results, draws, dataLoading, setActiveSection } = useNexaPlay();
  const isAdminOrOwner = role === 'admin' || role === 'owner';

  const [rangeWindow, setRangeWindow] = useState<RangeWindow>('30d');
  const [chartView, setChartView] = useState<ChartView>('all80');
  const [inspectedNumber, setInspectedNumber] = useState<number | null>(null);

  // Merge verified DrawResult records with any completed DrawRecord not yet represented in results
  const allVerifiedDraws = useMemo<VerifiedDrawSnapshot[]>(() => {
    const byDrawId = new Map<string, VerifiedDrawSnapshot>();

    for (const res of results) {
      if (!res.drawnNumbers || res.drawnNumbers.length === 0) continue;
      const ms = toTimestampMs(res.recordedAt) ?? Date.now();
      byDrawId.set(res.drawId, {
        drawId: res.drawId,
        drawCode: res.drawCode,
        drawnNumbers: res.drawnNumbers,
        bonusNumber: res.bonusNumber,
        timestampMs: ms,
        timestampSource: res.recordedAt,
      });
    }

    for (const d of draws) {
      if (d.status !== 'completed' || !d.drawnNumbers || d.drawnNumbers.length === 0) continue;
      if (byDrawId.has(d.id)) continue;
      const source = d.completedAt || d.updatedAt || d.createdAt;
      const ms = toTimestampMs(source) ?? Date.now();
      byDrawId.set(d.id, {
        drawId: d.id,
        drawCode: d.drawCode,
        drawnNumbers: d.drawnNumbers,
        bonusNumber: d.bonusNumber,
        timestampMs: ms,
        timestampSource: source,
      });
    }

    return Array.from(byDrawId.values()).sort((a, b) => b.timestampMs - a.timestampMs);
  }, [results, draws]);

  // Filter strictly to trailing 30 days (default), 7 days, or all verified
  const filteredDraws = useMemo(() => {
    if (rangeWindow === 'all') return allVerifiedDraws;
    const days = rangeWindow === '7d' ? 7 : 30;
    const cutoff = Date.now() - days * 86_400_000;
    return allVerifiedDraws.filter((d) => d.timestampMs >= cutoff);
  }, [allVerifiedDraws, rangeWindow]);

  const {
    all80Data,
    top20Data,
    dailySeries,
    totalBalls,
    hottestItem,
    leadingRange,
    hitsByNumber,
  } = useMemo(() => {
    const counts = new Array<number>(81).fill(0);
    const lastSeen = new Array<unknown>(81).fill(null);
    const hitsMap = new Map<number, VerifiedDrawSnapshot[]>();
    let ballSum = 0;

    for (const snap of filteredDraws) {
      for (const n of snap.drawnNumbers) {
        if (n >= 1 && n <= 80) {
          counts[n] += 1;
          ballSum += 1;
          if (!lastSeen[n]) {
            lastSeen[n] = snap.timestampSource;
          }
          const arr = hitsMap.get(n);
          if (arr) {
            arr.push(snap);
          } else {
            hitsMap.set(n, [snap]);
          }
        }
      }
    }

    const totalSessions = Math.max(1, filteredDraws.length);
    const rawList: NumberBarItem[] = [];
    for (let n = 1; n <= 80; n++) {
      rawList.push({
        number: n,
        label: `#${String(n).padStart(2, '0')}`,
        shortLabel: String(n).padStart(2, '0'),
        count: counts[n],
        ratePct: filteredDraws.length > 0 ? Math.round((counts[n] / totalSessions) * 100) : 0,
        tier: 'zero',
        lastDrawnAt: lastSeen[n],
      });
    }

    const sortedDesc = [...rawList].sort((a, b) => b.count - a.count || a.number - b.number);
    const topHotNums = new Set(
      sortedDesc
        .filter((x) => x.count > 0)
        .slice(0, 10)
        .map((x) => x.number)
    );

    const tagged = rawList.map((item) => ({
      ...item,
      tier:
        topHotNums.has(item.number)
          ? ('hot' as const)
          : item.count > 0
            ? ('active' as const)
            : ('zero' as const),
    }));

    // Leading 20-number quadrant
    const quadrants = [
      { label: '01–20', min: 1, max: 20, count: 0 },
      { label: '21–40', min: 21, max: 40, count: 0 },
      { label: '41–60', min: 41, max: 60, count: 0 },
      { label: '61–80', min: 61, max: 80, count: 0 },
    ];
    for (const q of quadrants) {
      for (let n = q.min; n <= q.max; n++) q.count += counts[n];
    }
    const topQuad = [...quadrants].sort((a, b) => b.count - a.count)[0];

    // Daily timeline for 30d or 7d (or dynamic span for 'all')
    const dayCount = rangeWindow === '7d' ? 7 : 30;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const bucketMap = new Map<string, { draws: number; numbersDrawn: number }>();
    for (const snap of filteredDraws) {
      const k = toDayKey(snap.timestampMs);
      const curr = bucketMap.get(k) || { draws: 0, numbersDrawn: 0 };
      curr.draws += 1;
      curr.numbersDrawn += snap.drawnNumbers.length;
      bucketMap.set(k, curr);
    }

    const daily: { dayLabel: string; fullDate: string; draws: number; numbersDrawn: number }[] = [];
    for (let i = dayCount - 1; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86_400_000);
      const key = toDayKey(d.getTime());
      const entry = bucketMap.get(key) || { draws: 0, numbersDrawn: 0 };
      daily.push({
        dayLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        fullDate: key,
        draws: entry.draws,
        numbersDrawn: entry.numbersDrawn,
      });
    }

    return {
      all80Data: tagged,
      top20Data: sortedDesc.slice(0, 20).map((item) => ({
        ...item,
        tier: topHotNums.has(item.number) ? ('hot' as const) : ('active' as const),
      })),
      dailySeries: daily,
      totalBalls: ballSum,
      hottestItem: sortedDesc[0] || null,
      leadingRange: topQuad,
      hitsByNumber: hitsMap,
    };
  }, [filteredDraws, rangeWindow]);

  const activeFocusNumber = useMemo(() => {
    if (inspectedNumber && inspectedNumber >= 1 && inspectedNumber <= 80) {
      return inspectedNumber;
    }
    return hottestItem?.number ?? 1;
  }, [inspectedNumber, hottestItem]);

  const focusItem = all80Data[activeFocusNumber - 1];
  const focusAppearances = hitsByNumber.get(activeFocusNumber) || [];

  const rangeTitleSuffix =
    rangeWindow === '30d' ? 'Last 30 Days' : rangeWindow === '7d' ? 'Last 7 Days' : 'All Verified';

  if (!isAdminOrOwner) {
    if (!showDeniedNotice) return null;
    return (
      <section className="rounded-xl border border-red-500/30 bg-[#071316] p-8 text-center space-y-2">
        <p className="text-sm font-display font-semibold text-white">Admin Access Required</p>
      </section>
    );
  }

  if (dataLoading) {
    return (
      <section className="rounded-xl border border-white/10 bg-[#071316] p-6 space-y-4">
        <div className="h-6 w-64 rounded bg-white/[0.06]" />
        <div className="h-[260px] w-full rounded-lg bg-white/[0.04]" />
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-white/10 bg-[#071316] overflow-hidden">
      {/* Header & Controls */}
      <div className="px-6 py-5 border-b border-white/10 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <h2 className="text-base font-display font-semibold text-white">
              Winning Numbers Frequency ({rangeTitleSuffix})
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#040D10] border border-white/10">
            {(
              [
                { id: '30d', label: 'Last 30 Days' },
                { id: '7d', label: 'Last 7 Days' },
                { id: 'all', label: 'All Verified' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeWindow(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  rangeWindow === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#040D10] border border-white/10">
            {(
              [
                { id: 'all80', label: 'All 1–80' },
                { id: 'top20', label: 'Top 20' },
                { id: 'daily', label: '30-Day Trend' },
              ] as const
            ).map((view) => (
              <button
                key={view.id}
                type="button"
                onClick={() => setChartView(view.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  chartView === view.id
                    ? 'bg-[#D4AF37] text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {view.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredDraws.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <Calendar className="w-7 h-7 text-slate-500 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              No results ({rangeTitleSuffix.toLowerCase()})
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            {rangeWindow !== 'all' && allVerifiedDraws.length > 0 && (
              <button
                type="button"
                onClick={() => setRangeWindow('all')}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                View All Verified ({allVerifiedDraws.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSection('draws')}
              className="px-3.5 py-2 rounded-lg border border-white/15 hover:bg-white/5 text-xs text-slate-200 cursor-pointer"
            >
              Open Draws
            </button>
          </div>
        </div>
      ) : (
        <div className="p-6 space-y-6">
          {/* Quantitative Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-white/10">
            <div className="space-y-1">
              <p className="text-xs text-slate-400">Verified Draws</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums">
                {filteredDraws.length}
              </p>
              <p className="text-[11px] text-slate-400">{rangeTitleSuffix}</p>
            </div>

            <div className="space-y-1">
              <p className="text-xs text-slate-400">Winning Balls Drawn</p>
              <p className="text-xl font-mono font-bold text-emerald-400 tabular-nums">
                {totalBalls}
              </p>
              <p className="text-[11px] text-slate-400">Unique per session (1–80)</p>
            </div>

            <div className="space-y-1">
              <p className="text-xs text-slate-400">Top Winning Number</p>
              <p className="text-xl font-mono font-bold text-[#D4AF37] tabular-nums">
                {hottestItem && hottestItem.count > 0
                  ? `${hottestItem.label} · ${hottestItem.count}x`
                  : '—'}
              </p>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {hottestItem ? `${hottestItem.ratePct}% draw appearance` : '—'}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-xs text-slate-400">Leading Quadrant</p>
              <p className="text-xl font-mono font-bold text-white tabular-nums">
                {leadingRange ? leadingRange.label : '—'}
              </p>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {leadingRange ? `${leadingRange.count} winning hits` : '—'}
              </p>
            </div>
          </div>

          {/* Primary Recharts Visualization */}
          <div className="h-[290px] w-full">
            {chartView === 'all80' && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={all80Data} margin={{ top: 10, right: 8, left: -16, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    interval={3}
                    tick={{ fill: '#94A3B8', fontSize: 10 }}
                    axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                    contentStyle={{
                      backgroundColor: '#040D10',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                    formatter={(value: unknown, _name: unknown, entry: { payload?: NumberBarItem }) => [
                      `${value} times (${entry?.payload?.ratePct ?? 0}%)`,
                      `Number ${entry?.payload?.label ?? ''}`,
                    ]}
                  />
                  <Bar
                    dataKey="count"
                    radius={[3, 3, 0, 0]}
                    onClick={(data) => {
                      const num = (data as unknown as NumberBarItem)?.number;
                      if (num) setInspectedNumber(num);
                    }}
                    className="cursor-pointer"
                  >
                    {all80Data.map((entry) => (
                      <Cell
                        key={`all80-${entry.number}`}
                        fill={
                          entry.number === activeFocusNumber
                            ? '#38BDF8'
                            : entry.tier === 'hot'
                              ? '#D4AF37'
                              : entry.tier === 'active'
                                ? '#10B981'
                                : '#1E293B'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartView === 'top20' && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={top20Data} margin={{ top: 10, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                    contentStyle={{
                      backgroundColor: '#040D10',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                    formatter={(value: unknown, _name: unknown, entry: { payload?: NumberBarItem }) => [
                      `${value} draws (${entry?.payload?.ratePct ?? 0}%)`,
                      'Winning Frequency',
                    ]}
                  />
                  <Bar
                    dataKey="count"
                    radius={[5, 5, 0, 0]}
                    onClick={(data) => {
                      const num = (data as unknown as NumberBarItem)?.number;
                      if (num) setInspectedNumber(num);
                    }}
                    className="cursor-pointer"
                  >
                    {top20Data.map((entry) => (
                      <Cell
                        key={`top20-${entry.number}`}
                        fill={
                          entry.number === activeFocusNumber
                            ? '#38BDF8'
                            : entry.tier === 'hot'
                              ? '#D4AF37'
                              : '#10B981'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartView === 'daily' && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailySeries} margin={{ top: 10, right: 12, left: -12, bottom: 4 }}>
                  <defs>
                    <linearGradient id="nxp30DayBallsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="dayLabel"
                    interval="preserveStartEnd"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#040D10',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="numbersDrawn"
                    name="Winning Numbers Drawn"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#nxp30DayBallsGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="draws"
                    name="Completed Draws"
                    stroke="#D4AF37"
                    strokeWidth={2}
                    fill="transparent"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Interactive Number Detail Footer */}
          <div className="pt-4 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-slate-300">
                <Award className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span>
                  Selected Number{' '}
                  <strong className="font-mono text-[#D4AF37]">
                    #{String(activeFocusNumber).padStart(2, '0')}
                  </strong>
                  : drawn <strong className="text-white tabular-nums">{focusItem?.count ?? 0}</strong> time(s) ({focusItem?.ratePct ?? 0}%)
                </span>
                {focusItem?.lastDrawnAt ? (
                  <>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-slate-400">
                      Latest: {formatTimestamp(focusItem.lastDrawnAt)}
                    </span>
                  </>
                ) : null}
              </div>
              {focusAppearances.length > 0 && (
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  Draws: {focusAppearances.slice(0, 6).map((s) => s.drawCode).join(' · ')}
                  {focusAppearances.length > 6 ? ` (+${focusAppearances.length - 6} more)` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D4AF37]" />
                  <span>Top 10</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                  <span>Drawn</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />
                  <span>Selected</span>
                </span>
              </div>

              <select
                value={activeFocusNumber}
                onChange={(e) => setInspectedNumber(Number(e.target.value))}
                aria-label="Inspect winning number"
                className="rounded-lg bg-[#040D10] border border-white/15 px-2.5 py-1.5 text-xs text-white font-mono"
              >
                {all80Data.map((item) => (
                  <option key={item.number} value={item.number}>
                    {item.label} ({item.count}x)
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default WinningNumbersAnalytics;
