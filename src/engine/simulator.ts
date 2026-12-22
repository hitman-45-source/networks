import { EventQueue } from './eventQueue';
import { MetricsCollector } from './metrics';
import { PACKET_SIZE, serializationDelaySec } from './packetSizes';
import { LinkQueue } from './queue';
import { SeededRng } from './rng';
import { RoutingManager, type RoutingTimerData } from './routing/manager';
import { createDefaultLinks, createDefaultNodes, getEffectiveLinkCost } from './topology';
import { createDefaultFlows, getPacketSizesForTraffic, packetIntervalSec } from './traffic';
import { TcpFlowController } from './transport/tcpBase';
import { TcpCubic } from './transport/tcpCubic';
import { TcpReno } from './transport/tcpReno';
import type {
  DropBurst,
  FlowSpec,
  LinkConfig,
  LinkSnapshot,
  LogEntry,
  NodeConfig,
  Packet,
  PacketVisual,
  SimConfig,
  SimEvent,
  SimMetrics,
  SimSnapshot,
} from './types';

interface LinkDirectionState {
  linkId: string;
  from: string;
  to: string;
  queue: LinkQueue;
  busy: boolean;
  txStartTime: number;
  txEndTime: number;
  currentPacket: Packet | null;
  droppedTotal: number;
}

interface TrafficGenState {
  flow: FlowSpec;
  nextSeq: number;
  burstActive: boolean;
  burstRemainingBytes: number;
}

const MAX_LOG_ENTRIES = 160;
const MAX_DROP_BURSTS = 40;

/**
 * Pure TypeScript discrete-event packet-level network simulator.
 * Phase 2: Events, full-duplex links, all 4 delays, DropTail/FIFO queues, traffic generation,
 * exact metrics conservation, deterministic seeded PRNG.
 * Phase 3 plugs in RIP/OSPF control plane; Phase 4 plugs in TCP Reno/CUBIC, RED/ECN, Priority QoS.
 */
export class Simulator {
  public readonly config: SimConfig;
  protected readonly rng: SeededRng;
  protected readonly events = new EventQueue();
  protected readonly nodes = new Map<string, NodeConfig>();
  protected readonly links = new Map<string, LinkConfig>();
  protected readonly adjacency = new Map<string, Array<{ linkId: string; neighbor: string }>>();
  protected readonly directions = new Map<string, LinkDirectionState>();
  protected readonly metrics: MetricsCollector;

  protected simTimeSec = 0;
  private nextPacketId = 1;
  private nextLogId = 1;
  private nextBurstId = 1;
  private logs: LogEntry[] = [];
  private visualPackets: PacketVisual[] = [];
  private dropBursts: DropBurst[] = [];
  private readonly maxVisualPackets: number;
  private ended = false;
  private deliveredPacketsCallback?: (packet: Packet, recvTimeSec: number) => void;

  // Packet-driven RIP / OSPF control-plane routing manager
  protected readonly routing: RoutingManager;
  // Per-flow closed-loop TCP Reno / CUBIC controllers
  private readonly tcpFlows = new Map<string, TcpFlowController>();

