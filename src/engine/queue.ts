import { BITS_PER_BYTE } from './packetSizes';
import type { SeededRng } from './rng';
import type { Packet, QueueDiscipline, SchedulerType } from './types';

export interface EnqueueResult {
  accepted: boolean;
  droppedReason?: 'droptail' | 'red';
  ecnMarked: boolean;
}

export interface QueueOptions {
  maxPackets: number;
  discipline: QueueDiscipline;
  scheduler: SchedulerType;
  /** Fraction of link capacity reserved as ceiling for high priority class (0.1..0.9) */
  highClassCapRatio: number;
}

/** RED tuning constants (documented in README for academic clarity) */
const RED_WQ = 0.08;
const RED_MAX_P = 0.15;
const RED_MIN_TH_RATIO = 0.25;
const RED_MAX_TH_RATIO = 0.75;

/** Anti-starvation ratio between Medium (LMS) and Low (File/Flood) queues */
const MED_WRR_QUOTA = 3;
const LOW_WRR_QUOTA = 1;

/**
 * Per-direction egress queue on a link supporting:
 * - Queue disciplines: DropTail, RED, RED with ECN
 * - Schedulers: FIFO, Priority QoS (high-class token-bucket cap + med/low WRR)
 */
export class LinkQueue {
  private readonly options: QueueOptions;
  private fifoBuffer: Packet[] = [];
  private controlBuffer: Packet[] = [];
  private highBuffer: Packet[] = [];
  private medBuffer: Packet[] = [];
  private lowBuffer: Packet[] = [];

  /** EWMA average queue occupancy for RED */
  private avgQueueLen = 0;

  /** High-class token bucket state (bits) for anti-starvation ceiling */
  private highTokensBits = 24_000;
  private lastTokenRefillSec = 0;

  /** Weighted round-robin deficit counter between Medium and Low */
  private medServedStreak = 0;
  private lowServedStreak = 0;

  constructor(options: QueueOptions) {
    this.options = { ...options };
  }

  get discipline(): QueueDiscipline {
    return this.options.discipline;
  }

  get scheduler(): SchedulerType {
    return this.options.scheduler;
  }

  get maxPackets(): number {
    return this.options.maxPackets;
  }

  get ewmaQueueLen(): number {
    return this.avgQueueLen;
  }

  setMaxPackets(maxPackets: number): void {
    this.options.maxPackets = Math.max(1, maxPackets);
  }

  get length(): number {
    if (this.options.scheduler === 'priority-qos') {
      return (
        this.controlBuffer.length +
        this.highBuffer.length +
        this.medBuffer.length +
        this.lowBuffer.length
      );
    }
    return this.controlBuffer.length + this.fifoBuffer.length;
  }

  get dataLength(): number {
    if (this.options.scheduler === 'priority-qos') {
      return this.highBuffer.length + this.medBuffer.length + this.lowBuffer.length;
    }
    return this.fifoBuffer.length;
  }

  isEmpty(): boolean {
    return this.length === 0;
  }

  clear(): Packet[] {
    const flushed = [
      ...this.controlBuffer,
      ...this.fifoBuffer,
      ...this.highBuffer,
      ...this.medBuffer,
      ...this.lowBuffer,
    ];
    this.controlBuffer = [];
    this.fifoBuffer = [];
    this.highBuffer = [];
    this.medBuffer = [];
    this.lowBuffer = [];
    this.avgQueueLen = 0;
    return flushed;
  }

  /**
   * Compute RED drop/mark probability based on EWMA queue length.
   */
  private computeRedProbability(currentDataLen: number): number {
    this.avgQueueLen = (1 - RED_WQ) * this.avgQueueLen + RED_WQ * currentDataLen;
    const minTh = Math.max(2, Math.floor(this.options.maxPackets * RED_MIN_TH_RATIO));
    const maxTh = Math.max(minTh + 2, Math.floor(this.options.maxPackets * RED_MAX_TH_RATIO));

    if (this.avgQueueLen < minTh) return 0;
    if (this.avgQueueLen >= maxTh) return 1;
    return RED_MAX_P * ((this.avgQueueLen - minTh) / (maxTh - minTh));
  }

