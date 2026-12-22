import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  Info,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { SCENARIOS } from '../../../engine/presets';
import type {
  LogEntry,
  QueueDiscipline,
  RoutingProtocol,
  ScenarioId,
  SchedulerType,
  SimMetrics,
  TcpVariant,
} from '../../../engine/types';
import type { HistoryPoint } from '../../../hooks/useSimulatorWorker';
import { THEME } from '../../../theme/tokens';
import type { LiveSettings } from '../../live/ControlBar';

const SPEEDS = [0.5, 1, 2, 5, 10, 20];

export function BrandLegendPanel({
  conservation,
  warmupSec,
}: {
  conservation?: SimMetrics['conservation'];
  warmupSec: number;
}) {
  return (
    <div className="glass-panel w-full px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-heading text-base font-bold tracking-tight text-[#0F2A1D]">
          CampusFlow
        </span>
        <span className="rounded-full bg-[#7AE6A7] px-2 py-0.5 font-mono text-[9px] font-semibold text-[#0F2A1D]">
          3D
        </span>
      </div>
      <p className="font-body text-[10px] text-[#476356]">Department Network Simulator</p>

      <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#BFEFD4] pt-2 text-[10px] text-[#0F2A1D]">
        <LegendItem color={THEME.voice} label="Voice" />
        <LegendItem color={THEME.web} label="Web / LMS" />
        <LegendItem color={THEME.downloads} label="Downloads" />
        <LegendItem color={THEME.flood} label="Flood / Drop" />
        <LegendItem color={THEME.routing} label="Routing" />
        <LegendItem color={THEME.ecn} label="ECN CE" />
      </div>

      {conservation && (
        <div
          className="mt-2 border-t border-[#BFEFD4] pt-1.5"
          title={`Whole run including ${warmupSec} s warm-up: sent = delivered + dropped + in flight`}
        >
          <div className="text-[9px] font-medium uppercase tracking-wider text-[#476356]">
            Whole run (incl. {warmupSec}s warm-up)
          </div>
          <div
            className="mt-0.5 font-mono text-[9.5px] font-medium tabular-nums"
            style={{ color: conservation.balanced ? THEME.downloads : THEME.flood }}
          >
            {conservation.balanced ? '✓' : '!'} sent {conservation.sent} = deliv{' '}
            {conservation.delivered} + drop {conservation.dropped} + flight {conservation.inFlight}
          </div>
        </div>
      )}
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 font-body font-medium">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

interface TopControlPillProps {
  settings: LiveSettings;
  isPlaying: boolean;
  isFinished: boolean;
  simTimeSec: number;
  durationSec: number;
  warmupSec: number;
  playbackSpeed: number;
  demoActive: boolean;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onTogglePlay: () => void;
  onReset: () => void;
  onSpeedChange: (s: number) => void;
  onSettingsChange: (patch: Partial<LiveSettings>) => void;
  onStartDemo: () => void;
}

export function TopControlPill({
  settings,
  isPlaying,
  isFinished,
  simTimeSec,
  durationSec,
  warmupSec,
  playbackSpeed,
  demoActive,
  settingsOpen,
  onToggleSettings,
  onTogglePlay,
  onReset,
  onSpeedChange,
  onSettingsChange,
  onStartDemo,
}: TopControlPillProps) {
  const selectScenario = (id: ScenarioId) => {
    if (id === 'custom') {
      if (!settingsOpen) onToggleSettings();
      onSettingsChange({ scenarioId: 'custom' });
      return;
    }
    const sc = SCENARIOS[id];
    onSettingsChange({
      scenarioId: id,
      routingProtocol: sc.routingProtocol,
      tcpVariant: sc.tcpVariant,
      queueDiscipline: sc.queueDiscipline,
      scheduler: sc.scheduler,
      highClassCapRatio: sc.highClassCapRatio,
    });
  };

  return (
    <div className="pointer-events-auto fixed left-1/2 top-4 z-30 flex -translate-x-1/2 flex-col items-center gap-2">
      <div className="glass-pill flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5">
        <div className="flex items-center gap-0.5 rounded-full border border-[#BFEFD4] bg-[#F4FDF8]/90 p-0.5">
          {(
            [
              { id: 'baseline', label: 'Baseline' },
              { id: 'improved-routing', label: 'OSPF' },
              { id: 'proposed', label: 'Proposed' },
              { id: 'custom', label: 'Custom' },
            ] as Array<{ id: ScenarioId; label: string }>
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => selectScenario(s.id)}
              className={`rounded-full px-2.5 py-1 font-body text-[11px] font-medium transition ${
                settings.scenarioId === s.id
                  ? 'bg-[#7AE6A7] text-[#0F2A1D] font-semibold'
                  : 'text-[#476356] hover:text-[#0F2A1D]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleSettings}
          title={settingsOpen ? 'Collapse settings' : 'Open settings panel'}
          className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
            settingsOpen
              ? 'border-[#137A48]/40 bg-[#7AE6A7] text-[#0F2A1D]'
              : 'border-[#BFEFD4] bg-white/80 text-[#137A48] hover:bg-[#DDF8E9]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          disabled={isFinished}
          className="btn-primary flex items-center gap-1 rounded-full px-3 py-1 font-heading text-xs font-semibold transition disabled:opacity-45"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{isPlaying ? 'Pause' : isFinished ? 'Done' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          title="Reset simulation"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-[#BFEFD4] bg-white/80 text-[#137A48] transition hover:bg-[#DDF8E9]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <select
          aria-label="Playback speed"
          value={playbackSpeed}
          onChange={(e) => onSpeedChange(Number(e.target.value))}
          className="rounded-full border border-[#BFEFD4] bg-white/90 px-2.5 py-1 font-mono text-[11px] font-medium text-[#0F2A1D] focus:border-[#137A48] focus:outline-none"
        >
          {SPEEDS.map((sp) => (
            <option key={sp} value={sp} className="bg-white text-[#0F2A1D]">
              {sp}x
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => onSettingsChange({ floodEnabled: !settings.floodEnabled })}
          title="Toggle 12 Mbps background UDP flood"
          className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            settings.floodEnabled
              ? 'border-[#E11D48] bg-[#FFE4E6] text-[#9F1239]'
              : 'border-[#BFEFD4] bg-white/80 text-[#476356] hover:text-[#0F2A1D]'
          }`}
        >
          <Flame className="h-3 w-3" />
          <span className="hidden sm:inline">{settings.floodEnabled ? 'Flood ON' : 'Flood'}</span>
        </button>

        <button
          type="button"
          onClick={onStartDemo}
          className={`flex items-center gap-1 rounded-full border px-3 py-1 font-heading text-[11px] font-semibold transition ${
            demoActive
              ? 'bg-[#7AE6A7] border-[#137A48]/40 text-[#0F2A1D]'
              : 'border-[#BFEFD4] bg-white/85 text-[#0F2A1D] hover:bg-[#7AE6A7]/45'
          }`}
        >
          <PlayCircle className="h-3.5 w-3.5 text-[#137A48]" />
          <span className="hidden md:inline">{demoActive ? 'Stop Demo' : 'Guided Demo'}</span>
        </button>

        <span className="hidden px-1.5 font-mono text-[10px] font-medium tabular-nums text-[#476356] xl:inline">
          {simTimeSec.toFixed(1)}/{durationSec}s
          {simTimeSec < warmupSec && <span className="ml-1 font-semibold text-[#B45309]">W</span>}
        </span>
      </div>
    </div>
  );
}

export function CollapsibleSettingsPanel({
  open,
  settings,
  onToggleOpen,
  onSettingsChange,
}: {
  open: boolean;
  settings: LiveSettings;
  onToggleOpen: () => void;
  onSettingsChange: (patch: Partial<LiveSettings>) => void;
}) {
  return (
    <div className="w-full">
      {!open ? (
        <button
          type="button"
          onClick={onToggleOpen}
          className="glass-pill flex items-center gap-2 px-3.5 py-1.5 text-[11px] font-semibold text-[#0F2A1D] transition hover:bg-[#DDF8E9]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#137A48]" />
          <span>Settings</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#476356]" />
        </button>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16 }}
          className="glass-panel flex max-h-[calc(100vh-360px)] flex-col gap-2.5 overflow-y-auto p-3.5"
        >
          <div className="flex items-center justify-between border-b border-[#BFEFD4] pb-2">
            <span className="flex items-center gap-1.5 font-heading text-xs font-semibold text-[#0F2A1D]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#137A48]" />
              Simulation Settings
            </span>
            <button
              type="button"
              onClick={onToggleOpen}
              aria-label="Collapse settings"
              className="rounded-full p-0.5 text-[#476356] transition hover:bg-[#DDF8E9] hover:text-[#0F2A1D]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span className="flex justify-between">
              <span>ISP Uplink</span>
              <span className="font-mono font-semibold text-[#137A48]">
                {settings.ispBandwidthMbps} Mbps
              </span>
            </span>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={settings.ispBandwidthMbps}
              onChange={(e) => onSettingsChange({ ispBandwidthMbps: Number(e.target.value) })}
              className="accent-[#137A48]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span>Routing Protocol</span>
            <select
              value={settings.routingProtocol}
              onChange={(e) =>
                onSettingsChange({
                  scenarioId: 'custom',
                  routingProtocol: e.target.value as RoutingProtocol,
                })
              }
              className="glass-input px-2 py-1 text-xs font-medium"
            >
              <option value="rip" className="bg-white text-[#0F2A1D]">RIP (hop count)</option>
              <option value="ospf" className="bg-white text-[#0F2A1D]">OSPF (Dijkstra SPF)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span>Failure Detection</span>
            <select
              value={settings.failureDetection}
              onChange={(e) =>
                onSettingsChange({
                  failureDetection: e.target.value as LiveSettings['failureDetection'],
                })
              }
              className="glass-input px-2 py-1 text-xs font-medium"
            >
              <option value="link-down-signal" className="bg-white text-[#0F2A1D]">Link-down signal</option>
              <option value="silent-failure" className="bg-white text-[#0F2A1D]">Silent failure</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span>TCP Variant</span>
            <select
              value={settings.tcpVariant}
              onChange={(e) =>
                onSettingsChange({
                  scenarioId: 'custom',
                  tcpVariant: e.target.value as TcpVariant,
                })
              }
              className="glass-input px-2 py-1 text-xs font-medium"
            >
              <option value="reno" className="bg-white text-[#0F2A1D]">TCP Reno</option>
              <option value="cubic" className="bg-white text-[#0F2A1D]">TCP CUBIC</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span>Queue Management</span>
            <select
              value={settings.queueDiscipline}
              onChange={(e) =>
                onSettingsChange({
                  scenarioId: 'custom',
                  queueDiscipline: e.target.value as QueueDiscipline,
                })
              }
              className="glass-input px-2 py-1 text-xs font-medium"
            >
              <option value="droptail" className="bg-white text-[#0F2A1D]">DropTail</option>
              <option value="red" className="bg-white text-[#0F2A1D]">RED</option>
              <option value="red-ecn" className="bg-white text-[#0F2A1D]">RED + ECN</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span>Scheduler / QoS</span>
            <select
              value={settings.scheduler}
              onChange={(e) =>
                onSettingsChange({
                  scenarioId: 'custom',
                  scheduler: e.target.value as SchedulerType,
                })
              }
              className="glass-input px-2 py-1 text-xs font-medium"
            >
              <option value="fifo" className="bg-white text-[#0F2A1D]">FIFO</option>
              <option value="priority-qos" className="bg-white text-[#0F2A1D]">Priority QoS</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[10px] font-medium text-[#476356]">
            <span className="flex justify-between">
              <span>High-Class QoS Cap</span>
              <span className="font-mono font-semibold text-[#137A48]">
                {Math.round(settings.highClassCapRatio * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={0.15}
              max={0.75}
              step={0.05}
              value={settings.highClassCapRatio}
              onChange={(e) =>
                onSettingsChange({
                  scenarioId: 'custom',
                  highClassCapRatio: Number(e.target.value),
                })
              }
              disabled={settings.scheduler !== 'priority-qos'}
              className="accent-[#137A48] disabled:opacity-40"
            />
            {settings.scheduler !== 'priority-qos' && (
              <span className="text-[9px] text-[#476356]">
                Applies when Scheduler is Priority QoS
              </span>
            )}
          </label>
        </motion.div>
      )}
    </div>
  );
}

export function BottomMetricDock({
  metrics,
  history,
}: {
  metrics: SimMetrics | null;
  history: HistoryPoint[];
}) {
  const [tip, setTip] = useState<string | null>(null);
  const loss = metrics?.packetLossPct ?? 0;
  const delay = metrics?.avgDelayMs ?? 0;
  const voiceDelay = metrics?.voiceAvgDelayMs ?? 0;
  const p95 = metrics?.p95DelayMs ?? 0;
  const throughput = metrics?.throughputMbps ?? 0;
  const conv = metrics?.routingConvergenceSec;
  const util = metrics?.bottleneckUtilizationPct ?? 0;
  const warmupSec = metrics?.warmupSec ?? 3;

  const ispOut = metrics?.perLink.find(
    (l) => l.linkId === 'L_CORE_ISP' && l.from === 'CORE' && l.to === 'ISP'
  );
  const ispIn = metrics?.perLink.find(
    (l) => l.linkId === 'L_CORE_ISP' && l.from === 'ISP' && l.to === 'CORE'
  );
  const outUtil = ispOut?.utilizationPct ?? 0;
  const inUtil = ispIn?.utilizationPct ?? 0;
  const busierLabel = outUtil >= inUtil ? 'CORE→ISP' : 'ISP→CORE';
  const busierVal = Math.max(outUtil, inUtil);

  const tiles = [
    {
      id: 'loss',
      label: 'Packet Loss',
      val: metrics ? `${loss.toFixed(2)}%` : '—',
      sub: metrics
        ? `${metrics.windowPackets.dropped} drops (after ${warmupSec}s warm-up)`
        : 'after warm-up',
      color: loss > 8 ? THEME.flood : loss > 2 ? THEME.ecn : THEME.downloads,
      key: 'lossPct' as keyof HistoryPoint,
      formula: 'dropped / (delivered + dropped) × 100',
      note: metrics
        ? `Window: after ${warmupSec}s warm-up. Whole-run counter (top-left, incl. warm-up) shows ${metrics.conservation.dropped} total drops.`
        : 'Data packets incl. retransmissions; excludes in-flight.',
    },
    {
      id: 'delay',
      label: 'Avg Delay',
      val: metrics ? `${delay.toFixed(1)} ms` : '—',
      sub: metrics ? `V ${voiceDelay.toFixed(1)} · p95 ${p95.toFixed(1)}` : 'end-to-end',
      color: delay > 45 ? THEME.flood : THEME.web,
      key: 'avgDelayMs' as keyof HistoryPoint,
      formula: 'mean(recvTime − sendTime) over delivered data packets',
      note: `Measured after ${warmupSec}s warm-up. Includes serialization + propagation + processing + queueing.`,
    },
    {
      id: 'throughput',
      label: 'Throughput',
      val: metrics ? `${throughput.toFixed(2)} Mbps` : '—',
      sub: metrics ? `All flows · ECN ${metrics.windowPackets.ecnMarks}` : 'unique payload',
      color: THEME.downloads,
      key: 'throughputMbps' as keyof HistoryPoint,
      formula: 'unique payload bits delivered / measurement time',
      note: 'Deduplicates TCP retransmits (1 Mbps = 1,000,000 bit/s). Includes ALL delivered flows — including local LMS_SRV → Lab 1 traffic that never crosses the ISP link.',
    },
    {
      id: 'conv',
      label: 'Convergence',
      val: conv === null || conv === undefined ? 'not measured' : `${conv.toFixed(3)} s`,
      sub: conv === null || conv === undefined ? 'no failure yet' : 'incl. LSA propagation',
      color: THEME.routing,
      key: undefined,
      formula: 't(all routers received failure & hold optimal routes) − t(failure)',
      note: 'Shows "not measured" when no link failure occurred during the run.',
    },
    {
      id: 'util',
      label: `ISP Util (${busierLabel} busier)`,
      val: metrics ? `${busierVal.toFixed(1)}%` : '—',
      sub: metrics ? `↑ ${outUtil.toFixed(1)}% · ↓ ${inUtil.toFixed(1)}%` : 'both directions',
      color: util > 92 ? THEME.ecn : THEME.voice,
      key: 'utilPct' as keyof HistoryPoint,
      formula: 'bits tx (one dir) / (capacity × time) × 100',
      note: `Both directions of L_CORE_ISP (after ${warmupSec}s warm-up): CORE→ISP = ${outUtil.toFixed(1)}%, ISP→CORE = ${inUtil.toFixed(1)}%. Headline shows the busier direction.`,
    },
  ];

  return (
    <div className="pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[min(96vw,1080px)] -translate-x-1/2">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {tiles.map((t) => (
          <div
            key={t.id}
            className="relative"
            onMouseEnter={() => setTip(t.id)}
            onMouseLeave={() => setTip(null)}
          >
            <div className="glass-panel flex flex-col justify-between px-3.5 py-2.5 transition hover:border-[#137A48]/45">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-body text-[9.5px] font-semibold uppercase tracking-wider text-[#476356]">
                  {t.label}
                </span>
                <Info className="h-3 w-3 shrink-0 text-[#137A48]" />
              </div>

              <div className="mt-1 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div
                    className={`truncate font-mono font-semibold tabular-nums leading-tight ${
                      t.val === 'not measured'
                        ? 'text-xs text-[#476356]'
                        : 'text-lg text-[#0F2A1D]'
                    }`}
                  >
                    {t.val}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[9px] text-[#476356]">
                    {t.sub}
                  </div>
                </div>
                {t.key && history.length > 1 && (
                  <div className="h-7 w-14 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={history}>
                        <Line
                          type="monotone"
                          dataKey={t.key}
                          stroke={t.color}
                          strokeWidth={2}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {tip === t.id && (
              <div className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 w-64 -translate-x-1/2 rounded-2xl border border-[#BFEFD4] bg-white/95 p-3 shadow-lg backdrop-blur-md">
                <div className="font-mono text-[10px] font-semibold text-[#137A48]">
                  {t.formula}
                </div>
                <p className="mt-1.5 font-body text-[10px] leading-snug text-[#476356]">
                  {t.note}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const LOG_COLOR: Record<LogEntry['category'], string> = {
  routing: 'text-[#475569]',
  failure: 'text-[#E11D48]',
  drop: 'text-[#E11D48]',
  ecn: 'text-[#B45309]',
  qos: 'text-[#137A48]',
  info: 'text-[#476356]',
};

export function EventTimelineWidget({ logs }: { logs: LogEntry[] }) {
  const [open, setOpen] = useState(false);
  const recent = logs.slice(-24).reverse();

  return (
    <div className="pointer-events-auto fixed bottom-24 left-4 z-30 w-[min(90vw,310px)]">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            className="glass-panel mb-2 max-h-56 overflow-y-auto p-3"
          >
            <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#476356]">
              <span>Event Timeline</span>
              <span className="font-mono font-semibold text-[#137A48]">{logs.length}</span>
            </div>
            {recent.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-[#476356]">
                No events yet — press Play or fail a cable.
              </p>
            ) : (
              <div className="space-y-1.5 font-mono text-[10px]">
                {recent.map((e) => (
                  <div key={e.id} className="flex gap-2 rounded-lg border border-[#BFEFD4]/60 bg-white/70 px-2 py-1">
                    <span className="shrink-0 text-[#476356] tabular-nums">
                      {e.timeSec.toFixed(1)}s
                    </span>
                    <span className={`font-body font-medium leading-snug ${LOG_COLOR[e.category]}`}>
                      {e.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass-pill flex items-center gap-2 px-3.5 py-1.5 text-[11px] font-semibold text-[#0F2A1D] transition hover:bg-[#DDF8E9]"
      >
        <Terminal className="h-3.5 w-3.5 text-[#137A48]" />
        <span>Events</span>
        <span className="rounded-full bg-[#7AE6A7] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#0F2A1D]">
          {logs.length}
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