  constructor(config: SimConfig) {
    this.config = { ...config };
    this.rng = new SeededRng(config.seed);
    this.maxVisualPackets = config.maxVisualPackets ?? 140;

    const nodes = config.nodes ?? createDefaultNodes(config.routerProcessingDelayMs);
    const links = config.links ?? createDefaultLinks(config.ispBandwidthMbps);

    for (const n of nodes) {
      this.nodes.set(n.id, { ...n });
      this.adjacency.set(n.id, []);
    }

    const bottleneckLink = links.find((l) => l.isBottleneck) ?? links[0];
    this.metrics = new MetricsCollector(config.warmupSec, bottleneckLink?.id ?? '');

    for (const l of links) {
      const linkCopy: LinkConfig = { ...l };
      this.links.set(linkCopy.id, linkCopy);
      this.adjacency.get(linkCopy.a)?.push({ linkId: linkCopy.id, neighbor: linkCopy.b });
      this.adjacency.get(linkCopy.b)?.push({ linkId: linkCopy.id, neighbor: linkCopy.a });

      this.initDirection(linkCopy, linkCopy.a, linkCopy.b);
      this.initDirection(linkCopy, linkCopy.b, linkCopy.a);
    }

    this.routing = new RoutingManager({
      nodes: this.nodes,
      links: this.links,
      adjacency: this.adjacency,
      protocol: this.config.routingProtocol,
      failureDetection: this.config.failureDetection,
      sendControlPacket: (srcRouter, dstRouter, linkId, sizeBytes, payload) => {
        this.sendDirectControlPacket(srcRouter, dstRouter, linkId, sizeBytes, payload);
      },
      scheduleRoutingTimer: (timeSec, data) => {
        if (timeSec < this.config.durationSec) {
          this.events.push(timeSec, 'ROUTING_TIMER', data);
        }
      },
      logRouting: (category, message, nodeId, linkId) => {
        this.addLog(category, message, nodeId, linkId);
      },
      setConvergenceTime: (sec) => {
        this.metrics.setRoutingConvergenceSec(sec);
      },
    });
    this.routing.initialize(this.config.durationSec);
    this.scheduleInitialEvents();
  }

  get currentTimeSec(): number {
    return this.simTimeSec;
  }

  get isFinished(): boolean {
    return this.ended || this.simTimeSec >= this.config.durationSec;
  }

  onPacketDelivered(cb: (packet: Packet, recvTimeSec: number) => void): void {
    this.deliveredPacketsCallback = cb;
  }

  private initDirection(link: LinkConfig, from: string, to: string): void {
    const key = this.dirKey(link.id, from, to);
    this.directions.set(key, {
      linkId: link.id,
      from,
      to,
      queue: new LinkQueue({
        maxPackets: link.queueSizePackets,
        discipline: this.config.queueDiscipline,
        scheduler: this.config.scheduler,
        highClassCapRatio: this.config.highClassCapRatio,
      }),
      busy: false,
      txStartTime: 0,
      txEndTime: 0,
      currentPacket: null,
      droppedTotal: 0,
    });
    this.metrics.registerLinkDirection(link.id, from, to, link.bandwidthMbps);
  }

  protected dirKey(linkId: string, from: string, to: string): string {
    return `${linkId}:${from}->${to}`;
  }

