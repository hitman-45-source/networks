export type NodeKind = 'router' | 'isp' | 'switch' | 'server' | 'internet';

export type TrafficType = 'voice' | 'lms' | 'file' | 'flood' | 'control';

export type PriorityClass = 'high' | 'medium' | 'low' | 'control';

export type TransportKind = 'udp' | 'tcp';

export type RoutingProtocol = 'rip' | 'ospf';

export type FailureDetectionMode = 'link-down-signal' | 'silent-failure';

export type TcpVariant = 'reno' | 'cubic';

export type QueueDiscipline = 'droptail' | 'red' | 'red-ecn';

export type SchedulerType = 'fifo' | 'priority-qos';

export type ScenarioId = 'baseline' | 'improved-routing' | 'proposed' | 'custom';

export interface NodeConfig {
  id: string;
  label: string;
  kind: NodeKind;
  /** X, Y normalized coordinates (0..1) for topology layout */
  x: number;
  y: number;
  /** Processing delay in milliseconds per forwarded packet */
  processingDelayMs: number;
  /** Primary subnet CIDR if applicable */
  subnet?: string;
  /** VLAN ID for department access areas */
  vlan?: number;
  /** Router IP or gateway IP */
  ip?: string;
  /** Active uplink node ID (switches only, L2 forwarding) */
  primaryUplink?: string;
  /** Standby uplink node ID (switches only, L2 failover) */
  standbyUplink?: string;
  /** Optional description for Design page */
  description?: string;
}

export interface LinkConfig {
  id: string;
  a: string;
  b: string;
  bandwidthMbps: number;
  propagationDelayMs: number;
  queueSizePackets: number;
  /** Routing cost override (if omitted, OSPF uses max(1, round(100 / bw))) */
  routingCost?: number;
  /** Whether link starts up */
  isUp: boolean;
  /** True for the primary ISP bottleneck link */
  isBottleneck?: boolean;
  /** True for switch standby links */
  isStandby?: boolean;
  /** Point-to-point subnet if applicable */
  subnet?: string;
  /** Role label for Design page */
  label?: string;
}

export interface IpPlanEntry {
  area: string;
  nodeId: string;
  vlan: string;
  subnet: string;
  gateway: string;
  hostRange: string;
  mask: string;
  notes: string;
}

export interface Packet {
  id: number;
  flowId: string;
  srcNode: string;
  dstNode: string;
  trafficType: TrafficType;
  priority: PriorityClass;
  transport: TransportKind;
  /** Total on-wire size in bytes */
  sizeBytes: number;
  /** Application payload size in bytes (for goodput/throughput) */
  payloadBytes: number;
  /** True for data packets counted in loss/delay/conservation metrics */
  isData: boolean;
  /** True for TCP ACK packets */
  isAck: boolean;
  /** True for retransmitted TCP segments */
  isRetransmit: boolean;
  /** Unique payload sequence key to avoid double-counting retransmissions in goodput */
  seqNum: number;
  /** TCP ACK number if isAck */
  ackNum?: number;
  /** ECN Capable Transport flag */
  ect?: boolean;
  /** Congestion Experienced mark set by RED+ECN */
  ce?: boolean;
  /** ECN-Echo flag carried back in TCP ACK */
  ece?: boolean;
  /** Congestion Window Reduced flag */
  cwr?: boolean;
  /** Simulation time when originally injected (s) */
  sendTime: number;
  /** Last hop enqueue time (s) for queueing delay tracking */
  lastEnqueueTime: number;
  /** Cumulative hop delays (s) */
  totalQueueDelay: number;
  totalSerializationDelay: number;
  totalPropagationDelay: number;
  totalProcessingDelay: number;
  hopCount: number;
  /** Control-plane payload (used by RIP/OSPF in Phase 3) */
  controlPayload?: unknown;
}

export interface FlowSpec {
  id: string;
  label: string;
  srcNode: string;
  dstNode: string;
  trafficType: Exclude<TrafficType, 'control'>;
  transport: TransportKind;
  priority: Exclude<PriorityClass, 'control'>;
  /** Offered load in Mbps (CBR for UDP; peak/target burst rate for TCP) */
  rateMbps: number;
  /** Start time in simulated seconds */
  startTime: number;
  /** Optional end time in simulated seconds */
  endTime?: number;
  /** Whether enabled */
  enabled: boolean;
  /** Optional burst parameters (for LMS/web short bursts) */
  burstOnMeanSec?: number;
  burstOffMeanSec?: number;
  /** Optional fixed payload bytes per burst (for TCP short requests/responses) */
  burstBytes?: number;
}

