import { AlertTriangle, Award, CheckCircle2, Play, Scale, Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { GlassCard } from '../components/layout/GlassCard';
import type { ScenarioComparisonResult } from '../engine/runner';
import { generateAnalysisReport } from '../utils/analysisGenerator';

interface AnalysisPageProps {
  compareResults: ScenarioComparisonResult[] | null;
  onGoToCompare: () => void;
}

export function AnalysisPage({ compareResults, onGoToCompare }: AnalysisPageProps) {
  const report = useMemo(() => {
    if (!compareResults || compareResults.length === 0) return null;
    return generateAnalysisReport(compareResults);
  }, [compareResults]);

  if (!report) {
    return (
      <GlassCard className="p-10 text-center">
        <Sparkles className="mx-auto h-10 w-10 text-[#137A48]" />
        <h2 className="mt-3 font-heading text-base font-semibold text-[#0F2A1D]">
          No Measured Results Yet
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-[#476356]">
          CampusFlow generates its recommendation strictly from measured 5-seed simulation runs —
          never hardcoded conclusions. Run the Compare benchmark first.
        </p>
        <button
          type="button"
          onClick={onGoToCompare}
          className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold transition"
        >
          <Play className="h-3.5 w-3.5" />
          Open Compare & Run 5 Seeds
        </button>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard className="relative overflow-hidden p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#7AE6A7] px-3 py-1 text-[11px] font-semibold text-[#0F2A1D]">
              <Award className="h-3.5 w-3.5" />
              Data-Driven Recommendation
            </span>
            <h2 className="mt-3 font-heading text-2xl font-bold tracking-tight text-[#0F2A1D]">
              {report.recommended.name}
            </h2>
            <p className="mt-0.5 font-mono text-xs font-semibold text-[#137A48]">
              {report.recommended.configSummary}
            </p>
            <p className="mt-2.5 text-sm leading-relaxed text-[#476356]">
              {report.recommendedReason}
            </p>
          </div>

          <div className="min-w-[220px] rounded-2xl border border-[#BFEFD4] bg-white/75 p-4">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#476356]">
              Weighted Category Score
            </div>
            <div className="space-y-2">
              {report.scoreBreakdown.map((s) => (
                <div key={s.name} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#0F2A1D]">{s.name}</span>
                  <span className="font-mono font-semibold text-[#137A48] tabular-nums">
                    {s.score.toFixed(1)} ({s.wins} wins)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <GlassCard className="p-5">
          <div className="flex items-center gap-2 text-[#137A48]">
            <CheckCircle2 className="h-4 w-4" />
            <h3 className="font-heading text-sm font-semibold text-[#0F2A1D]">
              Measured Improvements (Proposed)
            </h3>
          </div>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#0F2A1D]">
            {report.proposedStrengths.length === 0 ? (
              <li className="text-[#476356]">No improvements measured over Baseline.</li>
            ) : (
              report.proposedStrengths.map((item, i) => (
                <li
                  key={i}
                  className="flex gap-2 rounded-xl border border-[#BFEFD4] bg-[#EAF8F1] p-2.5"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#137A48]" />
                  <span>{item}</span>
                </li>
              ))
            )}
          </ul>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="flex items-center gap-2 text-[#B45309]">
            <AlertTriangle className="h-4 w-4" />
            <h3 className="font-heading text-sm font-semibold text-[#0F2A1D]">
              Honest Trade-Offs & Limitations
            </h3>
          </div>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#0F2A1D]">
            {report.proposedTradeoffs.length === 0 ? (
              <li className="text-[#476356]">
                Proposed matched or outperformed every alternative on all measured categories in this test run.
              </li>
            ) : (
              report.proposedTradeoffs.map((item, i) => (
                <li
                  key={i}
                  className="flex gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-2.5"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45309]" />
                  <span>{item}</span>
                </li>
              ))
            )}
          </ul>
        </GlassCard>
      </div>

      <GlassCard className="p-5">
        <div className="mb-3 flex items-center gap-2 text-[#137A48]">
          <Scale className="h-4 w-4" />
          <h3 className="font-heading text-sm font-semibold text-[#0F2A1D]">
            Best Measured Scenario per Metric
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {report.metricWins.map((w) => (
            <div
              key={w.metric}
              className="rounded-2xl border border-[#BFEFD4] bg-white/75 p-3.5"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#476356]">
                {w.metric}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-[#0F2A1D]">{w.winnerName}</span>
                <span className="font-mono text-sm font-semibold text-[#137A48] tabular-nums">
                  {w.winnerValue}
                </span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-[#476356]">{w.deltaVsBaseline}</div>
            </div>
          ))}
        </div>
      </GlassCard>

      <GlassCard className="p-5">
        <h3 className="font-heading text-sm font-semibold text-[#0F2A1D]">Dominant Delay Factor</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[#476356]">
          In <span className="font-semibold text-[#0F2A1D]">{report.recommended.name}</span>,{' '}
          <span className="font-semibold text-[#0F2A1D]">{report.dominantDelayComponent.name}</span>{' '}
          accounts for{' '}
          <span className="font-mono font-semibold text-[#137A48]">
            {report.dominantDelayComponent.valueMs.toFixed(2)} ms (
            {report.dominantDelayComponent.sharePct.toFixed(1)}%)
          </span>{' '}
          of mean end-to-end latency. Because propagation delay is fixed by physical distance and
          link speed, congestion-control and QoS optimizations primarily reduce the{' '}
          <span className="font-semibold text-[#B45309]">queueing</span> component — which is why
          Voice latency improves most visibly under Priority QoS and RED+ECN.
        </p>
      </GlassCard>
    </div>
  );
}
