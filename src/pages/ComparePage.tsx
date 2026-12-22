import { Download, Image as ImageIcon, Loader2, Play, Trophy } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GlassCard } from '../components/layout/GlassCard';
import type { LiveSettings } from '../components/live/ControlBar';
import { SCENARIOS, type ScenarioDefinition } from '../engine/presets';
import type { CompareOptions, ScenarioComparisonResult } from '../engine/runner';
import type { FailureDetectionMode, LinkDirectionMetrics, ScenarioId } from '../engine/types';
import type { CompareProgressState } from '../hooks/useSimulatorWorker';
import { THEME } from '../theme/tokens';
import { exportComparisonCsv, exportPerLinkCsv } from '../utils/exportCsv';
import { exportChartContainerToPng } from '../utils/exportPng';

interface ComparePageProps {
  liveSettings: LiveSettings;
  compareResults: ScenarioComparisonResult[] | null;
  compareProgress: CompareProgressState;
  latestPerLink: LinkDirectionMetrics[];
  onRunCompare: (scenarios: ScenarioDefinition[], options: CompareOptions) => void;
}

const SCENARIO_DOT: Record<ScenarioId, string> = {
  baseline: THEME.routing,
  'improved-routing': THEME.web,
  proposed: THEME.downloads,
  custom: THEME.voice,
};

