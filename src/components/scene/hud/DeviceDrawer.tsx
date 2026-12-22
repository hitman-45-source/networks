import { AnimatePresence, motion } from 'framer-motion';
import { Power, Router, Sliders, X } from 'lucide-react';
import type { LinkSnapshot, NodeConfig, RoutingTableEntry } from '../../../engine/types';
import { THEME } from '../../../theme/tokens';

interface DeviceDrawerProps {
  selectedNode: NodeConfig | null;
  selectedLink: LinkSnapshot | null;
  allLinks: LinkSnapshot[];
  routingTable: RoutingTableEntry[] | null;
  onClose: () => void;
  onToggleLink: (linkId: string, up: boolean) => void;
}

export function DeviceDrawer({
  selectedNode,
  selectedLink,
  allLinks,
  routingTable,
  onClose,
  onToggleLink,
}: DeviceDrawerProps) {
  const isOpen = Boolean(selectedNode || selectedLink);

  const nodeLinks = selectedNode
    ? allLinks.filter((l) => l.a === selectedNode.id || l.b === selectedNode.id)
    : selectedLink
      ? [selectedLink]
      : [];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          initial={{ opacity: 0, x: 320 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 320 }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          className="glass-panel pointer-events-auto fixed bottom-24 right-4 top-20 z-30 flex w-[min(92vw,310px)] flex-col overflow-hidden p-4"
        >
          <div className="flex items-start justify-between gap-2 border-b border-[#BFEFD4] pb-3">
            <div className="flex min-w-0 items-center gap-2">
              {selectedNode ? (
                <Router className="h-4 w-4 shrink-0 text-[#137A48]" />
              ) : (
                <Sliders className="h-4 w-4 shrink-0 text-[#137A48]" />
              )}
              <div className="min-w-0">
                <h3 className="truncate font-heading text-sm font-semibold text-[#0F2A1D]">
                  {selectedNode ? selectedNode.label : selectedLink?.id}
                </h3>
                <p className="truncate font-mono text-[10px] text-[#476356]">
                  {selectedNode
                    ? `${selectedNode.kind.toUpperCase()}${selectedNode.subnet ? ` · ${selectedNode.subnet}` : ''}`
                    : `${selectedLink?.a} ↔ ${selectedLink?.b}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close device drawer"
              className="rounded-full p-1 text-[#476356] transition hover:bg-[#DDF8E9] hover:text-[#0F2A1D]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
            <div>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#476356]">
                Links & Queues ({nodeLinks.length})
              </div>
              <div className="space-y-2">
                {nodeLinks.map((link) => {
                  const qFill = selectedNode
                    ? link.a === selectedNode.id
                      ? link.queueFillAB
                      : link.queueFillBA
                    : Math.max(link.queueFillAB, link.queueFillBA);
                  const drops = link.droppedAB + link.droppedBA;

                  return (
                    <div
                      key={link.id}
                      className="rounded-2xl border border-[#BFEFD4] bg-white/75 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[11px] font-semibold text-[#0F2A1D]">
                            {link.id}
                          </div>
                          <div className="font-mono text-[9.5px] text-[#476356]">
                            {link.bandwidthMbps} Mbps · {link.maxUtilization.toFixed(0)}% ·{' '}
                            <span
                              className={drops > 0 ? 'font-semibold text-[#E11D48]' : 'text-[#476356]'}
                            >
                              {drops} drop
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleLink(link.id, !link.isUp)}
                          className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                            link.isUp
                              ? 'border-[#E11D48]/50 bg-[#FFE4E6] text-[#9F1239] hover:bg-[#FECDD3]'
                              : 'border-[#137A48]/40 bg-[#7AE6A7] text-[#0F2A1D] hover:bg-[#67de99]'
                          }`}
                        >
                          <Power className="h-3 w-3" />
                          {link.isUp ? 'Fail' : 'Restore'}
                        </button>
                      </div>

                      <div className="mt-2">
                        <div className="mb-1 flex justify-between font-mono text-[9px] text-[#476356]">
                          <span>Queue Occupancy</span>
                          <span>{Math.round(qFill * 100)}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DDF8E9]">
                          <div
                            className="h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${Math.min(100, Math.round(qFill * 100))}%`,
                              backgroundColor:
                                qFill > 0.72
                                  ? THEME.flood
                                  : qFill > 0.4
                                    ? THEME.ecn
                                    : THEME.downloads,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {selectedNode && routingTable && (
              <div>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#137A48]">
                  Routing Table ({routingTable.length})
                </div>
                <div className="overflow-x-auto rounded-2xl border border-[#BFEFD4] bg-white/80">
                  <table className="w-full text-left text-[10px]">
                    <thead className="bg-[#EAF8F1] text-[9px] uppercase text-[#476356]">
                      <tr>
                        <th className="px-2 py-1.5">Dest</th>
                        <th className="px-2 py-1.5">Hop</th>
                        <th className="px-2 py-1.5 text-right">Metric</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDF8E9] font-mono tabular-nums">
                      {routingTable.map((row) => (
                        <tr key={row.destination} className="hover:bg-[#F4FDF8]">
                          <td className="px-2 py-1.5 text-[#0F2A1D]">{row.destination}</td>
                          <td className="px-2 py-1.5 font-semibold text-[#137A48]">
                            {row.nextHop}
                          </td>
                          <td
                            className={`px-2 py-1.5 text-right ${
                              row.state === 'poisoned'
                                ? 'font-semibold text-[#E11D48]'
                                : 'text-[#476356]'
                            }`}
                          >
                            {row.state === 'poisoned' ? '16 (∞)' : row.metric}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedNode && !routingTable && (
              <div className="rounded-2xl border border-[#BFEFD4] bg-white/75 p-3 text-[11px] text-[#476356]">
                {selectedNode.kind === 'switch' ? (
                  <>
                    <div className="font-semibold text-[#0F2A1D]">L2 Access Switch</div>
                    <p className="mt-1">
                      Forwards at Layer 2 with no routing table. Active uplink:{' '}
                      <span className="font-mono font-semibold text-[#0F2A1D]">
                        {selectedNode.primaryUplink}
                      </span>
                      , standby:{' '}
                      <span className="font-mono font-semibold text-[#0F2A1D]">
                        {selectedNode.standbyUplink}
                      </span>
                      .
                    </p>
                  </>
                ) : (
                  <p>Endpoint host/server on the campus network.</p>
                )}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
