import { Flame, Pause, Play, RotateCcw, ShieldAlert, Zap } from 'lucide-react';
import { SCENARIOS } from '../../engine/presets';
import type {
  FailureDetectionMode,
  QueueDiscipline,
  RoutingProtocol,
  ScenarioId,
  SchedulerType,
  TcpVariant,
} from '../../engine/types';
import { GlassCard } from '../layout/GlassCard';

export interface LiveSettings {
  scenarioId: ScenarioId;
  ispBandwidthMbps: number;
  floodEnabled: boolean;
  floodRateMbps: number;
  failureDetection: FailureDetectionMode;
  routingProtocol: RoutingProtocol;
  tcpVariant: TcpVariant;
  queueDiscipline: QueueDiscipline;
  scheduler: SchedulerType;
  highClassCapRatio: number;
}

interface ControlBarProps {
  settings: LiveSettings;
  isPlaying: boolean;
  isFinished: boolean;
  simTimeSec: number;
  durationSec: number;
  warmupSec: number;
  playbackSpeed: number;
  onTogglePlay: () => void;
  onReset: () => void;
  onSpeedChange: (speed: number) => void;
  onSettingsChange: (patch: Partial<LiveSettings>) => void;
}

const SPEEDS = [0.5, 1, 2, 5, 10, 20];

export function ControlBar({
  settings,
  isPlaying,
  isFinished,
  simTimeSec,
  durationSec,
  warmupSec,
  playbackSpeed,
  onTogglePlay,
  onReset,
  onSpeedChange,
  onSettingsChange,
}: ControlBarProps) {
  const selectScenario = (id: ScenarioId) => {
    if (id === 'custom') {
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
    <GlassCard className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Playback controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={isFinished}
            className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-400 to-cyan-300 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-glow-cyan transition hover:brightness-110 disabled:opacity-40"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : isFinished ? 'Done' : 'Play'}
          </button>

          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/[0.1]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          {/* Sim Clock */}
          <div className="ml-1 flex items-center gap-2 rounded-full border border-white/10 bg-[#070b1a]/60 px-3 py-1 font-mono text-xs tabular-nums">
            <span className="text-cyan-300">{simTimeSec.toFixed(1)}s</span>
            <span className="text-slate-500">/ {durationSec}s</span>
            {simTimeSec < warmupSec && (
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-300">
                WARM-UP
              </span>
            )}
          </div>
        </div>

        {/* Speed pills */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400">Speed</span>
          <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] p-0.5">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSpeedChange(s)}
                className={`rounded-full px-2 py-1 font-mono text-[11px] transition ${
                  playbackSpeed === s
                    ? 'bg-violet-400/30 font-semibold text-violet-100 border border-violet-300/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scenario & knobs row */}
      <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-3.5">
        {/* Scenario selector */}
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] p-0.5">
          {(['baseline', 'improved-routing', 'proposed', 'custom'] as ScenarioId[]).map((id) => {
            const label =
              id === 'baseline'
                ? 'Baseline'
                : id === 'improved-routing'
                  ? 'Improved Routing'
                  : id === 'proposed'
                    ? 'Proposed'
                    : 'Custom';
            const active = settings.scenarioId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectScenario(id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-300/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* ISP Uplink slider */}
        <label className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs">
          <Zap className="h-3.5 w-3.5 text-cyan-300" />
          <span className="text-slate-300">ISP</span>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={settings.ispBandwidthMbps}
            onChange={(e) => onSettingsChange({ ispBandwidthMbps: Number(e.target.value) })}
            className="w-20 accent-cyan-400"
          />
          <span className="w-12 text-right font-mono text-cyan-200 tabular-nums">
            {settings.ispBandwidthMbps} Mbps
          </span>
        </label>

        {/* Flood toggle */}
        <button
          type="button"
          onClick={() => onSettingsChange({ floodEnabled: !settings.floodEnabled })}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            settings.floodEnabled
              ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
              : 'border-white/10 bg-white/[0.04] text-slate-400 hover:text-white'
          }`}
        >
          <Flame className="h-3.5 w-3.5" />
          Flood: {settings.floodEnabled ? `ON (${settings.floodRateMbps} Mbps)` : 'OFF'}
        </button>

        {/* Failure detection toggle */}
        <button
          type="button"
          onClick={() =>
            onSettingsChange({
              failureDetection:
                settings.failureDetection === 'link-down-signal'
                  ? 'silent-failure'
                  : 'link-down-signal',
            })
          }
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            settings.failureDetection === 'silent-failure'
              ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
              : 'border-white/10 bg-white/[0.04] text-slate-300 hover:text-white'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {settings.failureDetection === 'link-down-signal' ? 'Link-down signal' : 'Silent failure'}
        </button>
      </div>

      {/* Custom protocol dropdowns */}
      {settings.scenarioId === 'custom' && (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3 sm:grid-cols-5">
          <SelectField
            label="Routing"
            value={settings.routingProtocol}
            options={[
              { value: 'rip', label: 'RIP (hop)' },
              { value: 'ospf', label: 'OSPF (SPF)' },
            ]}
            onChange={(v) => onSettingsChange({ routingProtocol: v as RoutingProtocol })}
          />
          <SelectField
            label="TCP"
            value={settings.tcpVariant}
            options={[
              { value: 'reno', label: 'TCP Reno' },
              { value: 'cubic', label: 'TCP CUBIC' },
            ]}
            onChange={(v) => onSettingsChange({ tcpVariant: v as TcpVariant })}
          />
          <SelectField
            label="Queue"
            value={settings.queueDiscipline}
            options={[
              { value: 'droptail', label: 'DropTail' },
              { value: 'red', label: 'RED' },
              { value: 'red-ecn', label: 'RED + ECN' },
            ]}
            onChange={(v) => onSettingsChange({ queueDiscipline: v as QueueDiscipline })}
          />
          <SelectField
            label="Scheduler"
            value={settings.scheduler}
            options={[
              { value: 'fifo', label: 'FIFO' },
              { value: 'priority-qos', label: 'Priority QoS' },
            ]}
            onChange={(v) => onSettingsChange({ scheduler: v as SchedulerType })}
          />
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            <span>High Cap: {Math.round(settings.highClassCapRatio * 100)}%</span>
            <input
              type="range"
              min={0.15}
              max={0.75}
              step={0.05}
              value={settings.highClassCapRatio}
              onChange={(e) => onSettingsChange({ highClassCapRatio: Number(e.target.value) })}
              className="mt-1.5 accent-cyan-400"
            />
          </label>
        </div>
      )}
    </GlassCard>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px] text-slate-400">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="glass-input px-2.5 py-1.5 text-xs text-slate-100"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-[#0d1230] text-slate-100">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
