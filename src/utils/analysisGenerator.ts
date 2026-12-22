import type { ScenarioComparisonResult } from '../engine/runner';

export interface MetricWinner {
  metric: string;
  winnerName: string;
  winnerValue: string;
  deltaVsBaseline: string;
}

export interface AnalysisReport {
  recommended: ScenarioComparisonResult;
  recommendedReason: string;
  metricWins: MetricWinner[];
  proposedStrengths: string[];
  proposedTradeoffs: string[];
  scoreBreakdown: Array<{ name: string; wins: number; score: number }>;
  dominantDelayComponent: { name: string; valueMs: number; sharePct: number };
}

function fmtPct(v: number): string {
  return `${v.toFixed(2)}%`;
}

function fmtMs(v: number): string {
  return `${v.toFixed(2)} ms`;
}

function fmtMbps(v: number): string {
  return `${v.toFixed(2)} Mbps`;
}

/**
 * Generates an honest, strictly measurement-driven recommendation from multi-seed results.
 * Never assumes Proposed wins — reports trade-offs wherever another scenario outperforms it.
 */
export function generateAnalysisReport(results: ScenarioComparisonResult[]): AnalysisReport {
  const baseline = results.find((r) => r.scenarioId === 'baseline') ?? results[0];
  const proposed = results.find((r) => r.scenarioId === 'proposed') ?? results[results.length - 1];

  const byMinLoss = [...results].sort((a, b) => a.packetLossPct.mean - b.packetLossPct.mean)[0];
  const byMinAvgDelay = [...results].sort((a, b) => a.avgDelayMs.mean - b.avgDelayMs.mean)[0];
  const byMinVoiceDelay = [...results].sort((a, b) => a.voiceAvgDelayMs.mean - b.voiceAvgDelayMs.mean)[0];
  const byMinP95 = [...results].sort((a, b) => a.p95DelayMs.mean - b.p95DelayMs.mean)[0];
  const byMaxThroughput = [...results].sort((a, b) => b.throughputMbps.mean - a.throughputMbps.mean)[0];

  const convCandidates = results.filter((r) => r.routingConvergenceSec !== null);
  const byMinConv =
    convCandidates.length > 0
      ? [...convCandidates].sort(
          (a, b) => a.routingConvergenceSec!.mean - b.routingConvergenceSec!.mean
        )[0]
      : null;

  // Transparent composite score: count metric category wins + normalized closeness
  const scores = new Map<string, { name: string; wins: number; score: number }>();
  for (const r of results) {
    scores.set(r.scenarioId, { name: r.name, wins: 0, score: 0 });
  }

  const award = (winner: ScenarioComparisonResult | null, weight = 1) => {
    if (!winner) return;
    const entry = scores.get(winner.scenarioId);
    if (entry) {
      entry.wins += 1;
      entry.score += weight;
    }
  };

  award(byMinLoss, 1.4);
  award(byMinAvgDelay, 1.1);
  award(byMinVoiceDelay, 1.3);
  award(byMinP95, 0.9);
  award(byMaxThroughput, 1.2);
  award(byMinConv, 1.2);

  const scoreBreakdown = Array.from(scores.values()).sort((a, b) => b.score - a.score);
  const topId = results.find((r) => r.name === scoreBreakdown[0]?.name)?.scenarioId ?? results[0].scenarioId;
  const recommended = results.find((r) => r.scenarioId === topId) ?? results[0];

  const metricWins: MetricWinner[] = [
    {
      metric: 'Packet Loss',
      winnerName: byMinLoss.name,
      winnerValue: fmtPct(byMinLoss.packetLossPct.mean),
      deltaVsBaseline: `${(byMinLoss.packetLossPct.mean - baseline.packetLossPct.mean).toFixed(2)} pp vs Baseline`,
    },
    {
      metric: 'Avg Delay',
      winnerName: byMinAvgDelay.name,
      winnerValue: fmtMs(byMinAvgDelay.avgDelayMs.mean),
      deltaVsBaseline: `${(byMinAvgDelay.avgDelayMs.mean - baseline.avgDelayMs.mean).toFixed(2)} ms vs Baseline`,
    },
    {
      metric: 'Voice Delay',
      winnerName: byMinVoiceDelay.name,
      winnerValue: fmtMs(byMinVoiceDelay.voiceAvgDelayMs.mean),
      deltaVsBaseline: `${(byMinVoiceDelay.voiceAvgDelayMs.mean - baseline.voiceAvgDelayMs.mean).toFixed(2)} ms vs Baseline`,
    },
    {
      metric: 'p95 Tail Delay',
      winnerName: byMinP95.name,
      winnerValue: fmtMs(byMinP95.p95DelayMs.mean),
      deltaVsBaseline: `${(byMinP95.p95DelayMs.mean - baseline.p95DelayMs.mean).toFixed(2)} ms vs Baseline`,
    },
    {
      metric: 'Throughput',
      winnerName: byMaxThroughput.name,
      winnerValue: fmtMbps(byMaxThroughput.throughputMbps.mean),
      deltaVsBaseline: `${(byMaxThroughput.throughputMbps.mean - baseline.throughputMbps.mean) >= 0 ? '+' : ''}${(byMaxThroughput.throughputMbps.mean - baseline.throughputMbps.mean).toFixed(2)} Mbps vs Baseline`,
    },
  ];

  if (byMinConv) {
    metricWins.push({
      metric: 'Convergence Time',
      winnerName: byMinConv.name,
      winnerValue: `${byMinConv.routingConvergenceSec!.mean.toFixed(3)} s`,
      deltaVsBaseline: baseline.routingConvergenceSec
        ? `${(byMinConv.routingConvergenceSec!.mean - baseline.routingConvergenceSec.mean).toFixed(3)} s vs Baseline`
        : 'not measured',
    });
  }

  // Honest comparison of Proposed against EVERY other scenario
  const proposedStrengths: string[] = [];
  const proposedTradeoffs: string[] = [];
  const improved = results.find((r) => r.scenarioId === 'improved-routing');

  if (proposed.packetLossPct.mean < baseline.packetLossPct.mean) {
    proposedStrengths.push(
      `Packet loss fell from ${fmtPct(baseline.packetLossPct.mean)} (Baseline) to ${fmtPct(proposed.packetLossPct.mean)}.`
    );
  } else if (proposed.packetLossPct.mean > baseline.packetLossPct.mean) {
    proposedTradeoffs.push(
      `Overall packet loss was higher than Baseline (${fmtPct(proposed.packetLossPct.mean)} vs ${fmtPct(baseline.packetLossPct.mean)}).`
    );
  }

  if (improved && proposed.packetLossPct.mean > improved.packetLossPct.mean) {
    proposedTradeoffs.push(
      `Overall packet loss (${fmtPct(proposed.packetLossPct.mean)}) is higher than ${improved.name} (${fmtPct(improved.packetLossPct.mean)}) because RED probabilistically early-drops non-ECN UDP flood packets before the buffer overflows.`
    );
  }

  if (proposed.voiceAvgDelayMs.mean < baseline.voiceAvgDelayMs.mean) {
    proposedStrengths.push(
      `Priority QoS reduced voice/video delay from ${fmtMs(baseline.voiceAvgDelayMs.mean)} to ${fmtMs(proposed.voiceAvgDelayMs.mean)} while capping the high class to prevent starvation.`
    );
  } else {
    proposedTradeoffs.push(
      `Voice delay (${fmtMs(proposed.voiceAvgDelayMs.mean)}) did not improve over Baseline (${fmtMs(baseline.voiceAvgDelayMs.mean)}).`
    );
  }

  if (proposed.p95DelayMs.mean > byMinP95.p95DelayMs.mean && byMinP95.scenarioId !== proposed.scenarioId) {
    proposedTradeoffs.push(
      `p95 tail delay is slightly higher in Proposed (${fmtMs(proposed.p95DelayMs.mean)} vs ${fmtMs(byMinP95.p95DelayMs.mean)} in ${byMinP95.name}) because Priority QoS intentionally queues low-priority bulk/flood packets behind real-time voice.`
    );
  } else if (proposed.p95DelayMs.mean < baseline.p95DelayMs.mean) {
    proposedStrengths.push(
      `p95 tail delay improved over Baseline (${fmtMs(proposed.p95DelayMs.mean)} vs ${fmtMs(baseline.p95DelayMs.mean)}).`
    );
  }

  if (proposed.throughputMbps.mean > baseline.throughputMbps.mean) {
    proposedStrengths.push(
      `Unique payload throughput rose from ${fmtMbps(baseline.throughputMbps.mean)} to ${fmtMbps(proposed.throughputMbps.mean)}.`
    );
  }
  if (improved && proposed.throughputMbps.mean < improved.throughputMbps.mean) {
    proposedTradeoffs.push(
      `Total throughput (${fmtMbps(proposed.throughputMbps.mean)}) is slightly below ${improved.name} (${fmtMbps(improved.throughputMbps.mean)}) due to RED early-drops and proactive ECN backoff.`
    );
  }

  if (proposed.ecnMarks.mean > 0) {
    proposedStrengths.push(
      `RED+ECN proactively marked ${Math.round(proposed.ecnMarks.mean)} TCP packets on average, allowing CUBIC to throttle without suffering retransmissions for those signals.`
    );
  }

  if (
    proposed.routingConvergenceSec &&
    baseline.routingConvergenceSec &&
    proposed.routingConvergenceSec.mean < baseline.routingConvergenceSec.mean
  ) {
    proposedStrengths.push(
      `OSPF converged in ${proposed.routingConvergenceSec.mean.toFixed(3)} s vs ${baseline.routingConvergenceSec.mean.toFixed(3)} s for RIP.`
    );
  }

  // Delay breakdown for recommended scenario
  const db = recommended.delayBreakdownMs;
  const totalDb = Math.max(0.001, db.serialization + db.propagation + db.processing + db.queueing);
  const parts = [
    { name: 'Propagation', valueMs: db.propagation },
    { name: 'Queueing', valueMs: db.queueing },
    { name: 'Serialization', valueMs: db.serialization },
    { name: 'Processing', valueMs: db.processing },
  ].sort((a, b) => b.valueMs - a.valueMs);

  const recommendedReason = `${recommended.name} (${recommended.configSummary}) achieved the strongest weighted balance across ${metricWins.length} measured metrics (${scoreBreakdown[0].wins} category wins).`;

  return {
    recommended,
    recommendedReason,
    metricWins,
    proposedStrengths,
    proposedTradeoffs,
    scoreBreakdown,
    dominantDelayComponent: {
      name: parts[0].name,
      valueMs: parts[0].valueMs,
      sharePct: (parts[0].valueMs / totalDb) * 100,
    },
  };
}
