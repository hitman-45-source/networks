import type {
  FailureDetectionMode,
  QueueDiscipline,
  RoutingProtocol,
  ScenarioId,
  SchedulerType,
  SimConfig,
  TcpVariant,
} from './types';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortName: string;
  description: string;
  accentColor: string;
  routingProtocol: RoutingProtocol;
  tcpVariant: TcpVariant;
  queueDiscipline: QueueDiscipline;
  scheduler: SchedulerType;
  highClassCapRatio: number;
}

export const DEFAULT_SEEDS = [101, 202, 303, 404, 505] as const;

export const SCENARIOS: Record<Exclude<ScenarioId, 'custom'>, ScenarioDefinition> = {
  baseline: {
    id: 'baseline',
    name: 'Baseline',
    shortName: 'Baseline',
    description: 'Legacy department setup: RIP + TCP Reno + DropTail + FIFO.',
    accentColor: '#94a3b8',
    routingProtocol: 'rip',
    tcpVariant: 'reno',
    queueDiscipline: 'droptail',
    scheduler: 'fifo',
    highClassCapRatio: 0.35,
  },
  'improved-routing': {
    id: 'improved-routing',
    name: 'Improved Routing',
    shortName: 'OSPF Only',
    description: 'Upgrades routing to OSPF while keeping Reno + DropTail + FIFO.',
    accentColor: '#a78bfa',
    routingProtocol: 'ospf',
    tcpVariant: 'reno',
    queueDiscipline: 'droptail',
    scheduler: 'fifo',
    highClassCapRatio: 0.35,
  },
  proposed: {
    id: 'proposed',
    name: 'Proposed',
    shortName: 'Proposed',
    description: 'OSPF + TCP CUBIC + RED with ECN + Priority QoS (35% high cap).',
    accentColor: '#22d3ee',
    routingProtocol: 'ospf',
    tcpVariant: 'cubic',
    queueDiscipline: 'red-ecn',
    scheduler: 'priority-qos',
    highClassCapRatio: 0.35,
  },
};

export function createConfigFromScenario(
  scenario: ScenarioDefinition,
  options: {
    seed?: number;
    durationSec?: number;
    warmupSec?: number;
    ispBandwidthMbps?: number;
    failureDetection?: FailureDetectionMode;
    floodEnabled?: boolean;
    floodRateMbps?: number;
    failureTimeSec?: number | null;
    failureLinkId?: string;
  } = {}
): SimConfig {
  const failureTimeSec =
    options.failureTimeSec === undefined ? 12 : options.failureTimeSec;
  const failureLinkId = options.failureLinkId ?? 'L_CORE_R1';

  return {
    seed: options.seed ?? DEFAULT_SEEDS[0],
    durationSec: options.durationSec ?? 30,
    warmupSec: options.warmupSec ?? 3,
    ispBandwidthMbps: options.ispBandwidthMbps ?? 20,
    routingProtocol: scenario.routingProtocol,
    failureDetection: options.failureDetection ?? 'link-down-signal',
    tcpVariant: scenario.tcpVariant,
    queueDiscipline: scenario.queueDiscipline,
    scheduler: scenario.scheduler,
    highClassCapRatio: scenario.highClassCapRatio,
    floodEnabled: options.floodEnabled ?? true,
    floodRateMbps: options.floodRateMbps ?? 12,
    routerProcessingDelayMs: 0.05,
    scheduledFailures:
      failureTimeSec !== null
        ? [{ timeSec: failureTimeSec, linkId: failureLinkId, up: false }]
        : undefined,
  };
}
