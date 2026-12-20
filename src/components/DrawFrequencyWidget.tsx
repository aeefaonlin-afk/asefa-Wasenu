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
import { Flame, Snowflake, TrendingUp } from 'lucide-react';
import { useNexaPlay } from '../context/NexaPlayContext';

type WindowFilter = 'all' | '10' | '5';
type ChartViewMode = 'hot_cold' | 'decades' | 'timeline';

interface NumberFrequency {
  number: number;
  label: string;
  count: number;
  ratePct: number;
  tier: 'hot' | 'cold' | 'neutral';
}

export function DrawFrequencyWidget() {
  const { draws } = useNexaPlay();

  const [windowFilter, setWindowFilter] = useState<WindowFilter>('all');
  const [chartMode, setChartMode] = useState<ChartViewMode>('hot_cold');
  const [inspectedNumber, setInspectedNumber] = useState<number | null>(null);

  // Use draws that have at least 1 drawn number, ordered chronologically (oldest -> newest) for timeline accuracy
  const drawsWithNumbers = useMemo(() => {
    const valid = draws.filter((d) => d.drawnNumbers && d.drawnNumbers.length > 0);
    const sliced =
      windowFilter === '5'
        ? valid.slice(0, 5)
        : windowFilter === '10'
          ? valid.slice(0, 10)
          : valid;
    return [...sliced].reverse();
  }, [draws, windowFilter]);

  const { allStats, hotTop, coldTop, decadeBands, totalBallsDrawn } = useMemo(() => {
    const counts = new Array<number>(81).fill(0);
    let balls = 0;

    drawsWithNumbers.forEach((draw) => {
      draw.drawnNumbers.forEach((n) => {
        if (n >= 1 && n <= 80) {
          counts[n] += 1;
          balls += 1;
        }
      });
    });

    const totalSessions = Math.max(1, drawsWithNumbers.length);
    const list: NumberFrequency[] = [];
    for (let n = 1; n <= 80; n++) {
      list.push({
        number: n,
        label: `#${String(n).padStart(2, '0')}`,
        count: counts[n],
        ratePct: Math.round((counts[n] / totalSessions) * 100),
        tier: 'neutral',
      });
    }

    const byDesc = [...list].sort((a, b) => b.count - a.count || a.number - b.number);
    const hotSet = new Set(byDesc.slice(0, 10).map((x) => x.number));

    const byAsc = [...list].sort((a, b) => a.count - b.count || a.number - b.number);
    const coldSet = new Set(byAsc.slice(0, 10).map((x) => x.number));

    const tagged = list.map((item) => ({
      ...item,
      tier: hotSet.has(item.number) ? ('hot' as const) : coldSet.has(item.number) ? ('cold' as const) : ('neutral' as const),
    }));

    const bands = Array.from({ length: 8 }, (_, idx) => {
      const start = idx * 10 + 1;
      const end = start + 9;
      let sum = 0;
      for (let n = start; n <= end; n++) sum += counts[n];
      return {
        band: `${String(start).padStart(2, '0')}–${String(end).padStart(2, '0')}`,
        count: sum,
      };
    });

    return {
      allStats: tagged,
      hotTop: byDesc.slice(0, 10),
      coldTop: byAsc.slice(0, 10),
      decadeBands: bands,
      totalBallsDrawn: balls,
    };
  }, [drawsWithNumbers]);

  const activeFocusNumber = useMemo(() => {
    if (inspectedNumber && inspectedNumber >= 1 && inspectedNumber <= 80) {
      return inspectedNumber;
    }
    return hotTop[0]?.number ?? 1;
  }, [inspectedNumber, hotTop]);

  const activeColdCompare = coldTop[0]?.number ?? 2;

  const hotVsColdChartData = useMemo(() => {
    const hotSlice = hotTop.slice(0, 8).map((item) => ({ ...item, tier: 'hot' as const }));
    const hotNums = new Set(hotSlice.map((x) => x.number));
    const coldSlice = coldTop
      .filter((c) => !hotNums.has(c.number))
      .slice(0, 8)
      .reverse()
      .map((item) => ({ ...item, tier: 'cold' as const }));
    return [...hotSlice, ...coldSlice];
  }, [hotTop, coldTop]);

  const timelineData = useMemo(() => {
    let hotCumulative = 0;
    let coldCumulative = 0;
    return drawsWithNumbers.map((draw, idx) => {
      const hasHot = draw.drawnNumbers.includes(activeFocusNumber);
      const hasCold = draw.drawnNumbers.includes(activeColdCompare);
      if (hasHot) hotCumulative += 1;
      if (hasCold) coldCumulative += 1;
      return {
        session: draw.drawCode.slice(-7) || `#${idx + 1}`,
        fullCode: draw.drawCode,
        hotCumulative,
        coldCumulative,
        hotHit: hasHot ? 1 : 0,
      };
    });
  }, [drawsWithNumbers, activeFocusNumber, activeColdCompare]);

  const focusStats = allStats[activeFocusNumber - 1];

  return (
    <section className="rounded-xl border border-white/10 bg-[#0D1512] overflow-hidden">
      {/* Header */}
      <div className="px-6 py-5 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-white">
              Draw Frequency Trends
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#060A08] border border-white/10">
            {(
              [
                { id: 'all', label: 'All Draws' },
                { id: '10', label: 'Last 10' },
                { id: '5', label: 'Last 5' },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWindowFilter(w.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  windowFilter === w.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#060A08] border border-white/10">
            {(
              [
                { id: 'hot_cold', label: 'Hot vs Cold' },
                { id: 'decades', label: '1–80 Bands' },
                { id: 'timeline', label: 'Over Time' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setChartMode(m.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === m.id
                    ? 'bg-[#D4AF37] text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {drawsWithNumbers.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-medium text-white">No frequency data yet.</p>
        </div>
      ) : (
        <div className="p-6 space-y-6">
          {/* Hot & Cold Summary Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#D4AF37]">
                <Flame className="w-3.5 h-3.5" />
                <span>Top 5 Hot Numbers (Click to inspect trend)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {hotTop.slice(0, 5).map((item) => {
                  const selected = activeFocusNumber === item.number;
                  return (
                    <button
                      key={item.number}
                      type="button"
                      onClick={() => {
                        setInspectedNumber(item.number);
                        setChartMode('timeline');
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#D4AF37] text-slate-950 border-[#D4AF37] font-bold'
                          : 'bg-[#060A08] border-[#D4AF37]/30 text-[#E5C158] hover:border-[#D4AF37]'
                      }`}
                    >
                      {item.label} · {item.count}x
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Snowflake className="w-3.5 h-3.5 text-sky-400" />
                <span>Top 5 Cold Numbers</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {coldTop.slice(0, 5).map((item) => {
                  const selected = activeFocusNumber === item.number;
                  return (
                    <button
                      key={item.number}
                      type="button"
                      onClick={() => {
                        setInspectedNumber(item.number);
                        setChartMode('timeline');
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums cursor-pointer transition-colors ${
                        selected
                          ? 'bg-emerald-600 text-white border-emerald-500 font-bold'
                          : 'bg-[#060A08] border-white/15 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      {item.label} · {item.count}x
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-2 lg:text-right text-xs text-slate-400 tabular-nums space-y-1">
              <p className="text-white font-mono font-semibold">
                {drawsWithNumbers.length} Draws Analyzed
              </p>
              <p>{totalBallsDrawn} total ball draws</p>
            </div>
          </div>

          {/* Chart Viewport */}
          <div className="h-[280px] w-full pt-2 border-t border-white/10">
            {chartMode === 'hot_cold' && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hotVsColdChartData} margin={{ top: 14, right: 12, left: -12, bottom: 4 }}>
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
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#060A08',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                    formatter={(value: unknown, _name: unknown, entry: { payload?: NumberFrequency }) => {
                      const tierLabel = entry?.payload?.tier === 'hot' ? 'Hot Frequency' : 'Cold Frequency';
                      return [`${value} draws (${entry?.payload?.ratePct ?? 0}%)`, tierLabel];
                    }}
                  />
                  <Bar
                    dataKey="count"
                    radius={[5, 5, 0, 0]}
                    onClick={(data) => {
                      const num = (data as unknown as NumberFrequency)?.number;
                      if (num) {
                        setInspectedNumber(num);
                        setChartMode('timeline');
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {hotVsColdChartData.map((entry) => (
                      <Cell
                        key={`cell-${entry.number}`}
                        fill={entry.tier === 'hot' ? '#D4AF37' : '#334155'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartMode === 'decades' && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={decadeBands} margin={{ top: 14, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="band"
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
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#060A08',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                    formatter={(value: unknown) => [`${value} balls drawn`, 'Range Total']}
                  />
                  <Bar dataKey="count" fill="#10B981" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}

            {chartMode === 'timeline' && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData} margin={{ top: 14, right: 12, left: -12, bottom: 4 }}>
                  <defs>
                    <linearGradient id="nxpHotTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#D4AF37" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="nxpColdTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis
                    dataKey="session"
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
                      backgroundColor: '#060A08',
                      border: '1px solid rgba(255,255,255,0.15)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="hotCumulative"
                    name={`Selected #${String(activeFocusNumber).padStart(2, '0')} Cumulative`}
                    stroke="#D4AF37"
                    strokeWidth={2}
                    fill="url(#nxpHotTrendGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="coldCumulative"
                    name={`Coldest #${String(activeColdCompare).padStart(2, '0')} Cumulative`}
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#nxpColdTrendGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Interactive Number Inspector Footer */}
          <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
            <div className="flex items-center gap-3">
              <span className="text-slate-300">
                Inspecting Number{' '}
                <strong className="font-mono text-[#D4AF37]">
                  #{String(activeFocusNumber).padStart(2, '0')}
                </strong>
                : {focusStats?.count ?? 0} appearances ({focusStats?.ratePct ?? 0}% of analyzed draws)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span>Jump to number:</span>
              <select
                value={activeFocusNumber}
                onChange={(e) => {
                  setInspectedNumber(Number(e.target.value));
                  setChartMode('timeline');
                }}
                className="rounded-lg bg-[#060A08] border border-white/15 px-2.5 py-1 text-xs text-white font-mono"
              >
                {allStats.map((item) => (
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
