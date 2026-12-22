import { Cpu, Network, ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';
import { GlassCard } from '../components/layout/GlassCard';
import { PACKET_SIZE } from '../engine/packetSizes';
import {
  computeOspfCost,
  createDefaultLinks,
  createDefaultNodes,
  getIpPlan,
} from '../engine/topology';
import { THEME } from '../theme/tokens';

const MECHANISMS = [
  {
    name: 'RIPv2 (Distance Vector)',
    accent: THEME.routing,
    tag: 'Routing',
    body: 'Metric is hop count (infinity = 16). Sends periodic updates every 30 s, triggered updates on route change, route timeout at 180 s, and uses split horizon with poison reverse to prevent 2-node count-to-infinity loops.',
  },
  {
    name: 'OSPF (Single Area)',
    accent: THEME.web,
    tag: 'Routing',
    body: 'Exchanges 64 B Hello packets every 10 s (dead interval 40 s), floods versioned LSAs, and runs Dijkstra SPF using cost = max(1, round(100 / bandwidthMbps)). Reacts immediately under link-down signal or after 40 s on silent failure.',
  },
  {
    name: 'TCP Reno',
    accent: THEME.routing,
    tag: 'Congestion Control',
    body: 'Slow start, AIMD (+1 MSS/RTT), 3 duplicate ACK fast retransmit & fast recovery (halving cwnd), and Jacobson/Karels RTO with exponential backoff.',
  },
  {
    name: 'TCP CUBIC',
    accent: THEME.voice,
    tag: 'Congestion Control',
    body: 'RFC 8312 cubic window function W(t) = C(t−K)³ + Wmax (C = 0.4, β = 0.7) with fast convergence and TCP-friendly region check. Retains 70% of cwnd on loss/ECN instead of Reno’s 50%.',
  },
  {
    name: 'DropTail vs RED vs RED+ECN',
    accent: THEME.ecn,
    tag: 'Queue Management',
    body: 'DropTail drops only when full (synchronizing TCP senders). RED drops probabilistically using an EWMA between 25% and 75% of buffer. RED+ECN marks CE on ECN-capable TCP packets instead of dropping so senders slow down without retransmits.',
  },
  {
    name: 'FIFO vs Priority QoS',
    accent: THEME.downloads,
    tag: 'Scheduling',
    body: 'FIFO serves all packets in arrival order. Priority QoS serves High (Voice) first up to a token-bucket cap (default 35% of link capacity, adjustable 15–75%), then serves Medium (LMS) and Low (File/Flood) in a 3:1 ratio to prevent starvation.',
  },
];

export function DesignPage() {
  const nodes = useMemo(() => createDefaultNodes(0.05), []);
  const links = useMemo(() => createDefaultLinks(20), []);
  const ipPlan = useMemo(() => getIpPlan(), []);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  return (
    <div className="space-y-4">
      <GlassCard className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-[#137A48]" />
            <h2 className="font-heading text-sm font-semibold text-[#0F2A1D]">
              Department Network Architecture (Hierarchical Redundant Design)
            </h2>
          </div>
          <span className="font-mono text-[11px] text-[#476356]">
            Data {PACKET_SIZE.DATA_TOTAL_BYTES} B · ACK {PACKET_SIZE.ACK_BYTES} B · Voice{' '}
            {PACKET_SIZE.VOICE_TOTAL_BYTES} B · 1 Mbps = 1,000,000 bit/s
          </span>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[#BFEFD4] bg-[#F4FDF8] p-3">
          <svg viewBox="0 0 920 340" className="mx-auto h-auto w-full max-w-4xl">
            <text x="16" y="30" fill={THEME.textMuted} fontSize="10" fontWeight="600">EDGE & SERVERS</text>
            <text x="16" y="168" fill={THEME.textMuted} fontSize="10" fontWeight="600">DISTRIBUTION (L3)</text>
            <text x="16" y="295" fill={THEME.textMuted} fontSize="10" fontWeight="600">ACCESS (L2, NO ROUTING)</text>

            {links.map((l) => {
              const a = nodeMap.get(l.a);
              const b = nodeMap.get(l.b);
              if (!a || !b) return null;
              const x1 = 70 + a.x * 780;
              const y1 = 24 + a.y * 285;
              const x2 = 70 + b.x * 780;
              const y2 = 24 + b.y * 285;
              return (
                <g key={l.id}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={l.isBottleneck ? THEME.downloads : l.isStandby ? THEME.cableStandby : THEME.cableIdle}
                    strokeWidth={l.isBottleneck ? 3.5 : l.isStandby ? 1.4 : 2}
                    strokeDasharray={l.isStandby ? '4 5' : undefined}
                  />
                  {l.isBottleneck && (
                    <text
                      x={(x1 + x2) / 2}
                      y={(y1 + y2) / 2 - 8}
                      fill={THEME.downloads}
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                      textAnchor="middle"
                    >
                      20 Mbps Bottleneck
                    </text>
                  )}
                </g>
              );
            })}

            {nodes.map((n) => {
              const cx = 70 + n.x * 780;
              const cy = 24 + n.y * 285;
              const stroke =
                n.kind === 'router'
                  ? THEME.downloads
                  : n.kind === 'isp'
                    ? THEME.routing
                    : n.kind === 'server'
                      ? THEME.downloads
                      : n.kind === 'internet'
                        ? THEME.voice
                        : THEME.cableIdle;
              return (
                <g key={n.id}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={n.kind === 'router' || n.kind === 'isp' ? 18 : 14}
                    fill={n.kind === 'router' ? THEME.primary : '#FFFFFF'}
                    stroke={stroke}
                    strokeWidth="2"
                  />
                  <text
                    x={cx}
                    y={cy + 3.5}
                    fill={THEME.textMain}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                    textAnchor="middle"
                  >
                    {n.kind === 'router' ? 'R' : n.kind === 'isp' ? 'ISP' : n.kind === 'internet' ? 'WEB' : n.kind === 'server' ? 'LMS' : n.id === 'AP_WIFI' ? 'AP' : 'SW'}
                  </text>
                  <text x={cx} y={cy + 31} fill={THEME.textMain} fontSize="10" fontWeight="600" textAnchor="middle">
                    {n.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </GlassCard>

      <GlassCard className="overflow-hidden p-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#137A48]" />
          <h3 className="font-heading text-sm font-semibold text-[#0F2A1D]">
            IP Addressing & VLAN Plan
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#BFEFD4] text-[10px] uppercase tracking-wider text-[#476356]">
              <tr>
                <th className="py-2 pr-3">Area</th>
                <th className="px-2 py-2">VLAN / Type</th>
                <th className="px-2 py-2">Subnet (CIDR)</th>
                <th className="px-2 py-2">Gateway</th>
                <th className="px-2 py-2">Host Range</th>
                <th className="pl-2 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDF8E9]">
              {ipPlan.map((row) => (
                <tr key={row.area} className="hover:bg-white/60">
                  <td className="py-2 pr-3 font-semibold text-[#0F2A1D]">{row.area}</td>
                  <td className="px-2 py-2">
                    <span className="rounded bg-[#DDF8E9] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0F2A1D]">
                      {row.vlan}
                    </span>
                  </td>
                  <td className="px-2 py-2 font-mono font-semibold text-[#137A48]">{row.subnet}</td>
                  <td className="px-2 py-2 font-mono text-[#0F2A1D]">{row.gateway}</td>
                  <td className="px-2 py-2 font-mono text-[#476356]">{row.hostRange}</td>
                  <td className="pl-2 py-2 text-[#476356]">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <GlassCard className="overflow-hidden p-5">
        <h3 className="mb-3 font-heading text-sm font-semibold text-[#0F2A1D]">
          Link Specifications & OSPF Costs
        </h3>
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#EAF8F1] text-[10px] uppercase tracking-wider text-[#476356]">
              <tr>
                <th className="py-2 pr-3">Link ID</th>
                <th className="px-2 py-2">Endpoints</th>
                <th className="px-2 py-2">Role</th>
                <th className="px-2 py-2 text-right">Bandwidth</th>
                <th className="px-2 py-2 text-right">Prop. Delay</th>
                <th className="px-2 py-2 text-right">Queue</th>
                <th className="pl-2 py-2 text-right">OSPF Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DDF8E9] font-mono tabular-nums">
              {links.map((l) => (
                <tr key={l.id} className="hover:bg-white/60">
                  <td className="py-1.5 pr-3 font-medium text-[#0F2A1D]">{l.id}</td>
                  <td className="px-2 py-1.5 text-[#476356]">
                    {l.a} ↔ {l.b}
                  </td>
                  <td className="px-2 py-1.5 font-sans">
                    {l.isBottleneck ? (
                      <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                        Bottleneck
                      </span>
                    ) : l.isStandby ? (
                      <span className="rounded bg-[#E2E8F0] px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">
                        Standby L2
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#476356]">{l.label ?? 'Active'}</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold text-[#137A48]">
                    {l.bandwidthMbps} Mbps
                  </td>
                  <td className="px-2 py-1.5 text-right text-[#0F2A1D]">
                    {l.propagationDelayMs} ms
                  </td>
                  <td className="px-2 py-1.5 text-right text-[#0F2A1D]">
                    {l.queueSizePackets} pkts
                  </td>
                  <td className="pl-2 py-1.5 text-right font-semibold text-[#6D28D9]">
                    {l.routingCost ?? computeOspfCost(l.bandwidthMbps)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {MECHANISMS.map((m) => (
          <GlassCard key={m.name} hover className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-[#DDF8E9] px-2.5 py-0.5 text-[10px] font-semibold text-[#0F2A1D]">
                {m.tag}
              </span>
              <Cpu className="h-4 w-4" style={{ color: m.accent }} />
            </div>
            <h4 className="mt-2.5 font-heading text-sm font-semibold text-[#0F2A1D]">{m.name}</h4>
            <p className="mt-1.5 text-xs leading-relaxed text-[#476356]">{m.body}</p>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
