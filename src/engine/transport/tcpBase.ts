import { PACKET_SIZE } from '../packetSizes';
import type { SeededRng } from '../rng';
import type { FlowSpec, Packet, TcpVariant } from '../types';

export interface TcpCongestionAlgo {
  readonly variant: TcpVariant;
  /** Called on a new ACK during congestion avoidance (cwnd >= ssthresh) */
  onAvoidanceAck(cwnd: number, srttSec: number, nowSec: number): number;
  /** Called on 3 dup ACKs or ECN-Echo (returns new { cwnd, ssthresh }) */
  onMultiplicativeDecrease(cwnd: number, nowSec: number): { cwnd: number; ssthresh: number };
  /** Called on RTO expiry */
  onTimeout(cwnd: number, nowSec: number): { cwnd: number; ssthresh: number };
}

export interface TcpHostCallbacks {
  sendDataSegment(opts: {
    flow: FlowSpec;
    seqNum: number;
    sizeBytes: number;
    payloadBytes: number;
    isRetransmit: boolean;
    ect: boolean;
    cwr: boolean;
  }): void;
  sendAckPacket(opts: {
    flow: FlowSpec;
    srcNode: string;
    dstNode: string;
    ackNum: number;
    ece: boolean;
  }): void;
  scheduleRtoTimer(timeSec: number, flowId: string, token: number): void;
  scheduleNextBurst(timeSec: number, flowId: string): void;
  logEvent(category: 'ecn' | 'info', message: string, nodeId?: string): void;
}

const INITIAL_CWND = 4;
const INITIAL_SSTHRESH = 64;
const MIN_RTO_SEC = 0.2;
const MAX_RTO_SEC = 5.0;
const INITIAL_RTO_SEC = 1.0;

/**
 * Per-flow TCP sender & receiver state machine:
 * - Slow start, congestion avoidance (Reno or CUBIC strategy)
 * - Fast retransmit & fast recovery (3 dup ACKs)
 * - Retransmission timeout (Jacobson/Karels SRTT/RTTVAR + exponential backoff)
 * - ECN (RFC 3168): ECT(0) on data, CE echo via ECE on ACK, once-per-RTT cwnd reduction + CWR
 * - Supports both bulk transfers (file) and short on/off bursts (LMS / web)
 */
export class TcpFlowController {
  public readonly flow: FlowSpec;
  private readonly algo: TcpCongestionAlgo;
  private readonly ecnEnabled: boolean;
  private readonly host: TcpHostCallbacks;
  private readonly rng: SeededRng;

  // Sender state (segment-indexed, 1-based)
  public cwnd = INITIAL_CWND;
  public ssthresh = INITIAL_SSTHRESH;
  private sndUna = 1;
  private nextSeq = 1;
  private dupAckCount = 0;
  private inFastRecovery = false;
  private recoverSeq = 0;
  private sentTimes = new Map<number, number>();
  private retransmittedSet = new Set<number>();

  // RTT estimator (Jacobson/Karels)
  private srttSec: number | null = null;
  private rttvarSec = 0;
  private rtoSec = INITIAL_RTO_SEC;
  private rtoToken = 0;

  // ECN state
  private ecnSuppressUntilSec = -Infinity;
  private pendingCwr = false;
  private receiverEceActive = false;

  // Receiver out-of-order buffer (simplified SACK-less cumulative ACK)
  private rcvNext = 1;
  private rcvOutOfOrder = new Set<number>();

  // Burst state (for LMS / web browsing)
  private burstLimitSeq: number | null = null;
  private waitingForNextBurst = false;

  // Diagnostics
  public retransmitCount = 0;
  public ecnReactionCount = 0;
  public timeoutCount = 0;

  constructor(
    flow: FlowSpec,
    algo: TcpCongestionAlgo,
    ecnEnabled: boolean,
    host: TcpHostCallbacks,
    rng: SeededRng
  ) {
    this.flow = flow;
    this.algo = algo;
    this.ecnEnabled = ecnEnabled;
    this.host = host;
    this.rng = rng;

    if (flow.burstBytes && flow.burstBytes > 0) {
      const segs = Math.max(1, Math.ceil(flow.burstBytes / PACKET_SIZE.DATA_PAYLOAD_BYTES));
      this.burstLimitSeq = segs;
    }
  }