export function ComparePage({
  liveSettings,
  compareResults,
  compareProgress,
  latestPerLink,
  onRunCompare,
}: ComparePageProps) {
  const [ispBw, setIspBw] = useState(liveSettings.ispBandwidthMbps);
  const [durationSec, setDurationSec] = useState(40);
  const [floodEnabled, setFloodEnabled] = useState(true);
  const [injectFailure, setInjectFailure] = useState(true);
  const [failureDetection, setFailureDetection] = useState<FailureDetectionMode>(
    liveSettings.failureDetection
  );
  const [includeCustom, setIncludeCustom] = useState(false);

  const lossChartRef = useRef<HTMLDivElement>(null);
  const delayChartRef = useRef<HTMLDivElement>(null);
  const throughputChartRef = useRef<HTMLDivElement>(null);
  const breakdownChartRef = useRef<HTMLDivElement>(null);

  const handleRun = () => {
    const scenarios: ScenarioDefinition[] = [
      SCENARIOS.baseline,
      SCENARIOS['improved-routing'],
      SCENARIOS.proposed,
    ];
    if (includeCustom) {
      scenarios.push({
        id: 'custom',
        name: 'Custom',
        shortName: 'Custom',
        description: 'Current Custom configuration from Live Simulation.',
        accentColor: THEME.voice,
        routingProtocol: liveSettings.routingProtocol,
        tcpVariant: liveSettings.tcpVariant,
        queueDiscipline: liveSettings.queueDiscipline,
        scheduler: liveSettings.scheduler,
        highClassCapRatio: liveSettings.highClassCapRatio,
      });
    }
    onRunCompare(scenarios, {
      ispBandwidthMbps: ispBw,
      durationSec,
      warmupSec: 3,
      failureDetection,
      floodEnabled,
      floodRateMbps: 12,
      failureTimeSec: injectFailure ? 10 : null,
      failureLinkId: 'L_CORE_R1',
    });
  };

  const best = compareResults
    ? {
        loss: Math.min(...compareResults.map((r) => r.packetLossPct.mean)),
        avgDelay: Math.min(...compareResults.map((r) => r.avgDelayMs.mean)),
        voiceDelay: Math.min(...compareResults.map((r) => r.voiceAvgDelayMs.mean)),
        p95: Math.min(...compareResults.map((r) => r.p95DelayMs.mean)),
        throughput: Math.max(...compareResults.map((r) => r.throughputMbps.mean)),
        util: Math.max(...compareResults.map((r) => r.bottleneckUtilizationPct.mean)),
        conv: (() => {
          const vals = compareResults
            .map((r) => r.routingConvergenceSec?.mean)
            .filter((v): v is number => v !== undefined);
          return vals.length > 0 ? Math.min(...vals) : null;
        })(),
      }
    : null;

  const lossUtilData =
    compareResults?.map((r) => ({
      name: r.shortName,
      'Packet Loss (%)': Number(r.packetLossPct.mean.toFixed(2)),
      'Bottleneck Util (%)': Number(r.bottleneckUtilizationPct.mean.toFixed(1)),
    })) ?? [];

  const delayData =
    compareResults?.map((r) => ({
      name: r.shortName,
      'Avg Delay (ms)': Number(r.avgDelayMs.mean.toFixed(2)),
      'Voice Delay (ms)': Number(r.voiceAvgDelayMs.mean.toFixed(2)),
      'p95 Delay (ms)': Number(r.p95DelayMs.mean.toFixed(2)),
    })) ?? [];

  const throughputConvData =
    compareResults?.map((r) => ({
      name: r.shortName,
      'Throughput (Mbps)': Number(r.throughputMbps.mean.toFixed(2)),
      'Convergence (s)': r.routingConvergenceSec
        ? Number(r.routingConvergenceSec.mean.toFixed(3))
        : 0,
    })) ?? [];

  const breakdownData =
    compareResults?.map((r) => ({
      name: r.shortName,
      Propagation: Number(r.delayBreakdownMs.propagation.toFixed(2)),
      Queueing: Number(r.delayBreakdownMs.queueing.toFixed(2)),
      Serialization: Number(r.delayBreakdownMs.serialization.toFixed(2)),
      Processing: Number(r.delayBreakdownMs.processing.toFixed(2)),
    })) ?? [];

  const progressPct =
    compareProgress.totalCount > 0
      ? Math.min(100, Math.round((compareProgress.completedCount / compareProgress.totalCount) * 100))
      : 0;

  return (
    <div className="space-y-4">
      <GlassCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-base font-semibold text-[#0F2A1D]">
              5-Seed Fair Scenario Comparison
            </h2>
            <p className="text-xs text-[#476356]">
              Identical seeds (101, 202, 303, 404, 505), traffic schedule, warm-up (3 s), and failure time.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {compareResults && (
              <button
                type="button"
                onClick={() => exportComparisonCsv(compareResults)}
                className="flex items-center gap-1.5 rounded-full border border-[#BFEFD4] bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#0F2A1D] transition hover:bg-[#DDF8E9]"
              >
                <Download className="h-3.5 w-3.5 text-[#137A48]" />
                Export CSV
              </button>
            )}
            <button
              type="button"
              onClick={handleRun}
              disabled={compareProgress.running}
              className="btn-primary flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:opacity-50"
            >
              {compareProgress.running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {compareProgress.running ? `Running (${progressPct}%)` : 'Run 5-Seed Comparison'}
            </button>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-[#BFEFD4] pt-3.5 text-xs">
          <label className="flex items-center gap-2 rounded-full border border-[#BFEFD4] bg-white/75 px-3 py-1">
            <span className="font-medium text-[#476356]">ISP</span>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={ispBw}
              onChange={(e) => setIspBw(Number(e.target.value))}
              className="w-20 accent-[#137A48]"
            />
            <span className="font-mono font-semibold text-[#137A48] tabular-nums">{ispBw} Mbps</span>
          </label>

          <label className="flex items-center gap-2 rounded-full border border-[#BFEFD4] bg-white/75 px-3 py-1">
            <span className="font-medium text-[#476356]">Duration</span>
            <select
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="bg-transparent font-mono font-semibold text-[#0F2A1D] focus:outline-none"
            >
              <option value={30} className="bg-white text-[#0F2A1D]">30 s</option>
              <option value={40} className="bg-white text-[#0F2A1D]">40 s</option>
              <option value={60} className="bg-white text-[#0F2A1D]">60 s</option>
            </select>
          </label>

          <TogglePill
            active={floodEnabled}
            label="Flood (12 Mbps)"
            onClick={() => setFloodEnabled((v) => !v)}
          />
          <TogglePill
            active={injectFailure}
            label="Fail L_CORE_R1 at 10 s"
            onClick={() => setInjectFailure((v) => !v)}
          />
          <button
            type="button"
            onClick={() =>
              setFailureDetection((d) =>
                d === 'link-down-signal' ? 'silent-failure' : 'link-down-signal'
              )
            }
            className="rounded-full border border-[#BFEFD4] bg-white/75 px-3 py-1 font-medium text-[#0F2A1D] hover:bg-[#DDF8E9]"
          >
            Detection: {failureDetection === 'link-down-signal' ? 'Link-down' : 'Silent'}
          </button>
          <TogglePill
            active={includeCustom}
            label="Include Custom"
            onClick={() => setIncludeCustom((v) => !v)}
          />
        </div>

        {compareProgress.running && (
          <div className="mt-3">
            <div className="flex justify-between text-[11px] text-[#476356]">
              <span>
                Simulating {compareProgress.scenarioId} — seed {compareProgress.seedIndex}/
                {compareProgress.totalSeeds}
              </span>
              <span className="font-mono font-semibold text-[#137A48]">{progressPct}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#DDF8E9]">
              <div
                className="h-full rounded-full bg-[#137A48] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </GlassCard>

      {!compareResults && !compareProgress.running && (
        <GlassCard className="p-10 text-center">
          <Trophy className="mx-auto h-10 w-10 text-[#137A48]" />
          <p className="mt-3 font-heading text-sm font-semibold text-[#0F2A1D]">
            Ready to run multi-seed benchmark
          </p>
          <p className="mt-1 text-xs text-[#476356]">
            Executes 15 discrete-event runs (3 scenarios × 5 seeds) inside the Web Worker and reports
            exact mean, min, and max values with zero hardcoded data.
          </p>
        </GlassCard>
      )}

      {compareResults && (
        <>
          {/* Summary Table */}
          <GlassCard className="overflow-hidden p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#476356]">
                Measured Summary (Mean with Min – Max across 5 seeds)
              </h3>
              <span className="rounded-full bg-[#7AE6A7] px-2.5 py-0.5 text-[10px] font-semibold text-[#0F2A1D]">
                Highlighted = best per metric
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#BFEFD4] text-[10px] uppercase tracking-wider text-[#476356]">
                  <tr>
                    <th className="py-2 pr-3">Scenario</th>
                    <th className="px-2 py-2 text-right">Loss (%) ↓</th>
                    <th className="px-2 py-2 text-right">Avg Delay (ms) ↓</th>
                    <th className="px-2 py-2 text-right">Voice (ms) ↓</th>
                    <th className="px-2 py-2 text-right">p95 (ms) ↓</th>
                    <th className="px-2 py-2 text-right">Throughput (Mbps) ↑</th>
                    <th className="px-2 py-2 text-right">Conv. (s) ↓</th>
                    <th className="px-2 py-2 text-right">Util (%) ↑</th>
                    <th className="pl-2 py-2 text-right">ECN Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDF8E9] font-mono tabular-nums">
                  {compareResults.map((r) => (
                    <tr key={r.scenarioId} className="hover:bg-white/60">
                      <td className="py-2.5 pr-3 font-sans">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: SCENARIO_DOT[r.scenarioId] }}
                          />
                          <div>
                            <div className="font-semibold text-[#0F2A1D]">{r.name}</div>
                            <div className="text-[10px] text-[#476356]">{r.configSummary}</div>
                          </div>
                        </div>
                      </td>
                      <StatCell
                        mean={r.packetLossPct.mean}
                        min={r.packetLossPct.min}
                        max={r.packetLossPct.max}
                        digits={2}
                        isBest={best !== null && Math.abs(r.packetLossPct.mean - best.loss) < 1e-6}
                      />
                      <StatCell
                        mean={r.avgDelayMs.mean}
                        min={r.avgDelayMs.min}
                        max={r.avgDelayMs.max}
                        digits={2}
                        isBest={best !== null && Math.abs(r.avgDelayMs.mean - best.avgDelay) < 1e-6}
                      />
                      <StatCell
                        mean={r.voiceAvgDelayMs.mean}
                        min={r.voiceAvgDelayMs.min}
                        max={r.voiceAvgDelayMs.max}
                        digits={2}
                        isBest={
                          best !== null && Math.abs(r.voiceAvgDelayMs.mean - best.voiceDelay) < 1e-6
                        }
                      />
                      <StatCell
                        mean={r.p95DelayMs.mean}
                        min={r.p95DelayMs.min}
                        max={r.p95DelayMs.max}
                        digits={2}
                        isBest={best !== null && Math.abs(r.p95DelayMs.mean - best.p95) < 1e-6}
                      />
                      <StatCell
                        mean={r.throughputMbps.mean}
                        min={r.throughputMbps.min}
                        max={r.throughputMbps.max}
                        digits={2}
                        isBest={
                          best !== null && Math.abs(r.throughputMbps.mean - best.throughput) < 1e-6
                        }
                      />
                      <td className="px-2 py-2.5 text-right">
                        {r.routingConvergenceSec ? (
                          <>
                            <div
                              className={`inline-block rounded-lg px-1.5 py-0.5 ${
                                best?.conv !== null &&
                                Math.abs(r.routingConvergenceSec.mean - best!.conv!) < 1e-6
                                  ? 'bg-[#7AE6A7] font-semibold text-[#0F2A1D]'
                                  : 'text-[#0F2A1D]'
                              }`}
                            >
                              {r.routingConvergenceSec.mean.toFixed(3)}
                            </div>
                            <div className="text-[10px] text-[#476356]">
                              {r.routingConvergenceSec.min.toFixed(3)}–
                              {r.routingConvergenceSec.max.toFixed(3)}
                            </div>
                          </>
                        ) : (
                          <span className="font-sans text-[11px] text-[#476356]">not measured</span>
                        )}
                      </td>
                      <StatCell
                        mean={r.bottleneckUtilizationPct.mean}
                        min={r.bottleneckUtilizationPct.min}
                        max={r.bottleneckUtilizationPct.max}
                        digits={1}
                        isBest={
                          best !== null && Math.abs(r.bottleneckUtilizationPct.mean - best.util) < 1e-6
                        }
                      />
                      <td className="pl-2 py-2.5 text-right font-semibold text-[#B45309]">
                        {Math.round(r.ecnMarks.mean)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* Per-Class Breakdown Table */}
          <GlassCard className="overflow-hidden p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#476356]">
                Per-Class Breakdown (5-Seed Mean: Voice · LMS/Web · File · Flood)
              </h3>
              <span className="text-[10px] text-[#476356]">
                LMS includes local LMS_SRV → Lab 1 traffic (non-ISP)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#BFEFD4] text-[10px] uppercase tracking-wider text-[#476356]">
                  <tr>
                    <th className="py-2 pr-3">Scenario</th>
                    <th className="px-2 py-2">Class</th>
                    <th className="px-2 py-2 text-right">Loss (%)</th>
                    <th className="px-2 py-2 text-right">Avg Delay (ms)</th>
                    <th className="px-2 py-2 text-right">p95 Delay (ms)</th>
                    <th className="px-2 py-2 text-right">Throughput (Mbps)</th>
                    <th className="px-2 py-2 text-right">Delivered</th>
                    <th className="pl-2 py-2 text-right">Dropped</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDF8E9] font-mono tabular-nums">
                  {compareResults.flatMap((r) =>
                    (
                      [
                        { key: 'voice', label: 'Voice (UDP)', color: THEME.voice },
                        { key: 'lms', label: 'LMS / Web (TCP)', color: THEME.web },
                        { key: 'file', label: 'File Bulk (TCP)', color: THEME.downloads },
                        { key: 'flood', label: 'Flood (UDP)', color: THEME.flood },
                      ] as const
                    ).map((cls, idx) => {
                      const c = r.byClass[cls.key];
                      return (
                        <tr key={`${r.scenarioId}-${cls.key}`} className="hover:bg-white/60">
                          <td className="py-1.5 pr-3 font-sans font-semibold text-[#0F2A1D]">
                            {idx === 0 ? r.name : ''}
                          </td>
                          <td className="px-2 py-1.5 font-sans">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0F2A1D]">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: cls.color }}
                              />
                              {cls.label}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#0F2A1D]">
                            {c.lossPct.mean.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#0F2A1D]">
                            {c.avgDelayMs.mean.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#476356]">
                            {c.p95DelayMs.mean.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold text-[#137A48]">
                            {c.throughputMbps.mean.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#476356]">
                            {Math.round(c.delivered.mean)}
                          </td>
                          <td className="pl-2 py-1.5 text-right font-semibold text-[#E11D48]">
                            {Math.round(c.dropped.mean)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* Grouped Bar Charts using exact theme tokens */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              title="Packet Loss & Bottleneck Utilization (%)"
              chartRef={lossChartRef}
              onExportPng={() =>
                exportChartContainerToPng(lossChartRef.current, 'campusflow-loss-utilization.png')
              }
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={lossUtilData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={THEME.gridMajor} />
                  <XAxis dataKey="name" stroke={THEME.textMuted} fontSize={11} />
                  <YAxis stroke={THEME.textMuted} fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11, color: THEME.textMain }} />
                  <Bar dataKey="Packet Loss (%)" fill={THEME.flood} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Bottleneck Util (%)" fill={THEME.downloads} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="End-to-End Delay Comparison (ms)"
              chartRef={delayChartRef}
              onExportPng={() =>
                exportChartContainerToPng(delayChartRef.current, 'campusflow-delays.png')
              }
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={delayData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={THEME.gridMajor} />
                  <XAxis dataKey="name" stroke={THEME.textMuted} fontSize={11} />
                  <YAxis stroke={THEME.textMuted} fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11, color: THEME.textMain }} />
                  <Bar dataKey="Avg Delay (ms)" fill={THEME.web} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Voice Delay (ms)" fill={THEME.voice} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="p95 Delay (ms)" fill={THEME.ecn} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Throughput (Mbps) & Convergence Time (s)"
              chartRef={throughputChartRef}
              onExportPng={() =>
                exportChartContainerToPng(
                  throughputChartRef.current,
                  'campusflow-throughput-convergence.png'
                )
              }
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={throughputConvData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={THEME.gridMajor} />
                  <XAxis dataKey="name" stroke={THEME.textMuted} fontSize={11} />
                  <YAxis stroke={THEME.textMuted} fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11, color: THEME.textMain }} />
                  <Bar dataKey="Throughput (Mbps)" fill={THEME.downloads} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Convergence (s)" fill={THEME.flood} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Delay Breakdown (ms, Stacked Mean)"
              chartRef={breakdownChartRef}
              onExportPng={() =>
                exportChartContainerToPng(breakdownChartRef.current, 'campusflow-delay-breakdown.png')
              }
            >
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={breakdownData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={THEME.gridMajor} />
                  <XAxis dataKey="name" stroke={THEME.textMuted} fontSize={11} />
                  <YAxis stroke={THEME.textMuted} fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 11, color: THEME.textMain }} />
                  <Bar dataKey="Propagation" stackId="a" fill={THEME.voice} />
                  <Bar dataKey="Queueing" stackId="a" fill={THEME.ecn} />
                  <Bar dataKey="Serialization" stackId="a" fill={THEME.downloads} />
                  <Bar dataKey="Processing" stackId="a" fill={THEME.web} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </>
      )}

      {/* Per-link utilization table */}
      {latestPerLink.length > 0 && (
        <GlassCard className="overflow-hidden p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#476356]">
              Per-Link Directional Utilization (Latest Live Run)
            </h3>
            <button
              type="button"
              onClick={() => exportPerLinkCsv(latestPerLink)}
              className="flex items-center gap-1 rounded-full border border-[#BFEFD4] bg-white/85 px-3 py-1 text-[11px] font-semibold text-[#0F2A1D] hover:bg-[#DDF8E9]"
            >
              <Download className="h-3 w-3 text-[#137A48]" />
              Export Per-Link CSV
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-[#EAF8F1] text-[10px] uppercase text-[#476356]">
                <tr>
                  <th className="py-1.5 pr-3">Link</th>
                  <th className="px-2 py-1.5">Direction</th>
                  <th className="px-2 py-1.5 text-right">Cap (Mbps)</th>
                  <th className="px-2 py-1.5 text-right">Util (%)</th>
                  <th className="px-2 py-1.5 text-right">Tx Pkts</th>
                  <th className="px-2 py-1.5 text-right">Dropped</th>
                  <th className="pl-2 py-1.5 text-right">ECN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDF8E9] font-mono tabular-nums">
                {latestPerLink
                  .filter((l) => l.packetsTransmitted > 0 || l.packetsDropped > 0)
                  .sort((a, b) => b.utilizationPct - a.utilizationPct)
                  .map((l) => (
                    <tr key={`${l.linkId}-${l.from}-${l.to}`} className="hover:bg-white/60">
                      <td className="py-1.5 pr-3 font-medium text-[#0F2A1D]">{l.linkId}</td>
                      <td className="px-2 py-1.5 text-[#476356]">
                        {l.from} → {l.to}
                      </td>
                      <td className="px-2 py-1.5 text-right text-[#476356]">{l.capacityMbps}</td>
                      <td className="px-2 py-1.5 text-right font-semibold text-[#137A48]">
                        {l.utilizationPct.toFixed(1)}%
                      </td>
                      <td className="px-2 py-1.5 text-right text-[#0F2A1D]">
                        {l.packetsTransmitted}
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold text-[#E11D48]">
                        {l.packetsDropped}
                      </td>
                      <td className="pl-2 py-1.5 text-right font-semibold text-[#B45309]">
                        {l.ecnMarked}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

const TOOLTIP_STYLE = {
  backgroundColor: 'rgba(255, 255, 255, 0.96)',
  border: `1px solid ${THEME.border}`,
  borderRadius: '12px',
  fontSize: '12px',
  color: THEME.textMain,
  boxShadow: '0 8px 24px rgba(15, 42, 29, 0.1)',
};

function StatCell({
  mean,
  min,
  max,
  digits,
  isBest,
}: {
  mean: number;
  min: number;
  max: number;
  digits: number;
  isBest: boolean;
}) {
  return (
    <td className="px-2 py-2.5 text-right">
      <div
        className={`inline-block rounded-lg px-1.5 py-0.5 ${
          isBest ? 'bg-[#7AE6A7] font-semibold text-[#0F2A1D]' : 'text-[#0F2A1D]'
        }`}
      >
        {mean.toFixed(digits)}
      </div>
      <div className="text-[10px] text-[#476356]">
        {min.toFixed(digits)}–{max.toFixed(digits)}
      </div>
    </td>
  );
}

function ChartCard({
  title,
  chartRef,
  onExportPng,
  children,
}: {
  title: string;
  chartRef: React.RefObject<HTMLDivElement>;
  onExportPng: () => void;
  children: React.ReactNode;
}) {
  return (
    <GlassCard className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#476356]">{title}</h3>
        <button
          type="button"
          onClick={onExportPng}
          className="flex items-center gap-1 rounded-full border border-[#BFEFD4] bg-white/85 px-2.5 py-1 text-[10px] font-semibold text-[#0F2A1D] transition hover:bg-[#DDF8E9]"
        >
          <ImageIcon className="h-3 w-3 text-[#137A48]" />
          PNG
        </button>
      </div>
      <div ref={chartRef}>{children}</div>
    </GlassCard>
  );
}

function TogglePill({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 font-semibold transition ${
        active
          ? 'bg-[#7AE6A7] border-[#137A48]/40 text-[#0F2A1D]'
          : 'border-[#BFEFD4] bg-white/75 text-[#476356] hover:text-[#0F2A1D]'
      }`}
    >
      {label}
    </button>
  );
}
