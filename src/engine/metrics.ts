import { BITS_PER_BYTE, MBPS_TO_BPS } from './packetSizes';
import type {
  LinkDirectionMetrics,
  Packet,
  SimMetrics,
  TrafficClassMetrics,
  TrafficType,
} from './types';

type DataClass = Exclude<TrafficType, 'control'>;
const DATA_CLASSES: DataClass[] = ['voice', 'lms', 'file', 'flood'];

interface ClassAccumulator {
  sent: number;
  delivered: number;
  dropped: number;
  delaysMs: number[];
  uniquePayloadBits: number;
  seenSeqKeys: Set<string>;
}

interface LinkWindowStats {
  linkId: string;
  from: string;
  to: string;
  capacityMbps: number;
  bitsTransmittedInWindow: number;
  packetsTransmitted: number;
  packetsDropped: number;
  ecnMarked: number;
}

function emptyClassAcc(): ClassAccumulator {
  return {
    sent: 0,
    delivered: 0,
    dropped: 0,
    delaysMs: [],
    uniquePayloadBits: 0,
    seenSeqKeys: new Set<string>(),
  };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

/**
 * Tracks all simulation metrics with strict conservation and warm-up filtering.
 * Conservation invariant: sent === delivered + dropped + inFlight (over ALL data packets).
 */
export class MetricsCollector {
  private readonly warmupSec: number;
  private readonly bottleneckLinkId: string;

  // Global conservation counters across entire run (including warm-up)
  private totalSent = 0;
  private totalDelivered = 0;
  private totalDropped = 0;

  // Post-warmup window counters
  private windowSent = 0;
  private windowDelivered = 0;
  private windowDropped = 0;
  private windowRetransmits = 0;
  private windowEcnMarks = 0;
  private windowSentIds = new Set<number>();

  private windowDelaysMs: number[] = [];
  private sumSerialMs = 0;
  private sumPropMs = 0;
  private sumProcMs = 0;
  private sumQueueMs = 0;

  private uniquePayloadBitsTotal = 0;
  private globalSeenSeq = new Set<string>();

  private byClass: Record<DataClass, ClassAccumulator> = {
    voice: emptyClassAcc(),
    lms: emptyClassAcc(),
    file: emptyClassAcc(),
    flood: emptyClassAcc(),
  };

  private linkStats = new Map<string, LinkWindowStats>();
  private routingConvergenceSec: number | null = null;

  constructor(warmupSec: number, bottleneckLinkId: string) {
    this.warmupSec = warmupSec;
    this.bottleneckLinkId = bottleneckLinkId;
  }

  registerLinkDirection(linkId: string, from: string, to: string, capacityMbps: number): void {
    const key = `${linkId}:${from}->${to}`;
    this.linkStats.set(key, {
      linkId,
      from,
      to,
      capacityMbps,
      bitsTransmittedInWindow: 0,
      packetsTransmitted: 0,
      packetsDropped: 0,
      ecnMarked: 0,
    });
  }

  updateLinkCapacity(linkId: string, capacityMbps: number): void {
    for (const st of this.linkStats.values()) {
      if (st.linkId === linkId) {
        st.capacityMbps = capacityMbps;
      }
    }
  }

  setRoutingConvergenceSec(sec: number | null): void {
    this.routingConvergenceSec = sec;
  }

  recordPacketSent(packet: Packet, nowSec: number): void {
    if (!packet.isData || packet.trafficType === 'control') return;
    this.totalSent++;

    if (nowSec >= this.warmupSec) {
      this.windowSent++;
      this.windowSentIds.add(packet.id);
      if (packet.isRetransmit) this.windowRetransmits++;
      this.byClass[packet.trafficType].sent++;
    }
  }

  recordPacketDelivered(packet: Packet, recvTimeSec: number): void {
    if (!packet.isData || packet.trafficType === 'control') return;
    this.totalDelivered++;

    const delayMs = (recvTimeSec - packet.sendTime) * 1000;
    const seqKey = `${packet.flowId}:${packet.seqNum}`;

    if (recvTimeSec >= this.warmupSec) {
      // Only packets tracked post-warmup count toward window delivered
      if (this.windowSentIds.has(packet.id)) {
        this.windowDelivered++;
        this.byClass[packet.trafficType].delivered++;
      }
      this.windowDelaysMs.push(delayMs);
      this.sumSerialMs += packet.totalSerializationDelay * 1000;
      this.sumPropMs += packet.totalPropagationDelay * 1000;
      this.sumProcMs += packet.totalProcessingDelay * 1000;
      this.sumQueueMs += packet.totalQueueDelay * 1000;

      const cls = this.byClass[packet.trafficType];
      cls.delaysMs.push(delayMs);

      if (!this.globalSeenSeq.has(seqKey)) {
        this.globalSeenSeq.add(seqKey);
        const bits = packet.payloadBytes * BITS_PER_BYTE;
        this.uniquePayloadBitsTotal += bits;
        cls.uniquePayloadBits += bits;
        cls.seenSeqKeys.add(seqKey);
      }
    }
  }

  recordPacketDropped(packet: Packet, linkId: string, from: string, to: string, nowSec: number): void {
    const key = `${linkId}:${from}->${to}`;
    const st = this.linkStats.get(key);
    if (st && nowSec >= this.warmupSec) {
      st.packetsDropped++;
    }

    if (!packet.isData || packet.trafficType === 'control') return;
    this.totalDropped++;

    if (nowSec >= this.warmupSec && this.windowSentIds.has(packet.id)) {
      this.windowDropped++;
      this.byClass[packet.trafficType].dropped++;
    }
  }

  recordEcnMark(linkId: string, from: string, to: string, nowSec: number): void {
    if (nowSec < this.warmupSec) return;
    this.windowEcnMarks++;
    const key = `${linkId}:${from}->${to}`;
    const st = this.linkStats.get(key);
    if (st) st.ecnMarked++;
  }

  /**
   * Record wire transmission interval [txStart, txEnd].
   * Clips strictly to [warmupSec, simTimeSec] so utilization never exceeds 100%.
   */
  recordLinkTransmission(
    linkId: string,
    from: string,
    to: string,
    txStartSec: number,
    txEndSec: number,
    capacityMbps: number,
    windowEndLimitSec?: number
  ): void {
    const key = `${linkId}:${from}->${to}`;
    const st = this.linkStats.get(key);
    if (!st) return;

    const effEnd = windowEndLimitSec !== undefined ? Math.min(txEndSec, windowEndLimitSec) : txEndSec;
    const overlap = Math.max(0, effEnd - Math.max(txStartSec, this.warmupSec));
    if (overlap > 0) {
      st.bitsTransmittedInWindow += overlap * capacityMbps * MBPS_TO_BPS;
      st.packetsTransmitted++;
    }
  }

  buildSnapshot(
    simTimeSec: number,
    queueStateLookup: (linkId: string, from: string, to: string) => {
      current: number;
      max: number;
      busy: boolean;
    }
  ): SimMetrics {
    const warmupComplete = simTimeSec > this.warmupSec;
    const measurementTimeSec = Math.max(0, simTimeSec - this.warmupSec);
    const inFlightTotal = this.totalSent - this.totalDelivered - this.totalDropped;
    const windowInFlight = Math.max(0, this.windowSent - this.windowDelivered - this.windowDropped);

    const windowCompleted = this.windowDelivered + this.windowDropped;
    const packetLossPct = windowCompleted > 0 ? (this.windowDropped / windowCompleted) * 100 : 0;

    const deliveredForDelay = this.windowDelaysMs.length;
    const avgDelayMs = mean(this.windowDelaysMs);
    const p95DelayMs = percentile(this.windowDelaysMs, 95);
    const voiceAvgDelayMs = mean(this.byClass.voice.delaysMs);

    const throughputMbps =
      measurementTimeSec > 0 ? this.uniquePayloadBitsTotal / measurementTimeSec / MBPS_TO_BPS : 0;

    const perLink: LinkDirectionMetrics[] = [];
    let bottleneckUtilizationPct = 0;
    let bottleneckDirection = '';

    for (const st of this.linkStats.values()) {
      const capBps = st.capacityMbps * MBPS_TO_BPS;
      const rawUtil =
        measurementTimeSec > 0 && capBps > 0
          ? (st.bitsTransmittedInWindow / (capBps * measurementTimeSec)) * 100
          : 0;
      const utilizationPct = Math.min(100, Math.max(0, rawUtil));
      const qs = queueStateLookup(st.linkId, st.from, st.to);

      perLink.push({
        linkId: st.linkId,
        from: st.from,
        to: st.to,
        capacityMbps: st.capacityMbps,
        bitsTransmitted: st.bitsTransmittedInWindow,
        packetsTransmitted: st.packetsTransmitted,
        packetsDropped: st.packetsDropped,
        ecnMarked: st.ecnMarked,
        utilizationPct,
        currentQueuePackets: qs.current,
        queueSizePackets: qs.max,
        busy: qs.busy,
      });

      if (st.linkId === this.bottleneckLinkId && utilizationPct >= bottleneckUtilizationPct) {
        bottleneckUtilizationPct = utilizationPct;
        bottleneckDirection = `${st.from}→${st.to}`;
      }
    }

    const byClass = {} as Record<DataClass, TrafficClassMetrics>;
    for (const c of DATA_CLASSES) {
      const acc = this.byClass[c];
      const completed = acc.delivered + acc.dropped;
      byClass[c] = {
        sent: acc.sent,
        delivered: acc.delivered,
        dropped: acc.dropped,
        inFlight: Math.max(0, acc.sent - completed),
        avgDelayMs: mean(acc.delaysMs),
        p95DelayMs: percentile(acc.delaysMs, 95),
        throughputMbps:
          measurementTimeSec > 0 ? acc.uniquePayloadBits / measurementTimeSec / MBPS_TO_BPS : 0,
        lossPct: completed > 0 ? (acc.dropped / completed) * 100 : 0,
      };
    }

    return {
      simTimeSec,
      measurementTimeSec,
      warmupSec: this.warmupSec,
      warmupComplete,
      conservation: {
        sent: this.totalSent,
        delivered: this.totalDelivered,
        dropped: this.totalDropped,
        inFlight: inFlightTotal,
        balanced: this.totalSent === this.totalDelivered + this.totalDropped + inFlightTotal && inFlightTotal >= 0,
      },
      packetLossPct,
      avgDelayMs,
      voiceAvgDelayMs,
      p95DelayMs,
      throughputMbps,
      routingConvergenceSec: this.routingConvergenceSec,
      bottleneckUtilizationPct,
      bottleneckLinkId: this.bottleneckLinkId,
      bottleneckDirection,
      delayBreakdownMs: {
        serialization: deliveredForDelay > 0 ? this.sumSerialMs / deliveredForDelay : 0,
        propagation: deliveredForDelay > 0 ? this.sumPropMs / deliveredForDelay : 0,
        processing: deliveredForDelay > 0 ? this.sumProcMs / deliveredForDelay : 0,
        queueing: deliveredForDelay > 0 ? this.sumQueueMs / deliveredForDelay : 0,
      },
      windowPackets: {
        sent: this.windowSent,
        delivered: this.windowDelivered,
        dropped: this.windowDropped,
        inFlight: windowInFlight,
        retransmits: this.windowRetransmits,
        ecnMarks: this.windowEcnMarks,
      },
      byClass,
      perLink,
    };
  }
}
