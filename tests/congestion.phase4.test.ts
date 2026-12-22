import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../src/engine/presets';
import { LinkQueue } from '../src/engine/queue';
import { SeededRng } from '../src/engine/rng';
import { runScenarioComparison } from '../src/engine/runner';
import { TcpFlowController } from '../src/engine/transport/tcpBase';
import { TcpCubic } from '../src/engine/transport/tcpCubic';
import { TcpReno } from '../src/engine/transport/tcpReno';
import type { FlowSpec, Packet } from '../src/engine/types';

function makeDummyPacket(overrides: Partial<Packet> = {}): Packet {
  return {
    id: Math.floor(Math.random() * 1e9),
    flowId: 'F_TEST',
    srcNode: 'A',
    dstNode: 'B',
    trafficType: 'file',
    priority: 'low',
    transport: 'tcp',
    sizeBytes: 1500,
    payloadBytes: 1460,
    isData: true,
    isAck: false,
    isRetransmit: false,
    seqNum: 1,
    sendTime: 0,
    lastEnqueueTime: 0,
    totalQueueDelay: 0,
    totalSerializationDelay: 0,
    totalPropagationDelay: 0,
    totalProcessingDelay: 0,
    hopCount: 0,
    ...overrides,
  };
}

describe('Phase 4: Queue Management (DropTail, RED, RED+ECN)', () => {
  it('DropTail accepts up to maxPackets and drops strictly beyond', () => {
    const q = new LinkQueue({
      maxPackets: 5,
      discipline: 'droptail',
      scheduler: 'fifo',
      highClassCapRatio: 0.35,
    });
    const rng = new SeededRng(1);
    for (let i = 0; i < 5; i++) {
      expect(q.enqueue(makeDummyPacket({ id: i }), 0, rng).accepted).toBe(true);
    }
    const over = q.enqueue(makeDummyPacket({ id: 99 }), 0, rng);
    expect(over.accepted).toBe(false);
    expect(over.droppedReason).toBe('droptail');
  });

  it('RED drops probabilistically before physical capacity is exhausted', () => {
    const q = new LinkQueue({
      maxPackets: 20,
      discipline: 'red',
      scheduler: 'fifo',
      highClassCapRatio: 0.35,
    });
    const rng = new SeededRng(42);
    let earlyDrops = 0;
    for (let i = 0; i < 60; i++) {
      const res = q.enqueue(makeDummyPacket({ id: i, ect: false }), 0, rng);
      if (!res.accepted && res.droppedReason === 'red') {
        earlyDrops++;
      }
      // Keep queue oscillating near threshold ~12 packets
      if (q.dataLength > 14) q.dequeue(0.01, 20_000_000);
    }
    expect(earlyDrops).toBeGreaterThan(0);
  });

  it('RED+ECN marks ECT TCP packets instead of dropping while below physical limit', () => {
    const q = new LinkQueue({
      maxPackets: 20,
      discipline: 'red-ecn',
      scheduler: 'fifo',
      highClassCapRatio: 0.35,
    });
    const rng = new SeededRng(42);
    let ecnMarks = 0;
    let redDrops = 0;
    for (let i = 0; i < 80; i++) {
      const res = q.enqueue(makeDummyPacket({ id: i, ect: true }), 0, rng);
      if (res.ecnMarked) ecnMarks++;
      if (!res.accepted && res.droppedReason === 'red') redDrops++;
      if (q.dataLength > 14) q.dequeue(0.01, 20_000_000);
    }
    expect(ecnMarks).toBeGreaterThan(0);
    expect(redDrops).toBe(0);
  });
});

describe('Phase 4: Priority QoS scheduling & anti-starvation', () => {
  it('serves High first up to its cap without starving Medium or Low', () => {
    const q = new LinkQueue({
      maxPackets: 200,
      discipline: 'droptail',
      scheduler: 'priority-qos',
      highClassCapRatio: 0.35,
    });
    const rng = new SeededRng(7);

    // Enqueue 30 High (200 B voice), 20 Med (1500 B), 20 Low (1500 B)
    for (let i = 0; i < 30; i++) {
      q.enqueue(makeDummyPacket({ id: i, priority: 'high', trafficType: 'voice', sizeBytes: 200 }), 0, rng);
    }
    for (let i = 0; i < 20; i++) {
      q.enqueue(makeDummyPacket({ id: 100 + i, priority: 'medium', trafficType: 'lms', sizeBytes: 1500 }), 0, rng);
      q.enqueue(makeDummyPacket({ id: 200 + i, priority: 'low', trafficType: 'file', sizeBytes: 1500 }), 0, rng);
    }

    const served: string[] = [];
    // Simulate transmitting at 20 Mbps (advancing clock by packet serialization time)
    let now = 0;
    const capBps = 20_000_000;
    for (let i = 0; i < 60; i++) {
      const p = q.dequeue(now, capBps);
      if (!p) break;
      served.push(p.priority);
      now += (p.sizeBytes * 8) / capBps;
    }

    // First packet is High (low voice latency)
    expect(served[0]).toBe('high');
    // Neither Medium nor Low is starved while High is backlogged
    expect(served.filter((s) => s === 'medium').length).toBeGreaterThan(0);
    expect(served.filter((s) => s === 'low').length).toBeGreaterThan(0);
  });
});

