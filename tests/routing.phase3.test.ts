import { describe, expect, it } from 'vitest';
import { createConfigFromScenario, SCENARIOS } from '../src/engine/presets';
import { OspfRouter, OSPF_DEAD_INTERVAL_SEC } from '../src/engine/routing/ospf';
import { RipRouter, RIP_INFINITY, RIP_TIMEOUT_SEC } from '../src/engine/routing/rip';
import { Simulator } from '../src/engine/simulator';
import { computeOspfCost } from '../src/engine/topology';
import type { FlowSpec, LinkConfig, NodeConfig, SimConfig } from '../src/engine/types';

function makeConfig(overrides: Partial<SimConfig> = {}): SimConfig {
  return {
    seed: 101,
    durationSec: 25,
    warmupSec: 2,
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

describe('Phase 3: RIP unit tests', () => {
  it('applies split horizon with poison reverse', () => {
    const r2 = new RipRouter('R2');
    // R2 learns INET via R1 at metric 2
    const changed = r2.receiveUpdate(
      { kind: 'rip-update', fromRouter: 'R1', triggered: false, entries: [{ destination: 'INET', metric: 1 }] },
      'L_R1_R2',
      10
    );
    expect(changed).toBe(true);
    expect(r2.getNextHop('INET')).toEqual({ nextHop: 'R1', linkId: 'L_R1_R2' });

    // Update sent back to R1 must poison INET to RIP_INFINITY (16)
    const toR1 = r2.buildUpdateForNeighbor('R1', false);
    expect(toR1.entries.find((e) => e.destination === 'INET')?.metric).toBe(RIP_INFINITY);

    // Update sent to CORE advertises real metric (2)
    const toCore = r2.buildUpdateForNeighbor('CORE', false);
    expect(toCore.entries.find((e) => e.destination === 'INET')?.metric).toBe(2);
  });

  it('poisons learned routes after 180 s timeout', () => {
    const r1 = new RipRouter('R1');
    r1.receiveUpdate(
      { kind: 'rip-update', fromRouter: 'CORE', triggered: false, entries: [{ destination: 'INET', metric: 1 }] },
      'L_CORE_R1',
      10
    );
    expect(r1.getNextHop('INET')).not.toBeNull();

    // At 189 s (179 s elapsed): still active
    expect(r1.checkTimeouts(10 + RIP_TIMEOUT_SEC - 1)).toBe(false);
    expect(r1.getNextHop('INET')).not.toBeNull();

    // At 190 s (180 s elapsed): poisoned to infinity
    expect(r1.checkTimeouts(10 + RIP_TIMEOUT_SEC)).toBe(true);
    expect(r1.getNextHop('INET')).toBeNull();
    expect(r1.table.get('INET')?.metric).toBe(RIP_INFINITY);
    expect(r1.table.get('INET')?.state).toBe('poisoned');
  });
});

describe('Phase 3: OSPF unit tests', () => {
  it('computes reference-bandwidth cost = max(1, round(100 / bw))', () => {
    expect(computeOspfCost(1000)).toBe(1);
    expect(computeOspfCost(100)).toBe(1);
    expect(computeOspfCost(50)).toBe(2);
    expect(computeOspfCost(20)).toBe(5);
    expect(computeOspfCost(10)).toBe(10);
    expect(computeOspfCost(5)).toBe(20);
  });

  it('ignores stale LSAs and expires dead neighbors after 40 s', () => {
    const r1 = new OspfRouter('R1');
    expect(r1.receiveHello('CORE', 'L_CORE_R1', 1, 0)).toBe(true);
    expect(r1.receiveHello('R2', 'L_R1_R2', 2, 0)).toBe(true);

    // Refresh only R2 at t = 30
    expect(r1.receiveHello('R2', 'L_R1_R2', 2, 30)).toBe(false);

    // Check dead neighbors at t = 40: CORE is dead, R2 is still alive
    const dead = r1.checkDeadNeighbors(OSPF_DEAD_INTERVAL_SEC);
    expect(dead).toEqual(['CORE']);
    expect(r1.neighbors.has('CORE')).toBe(false);
    expect(r1.neighbors.has('R2')).toBe(true);

    // LSA sequence number check
    const lsaV2 = { originId: 'CORE', seqNum: 2, ageSec: 0, generatedAtSec: 1, links: [] };
    const lsaV1 = { originId: 'CORE', seqNum: 1, ageSec: 0, generatedAtSec: 0, links: [] };
    expect(r1.receiveLsa(lsaV2, 1)).toBe(true);
    expect(r1.receiveLsa(lsaV2, 2)).toBe(false); // Duplicate ignored
    expect(r1.receiveLsa(lsaV1, 3)).toBe(false); // Older ignored
  });
});

describe('Phase 3: Full simulator routing integration', () => {
  it('excludes L2 switches from routing tables and returns null convergence with no failure', () => {
    const sim = new Simulator(makeConfig({ durationSec: 10, warmupSec: 2, routingProtocol: 'ospf' }));
    const snap = sim.getSnapshot();
    sim.runToCompletion();
    const finalSnap = sim.getSnapshot();

    expect(Object.keys(finalSnap.routingTables)).toEqual(
      expect.arrayContaining(['CORE', 'R1', 'R2', 'ISP'])
    );
    expect(finalSnap.routingTables['SW_LAB1']).toBeUndefined();
    expect(finalSnap.routingTables['SW_LAB2']).toBeUndefined();
    expect(finalSnap.routingTables['AP_WIFI']).toBeUndefined();
    expect(finalSnap.metrics.routingConvergenceSec).toBeNull();
    expect(snap.metrics.routingConvergenceSec).toBeNull();
  });

  it('OSPF link-down-signal converges rapidly (< 1 s) and restores delivery via alternate path', () => {
    const flows: FlowSpec[] = [
      {
        id: 'F_LAB1_INET',
        label: 'Lab 1 Voice',
        srcNode: 'SW_LAB1',
        dstNode: 'INET',
        trafficType: 'voice',
        transport: 'udp',
        priority: 'high',
        rateMbps: 0.5,
        startTime: 1.0,
        enabled: true,
      },
    ];

    const sim = new Simulator(
      makeConfig({
        durationSec: 15,
        warmupSec: 2,
        routingProtocol: 'ospf',
        failureDetection: 'link-down-signal',
        flows,
        scheduledFailures: [{ timeSec: 5.0, linkId: 'L_CORE_R1', up: false }],
      })
    );

    const m = sim.runToCompletion();
    expect(m.routingConvergenceSec).not.toBeNull();
    // Must strictly include real LSA propagation time across R1 -> R2 -> CORE -> ISP (~14.7 ms)
    expect(m.routingConvergenceSec!).toBeGreaterThan(0.01);
    expect(m.routingConvergenceSec!).toBeLessThan(1.0);
    expect(m.conservation.balanced).toBe(true);
    // Still delivers packets continuously after failure at t=5 through R1 -> R2 -> CORE
    expect(m.byClass.voice.delivered).toBeGreaterThan(2500);
    const r1Table = sim.getSnapshot().routingTables['R1'];
    expect(r1Table.find((e) => e.destination.startsWith('INET'))?.nextHop).toBe('R2');
  });

  it('keeps convergence null when createConfigFromScenario receives explicit failureTimeSec: null', () => {
    const cfg = createConfigFromScenario(SCENARIOS.proposed, {
      durationSec: 20,
      warmupSec: 2,
      failureTimeSec: null,
    });
    expect(cfg.scheduledFailures).toBeUndefined();
    const m = new Simulator(cfg).runToCompletion();
    expect(m.routingConvergenceSec).toBeNull();
  });

  it('OSPF silent-failure waits for ~40 s dead interval before converging', () => {
    const flows: FlowSpec[] = [
      {
        id: 'F_LAB1_INET',
        label: 'Lab 1 Voice',
        srcNode: 'SW_LAB1',
        dstNode: 'INET',
        trafficType: 'voice',
        transport: 'udp',
        priority: 'high',
        rateMbps: 0.2,
        startTime: 1.0,
        enabled: true,
      },
    ];

    const sim = new Simulator(
      makeConfig({
        durationSec: 60,
        warmupSec: 2,
        routingProtocol: 'ospf',
        failureDetection: 'silent-failure',
        flows,
        scheduledFailures: [{ timeSec: 5.0, linkId: 'L_CORE_R1', up: false }],
      })
    );

    const m = sim.runToCompletion();
    expect(m.routingConvergenceSec).not.toBeNull();
    // Should wait roughly for OSPF dead interval (~30..45 s depending on last Hello timing)
    expect(m.routingConvergenceSec!).toBeGreaterThanOrEqual(28);
    expect(m.routingConvergenceSec!).toBeLessThanOrEqual(45);
    expect(m.conservation.balanced).toBe(true);
  });

  it('RIP link-down-signal converges and reroutes via R2 after L_CORE_R1 fails', () => {
    const flows: FlowSpec[] = [
      {
        id: 'F_LAB1_INET',
        label: 'Lab 1 Voice',
        srcNode: 'SW_LAB1',
        dstNode: 'INET',
        trafficType: 'voice',
        transport: 'udp',
        priority: 'high',
        rateMbps: 0.2,
        startTime: 1.0,
        enabled: true,
      },
    ];

    const sim = new Simulator(
      makeConfig({
        durationSec: 45,
        warmupSec: 2,
        routingProtocol: 'rip',
        failureDetection: 'link-down-signal',
        flows,
        scheduledFailures: [{ timeSec: 5.0, linkId: 'L_CORE_R1', up: false }],
      })
    );

    const m = sim.runToCompletion();
    expect(m.routingConvergenceSec).not.toBeNull();
    expect(m.conservation.balanced).toBe(true);
    const r1Table = sim.getSnapshot().routingTables['R1'];
    expect(r1Table.find((e) => e.destination.startsWith('INET'))?.nextHop).toBe('R2');
  });

  it('RIP silent-failure waits for 180 s route timeout before converging', () => {
    const sim = new Simulator(
      makeConfig({
        durationSec: 240,
        warmupSec: 2,
        routingProtocol: 'rip',
        failureDetection: 'silent-failure',
        flows: [],
        scheduledFailures: [{ timeSec: 5.0, linkId: 'L_CORE_R1', up: false }],
      })
    );

    const m = sim.runToCompletion();
    expect(m.routingConvergenceSec).not.toBeNull();
    expect(m.routingConvergenceSec!).toBeGreaterThanOrEqual(150);
    expect(m.routingConvergenceSec!).toBeLessThanOrEqual(220);
  });

  it('OSPF chooses high-bandwidth multi-hop path over slow 1-hop path (cost vs hop count)', () => {
    // A --(5 Mbps, cost 20)--> D
    // A --(100 Mbps, cost 1)--> B --(100 Mbps, cost 1)--> D (total cost 2 << 20!)
    const nodes: NodeConfig[] = [
      { id: 'A', label: 'A', kind: 'router', x: 0.1, y: 0.5, processingDelayMs: 0 },
      { id: 'B', label: 'B', kind: 'router', x: 0.5, y: 0.2, processingDelayMs: 0 },
      { id: 'D', label: 'D', kind: 'router', x: 0.9, y: 0.5, processingDelayMs: 0 },
    ];
    const links: LinkConfig[] = [
      { id: 'L_AD', a: 'A', b: 'D', bandwidthMbps: 5, propagationDelayMs: 1, queueSizePackets: 40, isUp: true, isBottleneck: true },
      { id: 'L_AB', a: 'A', b: 'B', bandwidthMbps: 100, propagationDelayMs: 1, queueSizePackets: 40, isUp: true },
      { id: 'L_BD', a: 'B', b: 'D', bandwidthMbps: 100, propagationDelayMs: 1, queueSizePackets: 40, isUp: true },
    ];

    const ospfSim = new Simulator(makeConfig({ nodes, links, routingProtocol: 'ospf', durationSec: 2, warmupSec: 0, flows: [] }));
    ospfSim.runToCompletion();
    expect(ospfSim.getSnapshot().routingTables['A'].find((e) => e.destination === 'D')?.nextHop).toBe('B');

    const ripSim = new Simulator(makeConfig({ nodes, links, routingProtocol: 'rip', durationSec: 2, warmupSec: 0, flows: [] }));
    ripSim.runToCompletion();
    expect(ripSim.getSnapshot().routingTables['A'].find((e) => e.destination === 'D')?.nextHop).toBe('D');
  });
});
