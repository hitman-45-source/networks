import { DEFAULT_SEEDS, createConfigFromScenario, type ScenarioDefinition } from './presets';
import { Simulator } from './simulator';
import type { FailureDetectionMode, ScenarioId, SimMetrics } from './types';

export interface StatSummary {
  mean: number;
  min: number;
  max: number;
}

export interface ClassComparisonSummary {
  lossPct: StatSummary;
  avgDelayMs: StatSummary;
  p95DelayMs: StatSummary;
  throughputMbps: StatSummary;
  delivered: StatSummary;
  dropped: StatSummary;
}

export interface ScenarioComparisonResult {
  scenarioId: ScenarioId;
  name: string;
  shortName: string;
  description: string;
  accentColor: string;
  configSummary: string;
  seeds: number[];
  runs: SimMetrics[];
  packetLossPct: StatSummary;
  avgDelayMs: StatSummary;
  voiceAvgDelayMs: StatSummary;
  p95DelayMs: StatSummary;
  throughputMbps: StatSummary;
  /** null if no link failure occurred across runs */
  routingConvergenceSec: StatSummary | null;
  bottleneckUtilizationPct: StatSummary;
  ecnMarks: StatSummary;
  retransmits: StatSummary;
  delayBreakdownMs: {
    serialization: number;
    propagation: number;
    processing: number;
    queueing: number;
  };
  byClass: Record<'voice' | 'lms' | 'file' | 'flood', ClassComparisonSummary>;
  allBalanced: boolean;
}

export interface CompareOptions {
  ispBandwidthMbps: number;
  durationSec: number;
  warmupSec: number;
  failureDetection: FailureDetectionMode;
  floodEnabled: boolean;
  floodRateMbps: number;
  /** If null, no failure is injected and convergence reports null ("not measured") */
  failureTimeSec: number | null;
  failureLinkId: string;
  seeds?: readonly number[];
  onProgress?: (scenarioId: ScenarioId, seedIndex: number, totalSeeds: number) => void;
}

function summarize(values: number[]): StatSummary {
  if (values.length === 0) return { mean: 0, min: 0, max: 0 };
  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { mean: sum / values.length, min, max };
}

function formatConfigSummary(s: ScenarioDefinition): string {
  const routing = s.routingProtocol.toUpperCase();
  const tcp = s.tcpVariant === 'cubic' ? 'CUBIC' : 'Reno';
  const aqm =
    s.queueDiscipline === 'droptail'
      ? 'DropTail'
      : s.queueDiscipline === 'red'
        ? 'RED'
        : 'RED+ECN';
  const sched = s.scheduler === 'fifo' ? 'FIFO' : `Priority QoS (${Math.round(s.highClassCapRatio * 100)}% cap)`;
  return `${routing} · ${tcp} · ${aqm} · ${sched}`;
}

/**
 * Headless multi-seed batch runner.
 * Runs identical traffic, seeds, warm-up, and failure timing across every scenario.
 * Never alters or fakes any number — every statistic is computed directly from the engine.
 */
export function runScenarioComparison(
  scenarios: ScenarioDefinition[],
  options: CompareOptions
): ScenarioComparisonResult[] {
  const seeds = Array.from(options.seeds ?? DEFAULT_SEEDS);
  const results: ScenarioComparisonResult[] = [];

  for (const scenario of scenarios) {
    const runs: SimMetrics[] = [];
    for (let i = 0; i < seeds.length; i++) {
      const cfg = createConfigFromScenario(scenario, {
        seed: seeds[i],
        durationSec: options.durationSec,
        warmupSec: options.warmupSec,
        ispBandwidthMbps: options.ispBandwidthMbps,
        failureDetection: options.failureDetection,
        floodEnabled: options.floodEnabled,
        floodRateMbps: options.floodRateMbps,
        failureTimeSec: options.failureTimeSec,
        failureLinkId: options.failureLinkId,
      });

      const sim = new Simulator(cfg);
      runs.push(sim.runToCompletion());
      options.onProgress?.(scenario.id, i + 1, seeds.length);
    }

    const convValues = runs
      .map((r) => r.routingConvergenceSec)
      .filter((v): v is number => v !== null);

    const summarizeClass = (cls: 'voice' | 'lms' | 'file' | 'flood'): ClassComparisonSummary => ({
      lossPct: summarize(runs.map((r) => r.byClass[cls].lossPct)),
      avgDelayMs: summarize(runs.map((r) => r.byClass[cls].avgDelayMs)),
      p95DelayMs: summarize(runs.map((r) => r.byClass[cls].p95DelayMs)),
      throughputMbps: summarize(runs.map((r) => r.byClass[cls].throughputMbps)),
      delivered: summarize(runs.map((r) => r.byClass[cls].delivered)),
      dropped: summarize(runs.map((r) => r.byClass[cls].dropped)),
    });

    results.push({
      scenarioId: scenario.id,
      name: scenario.name,
      shortName: scenario.shortName,
      description: scenario.description,
      accentColor: scenario.accentColor,
      configSummary: formatConfigSummary(scenario),
      seeds,
      runs,
      packetLossPct: summarize(runs.map((r) => r.packetLossPct)),
      avgDelayMs: summarize(runs.map((r) => r.avgDelayMs)),
      voiceAvgDelayMs: summarize(runs.map((r) => r.voiceAvgDelayMs)),
      p95DelayMs: summarize(runs.map((r) => r.p95DelayMs)),
      throughputMbps: summarize(runs.map((r) => r.throughputMbps)),
      routingConvergenceSec: convValues.length > 0 ? summarize(convValues) : null,
      bottleneckUtilizationPct: summarize(runs.map((r) => r.bottleneckUtilizationPct)),
      ecnMarks: summarize(runs.map((r) => r.windowPackets.ecnMarks)),
      retransmits: summarize(runs.map((r) => r.windowPackets.retransmits)),
      delayBreakdownMs: {
        serialization: summarize(runs.map((r) => r.delayBreakdownMs.serialization)).mean,
        propagation: summarize(runs.map((r) => r.delayBreakdownMs.propagation)).mean,
        processing: summarize(runs.map((r) => r.delayBreakdownMs.processing)).mean,
        queueing: summarize(runs.map((r) => r.delayBreakdownMs.queueing)).mean,
      },
      byClass: {
        voice: summarizeClass('voice'),
        lms: summarizeClass('lms'),
        file: summarizeClass('file'),
        flood: summarizeClass('flood'),
      },
      allBalanced: runs.every((r) => r.conservation.balanced),
    });
  }

  return results;
}
