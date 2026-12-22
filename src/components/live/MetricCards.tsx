import { Info } from 'lucide-react';
import { useState } from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import type { SimMetrics } from '../../engine/types';
import type { HistoryPoint } from '../../hooks/useSimulatorWorker';
import { GlassCard } from '../layout/GlassCard';

interface MetricCardsProps {
  metrics: SimMetrics | null;
  history: HistoryPoint[];
}

interface CardSpec {
  id: string;
  label: string;
  value: string;
  unit: string;
  subline: string;
  accent: string;
  sparkKey?: keyof HistoryPoint;
  formulaTitle: string;
  formula: string;
  formulaNote: string;
}

export function MetricCards({ metrics, history }: MetricCardsProps) {
  const [hoveredTip, setHoveredTip] = useState<string | null>(null);

  const loss = metrics?.packetLossPct ?? 0;
  const avgDelay = metrics?.avgDelayMs ?? 0;
  const voiceDelay = metrics?.voiceAvgDelayMs ?? 0;
  const p95Delay = metrics?.p95DelayMs ?? 0;
  const throughput = metrics?.throughputMbps ?? 0;
  const conv = metrics?.routingConvergenceSec;
  const util = metrics?.bottleneckUtilizationPct ?? 0;

  const lossAccent = loss > 8 ? '#f87171' : loss > 2 ? '#fbbf24' : '#22d3ee';
  const delayAccent = avgDelay > 45 ? '#f87171' : avgDelay > 30 ? '#fbbf24' : '#22d3ee';
  const utilAccent = util > 92 ? '#fbbf24' : '#34d399';

  const cards: CardSpec[] = [
    {
      id: 'loss',
      label: 'Packet Loss',
      value: metrics ? loss.toFixed(2) : '—',
      unit: '%',
      subline: metrics
        ? `${metrics.windowPackets.dropped} dropped / ${metrics.windowPackets.delivered + metrics.windowPackets.dropped} done`
        : 'Waiting for warm-up',
      accent: lossAccent,
      sparkKey: 'lossPct',
      formulaTitle: 'Packet Loss (%)',
      formula: 'dropped / (delivered + dropped) × 100',
      formulaNote: 'Counts data packets incl. retransmissions; excludes packets still in flight.',
    },
    {
      id: 'delay',
      label: 'Avg Delay',
      value: metrics ? avgDelay.toFixed(2) : '—',
      unit: 'ms',
      subline: metrics
        ? `Voice ${voiceDelay.toFixed(1)} ms · p95 ${p95Delay.toFixed(1)} ms`
        : 'End-to-end latency',
      accent: delayAccent,
      sparkKey: 'avgDelayMs',
      formulaTitle: 'Average End-to-End Delay (ms)',
      formula: 'mean(recvTime − sendTime)',
      formulaNote: 'Over delivered post-warmup data packets (serial + prop + proc + queue).',
    },
    {
      id: 'throughput',
      label: 'Throughput',
      value: metrics ? throughput.toFixed(2) : '—',
      unit: 'Mbps',
      subline: metrics
        ? `ECN marks: ${metrics.windowPackets.ecnMarks} · Retx: ${metrics.windowPackets.retransmits}`
        : 'Unique payload rate',
      accent: '#22d3ee',
      sparkKey: 'throughputMbps',
      formulaTitle: 'Throughput / Goodput (Mbps)',
      formula: 'unique payload bits delivered / measurement time',
      formulaNote:
        'Retransmitted duplicates are counted once (1 Mbps = 1,000,000 bit/s). Includes ALL delivered flows — including local LMS_SRV → Lab 1 traffic that never crosses the ISP link.',
    },
    {
      id: 'convergence',
      label: 'Convergence',
      value: conv === null || conv === undefined ? 'not measured' : conv.toFixed(3),
      unit: conv === null || conv === undefined ? '' : 's',
      subline:
        conv === null || conv === undefined
          ? 'Click a link to trigger failure'
          : 'Last link failure → stable routes',
      accent: '#a78bfa',
      formulaTitle: 'Routing Convergence Time (s)',
      formula: 't(all routers stable & optimal) − t(link failure)',
      formulaNote: 'Shows "not measured" when no link failure occurred during the run.',
    },
    {
      id: 'util',
      label: 'Bottleneck Util',
      value: metrics ? util.toFixed(1) : '—',
      unit: '%',
      subline: metrics?.bottleneckDirection
        ? `${metrics.bottleneckLinkId} (${metrics.bottleneckDirection})`
        : 'ISP uplink (one direction)',
      accent: utilAccent,
      sparkKey: 'utilPct',
      formulaTitle: 'Bandwidth Utilization (%)',
      formula: 'bits transmitted (one dir) / (capacity × time) × 100',
      formulaNote: 'Clipped strictly to the measurement window so utilization never exceeds 100%.',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {cards.map((card) => (
        <div
          key={card.id}
          className="relative"
          onMouseEnter={() => setHoveredTip(card.id)}
          onMouseLeave={() => setHoveredTip(null)}
        >
          <GlassCard hover className="flex h-full flex-col justify-between p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {card.label}
              </span>
              <Info className="h-3.5 w-3.5 shrink-0 text-slate-500 transition-colors hover:text-cyan-300" />
            </div>

            <div className="mt-2 flex items-baseline gap-1.5">
              <span
                className={`font-mono font-semibold tabular-nums tracking-tight text-white ${
                  card.value === 'not measured' ? 'text-base text-violet-200' : 'text-2xl'
                }`}
              >
                {card.value}
              </span>
              {card.unit && (
                <span className="font-mono text-xs text-slate-400">{card.unit}</span>
              )}
            </div>

            <div className="mt-2 flex items-end justify-between gap-2">
              <p className="truncate text-[11px] text-slate-400">{card.subline}</p>
              {card.sparkKey && history.length > 1 && (
                <div className="h-7 w-16 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={history}>
                      <Line
                        type="monotone"
                        dataKey={card.sparkKey}
                        stroke={card.accent}
                        strokeWidth={1.75}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </GlassCard>

          {/* Formula Tooltip */}
          {hoveredTip === card.id && (
            <div className="pointer-events-none absolute left-1/2 top-full z-40 mt-2 w-64 -translate-x-1/2 rounded-2xl border border-white/15 bg-[#0b1026]/95 p-3 shadow-2xl backdrop-blur-md">
              <div className="text-xs font-semibold text-cyan-300">{card.formulaTitle}</div>
              <div className="mt-1 rounded-lg bg-white/[0.06] px-2 py-1 font-mono text-[11px] text-slate-100">
                {card.formula}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-400">{card.formulaNote}</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