  start(nowSec: number): void {
    this.trySend(nowSec);
  }

  startNextBurst(nowSec: number): void {
    if (!this.flow.burstBytes) return;
    this.waitingForNextBurst = false;
    const segs = Math.max(1, Math.ceil(this.flow.burstBytes / PACKET_SIZE.DATA_PAYLOAD_BYTES));
    this.burstLimitSeq = this.nextSeq - 1 + segs;
    this.trySend(nowSec);
  }

  /** Receiver handles incoming TCP data segment and sends cumulative ACK back to sender. */
  onDataReceived(packet: Packet): void {
    if (packet.ce && this.ecnEnabled) {
      this.receiverEceActive = true;
    }
    if (packet.cwr) {
      this.receiverEceActive = false;
    }

    const seq = packet.seqNum;
    if (seq === this.rcvNext) {
      this.rcvNext++;
      while (this.rcvOutOfOrder.has(this.rcvNext)) {
        this.rcvOutOfOrder.delete(this.rcvNext);
        this.rcvNext++;
      }
    } else if (seq > this.rcvNext) {
      this.rcvOutOfOrder.add(seq);
    }

    // Cumulative ACK announces the next expected segment number
    this.host.sendAckPacket({
      flow: this.flow,
      srcNode: this.flow.dstNode,
      dstNode: this.flow.srcNode,
      ackNum: this.rcvNext,
      ece: this.receiverEceActive,
    });
  }

  /** Sender handles incoming cumulative ACK. */
  onAckReceived(ackPacket: Packet, nowSec: number): void {
    const ackNum = ackPacket.ackNum ?? 0;

    // ECN reaction (at most once per RTT, only if not already in fast recovery)
    if (ackPacket.ece && this.ecnEnabled && nowSec >= this.ecnSuppressUntilSec) {
      const reduced = this.algo.onMultiplicativeDecrease(this.cwnd, nowSec);
      this.ssthresh = reduced.ssthresh;
      this.cwnd = reduced.cwnd;
      this.pendingCwr = true;
      this.ecnReactionCount++;
      this.ecnSuppressUntilSec = nowSec + (this.srttSec ?? 0.05);
      this.host.logEvent(
        'ecn',
        `ECN reduced ${this.flow.id} (${this.algo.variant.toUpperCase()}) cwnd → ${this.cwnd.toFixed(1)}`,
        this.flow.srcNode
      );
    }

    if (ackNum > this.sndUna) {
      // New cumulative ACK!
      const newlyAcked = ackNum - this.sndUna;
      const sampleSeq = ackNum - 1;
      const sentAt = this.sentTimes.get(sampleSeq);
      // Karn's algorithm: ignore RTT sample from retransmitted segments
      if (sentAt !== undefined && !this.retransmittedSet.has(sampleSeq)) {
        this.updateRtt(Math.max(0.001, nowSec - sentAt));
      }

      for (let s = this.sndUna; s < ackNum; s++) {
        this.sentTimes.delete(s);
        this.retransmittedSet.delete(s);
      }

      this.sndUna = ackNum;
      this.dupAckCount = 0;

      if (this.inFastRecovery) {
        if (ackNum > this.recoverSeq) {
          // Exit fast recovery
          this.inFastRecovery = false;
          this.cwnd = Math.max(2, this.ssthresh);
        } else {
          // Partial ACK: retransmit next unacked segment
          this.sendRetransmit(this.sndUna, nowSec);
        }
      } else {
        // Normal window growth (one update per newly acknowledged segment)
        for (let i = 0; i < newlyAcked; i++) {
          if (this.cwnd < this.ssthresh) {
            // Slow start
            this.cwnd += 1;
          } else {
            // Congestion avoidance (Reno AIMD or CUBIC)
            this.cwnd = this.algo.onAvoidanceAck(this.cwnd, this.srttSec ?? 0.05, nowSec);
          }
        }
        // Clamp extreme cwnd to keep bursty memory sane
        this.cwnd = Math.min(256, this.cwnd);
      }

      // Reset RTO timer if unacked data remains
      if (this.sndUna < this.nextSeq) {
        this.armRto(nowSec);
      } else {
        this.cancelRto();
        // Check if a short burst completed
        if (this.burstLimitSeq !== null && this.sndUna > this.burstLimitSeq && !this.waitingForNextBurst) {
          this.waitingForNextBurst = true;
          const offSec = this.rng.exponential(this.flow.burstOffMeanSec ?? 1.0);
          this.host.scheduleNextBurst(nowSec + Math.max(0.05, offSec), this.flow.id);
          return;
        }
      }

      this.trySend(nowSec);
    } else if (ackNum === this.sndUna && this.sndUna < this.nextSeq) {
      // Duplicate ACK
      this.dupAckCount++;
      if (this.dupAckCount === 3 && !this.inFastRecovery) {
        // Fast retransmit & fast recovery
        const reduced = this.algo.onMultiplicativeDecrease(this.cwnd, nowSec);
        this.ssthresh = reduced.ssthresh;
        this.cwnd = reduced.cwnd + 3;
        this.recoverSeq = this.nextSeq - 1;
        this.inFastRecovery = true;
        this.sendRetransmit(this.sndUna, nowSec);
        this.armRto(nowSec);
      } else if (this.dupAckCount > 3 && this.inFastRecovery) {
        // Inflate window on additional dup ACKs
        this.cwnd = Math.min(256, this.cwnd + 1);
        this.trySend(nowSec);
      }
    }
  }