describe('Phase 4: TCP Reno & CUBIC congestion control', () => {
  const dummyFlow: FlowSpec = {
    id: 'F_TCP_TEST',
    label: 'TCP Test',
    srcNode: 'A',
    dstNode: 'B',
    trafficType: 'file',
    transport: 'tcp',
    priority: 'low',
    rateMbps: 10,
    startTime: 0,
    enabled: true,
  };

  it('Reno slows start, halves cwnd on 3 dup ACKs, and resets to 1 on RTO', () => {
    const sent: Array<{ seqNum: number; isRetransmit: boolean; cwr: boolean }> = [];
    let lastRtoToken = 0;
    const ctrl = new TcpFlowController(
      dummyFlow,
      new TcpReno(),
      true,
      {
        sendDataSegment: (seg) => sent.push({ seqNum: seg.seqNum, isRetransmit: seg.isRetransmit, cwr: seg.cwr }),
        sendAckPacket: () => {},
        scheduleRtoTimer: (_t, _id, token) => {
          lastRtoToken = token;
        },
        scheduleNextBurst: () => {},
        logEvent: () => {},
      },
      new SeededRng(1)
    );

    ctrl.start(0);
    expect(ctrl.cwnd).toBe(4);
    expect(sent.length).toBe(4);

    // Slow start: ACK 2..5 increases cwnd to 8
    ctrl.onAckReceived(makeDummyPacket({ isAck: true, ackNum: 5 }), 0.02);
    expect(ctrl.cwnd).toBe(8);

    // Trigger 3 duplicate ACKs for seq 5 -> fast retransmit + fast recovery (ssthresh = 4)
    for (let i = 0; i < 3; i++) {
      ctrl.onAckReceived(makeDummyPacket({ isAck: true, ackNum: 5 }), 0.03);
    }
    expect(ctrl.ssthresh).toBe(4);
    expect(ctrl.retransmitCount).toBe(1);
    expect(sent[sent.length - 1].isRetransmit).toBe(true);
    expect(sent[sent.length - 1].seqNum).toBe(5);

    // RTO timeout resets cwnd to 1
    ctrl.onRtoTimeout(lastRtoToken, 1.5);
    expect(ctrl.cwnd).toBe(1);
    expect(ctrl.timeoutCount).toBe(1);
  });

  it('CUBIC retains 70% of cwnd on loss/ECN vs Reno 50%', () => {
    const reno = new TcpReno();
    const cubic = new TcpCubic();

    const rDec = reno.onMultiplicativeDecrease(20, 1.0);
    const cDec = cubic.onMultiplicativeDecrease(20, 1.0);

    expect(rDec.cwnd).toBeCloseTo(10, 6);
    expect(cDec.cwnd).toBeCloseTo(14, 6);
    expect(cDec.cwnd).toBeGreaterThan(rDec.cwnd);
  });

  it('ECN reduces cwnd at most once per RTT without retransmitting', () => {
    const ctrl = new TcpFlowController(
      dummyFlow,
      new TcpReno(),
      true,
      {
        sendDataSegment: () => {},
        sendAckPacket: () => {},
        scheduleRtoTimer: () => {},
        scheduleNextBurst: () => {},
        logEvent: () => {},
      },
      new SeededRng(1)
    );
    ctrl.start(0);
    // Establish SRTT = 0.05 s and grow cwnd to 8
    ctrl.onAckReceived(makeDummyPacket({ isAck: true, ackNum: 5 }), 0.05);
    expect(ctrl.cwnd).toBe(8);

    // Two ECE ACKs inside the same RTT (at 0.06 and 0.07) -> only ONE reduction!
    ctrl.onAckReceived(makeDummyPacket({ isAck: true, ackNum: 6, ece: true }), 0.06);
    const afterFirst = ctrl.cwnd;
    expect(ctrl.ecnReactionCount).toBe(1);

    ctrl.onAckReceived(makeDummyPacket({ isAck: true, ackNum: 7, ece: true }), 0.07);
    expect(ctrl.ecnReactionCount).toBe(1);
    expect(ctrl.cwnd).toBeGreaterThanOrEqual(afterFirst);
    expect(ctrl.retransmitCount).toBe(0);
  });
});

describe('Phase 4: Multi-seed scenario comparison (honest measured output)', () => {
  it('runs Baseline, Improved Routing, and Proposed across 5 seeds with strict invariants', () => {
    const results = runScenarioComparison(
      [SCENARIOS.baseline, SCENARIOS['improved-routing'], SCENARIOS.proposed],
      {
        ispBandwidthMbps: 20,
        durationSec: 40,
        warmupSec: 3,
        failureDetection: 'link-down-signal',
        floodEnabled: true,
        floodRateMbps: 12,
        failureTimeSec: 10,
        failureLinkId: 'L_CORE_R1',
      }
    );

    expect(results).toHaveLength(3);
    for (const r of results) {
      expect(r.allBalanced).toBe(true);
      expect(r.runs).toHaveLength(5);
      expect(r.bottleneckUtilizationPct.mean).toBeGreaterThan(0);
      expect(r.bottleneckUtilizationPct.mean).toBeLessThanOrEqual(100);
      expect(r.routingConvergenceSec).not.toBeNull();
    }

    const proposed = results.find((r) => r.scenarioId === 'proposed')!;
    expect(proposed.ecnMarks.mean).toBeGreaterThan(0);

    // Log genuine measured numbers for inspection
    const summary = results.map((r) => ({
      scenario: r.name,
      lossPct: Number(r.packetLossPct.mean.toFixed(2)),
      avgDelayMs: Number(r.avgDelayMs.mean.toFixed(2)),
      voiceDelayMs: Number(r.voiceAvgDelayMs.mean.toFixed(2)),
      p95DelayMs: Number(r.p95DelayMs.mean.toFixed(2)),
      throughputMbps: Number(r.throughputMbps.mean.toFixed(2)),
      convSec: r.routingConvergenceSec ? Number(r.routingConvergenceSec.mean.toFixed(3)) : null,
      utilPct: Number(r.bottleneckUtilizationPct.mean.toFixed(1)),
      ecnMarks: Math.round(r.ecnMarks.mean),
    }));
    console.table(summary);
  }, 30000);
});