export interface SimConfig {
  seed: number;
  /** Total simulation duration in seconds */
  durationSec: number;
  /** Warm-up seconds discarded before measuring data-plane metrics */
  warmupSec: number;
  /** ISP uplink bottleneck capacity (Mbps, 5..100) */
  ispBandwidthMbps: number;
  routingProtocol: RoutingProtocol;
  failureDetection: FailureDetectionMode;
  tcpVariant: TcpVariant;
  queueDiscipline: QueueDiscipline;
  scheduler: SchedulerType;
  /** High-class bandwidth cap as fraction of link rate (0.1..0.9, default 0.35) */
  highClassCapRatio: number;
  /** Enable background UDP flood */
  floodEnabled: boolean;
  /** Background flood rate in Mbps */
  floodRateMbps: number;
  /** Processing delay at routers in ms (0 for pure propagation+serialization tests) */
  routerProcessingDelayMs: number;
  /** Optional scheduled link failure events */
  scheduledFailures?: ScheduledLinkEvent[];
  /** Custom flows (if omitted, default department flows are generated) */
  flows?: FlowSpec[];
  /** Custom topology nodes (if omitted, default department topology is used) */
  nodes?: NodeConfig[];
  /** Custom topology links (if omitted, default department topology is used) */
  links?: LinkConfig[];
  /** Maximum number of sampled in-flight packets kept for canvas animation */
  maxVisualPackets?: number;
}

export interface ScheduledLinkEvent {
  timeSec: number;
  linkId: string;
  up: boolean;
}

export type SimEventType =
  | 'TRAFFIC_GENERATE'
  | 'PACKET_ARRIVE_NODE'
  | 'LINK_TX_COMPLETE'
  | 'LINK_STATE_CHANGE'
  | 'ROUTING_TIMER'
  | 'TCP_RTO'
  | 'TCP_PACING'
  | 'METRICS_TICK'
  | 'SIM_END';

export interface SimEvent {
  time: number;
  seq: number;
  type: SimEventType;
  data: unknown;
}

export interface LinkDirectionMetrics {
  linkId: string;
  from: string;
  to: string;
  capacityMbps: number;
  bitsTransmitted: number;
  packetsTransmitted: number;
  packetsDropped: number;
  ecnMarked: number;
  utilizationPct: number;
  currentQueuePackets: number;
  queueSizePackets: number;
  busy: boolean;
}

export interface TrafficClassMetrics {
  sent: number;
  delivered: number;
  dropped: number;
  inFlight: number;
  avgDelayMs: number;
  p95DelayMs: number;
  throughputMbps: number;
  lossPct: number;
}

export interface SimMetrics {
  simTimeSec: number;
  measurementTimeSec: number;
  warmupSec: number;
  warmupComplete: boolean;
  /** Exact conservation check over ALL data packets (incl. retransmissions) */
  conservation: {
    sent: number;
    delivered: number;
    dropped: number;
    inFlight: number;
    balanced: boolean;
  };
  /** Measured post-warmup data-plane metrics */
  packetLossPct: number;
  avgDelayMs: number;
  voiceAvgDelayMs: number;
  p95DelayMs: number;
  throughputMbps: number;
  /** null if no link failure occurred during the run */
  routingConvergenceSec: number | null;
  bottleneckUtilizationPct: number;
  bottleneckLinkId: string;
  bottleneckDirection: string;
  /** Delay breakdown (ms, averages over post-warmup delivered data packets) */
  delayBreakdownMs: {
    serialization: number;
    propagation: number;
    processing: number;
    queueing: number;
  };
  /** Totals for post-warmup window */
  windowPackets: {
    sent: number;
    delivered: number;
    dropped: number;
    inFlight: number;
    retransmits: number;
    ecnMarks: number;
  };
  byClass: Record<Exclude<TrafficType, 'control'>, TrafficClassMetrics>;
  perLink: LinkDirectionMetrics[];
}

export interface RoutingTableEntry {
  destination: string;
  nextHop: string;
  interfaceLinkId: string;
  metric: number;
  protocol: RoutingProtocol | 'connected';
  ageSec: number;
  state: 'active' | 'poisoned' | 'stale';
}

export interface LogEntry {
  id: number;
  timeSec: number;
  category: 'routing' | 'failure' | 'drop' | 'ecn' | 'qos' | 'info';
  message: string;
  nodeId?: string;
  linkId?: string;
}

export interface PacketVisual {
  id: number;
  linkId: string;
  from: string;
  to: string;
  trafficType: TrafficType;
  startTime: number;
  endTime: number;
  isAck: boolean;
  ce: boolean;
}

export interface DropBurst {
  id: number;
  nodeId: string;
  linkId: string;
  trafficType: TrafficType;
  timeSec: number;
  reason: 'droptail' | 'red' | 'no-route' | 'link-down';
}

export interface LinkSnapshot {
  id: string;
  a: string;
  b: string;
  isUp: boolean;
  bandwidthMbps: number;
  propagationDelayMs: number;
  queueSizePackets: number;
  routingCost: number;
  isBottleneck: boolean;
  isStandby: boolean;
  utilizationAB: number;
  utilizationBA: number;
  maxUtilization: number;
  queueFillAB: number;
  queueFillBA: number;
  droppedAB: number;
  droppedBA: number;
}

export interface SimSnapshot {
  simTimeSec: number;
  metrics: SimMetrics;
  links: LinkSnapshot[];
  routingTables: Record<string, RoutingTableEntry[]>;
  recentLogs: LogEntry[];
  visualPackets: PacketVisual[];
  dropBursts: DropBurst[];
  activeRoutes: Record<string, string[]>;
}