  protected addLog(
    category: LogEntry['category'],
    message: string,
    nodeId?: string,
    linkId?: string
  ): void {
    this.logs.push({
      id: this.nextLogId++,
      timeSec: this.simTimeSec,
      category,
      message,
      nodeId,
      linkId,
    });
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_ENTRIES);
    }
  }

  private recordDropBurst(
    nodeId: string,
    linkId: string,
    trafficType: Packet['trafficType'],
    reason: DropBurst['reason']
  ): void {
    this.dropBursts.push({
      id: this.nextBurstId++,
      nodeId,
      linkId,
      trafficType,
      timeSec: this.simTimeSec,
      reason,
    });
    if (this.dropBursts.length > MAX_DROP_BURSTS) {
      this.dropBursts.splice(0, this.dropBursts.length - MAX_DROP_BURSTS);
    }
  }

  protected scheduleInitialEvents(): void {
    const flows = this.config.flows ?? createDefaultFlows(this.config.floodEnabled, this.config.floodRateMbps);
    const ecnEnabled = this.config.queueDiscipline === 'red-ecn';

    for (const flow of flows) {
      if (!flow.enabled || flow.rateMbps <= 0) continue;
      if (flow.transport === 'tcp') {
        const algo = this.config.tcpVariant === 'cubic' ? new TcpCubic() : new TcpReno();
        const ctrl = new TcpFlowController(
          { ...flow },
          algo,
          ecnEnabled,
          {
            sendDataSegment: (seg) => {
              this.injectPacket({
                flowId: seg.flow.id,
                srcNode: seg.flow.srcNode,
                dstNode: seg.flow.dstNode,
                trafficType: seg.flow.trafficType,
                priority: seg.flow.priority,
                transport: 'tcp',
                sizeBytes: seg.sizeBytes,
                payloadBytes: seg.payloadBytes,
                seqNum: seg.seqNum,
                isData: true,
                isRetransmit: seg.isRetransmit,
                ect: seg.ect,
                cwr: seg.cwr,
              });
            },
            sendAckPacket: (ack) => {
              this.injectPacket({
                flowId: ack.flow.id,
                srcNode: ack.srcNode,
                dstNode: ack.dstNode,
                trafficType: ack.flow.trafficType,
                priority: ack.flow.priority,
                transport: 'tcp',
                sizeBytes: PACKET_SIZE.ACK_BYTES,
                payloadBytes: 0,
                seqNum: ack.ackNum,
                ackNum: ack.ackNum,
                isData: false,
                isAck: true,
                ece: ack.ece,
              });
            },
            scheduleRtoTimer: (timeSec, flowId, token) => {
              if (timeSec < this.config.durationSec) {
                this.events.push(timeSec, 'TCP_RTO', { flowId, token });
              }
            },
            scheduleNextBurst: (timeSec, flowId) => {
              if (timeSec < this.config.durationSec) {
                this.events.push(timeSec, 'TCP_PACING', { flowId });
              }
            },
            logEvent: (category, message, nodeId) => {
              this.addLog(category, message, nodeId);
            },
          },
          this.rng
        );
        this.tcpFlows.set(flow.id, ctrl);
        this.events.push(flow.startTime, 'TCP_PACING', { flowId: flow.id, initial: true });
      } else {
        const state: TrafficGenState = {
          flow: { ...flow },
          nextSeq: 1,
          burstActive: true,
          burstRemainingBytes: flow.burstBytes ?? 0,
        };
        this.events.push(flow.startTime, 'TRAFFIC_GENERATE', state);
      }
    }

    if (this.config.scheduledFailures) {
      for (const evt of this.config.scheduledFailures) {
        this.events.push(evt.timeSec, 'LINK_STATE_CHANGE', {
          linkId: evt.linkId,
          up: evt.up,
        });
      }
    }

    this.events.push(this.config.durationSec, 'SIM_END', null);
  }

  /**
   * Inject a single packet directly at `srcNode` (useful for unit tests and control plane).
   */
  injectPacket(opts: {
    flowId: string;
    srcNode: string;
    dstNode: string;
    trafficType: Packet['trafficType'];
    priority: Packet['priority'];
    transport: Packet['transport'];
    sizeBytes?: number;
    payloadBytes?: number;
    seqNum?: number;
    ackNum?: number;
    isData?: boolean;
    isAck?: boolean;
    isRetransmit?: boolean;
    ect?: boolean;
    ce?: boolean;
    ece?: boolean;
    cwr?: boolean;
    controlPayload?: unknown;
  }): Packet {
    const sizeBytes = opts.sizeBytes ?? PACKET_SIZE.DATA_TOTAL_BYTES;
    const payloadBytes = opts.payloadBytes ?? PACKET_SIZE.DATA_PAYLOAD_BYTES;
    const isData = opts.isData ?? (opts.trafficType !== 'control' && !opts.isAck);

    const packet: Packet = {
      id: this.nextPacketId++,
      flowId: opts.flowId,
      srcNode: opts.srcNode,
      dstNode: opts.dstNode,
      trafficType: opts.trafficType,
      priority: opts.priority,
      transport: opts.transport,
      sizeBytes,
      payloadBytes,
      isData,
      isAck: opts.isAck ?? false,
      isRetransmit: opts.isRetransmit ?? false,
      seqNum: opts.seqNum ?? 1,
      ackNum: opts.ackNum,
      ect: opts.ect,
      ce: opts.ce,
      ece: opts.ece,
      cwr: opts.cwr,
      sendTime: this.simTimeSec,
      lastEnqueueTime: this.simTimeSec,
      totalQueueDelay: 0,
      totalSerializationDelay: 0,
      totalPropagationDelay: 0,
      totalProcessingDelay: 0,
      hopCount: 0,
      controlPayload: opts.controlPayload,
    };

    if (packet.isData) {
      this.metrics.recordPacketSent(packet, this.simTimeSec);
    }

    // Immediate arrival at source node to undergo processing + egress lookup
    this.events.push(this.simTimeSec, 'PACKET_ARRIVE_NODE', {
      nodeId: opts.srcNode,
      packet,
      incomingLinkId: '',
    });
    return packet;
  }

  /**
   * Send a control-plane packet (RIP update / OSPF Hello / OSPF LSA) directly
   * to an adjacent router across `linkId`, traversing real queues & link delays.
   */
  private sendDirectControlPacket(
    srcRouter: string,
    dstRouter: string,
    linkId: string,
    sizeBytes: number,
    payload: unknown
  ): void {
    const link = this.links.get(linkId);
    if (!link || !link.isUp) return;

    const packet: Packet = {
      id: this.nextPacketId++,
      flowId: `CTRL_${this.config.routingProtocol.toUpperCase()}`,
      srcNode: srcRouter,
      dstNode: dstRouter,
      trafficType: 'control',
      priority: 'control',
      transport: 'udp',
      sizeBytes,
      payloadBytes: 0,
      isData: false,
      isAck: false,
      isRetransmit: false,
      seqNum: this.nextPacketId,
      sendTime: this.simTimeSec,
      lastEnqueueTime: this.simTimeSec,
      totalQueueDelay: 0,
      totalSerializationDelay: 0,
      totalPropagationDelay: 0,
      totalProcessingDelay: 0,
      hopCount: 1,
      controlPayload: payload,
    };

    const srcNode = this.nodes.get(srcRouter);
    const procSec = (srcNode?.processingDelayMs ?? 0) / 1000;
    packet.totalProcessingDelay += procSec;
    const readyTime = this.simTimeSec + procSec;
    packet.lastEnqueueTime = readyTime;

    const dir = this.directions.get(this.dirKey(linkId, srcRouter, dstRouter));
    if (!dir) return;

    const res = dir.queue.enqueue(packet, readyTime, this.rng);
    if (!res.accepted) return;

    if (!dir.busy) {
      this.startNextTransmission(dir, readyTime);
    }
  }

  /**
   * Run simulation until `targetTimeSec` (inclusive), advancing purely in discrete-event order.
   * Playback speed in the UI only controls what `targetTimeSec` is passed per frame — never the math.
   */
  advanceTo(targetTimeSec: number): void {
    const clampedTarget = Math.min(targetTimeSec, this.config.durationSec);
    while (!this.ended) {
      const next = this.events.peek();
      if (!next || next.time > clampedTarget) {
        break;
      }
      this.events.pop();
      this.simTimeSec = next.time;
      this.handleEvent(next);
    }

    if (!this.ended && this.simTimeSec < clampedTarget) {
      this.simTimeSec = clampedTarget;
    }

    this.pruneVisuals();
  }

  /** Run the entire simulation to `config.durationSec` and return final metrics. */
  runToCompletion(): SimMetrics {
    this.advanceTo(this.config.durationSec);
    return this.getMetrics();
  }

  /** Toggle a link up or down immediately at current `simTimeSec`. */
  setLinkState(linkId: string, up: boolean): void {
    const link = this.links.get(linkId);
    if (!link || link.isUp === up) return;
    link.isUp = up;

    if (!up) {
      // Flush packets sitting in either direction queue (counted as dropped)
      for (const [from, to] of [
        [link.a, link.b],
        [link.b, link.a],
      ]) {
        const dir = this.directions.get(this.dirKey(link.id, from, to));
        if (!dir) continue;
        if (dir.currentPacket) {
          this.dropPacket(dir.currentPacket, link.id, from, to, 'link-down');
          dir.droppedTotal++;
          dir.currentPacket = null;
          dir.busy = false;
        }
        const flushed = dir.queue.clear();
        for (const p of flushed) {
          this.dropPacket(p, link.id, from, to, 'link-down');
          dir.droppedTotal++;
        }
      }
      this.addLog('failure', `Link ${link.id} (${link.a} ↔ ${link.b}) FAILED`, undefined, link.id);
    } else {
      this.addLog('routing', `Link ${link.id} (${link.a} ↔ ${link.b}) RESTORED`, undefined, link.id);
    }

    this.routing.handleLinkStateChange(link, up, this.simTimeSec);
  }

  /** Edit a link's parameters live (from Design/Inspector panel). */
  updateLinkParams(
    linkId: string,
    patch: Partial<Pick<LinkConfig, 'bandwidthMbps' | 'propagationDelayMs' | 'queueSizePackets' | 'routingCost'>>
  ): void {
    const link = this.links.get(linkId);
    if (!link) return;
    if (patch.bandwidthMbps !== undefined && patch.bandwidthMbps > 0) {
      link.bandwidthMbps = patch.bandwidthMbps;
      this.metrics.updateLinkCapacity(linkId, patch.bandwidthMbps);
    }
    if (patch.propagationDelayMs !== undefined && patch.propagationDelayMs >= 0) {
      link.propagationDelayMs = patch.propagationDelayMs;
    }
    if (patch.queueSizePackets !== undefined && patch.queueSizePackets >= 1) {
      link.queueSizePackets = patch.queueSizePackets;
      this.directions.get(this.dirKey(link.id, link.a, link.b))?.queue.setMaxPackets(patch.queueSizePackets);
      this.directions.get(this.dirKey(link.id, link.b, link.a))?.queue.setMaxPackets(patch.queueSizePackets);
    }
    if (patch.routingCost !== undefined) {
      link.routingCost = patch.routingCost;
    }
    this.routing.handleLinkParamsChanged(link, this.simTimeSec);
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case 'TRAFFIC_GENERATE':
        this.handleTrafficGenerate(event.data as TrafficGenState);
        break;
      case 'PACKET_ARRIVE_NODE': {
        const { nodeId, packet, incomingLinkId } = event.data as {
          nodeId: string;
          packet: Packet;
          incomingLinkId?: string;
        };
        this.handlePacketArriveNode(nodeId, packet, incomingLinkId ?? '');
        break;
      }
      case 'LINK_TX_COMPLETE': {
        const { dirKey, packetId } = event.data as { dirKey: string; packetId: number };
        this.handleLinkTxComplete(dirKey, packetId);
        break;
      }
      case 'LINK_STATE_CHANGE': {
        const { linkId, up } = event.data as { linkId: string; up: boolean };
        this.setLinkState(linkId, up);
        break;
      }
      case 'ROUTING_TIMER': {
        this.routing.handleTimer(event.data as RoutingTimerData, this.simTimeSec, this.config.durationSec);
        break;
      }
      case 'TCP_RTO': {
        const { flowId, token } = event.data as { flowId: string; token: number };
        this.tcpFlows.get(flowId)?.onRtoTimeout(token, this.simTimeSec);
        break;
      }
      case 'TCP_PACING': {
        const { flowId, initial } = event.data as { flowId: string; initial?: boolean };
        const ctrl = this.tcpFlows.get(flowId);
        if (!ctrl) break;
        if (initial) {
          ctrl.start(this.simTimeSec);
        } else {
          ctrl.startNextBurst(this.simTimeSec);
        }
        break;
      }
      case 'SIM_END':
        this.ended = true;
        break;
      default:
        break;
    }
  }

  private handleTrafficGenerate(state: TrafficGenState): void {
    const { flow } = state;
    if (!flow.enabled) return;
    if (flow.endTime !== undefined && this.simTimeSec > flow.endTime) return;

    // Handle on/off bursts (for LMS / web browsing)
    if (flow.burstOnMeanSec && flow.burstOffMeanSec && flow.burstBytes) {
      if (!state.burstActive) {
        state.burstActive = true;
        state.burstRemainingBytes = flow.burstBytes;
      }
    }

    const sizes = getPacketSizesForTraffic(flow.trafficType);
    this.injectPacket({
      flowId: flow.id,
      srcNode: flow.srcNode,
      dstNode: flow.dstNode,
      trafficType: flow.trafficType,
      priority: flow.priority,
      transport: flow.transport,
      sizeBytes: sizes.totalBytes,
      payloadBytes: sizes.payloadBytes,
      seqNum: state.nextSeq++,
      isData: true,
    });

    // Schedule next packet
    let nextTime = this.simTimeSec + packetIntervalSec(flow.rateMbps, sizes.totalBytes);
    if (flow.burstOnMeanSec && flow.burstOffMeanSec && flow.burstBytes) {
      state.burstRemainingBytes -= sizes.payloadBytes;
      if (state.burstRemainingBytes <= 0) {
        state.burstActive = false;
        nextTime = this.simTimeSec + this.rng.exponential(flow.burstOffMeanSec);
      }
    }

    if (nextTime < this.config.durationSec && (flow.endTime === undefined || nextTime <= flow.endTime)) {
      this.events.push(nextTime, 'TRAFFIC_GENERATE', state);
    }
  }

  private handlePacketArriveNode(nodeId: string, packet: Packet, incomingLinkId: string): void {
    if (nodeId === packet.dstNode) {
      if (packet.trafficType === 'control') {
        this.routing.receiveControlPacket(nodeId, packet, incomingLinkId, this.simTimeSec);
        return;
      }
      if (packet.transport === 'tcp') {
        const ctrl = this.tcpFlows.get(packet.flowId);
        if (packet.isAck) {
          ctrl?.onAckReceived(packet, this.simTimeSec);
          return;
        }
        if (packet.isData) {
          this.metrics.recordPacketDelivered(packet, this.simTimeSec);
          ctrl?.onDataReceived(packet);
          this.deliveredPacketsCallback?.(packet, this.simTimeSec);
          return;
        }
      }
      if (packet.isData) {
        this.metrics.recordPacketDelivered(packet, this.simTimeSec);
      }
      this.deliveredPacketsCallback?.(packet, this.simTimeSec);
      return;
    }

    const node = this.nodes.get(nodeId);
    if (!node) {
      this.dropPacket(packet, '', nodeId, nodeId, 'no-route');
      return;
    }

    // Apply processing delay at this node
    const procSec = node.processingDelayMs / 1000;
    packet.totalProcessingDelay += procSec;
    packet.hopCount++;

    const route = this.lookupNextHop(nodeId, packet.dstNode);
    if (!route) {
      this.dropPacket(packet, '', nodeId, nodeId, 'no-route');
      return;
    }

    const link = this.links.get(route.linkId);
    if (!link || !link.isUp) {
      this.dropPacket(packet, route.linkId, nodeId, route.nextHop, 'link-down');
      return;
    }

    const dir = this.directions.get(this.dirKey(link.id, nodeId, route.nextHop));
    if (!dir) {
      this.dropPacket(packet, link.id, nodeId, route.nextHop, 'no-route');
      return;
    }

    const readyTime = this.simTimeSec + procSec;
    packet.lastEnqueueTime = readyTime;

    const result = dir.queue.enqueue(packet, readyTime, this.rng);
    if (!result.accepted) {
      dir.droppedTotal++;
      this.dropPacket(packet, link.id, nodeId, route.nextHop, result.droppedReason ?? 'droptail');
      return;
    }

    if (result.ecnMarked) {
      packet.ce = true;
      this.metrics.recordEcnMark(link.id, nodeId, route.nextHop, this.simTimeSec);
    }

    if (!dir.busy) {
      this.startNextTransmission(dir, readyTime);
    }
  }

  private startNextTransmission(dir: LinkDirectionState, startTimeSec: number): void {
    const link = this.links.get(dir.linkId);
    if (!link || !link.isUp) return;

    const capacityBps = link.bandwidthMbps * 1_000_000;
    const packet = dir.queue.dequeue(startTimeSec, capacityBps);
    if (!packet) {
      dir.busy = false;
      dir.currentPacket = null;
      return;
    }

    const queueDelay = Math.max(0, startTimeSec - packet.lastEnqueueTime);
    packet.totalQueueDelay += queueDelay;

    const serDelay = serializationDelaySec(packet.sizeBytes, link.bandwidthMbps);
    packet.totalSerializationDelay += serDelay;

    const txEnd = startTimeSec + serDelay;
    dir.busy = true;
    dir.txStartTime = startTimeSec;
    dir.txEndTime = txEnd;
    dir.currentPacket = packet;

    // Record exact wire occupancy clipped strictly to [warmupSec, durationSec]
    this.metrics.recordLinkTransmission(
      link.id,
      dir.from,
      dir.to,
      startTimeSec,
      txEnd,
      link.bandwidthMbps,
      this.config.durationSec
    );

    if (this.visualPackets.length < this.maxVisualPackets) {
      this.visualPackets.push({
        id: packet.id,
        linkId: link.id,
        from: dir.from,
        to: dir.to,
        trafficType: packet.trafficType,
        startTime: startTimeSec,
        endTime: txEnd + link.propagationDelayMs / 1000,
        isAck: packet.isAck,
        ce: Boolean(packet.ce),
      });
    }

    this.events.push(txEnd, 'LINK_TX_COMPLETE', {
      dirKey: this.dirKey(link.id, dir.from, dir.to),
      packetId: packet.id,
    });
  }

  private handleLinkTxComplete(dirKey: string, packetId: number): void {
    const dir = this.directions.get(dirKey);
    if (!dir || !dir.currentPacket || dir.currentPacket.id !== packetId) {
      // Stale event from a link that failed mid-transmission
      return;
    }

    const link = this.links.get(dir.linkId);
    const packet = dir.currentPacket;
    dir.currentPacket = null;
    dir.busy = false;

    if (link && link.isUp) {
      const propSec = link.propagationDelayMs / 1000;
      packet.totalPropagationDelay += propSec;
      this.events.push(this.simTimeSec + propSec, 'PACKET_ARRIVE_NODE', {
        nodeId: dir.to,
        packet,
        incomingLinkId: dir.linkId,
      });

      // Immediately start transmitting next queued packet if any
      if (!dir.queue.isEmpty()) {
        this.startNextTransmission(dir, this.simTimeSec);
      }
    } else {
      this.dropPacket(packet, dir.linkId, dir.from, dir.to, 'link-down');
      dir.droppedTotal++;
    }
  }

  private dropPacket(
    packet: Packet,
    linkId: string,
    from: string,
    to: string,
    reason: DropBurst['reason']
  ): void {
    this.metrics.recordPacketDropped(packet, linkId, from, to, this.simTimeSec);
    this.recordDropBurst(from, linkId, packet.trafficType, reason);
  }

  /**
   * L2 switch forwarding (strictly active/standby uplink — NO routing protocol).
   * Server / Internet endpoints forward to their directly attached gateway router.
   * L3 routers forward STRICTLY from their own RIP/OSPF routing table (built only from received messages).
   */
  protected lookupNextHop(currentNodeId: string, dstNodeId: string): { nextHop: string; linkId: string } | null {
    const node = this.nodes.get(currentNodeId);
    if (!node) return null;

    const adj = this.adjacency.get(currentNodeId) ?? [];

    // L2 Switch: forward strictly to primary uplink, failing over to standby if primary is down
    if (node.kind === 'switch') {
      if (node.primaryUplink) {
        const primary = adj.find((e) => e.neighbor === node.primaryUplink && this.links.get(e.linkId)?.isUp);
        if (primary) return { nextHop: primary.neighbor, linkId: primary.linkId };
      }
      if (node.standbyUplink) {
        const standby = adj.find((e) => e.neighbor === node.standbyUplink && this.links.get(e.linkId)?.isUp);
        if (standby) return { nextHop: standby.neighbor, linkId: standby.linkId };
      }
      return null;
    }

    // End hosts / servers (LMS_SRV, INET): default gateway link
    if (node.kind === 'server' || node.kind === 'internet') {
      const gw = adj.find((e) => this.links.get(e.linkId)?.isUp);
      return gw ? { nextHop: gw.neighbor, linkId: gw.linkId } : null;
    }

    // L3 Router / ISP: STRICTLY consult router's own RIP/OSPF table (no oracle!)
    return this.routing.lookupNextHop(currentNodeId, dstNodeId);
  }

  private pruneVisuals(): void {
    this.visualPackets = this.visualPackets.filter((vp) => vp.endTime >= this.simTimeSec - 0.05);
    this.dropBursts = this.dropBursts.filter((db) => this.simTimeSec - db.timeSec <= 0.8);
  }

  getMetrics(): SimMetrics {
    return this.metrics.buildSnapshot(this.simTimeSec, (linkId, from, to) => {
      const dir = this.directions.get(this.dirKey(linkId, from, to));
      if (!dir) return { current: 0, max: 0, busy: false };
      return {
        current: dir.queue.dataLength,
        max: dir.queue.maxPackets,
        busy: dir.busy,
      };
    });
  }

  getSnapshot(): SimSnapshot {
    const metrics = this.getMetrics();
    const utilMap = new Map<string, number>();
    for (const pm of metrics.perLink) {
      utilMap.set(this.dirKey(pm.linkId, pm.from, pm.to), pm.utilizationPct);
    }

    const links: LinkSnapshot[] = [];
    for (const l of this.links.values()) {
      const dirAB = this.directions.get(this.dirKey(l.id, l.a, l.b));
      const dirBA = this.directions.get(this.dirKey(l.id, l.b, l.a));
      const utilAB = utilMap.get(this.dirKey(l.id, l.a, l.b)) ?? 0;
      const utilBA = utilMap.get(this.dirKey(l.id, l.b, l.a)) ?? 0;
      links.push({
        id: l.id,
        a: l.a,
        b: l.b,
        isUp: l.isUp,
        bandwidthMbps: l.bandwidthMbps,
        propagationDelayMs: l.propagationDelayMs,
        queueSizePackets: l.queueSizePackets,
        routingCost: getEffectiveLinkCost(l),
        isBottleneck: Boolean(l.isBottleneck),
        isStandby: Boolean(l.isStandby),
        utilizationAB: utilAB,
        utilizationBA: utilBA,
        maxUtilization: Math.max(utilAB, utilBA),
        queueFillAB: dirAB ? dirAB.queue.dataLength / Math.max(1, dirAB.queue.maxPackets) : 0,
        queueFillBA: dirBA ? dirBA.queue.dataLength / Math.max(1, dirBA.queue.maxPackets) : 0,
        droppedAB: dirAB?.droppedTotal ?? 0,
        droppedBA: dirBA?.droppedTotal ?? 0,
      });
    }

    const routingTables = this.routing.getDisplayTables(this.simTimeSec);

    return {
      simTimeSec: this.simTimeSec,
      metrics,
      links,
      routingTables,
      recentLogs: this.logs.slice(-50),
      visualPackets: [...this.visualPackets],
      dropBursts: [...this.dropBursts],
      activeRoutes: {},
    };
  }
}
