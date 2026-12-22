import { Power, Router, Sliders, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LinkConfig, LinkSnapshot, NodeConfig, RoutingTableEntry } from '../../engine/types';
import { GlassCard } from '../layout/GlassCard';

interface InspectorDrawerProps {
  selectedNode: NodeConfig | null;
  selectedLink: LinkSnapshot | null;
  routingTable: RoutingTableEntry[] | null;
  onClose: () => void;
  onToggleLink: (linkId: string, up: boolean) => void;
  onUpdateLink: (
    linkId: string,
    patch: Partial<Pick<LinkConfig, 'bandwidthMbps' | 'propagationDelayMs' | 'queueSizePackets' | 'routingCost'>>
  ) => void;
}

export function InspectorDrawer({
  selectedNode,
  selectedLink,
  routingTable,
  onClose,
  onToggleLink,
  onUpdateLink,
}: InspectorDrawerProps) {
  const [bw, setBw] = useState(20);
  const [delay, setDelay] = useState(1);
  const [queueSize, setQueueSize] = useState(40);
  const [cost, setCost] = useState(1);

  useEffect(() => {
    if (selectedLink) {
      setBw(selectedLink.bandwidthMbps);
      setDelay(selectedLink.propagationDelayMs);
      setQueueSize(selectedLink.queueSizePackets);
      setCost(selectedLink.routingCost);
    }
  }, [selectedLink?.id, selectedLink?.bandwidthMbps, selectedLink?.propagationDelayMs, selectedLink?.queueSizePackets, selectedLink?.routingCost]);

  if (!selectedNode && !selectedLink) {
    return (
      <GlassCard className="flex h-full flex-col items-center justify-center p-5 text-center">
        <Router className="h-8 w-8 text-slate-600" />
        <p className="mt-2 text-xs font-medium text-slate-300">Inspector</p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
          Click a <span className="text-cyan-300">router</span> to inspect its live routing table,
          or click a <span className="text-amber-300">link</span> to fail / restore or edit its
          bandwidth, delay, queue, and cost.
        </p>
      </GlassCard>
    );
  }

  return (
    <GlassCard className="flex h-full flex-col overflow-hidden p-4">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {selectedNode ? (
            <Router className="h-4 w-4 shrink-0 text-cyan-300" />
          ) : (
            <Sliders className="h-4 w-4 shrink-0 text-amber-300" />
          )}
          <div className="truncate">
            <h3 className="truncate text-sm font-semibold text-white">
              {selectedNode ? selectedNode.label : selectedLink?.id}
            </h3>
            <p className="text-[10px] text-slate-400">
              {selectedNode
                ? `${selectedNode.kind.toUpperCase()}${selectedNode.subnet ? ` · ${selectedNode.subnet}` : ''}`
                : `${selectedLink?.a} ↔ ${selectedLink?.b}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Node / Routing table view */}
      {selectedNode && (
        <div className="mt-3 flex-1 overflow-y-auto">
          {selectedNode.description && (
            <p className="mb-3 text-[11px] text-slate-400">{selectedNode.description}</p>
          )}

          {routingTable ? (
            <>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                  Routing Table ({routingTable.length} entries)
                </span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-white/[0.04] text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-2 py-1.5">Destination</th>
                      <th className="px-2 py-1.5">Next Hop</th>
                      <th className="px-2 py-1.5 text-right">Metric</th>
                      <th className="px-2 py-1.5">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                    {routingTable.map((row) => (
                      <tr key={row.destination} className="hover:bg-white/[0.03]">
                        <td className="px-2 py-1.5 text-slate-200">{row.destination}</td>
                        <td className="px-2 py-1.5 text-cyan-300">{row.nextHop}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300">{row.metric}</td>
                        <td className="px-2 py-1.5 font-sans">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                              row.state === 'poisoned'
                                ? 'bg-red-500/20 text-red-300'
                                : row.protocol === 'connected'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-violet-500/20 text-violet-200'
                            }`}
                          >
                            {row.state === 'poisoned' ? 'POISON' : row.protocol}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-300">
              {selectedNode.kind === 'switch' ? (
                <>
                  <p className="font-medium text-cyan-200">Layer 2 Switch (No Routing Table)</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Forwards strictly via primary uplink{' '}
                    <span className="font-mono text-slate-200">{selectedNode.primaryUplink}</span>{' '}
                    with standby failover to{' '}
                    <span className="font-mono text-slate-200">{selectedNode.standbyUplink}</span>.
                    Takes no part in RIP or OSPF.
                  </p>
                </>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Endpoint host/server. Uses its directly connected gateway router.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Link editor view */}
      {selectedLink && (
        <div className="mt-3 flex flex-1 flex-col gap-3 overflow-y-auto">
          <button
            type="button"
            onClick={() => onToggleLink(selectedLink.id, !selectedLink.isUp)}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedLink.isUp
                ? 'border-red-400/45 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                : 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {selectedLink.isUp ? 'Fail Link' : 'Restore Link'}
          </button>

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Bandwidth (Mbps)</span>
              <input
                type="number"
                min={1}
                max={10000}
                value={bw}
                onChange={(e) => setBw(Number(e.target.value))}
                className="glass-input px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Prop. Delay (ms)</span>
              <input
                type="number"
                min={0}
                step={0.5}
                max={500}
                value={delay}
                onChange={(e) => setDelay(Number(e.target.value))}
                className="glass-input px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Queue (packets)</span>
              <input
                type="number"
                min={1}
                max={500}
                value={queueSize}
                onChange={(e) => setQueueSize(Number(e.target.value))}
                className="glass-input px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Routing Cost</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={cost}
                onChange={(e) => setCost(Number(e.target.value))}
                className="glass-input px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateLink(selectedLink.id, {
                bandwidthMbps: Math.max(1, bw),
                propagationDelayMs: Math.max(0, delay),
                queueSizePackets: Math.max(1, Math.round(queueSize)),
                routingCost: Math.max(1, Math.round(cost)),
              })
            }
            className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            Apply Link Parameters
          </button>

          <div className="mt-auto grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 font-mono text-[11px] tabular-nums">
            <div>
              <span className="text-slate-500">{selectedLink.a}→{selectedLink.b}</span>
              <div className="text-cyan-200">{selectedLink.utilizationAB.toFixed(1)}% · {selectedLink.droppedAB} drop</div>
            </div>
            <div>
              <span className="text-slate-500">{selectedLink.b}→{selectedLink.a}</span>
              <div className="text-cyan-200">{selectedLink.utilizationBA.toFixed(1)}% · {selectedLink.droppedBA} drop</div>
            </div>
          </div>
        </div>
      )}
    </GlassCard>
  );
}
