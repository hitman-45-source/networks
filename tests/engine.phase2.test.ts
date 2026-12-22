import { describe, expect, it } from 'vitest';
import { EventQueue } from '../src/engine/eventQueue';
import { PACKET_SIZE, serializationDelaySec } from '../src/engine/packetSizes';
import { SeededRng } from '../src/engine/rng';
import { Simulator } from '../src/engine/simulator';
import { createLineTopology } from '../src/engine/topology';
import type { FlowSpec, SimConfig } from '../src/engine/types';

function makeBaseConfig(overrides: Partial<SimConfig> = {}): SimConfig {
  return {
    seed: 42,
    durationSec: 10,
    warmupSec: 1,
    ispBandwidthMbps: 20,
    routingProtocol: 'ospf',
    failureDetection: 'link-down-signal',
    tcpVariant: 'reno',
    queueDiscipline: 'droptail',
    scheduler: 'fifo',
    highClassCapRatio: 0.35,
    floodEnabled: false,
    floodRateMbps: 12,
    routerProcessingDelayMs: 0.05,
    ...overrides,
  };
}

describe('Phase 2: EventQueue & SeededRng', () => {
  it('dequeues events in ascending timestamp and FIFO insertion order for ties', () => {
    const q = new EventQueue();
    q.push(5, 'METRICS_TICK', 'a');
    q.push(1, 'METRICS_TICK', 'b');
    q.push(3, 'METRICS_TICK', 'c1');
    q.push(3, 'METRICS_TICK', 'c2');
    q.push(1, 'METRICS_TICK', 'b2');

    const order: string[] = [];
    while (!q.isEmpty()) {
      order.push(q.pop()!.data as string);
    }
    expect(order).toEqual(['b', 'b2', 'c1', 'c2', 'a']);
  });

  it('produces identical random sequences for the same seed', () => {
    const r1 = new SeededRng(12345);
    const r2 = new SeededRng(12345);
    const r3 = new SeededRng(99999);

    const s1 = Array.from({ length: 10 }, () => r1.next());
    const s2 = Array.from({ length: 10 }, () => r2.next());
    const s3 = Array.from({ length: 10 }, () => r3.next());

    expect(s1).toEqual(s2);
    expect(s1).not.toEqual(s3);
  });
});