  /**
   * Enqueue a packet with DropTail, RED, or RED+ECN admission control.
   * Control-plane packets (RIP/OSPF) bypass the data drop limit.
   */
  enqueue(packet: Packet, _nowSec: number, rng: SeededRng): EnqueueResult {
    if (packet.priority === 'control') {
      this.controlBuffer.push(packet);
      return { accepted: true, ecnMarked: false };
    }

    const curLen = this.dataLength;

    // Hard physical queue capacity always drops
    if (curLen >= this.options.maxPackets) {
      if (this.options.discipline !== 'droptail') {
        this.computeRedProbability(curLen);
      }
      return { accepted: false, droppedReason: 'droptail', ecnMarked: false };
    }

    let ecnMarked = false;

    if (this.options.discipline === 'red' || this.options.discipline === 'red-ecn') {
      const prob = this.computeRedProbability(curLen);
      if (prob > 0 && rng.next() < prob) {
        if (this.options.discipline === 'red-ecn' && packet.ect) {
          // ECN-capable TCP packet: mark Congestion Experienced instead of dropping
          ecnMarked = true;
        } else {
          return { accepted: false, droppedReason: 'red', ecnMarked: false };
        }
      }
    }

    if (this.options.scheduler === 'priority-qos') {
      if (packet.priority === 'high') {
        this.highBuffer.push(packet);
      } else if (packet.priority === 'medium') {
        this.medBuffer.push(packet);
      } else {
        this.lowBuffer.push(packet);
      }
    } else {
      this.fifoBuffer.push(packet);
    }

    return { accepted: true, ecnMarked };
  }

  private refillHighTokens(nowSec: number, capacityBps: number): void {
    const dt = Math.max(0, nowSec - this.lastTokenRefillSec);
    this.lastTokenRefillSec = nowSec;
    const capRatio = Math.min(0.95, Math.max(0.05, this.options.highClassCapRatio));
    const maxBurstBits = 24_000; // ~2 x 1500 B burst allowance
    this.highTokensBits = Math.min(maxBurstBits, this.highTokensBits + dt * capacityBps * capRatio);
  }

  /**
   * Dequeue the next packet for wire transmission.
   * - Control packets transmit first.
   * - Priority QoS serves High first up to `highClassCapRatio` when other classes are waiting,
   *   then alternates Medium (weight 3) and Low (weight 1) so no class is starved.
   */
  dequeue(nowSec: number, capacityBps: number): Packet | undefined {
    if (this.controlBuffer.length > 0) {
      return this.controlBuffer.shift();
    }

    if (this.options.scheduler !== 'priority-qos') {
      return this.fifoBuffer.shift();
    }

    this.refillHighTokens(nowSec, capacityBps);

    const hasHigh = this.highBuffer.length > 0;
    const hasMed = this.medBuffer.length > 0;
    const hasLow = this.lowBuffer.length > 0;
    const hasOther = hasMed || hasLow;

    if (hasHigh) {
      const nextHigh = this.highBuffer[0];
      const costBits = nextHigh.sizeBytes * BITS_PER_BYTE;
      // Work-conserving: High can send if within its cap OR if Med/Low have nothing queued
      if (this.highTokensBits >= costBits || !hasOther) {
        this.highTokensBits = Math.max(0, this.highTokensBits - costBits);
        return this.highBuffer.shift();
      }
    }

    // Serve Medium and Low with 3:1 anti-starvation WRR
    if (hasMed && hasLow) {
      if (this.medServedStreak < MED_WRR_QUOTA) {
        this.medServedStreak++;
        return this.medBuffer.shift();
      }
      if (this.lowServedStreak < LOW_WRR_QUOTA) {
        this.lowServedStreak++;
        return this.lowBuffer.shift();
      }
      // Reset round
      this.medServedStreak = 1;
      this.lowServedStreak = 0;
      return this.medBuffer.shift();
    }

    if (hasMed) {
      this.medServedStreak = 0;
      this.lowServedStreak = 0;
      return this.medBuffer.shift();
    }

    if (hasLow) {
      this.medServedStreak = 0;
      this.lowServedStreak = 0;
      return this.lowBuffer.shift();
    }

    return undefined;
  }
}
