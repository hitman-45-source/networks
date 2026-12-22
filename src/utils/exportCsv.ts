import type { ScenarioComparisonResult } from '../engine/runner';
import type { LinkDirectionMetrics } from '../engine/types';

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportComparisonCsv(results: ScenarioComparisonResult[]): void {
  const headers = [
    'Scenario',
    'Configuration',
    'Seeds',
    'Loss Mean (%)',
    'Loss Min (%)',
    'Loss Max (%)',
    'Avg Delay Mean (ms)',
    'Avg Delay Min (ms)',
    'Avg Delay Max (ms)',
    'Voice Delay Mean (ms)',
    'Voice Delay Min (ms)',
    'Voice Delay Max (ms)',
    'p95 Delay Mean (ms)',
    'p95 Delay Min (ms)',
    'p95 Delay Max (ms)',
    'Throughput Mean (Mbps)',
    'Throughput Min (Mbps)',
    'Throughput Max (Mbps)',
    'Convergence Mean (s)',
    'Convergence Min (s)',
    'Convergence Max (s)',
    'Bottleneck Util Mean (%)',
    'Bottleneck Util Min (%)',
    'Bottleneck Util Max (%)',
    'ECN Marks Mean',
    'Retransmits Mean',
    'Serial Delay (ms)',
    'Prop Delay (ms)',
    'Proc Delay (ms)',
    'Queue Delay (ms)',
    'Conservation Balanced',
  ];

  const rows = results.map((r) => [
    r.name,
    r.configSummary,
    r.seeds.join(' '),
    r.packetLossPct.mean.toFixed(3),
    r.packetLossPct.min.toFixed(3),
    r.packetLossPct.max.toFixed(3),
    r.avgDelayMs.mean.toFixed(3),
    r.avgDelayMs.min.toFixed(3),
    r.avgDelayMs.max.toFixed(3),
    r.voiceAvgDelayMs.mean.toFixed(3),
    r.voiceAvgDelayMs.min.toFixed(3),
    r.voiceAvgDelayMs.max.toFixed(3),
    r.p95DelayMs.mean.toFixed(3),
    r.p95DelayMs.min.toFixed(3),
    r.p95DelayMs.max.toFixed(3),
    r.throughputMbps.mean.toFixed(3),
    r.throughputMbps.min.toFixed(3),
    r.throughputMbps.max.toFixed(3),
    r.routingConvergenceSec ? r.routingConvergenceSec.mean.toFixed(4) : 'not measured',
    r.routingConvergenceSec ? r.routingConvergenceSec.min.toFixed(4) : 'not measured',
    r.routingConvergenceSec ? r.routingConvergenceSec.max.toFixed(4) : 'not measured',
    r.bottleneckUtilizationPct.mean.toFixed(2),
    r.bottleneckUtilizationPct.min.toFixed(2),
    r.bottleneckUtilizationPct.max.toFixed(2),
    r.ecnMarks.mean.toFixed(1),
    r.retransmits.mean.toFixed(1),
    r.delayBreakdownMs.serialization.toFixed(3),
    r.delayBreakdownMs.propagation.toFixed(3),
    r.delayBreakdownMs.processing.toFixed(3),
    r.delayBreakdownMs.queueing.toFixed(3),
    r.allBalanced ? 'YES' : 'NO',
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadCsv(`campusflow-comparison-${Date.now()}.csv`, csv);
}

export function exportPerLinkCsv(perLink: LinkDirectionMetrics[]): void {
  const headers = [
    'Link ID',
    'From',
    'To',
    'Capacity (Mbps)',
    'Utilization (%)',
    'Packets Transmitted',
    'Packets Dropped',
    'ECN Marked',
    'Current Queue (pkts)',
    'Queue Size (pkts)',
  ];
  const rows = perLink.map((l) => [
    l.linkId,
    l.from,
    l.to,
    l.capacityMbps,
    l.utilizationPct.toFixed(2),
    l.packetsTransmitted,
    l.packetsDropped,
    l.ecnMarked,
    l.currentQueuePackets,
    l.queueSizePackets,
  ]);
  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadCsv(`campusflow-per-link-${Date.now()}.csv`, csv);
}