  /** Sender handles RTO expiry. */
  onRtoTimeout(token: number, nowSec: number): void {
    if (token !== this.rtoToken) return; // Stale timer
    if (this.sndUna >= this.nextSeq) return; // Nothing unacked

    this.timeoutCount++;
    const reduced = this.algo.onTimeout(this.cwnd, nowSec);
    this.ssthresh = reduced.ssthresh;
    this.cwnd = reduced.cwnd; // 1 segment (slow start)
    this.dupAckCount = 0;
    this.inFastRecovery = false;

    // Exponential backoff
    this.rtoSec = Math.min(MAX_RTO_SEC, this.rtoSec * 2);
    this.sendRetransmit(this.sndUna, nowSec);
    this.armRto(nowSec);
  }

  private trySend(nowSec: number): void {
    if (this.waitingForNextBurst) return;

    while (this.nextSeq - this.sndUna < Math.floor(this.cwnd)) {
      if (this.burstLimitSeq !== null && this.nextSeq > this.burstLimitSeq) {
        break;
      }
      const seq = this.nextSeq++;
      const cwr = this.pendingCwr;
      this.pendingCwr = false;
      this.sentTimes.set(seq, nowSec);
      this.host.sendDataSegment({
        flow: this.flow,
        seqNum: seq,
        sizeBytes: PACKET_SIZE.DATA_TOTAL_BYTES,
        payloadBytes: PACKET_SIZE.DATA_PAYLOAD_BYTES,
        isRetransmit: false,
        ect: this.ecnEnabled,
        cwr,
      });

      if (this.sndUna === seq) {
        this.armRto(nowSec);
      }
    }
  }

  private sendRetransmit(seq: number, nowSec: number): void {
    this.retransmitCount++;
    this.retransmittedSet.add(seq);
    this.sentTimes.set(seq, nowSec);
    const cwr = this.pendingCwr;
    this.pendingCwr = false;
    this.host.sendDataSegment({
      flow: this.flow,
      seqNum: seq,
      sizeBytes: PACKET_SIZE.DATA_TOTAL_BYTES,
      payloadBytes: PACKET_SIZE.DATA_PAYLOAD_BYTES,
      isRetransmit: true,
      ect: this.ecnEnabled,
      cwr,
    });
  }

  private updateRtt(sampleSec: number): void {
    if (this.srttSec === null) {
      this.srttSec = sampleSec;
      this.rttvarSec = sampleSec / 2;
    } else {
      const alpha = 0.125;
      const beta = 0.25;
      this.rttvarSec = (1 - beta) * this.rttvarSec + beta * Math.abs(this.srttSec - sampleSec);
      this.srttSec = (1 - alpha) * this.srttSec + alpha * sampleSec;
    }
    this.rtoSec = Math.min(MAX_RTO_SEC, Math.max(MIN_RTO_SEC, this.srttSec + Math.max(0.01, 4 * this.rttvarSec)));
  }

  private armRto(nowSec: number): void {
    this.rtoToken++;
    this.host.scheduleRtoTimer(nowSec + this.rtoSec, this.flow.id, this.rtoToken);
  }

  private cancelRto(): void {
    this.rtoToken++;
  }
}