describe('Phase 2: Exact physics & acceptance tests', () => {
  it('delivers one 1500-byte packet over idle 10 Mbps, 5 ms prop, 0 ms proc in exactly 6.2 ms', () => {
    expect(serializationDelaySec(1500, 10)).toBeCloseTo(0.0012, 12);

    const { nodes, links } = createLineTopology(10, 5, 40, 0);
    const sim = new Simulator(
      makeBaseConfig({
        nodes,
        links,
        durationSec: 1,
        warmupSec: 0,
        flows: [],
        routerProcessingDelayMs: 0,
      })
    );

    let sendTimeSec = 0;
    let deliveryTimeSec = -1;
    let totalQueue = -1;
    let totalSer = -1;
    let totalProp = -1;
    let totalProc = -1;

    sim.onPacketDelivered((packet, recvTime) => {
      deliveryTimeSec = recvTime;
      totalQueue = packet.totalQueueDelay * 1000;
      totalSer = packet.totalSerializationDelay * 1000;
      totalProp = packet.totalPropagationDelay * 1000;
      totalProc = packet.totalProcessingDelay * 1000;
    });

    // Advance past boot OSPF Hello/LSA exchange (0..0.03 s) so the link is genuinely idle
    sim.advanceTo(0.5);
    sendTimeSec = sim.currentTimeSec;

    sim.injectPacket({
      flowId: 'TEST_SINGLE',
      srcNode: 'A',
      dstNode: 'B',
      trafficType: 'file',
      priority: 'low',
      transport: 'udp',
      sizeBytes: PACKET_SIZE.DATA_TOTAL_BYTES,
      payloadBytes: PACKET_SIZE.DATA_PAYLOAD_BYTES,
      isData: true,
    });

    const metrics = sim.runToCompletion();

    expect((deliveryTimeSec - sendTimeSec) * 1000).toBeCloseTo(6.2, 6);
    expect(totalSer).toBeCloseTo(1.2, 6);
    expect(totalProp).toBeCloseTo(5.0, 6);
    expect(totalQueue).toBeCloseTo(0, 6);
    expect(totalProc).toBeCloseTo(0, 6);
    expect(metrics.avgDelayMs).toBeCloseTo(6.2, 6);
    expect(metrics.conservation.sent).toBe(1);
    expect(metrics.conservation.delivered).toBe(1);
    expect(metrics.conservation.dropped).toBe(0);
    expect(metrics.conservation.inFlight).toBe(0);
    expect(metrics.conservation.balanced).toBe(true);
  });

  it('models queueing delay accurately for back-to-back packets', () => {
    const { nodes, links } = createLineTopology(10, 5, 40, 0);
    const sim = new Simulator(
      makeBaseConfig({
        nodes,
        links,
        durationSec: 1,
        warmupSec: 0,
        flows: [],
        routerProcessingDelayMs: 0,
      })
    );

    // Advance past boot OSPF Hello/LSA exchange so the link is genuinely idle
    sim.advanceTo(0.5);
    const sendTimeSec = sim.currentTimeSec;

    const delaysMs: number[] = [];
    sim.onPacketDelivered((_pkt, recvTime) => delaysMs.push((recvTime - sendTimeSec) * 1000));

    // Inject 2 packets back-to-back:
    // Packet 1: ser 1.2 + prop 5.0 = 6.2 ms
    // Packet 2: queue 1.2 + ser 1.2 + prop 5.0 = 7.4 ms
    for (let i = 1; i <= 2; i++) {
      sim.injectPacket({
        flowId: 'TEST_B2B',
        srcNode: 'A',
        dstNode: 'B',
        trafficType: 'file',
        priority: 'low',
        transport: 'udp',
        sizeBytes: 1500,
        payloadBytes: 1460,
        seqNum: i,
        isData: true,
      });
    }

    sim.runToCompletion();
    expect(delaysMs[0]).toBeCloseTo(6.2, 6);
    expect(delaysMs[1]).toBeCloseTo(7.4, 6);
  });

  it('enforces sent = delivered + dropped + inFlight and capacity/utilization bounds under flood', () => {
    const sim = new Simulator(
      makeBaseConfig({
        durationSec: 12,
        warmupSec: 2,
        ispBandwidthMbps: 10,
        floodEnabled: true,
        floodRateMbps: 18,
      })
    );

    const metrics = sim.runToCompletion();
    const { sent, delivered, dropped, inFlight, balanced } = metrics.conservation;

    expect(balanced).toBe(true);
    expect(sent).toBe(delivered + dropped + inFlight);
    expect(sent).toBeGreaterThan(500);
    expect(dropped).toBeGreaterThan(0);
    expect(metrics.packetLossPct).toBeGreaterThan(0);
    expect(metrics.bottleneckUtilizationPct).toBeGreaterThan(0);
    expect(metrics.bottleneckUtilizationPct).toBeLessThanOrEqual(100);

    for (const ld of metrics.perLink) {
      expect(ld.utilizationPct).toBeGreaterThanOrEqual(0);
      expect(ld.utilizationPct).toBeLessThanOrEqual(100);
    }

    // Full-duplex 10 Mbps link: check EACH direction separately against its 10 Mbps capacity!
    // Downstream (ISP -> CORE): file + flood (plus web) <= 10 Mbps
    const downstreamThroughput = metrics.byClass.file.throughputMbps + metrics.byClass.flood.throughputMbps;
    expect(downstreamThroughput).toBeLessThanOrEqual(10.001);
    // Upstream (CORE -> ISP): voice <= 10 Mbps
    expect(metrics.byClass.voice.throughputMbps).toBeLessThanOrEqual(10.001);
  });

  it('produces 0% packet loss under light load', () => {
    const lightFlows: FlowSpec[] = [
      {
        id: 'LIGHT_VOICE',
        label: 'Light Voice',
        srcNode: 'SW_SEM',
        dstNode: 'INET',
        trafficType: 'voice',
        transport: 'udp',
        priority: 'high',
        rateMbps: 1.0,
        startTime: 0.5,
        enabled: true,
      },
      {
        id: 'LIGHT_LMS',
        label: 'Light LMS',
        srcNode: 'SW_LAB1',
        dstNode: 'LMS_SRV',
        trafficType: 'lms',
        transport: 'tcp',
        priority: 'medium',
        rateMbps: 2.0,
        startTime: 0.5,
        enabled: true,
        burstBytes: 45_000,
        burstOffMeanSec: 1.0,
      },
    ];

    const sim = new Simulator(
      makeBaseConfig({
        durationSec: 10,
        warmupSec: 1,
        ispBandwidthMbps: 20,
        flows: lightFlows,
      })
    );

    const metrics = sim.runToCompletion();
    expect(metrics.packetLossPct).toBe(0);
    expect(metrics.conservation.dropped).toBe(0);
    expect(metrics.conservation.balanced).toBe(true);
    expect(metrics.throughputMbps).toBeGreaterThan(0.8);
  });

  it('gives identical results for the same seed and is invariant to playback step sizes', () => {
    const cfg = makeBaseConfig({
      durationSec: 8,
      warmupSec: 2,
      ispBandwidthMbps: 15,
      floodEnabled: true,
      floodRateMbps: 10,
    });

    // Run 1: single jump to completion
    const sim1 = new Simulator(cfg);
    const m1 = sim1.runToCompletion();

    // Run 2: small steps (simulating slow playback 0.5x)
    const sim2 = new Simulator(cfg);
    for (let i = 1; i <= 160; i++) {
      sim2.advanceTo(Math.min(8, i * 0.05));
    }
    sim2.advanceTo(8);
    const m2 = sim2.getMetrics();

    // Run 3: coarse steps (simulating fast playback 20x)
    const sim3 = new Simulator(cfg);
    for (let i = 1; i <= 10; i++) {
      sim3.advanceTo(Math.min(8, i * 0.8));
    }
    sim3.advanceTo(8);
    const m3 = sim3.getMetrics();

    expect(m2.conservation).toEqual(m1.conservation);
    expect(m2.packetLossPct).toBe(m1.packetLossPct);
    expect(m2.avgDelayMs).toBe(m1.avgDelayMs);
    expect(m2.throughputMbps).toBe(m1.throughputMbps);
    expect(m2.bottleneckUtilizationPct).toBe(m1.bottleneckUtilizationPct);

    expect(m3.conservation).toEqual(m1.conservation);
    expect(m3.packetLossPct).toBe(m1.packetLossPct);
    expect(m3.avgDelayMs).toBe(m1.avgDelayMs);
    expect(m3.throughputMbps).toBe(m1.throughputMbps);
    expect(m3.bottleneckUtilizationPct).toBe(m1.bottleneckUtilizationPct);
  });

  it('fails over traffic when a link with an alternate path goes down (switches use standby)', () => {
    const flows: FlowSpec[] = [
      {
        id: 'F_LAB1_INET',
        label: 'Lab 1 Voice',
        srcNode: 'SW_LAB1',
        dstNode: 'INET',
        trafficType: 'voice',
        transport: 'udp',
        priority: 'high',
        rateMbps: 1.0,
        startTime: 0.2,
        enabled: true,
      },
    ];

    const sim = new Simulator(
      makeBaseConfig({
        durationSec: 10,
        warmupSec: 1,
        flows,
        scheduledFailures: [{ timeSec: 4.0, linkId: 'L_SW_LAB1_R1', up: false }],
      })
    );

    const beforeIds = { delivered: 0 };
    sim.advanceTo(3.9);
    beforeIds.delivered = sim.getMetrics().conservation.delivered;

    const metrics = sim.runToCompletion();
    expect(metrics.conservation.delivered).toBeGreaterThan(beforeIds.delivered + 1000);
    expect(metrics.conservation.balanced).toBe(true);
  });
});
