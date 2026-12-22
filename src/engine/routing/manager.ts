import { PACKET_SIZE } from '../packetSizes';
import { getEffectiveLinkCost } from '../topology';
import type {
  FailureDetectionMode,
  LinkConfig,
  NodeConfig,
  Packet,
  RoutingProtocol,
  RoutingTableEntry,
} from '../types';
import {
  OSPF_DEAD_INTERVAL_SEC,
  OSPF_HELLO_INTERVAL_SEC,
  OspfRouter,
  ospfLsaSizeBytes,
  type OspfLsa,
  type OspfPacketPayload,
} from './ospf';
import {
  RIP_TRIGGER_DEBOUNCE_SEC,
  RIP_UPDATE_INTERVAL_SEC,
  RipRouter,
  ripPacketSizeBytes,
  type RipPacketPayload,
} from './rip';

export interface RoutingTimerData {
  kind:
    | 'rip-periodic'
    | 'rip-trigger'
    | 'rip-timeout-check'
    | 'ospf-hello'
    | 'ospf-dead-check';
  routerId?: string;
}

export interface RoutingHost {
  readonly nodes: Map<string, NodeConfig>;
  readonly links: Map<string, LinkConfig>;
  readonly adjacency: Map<string, Array<{ linkId: string; neighbor: string }>>;
  readonly protocol: RoutingProtocol;
  readonly failureDetection: FailureDetectionMode;
  sendControlPacket(
    srcRouter: string,
    dstRouter: string,
    linkId: string,
    sizeBytes: number,
    payload: RipPacketPayload | OspfPacketPayload
  ): void;
  scheduleRoutingTimer(timeSec: number, data: RoutingTimerData): void;
  logRouting(
    category: 'routing' | 'failure',
    message: string,
    nodeId?: string,
    linkId?: string
  ): void;
  setConvergenceTime(sec: number | null): void;
}

function isL3Router(node: NodeConfig | undefined): boolean {
  return Boolean(node && (node.kind === 'router' || node.kind === 'isp'));
}

/**
 * Coordinates RIPv2 or single-area OSPF across all L3 routers.
 * - L2 switches, servers, and Internet node NEVER participate in routing.
 * - All RIP updates, OSPF Hellos, and OSPF LSAs travel as real packets over simulated links.
 * - Independently tracks objective convergence time after a link failure (returns null if no failure).
 */
export class RoutingManager {
  private readonly host: RoutingHost;
  private readonly ripRouters = new Map<string, RipRouter>();
  private readonly ospfRouters = new Map<string, OspfRouter>();
  private readonly routerIds: string[] = [];

  // Objective convergence tracking (read-only oracle, NEVER used for forwarding)
  private activeFailureTimeSec: number | null = null;
  private convergenceMeasuredForFailure = false;
  private expectedOptimal = new Map<string, { optimalMetric: number; validNextHops: Set<string> }>();
  private failureTriggeredAtLeastOnce = false;
  // Every L3 router must actually receive failure info & recompute routes before clock stops
  private preFailureLsaSeq = new Map<string, number>();
  private requiredOspfOrigins = new Set<string>();
  private routersRecalculated = new Set<string>();
  private failedLinkEndpoints = new Set<string>();

  constructor(host: RoutingHost) {
    this.host = host;

    for (const node of host.nodes.values()) {
      if (isL3Router(node)) {
        this.routerIds.push(node.id);
        if (host.protocol === 'rip') {
          this.ripRouters.set(node.id, new RipRouter(node.id));
        } else {
          this.ospfRouters.set(node.id, new OspfRouter(node.id));
        }
      }
    }
  }

  /**
   * Populate directly connected routes / stubs at t = 0 and schedule initial protocol timers.
   */
  initialize(durationSec: number): void {
    this.syncConnectedAttachments(0, false);

    if (this.host.protocol === 'rip') {
      // Quick initial exchange so tables converge cleanly during warm-up, then 30 s periodic
      this.routerIds.forEach((routerId, idx) => {
        const bootTime = Math.min(durationSec, 0.02 + idx * 0.01);
        this.host.scheduleRoutingTimer(bootTime, { kind: 'rip-periodic', routerId });
      });
      if (durationSec > 1) {
        this.host.scheduleRoutingTimer(1.0, { kind: 'rip-timeout-check' });
      }
    } else {
      // Quick initial Hello exchange, then 10 s periodic
      this.routerIds.forEach((routerId, idx) => {
        const bootTime = Math.min(durationSec, 0.01 + idx * 0.005);
        this.host.scheduleRoutingTimer(bootTime, { kind: 'ospf-hello', routerId });
      });
      if (durationSec > 1) {
        this.host.scheduleRoutingTimer(1.0, { kind: 'ospf-dead-check' });
      }
    }
  }

  /** Determine which L3 router is currently the active gateway for a switch/server/inet node. */
  private getActiveGatewayForEndpoint(node: NodeConfig): { routerId: string; linkId: string } | null {
    const adj = this.host.adjacency.get(node.id) ?? [];
    if (node.kind === 'switch') {
      if (node.primaryUplink) {
        const p = adj.find((e) => e.neighbor === node.primaryUplink && this.host.links.get(e.linkId)?.isUp);
        if (p) return { routerId: p.neighbor, linkId: p.linkId };
      }
      if (node.standbyUplink) {
        const s = adj.find((e) => e.neighbor === node.standbyUplink && this.host.links.get(e.linkId)?.isUp);
        if (s) return { routerId: s.neighbor, linkId: s.linkId };
      }
      return null;
    }
    // Server / Internet attached to an L3 router
    const edge = adj.find((e) => isL3Router(this.host.nodes.get(e.neighbor)) && this.host.links.get(e.linkId)?.isUp);
    return edge ? { routerId: edge.neighbor, linkId: edge.linkId } : null;
  }

  /**
   * Sync directly connected routes (L3 router ↔ active switch/server/INET).
   * In silent-failure mode on a router↔router link, routers are NOT told that the peer link dropped!
   */
  private syncConnectedAttachments(nowSec: number, allowTriggers: boolean): void {
    const activeAttachments = new Map<string, Set<string>>();
    for (const rId of this.routerIds) activeAttachments.set(rId, new Set());

    for (const node of this.host.nodes.values()) {
      if (isL3Router(node)) continue;
      const gw = this.getActiveGatewayForEndpoint(node);
      if (!gw) continue;

      activeAttachments.get(gw.routerId)?.add(node.id);
      const link = this.host.links.get(gw.linkId);
      const cost = link ? getEffectiveLinkCost(link) : 1;

      if (this.host.protocol === 'rip') {
        const rr = this.ripRouters.get(gw.routerId);
        if (rr) {
          const changed = rr.setConnectedRoute(node.id, node.id, gw.linkId, 0, nowSec);
          if (changed && allowTriggers) this.scheduleRipTrigger(rr, nowSec);
        }
      } else {
        const or = this.ospfRouters.get(gw.routerId);
        if (or) {
          const changed = or.setStub(node.id, gw.linkId, cost);
          if (changed && allowTriggers) {
            const lsa = or.originateLsa(nowSec);
            this.floodOspfLsa(gw.routerId, lsa, null);
          }
        }
      }
    }

    // Withdraw any stub/switch that moved away from a router
    for (const rId of this.routerIds) {
      const keep = activeAttachments.get(rId)!;
      if (this.host.protocol === 'rip') {
        const rr = this.ripRouters.get(rId)!;
        let changed = false;
        for (const [dst, entry] of rr.table.entries()) {
          if (!entry.learned && entry.state === 'active') {
            const node = this.host.nodes.get(dst);
            if (node && !isL3Router(node) && !keep.has(dst)) {
              if (rr.poisonConnectedRoute(dst, nowSec)) changed = true;
            }
          }
        }
        if (changed && allowTriggers) this.scheduleRipTrigger(rr, nowSec);
      } else {
        const or = this.ospfRouters.get(rId)!;
        let changed = false;
        for (const dst of Array.from(or.stubs.keys())) {
          if (!keep.has(dst)) {
            if (or.removeStub(dst)) changed = true;
          }
        }
        if (changed && allowTriggers) {
          const lsa = or.originateLsa(nowSec);
          this.floodOspfLsa(rId, lsa, null);
        }
      }
    }

    // Also ensure direct router-to-router Connected routes exist at boot (t = 0)
    // and flood each OSPF router's initial Router-LSA over real links so LSDBs synchronize via packets.
    if (nowSec === 0) {
      for (const link of this.host.links.values()) {
        if (!link.isUp) continue;
        const na = this.host.nodes.get(link.a);
        const nb = this.host.nodes.get(link.b);
        if (isL3Router(na) && isL3Router(nb)) {
          if (this.host.protocol === 'rip') {
            this.ripRouters.get(link.a)?.setConnectedRoute(link.b, link.b, link.id, 1, 0, true);
            this.ripRouters.get(link.b)?.setConnectedRoute(link.a, link.a, link.id, 1, 0, true);
          } else {
            const cost = getEffectiveLinkCost(link);
            this.ospfRouters.get(link.a)?.receiveHello(link.b, link.id, cost, 0);
            this.ospfRouters.get(link.b)?.receiveHello(link.a, link.id, cost, 0);
          }
        }
      }
      if (this.host.protocol === 'ospf') {
        for (const [rId, or] of this.ospfRouters.entries()) {
          const lsa = or.originateLsa(0);
          this.floodOspfLsa(rId, lsa, null);
        }
      }
    }
  }

  /** Called when a link fails or is restored. */
  handleLinkStateChange(link: LinkConfig, up: boolean, nowSec: number): void {
    const na = this.host.nodes.get(link.a);
    const nb = this.host.nodes.get(link.b);
    const bothRouters = isL3Router(na) && isL3Router(nb);

    if (!up) {
      this.failureTriggeredAtLeastOnce = true;
      this.activeFailureTimeSec = nowSec;
      this.convergenceMeasuredForFailure = false;
      this.routersRecalculated.clear();
      this.preFailureLsaSeq.clear();
      this.requiredOspfOrigins.clear();
      this.failedLinkEndpoints.clear();

      if (isL3Router(na)) this.failedLinkEndpoints.add(link.a);
      if (isL3Router(nb)) this.failedLinkEndpoints.add(link.b);

      if (this.host.protocol === 'ospf') {
        // Snapshot pre-failure LSA sequence numbers so we verify real flooded LSAs arrived everywhere
        for (const rId of this.routerIds) {
          const ownSeq = this.ospfRouters.get(rId)?.getLsdbSeq(rId) ?? 0;
          this.preFailureLsaSeq.set(rId, ownSeq);
        }
        // Both L3 endpoints of the failed link must originate & propagate a fresh LSA
        if (bothRouters) {
          this.requiredOspfOrigins.add(link.a);
          this.requiredOspfOrigins.add(link.b);
        } else {
          // Switch/server link failure: identify routers that own/adopt this endpoint
          if (isL3Router(na)) this.requiredOspfOrigins.add(link.a);
          if (isL3Router(nb)) this.requiredOspfOrigins.add(link.b);
          const ep = !isL3Router(na) ? na : nb;
          if (ep) {
            const newGw = this.getActiveGatewayForEndpoint(ep);
            if (newGw) this.requiredOspfOrigins.add(newGw.routerId);
          }
        }
      }

      this.computeReferenceOptimalRoutes();

      if (this.host.failureDetection === 'link-down-signal') {
        this.host.logRouting(
          'failure',
          `Link-down signal on ${link.id}: routers notifying immediately`,
          undefined,
          link.id
        );
        if (bothRouters) {
          this.notifyRouterLinkDown(link.a, link.b, link.id, nowSec);
          this.notifyRouterLinkDown(link.b, link.a, link.id, nowSec);
        }
        // Always sync switch active/standby attachments on link-down signal
        this.syncConnectedAttachments(nowSec, true);
      } else {
        // Silent failure: routers do NOT get a link-down signal!
        // They must wait for RIP 180 s timeout or OSPF 40 s dead interval.
        this.host.logRouting(
          'failure',
          `Silent failure on ${link.id}: waiting for ${
            this.host.protocol === 'rip' ? 'RIP 180 s timeout' : 'OSPF 40 s dead interval'
          }`,
          undefined,
          link.id
        );
        // Only switches do physical carrier failover when their own access link goes down
        if (!bothRouters) {
          this.syncConnectedAttachments(nowSec, true);
        }
      }

      this.checkConvergence(nowSec);
    } else {
      // Link restored
      this.syncConnectedAttachments(nowSec, true);
      if (bothRouters) {
        if (this.host.protocol === 'rip') {
          this.ripRouters.get(link.a)?.setConnectedRoute(link.b, link.b, link.id, 1, nowSec, true);
          this.ripRouters.get(link.b)?.setConnectedRoute(link.a, link.a, link.id, 1, nowSec, true);
          this.scheduleRipTrigger(this.ripRouters.get(link.a)!, nowSec);
          this.scheduleRipTrigger(this.ripRouters.get(link.b)!, nowSec);
        } else {
          // Send immediate Hellos on the restored link
          this.sendOspfHello(link.a, link.b, link.id);
          this.sendOspfHello(link.b, link.a, link.id);
        }
      }
      // If a link is restored before convergence finished, recompute ground truth
      if (this.activeFailureTimeSec !== null && !this.convergenceMeasuredForFailure) {
        this.computeReferenceOptimalRoutes();
        this.checkConvergence(nowSec);
      }
    }
  }

  /** Called when a link's routing cost or bandwidth changes live. */
  handleLinkParamsChanged(link: LinkConfig, nowSec: number): void {
    if (this.host.protocol === 'ospf' && link.isUp) {
      const cost = getEffectiveLinkCost(link);
      for (const [rId, peerId] of [
        [link.a, link.b],
        [link.b, link.a],
      ]) {
        const or = this.ospfRouters.get(rId);
        if (!or) continue;
        const nbr = or.neighbors.get(peerId);
        if (nbr) {
          nbr.cost = cost;
          const lsa = or.originateLsa(nowSec);
          this.floodOspfLsa(rId, lsa, null);
        } else if (or.stubs.has(peerId)) {
          or.setStub(peerId, link.id, cost);
          const lsa = or.originateLsa(nowSec);
          this.floodOspfLsa(rId, lsa, null);
        }
      }
    }
  }

  private notifyRouterLinkDown(routerId: string, peerId: string, linkId: string, nowSec: number): void {
    if (this.host.protocol === 'rip') {
      const rr = this.ripRouters.get(routerId);
      if (rr && rr.handleNeighborDown(peerId, linkId, nowSec)) {
        this.routersRecalculated.add(routerId);
        this.scheduleRipTrigger(rr, nowSec);
      }
    } else {
      const or = this.ospfRouters.get(routerId);
      if (or && or.handleLinkDown(linkId)) {
        this.routersRecalculated.add(routerId);
        const lsa = or.originateLsa(nowSec);
        this.floodOspfLsa(routerId, lsa, null);
        this.host.logRouting('routing', `${routerId} flooded LSA after ${linkId} down`, routerId, linkId);
      }
    }
  }

  handleTimer(data: RoutingTimerData, nowSec: number, durationSec: number): void {
    switch (data.kind) {
      case 'rip-periodic': {
        const rr = data.routerId ? this.ripRouters.get(data.routerId) : undefined;
        if (rr) {
          this.sendRipUpdates(rr, false);
          const next = nowSec + RIP_UPDATE_INTERVAL_SEC;
          if (next < durationSec) {
            this.host.scheduleRoutingTimer(next, { kind: 'rip-periodic', routerId: rr.routerId });
          }
        }
        break;
      }
      case 'rip-trigger': {
        const rr = data.routerId ? this.ripRouters.get(data.routerId) : undefined;
        if (rr) {
          rr.pendingTrigger = false;
          rr.lastTriggeredSentSec = nowSec;
          this.sendRipUpdates(rr, true);
        }
        break;
      }
      case 'rip-timeout-check': {
        for (const rr of this.ripRouters.values()) {
          if (rr.checkTimeouts(nowSec)) {
            this.routersRecalculated.add(rr.routerId);
            this.host.logRouting('routing', `${rr.routerId} RIP route timeout (180 s)`, rr.routerId);
            this.scheduleRipTrigger(rr, nowSec);
          }
        }
        this.checkConvergence(nowSec);
        if (nowSec + 1.0 < durationSec) {
          this.host.scheduleRoutingTimer(nowSec + 1.0, { kind: 'rip-timeout-check' });
        }
        break;
      }
      case 'ospf-hello': {
        const or = data.routerId ? this.ospfRouters.get(data.routerId) : undefined;
        if (or) {
          for (const edge of this.host.adjacency.get(or.routerId) ?? []) {
            const peer = this.host.nodes.get(edge.neighbor);
            const link = this.host.links.get(edge.linkId);
            if (!isL3Router(peer) || !link || !link.isUp) continue;
            this.sendOspfHello(or.routerId, edge.neighbor, edge.linkId);
          }
          const next = nowSec + OSPF_HELLO_INTERVAL_SEC;
          if (next < durationSec) {
            this.host.scheduleRoutingTimer(next, { kind: 'ospf-hello', routerId: or.routerId });
          }
        }
        break;
      }
      case 'ospf-dead-check': {
        for (const or of this.ospfRouters.values()) {
          const deadList = or.checkDeadNeighbors(nowSec);
          if (deadList.length > 0) {
            this.routersRecalculated.add(or.routerId);
            this.host.logRouting(
              'routing',
              `${or.routerId} OSPF dead timer (${OSPF_DEAD_INTERVAL_SEC} s) expired for ${deadList.join(', ')}`,
              or.routerId
            );
            const lsa = or.originateLsa(nowSec);
            this.floodOspfLsa(or.routerId, lsa, null);
          }
        }
        this.checkConvergence(nowSec);
        if (nowSec + 1.0 < durationSec) {
          this.host.scheduleRoutingTimer(nowSec + 1.0, { kind: 'ospf-dead-check' });
        }
        break;
      }
    }
  }

  receiveControlPacket(nodeId: string, packet: Packet, incomingLinkId: string, nowSec: number): void {
    const payload = packet.controlPayload as RipPacketPayload | OspfPacketPayload | undefined;
    if (!payload) return;

    if (payload.kind === 'rip-update') {
      const rr = this.ripRouters.get(nodeId);
      if (!rr) return;
      const changed = rr.receiveUpdate(payload, incomingLinkId, nowSec);
      if (this.activeFailureTimeSec !== null && !this.convergenceMeasuredForFailure) {
        this.routersRecalculated.add(nodeId);
      }
      if (changed) {
        this.scheduleRipTrigger(rr, nowSec);
      }
      this.checkConvergence(nowSec);
    } else if (payload.kind === 'ospf-hello') {
      const or = this.ospfRouters.get(nodeId);
      if (!or) return;
      const link = this.host.links.get(incomingLinkId);
      if (!link) return;
      const changed = or.receiveHello(payload.fromRouter, incomingLinkId, getEffectiveLinkCost(link), nowSec);
      if (changed) {
        const lsa = or.originateLsa(nowSec);
        this.floodOspfLsa(nodeId, lsa, null);
      }
    } else if (payload.kind === 'ospf-lsa') {
      const or = this.ospfRouters.get(nodeId);
      if (!or) return;
      const updated = or.receiveLsa(payload.lsa, nowSec);
      if (updated) {
        if (this.activeFailureTimeSec !== null && !this.convergenceMeasuredForFailure) {
          this.routersRecalculated.add(nodeId);
        }
        this.floodOspfLsa(nodeId, payload.lsa, payload.fromRouter);
        this.checkConvergence(nowSec);
      }
    }
  }

  private scheduleRipTrigger(rr: RipRouter, nowSec: number): void {
    if (rr.pendingTrigger) return;
    rr.pendingTrigger = true;
    const when = Math.max(nowSec + 0.01, rr.lastTriggeredSentSec + RIP_TRIGGER_DEBOUNCE_SEC);
    this.host.scheduleRoutingTimer(when, { kind: 'rip-trigger', routerId: rr.routerId });
  }

  private sendRipUpdates(rr: RipRouter, triggered: boolean): void {
    for (const edge of this.host.adjacency.get(rr.routerId) ?? []) {
      const peer = this.host.nodes.get(edge.neighbor);
      const link = this.host.links.get(edge.linkId);
      if (!isL3Router(peer) || !link || !link.isUp) continue;
      const payload = rr.buildUpdateForNeighbor(edge.neighbor, triggered);
      if (payload.entries.length === 0) continue;
      this.host.sendControlPacket(
        rr.routerId,
        edge.neighbor,
        edge.linkId,
        ripPacketSizeBytes(payload.entries.length),
        payload
      );
    }
  }

  private sendOspfHello(srcRouter: string, dstRouter: string, linkId: string): void {
    const payload: OspfPacketPayload = {
      kind: 'ospf-hello',
      fromRouter: srcRouter,
      linkId,
    };
    this.host.sendControlPacket(srcRouter, dstRouter, linkId, PACKET_SIZE.OSPF_HELLO_BYTES, payload);
  }

  private floodOspfLsa(fromRouter: string, lsa: OspfLsa, excludeNeighbor: string | null): void {
    const size = ospfLsaSizeBytes(lsa.links.length);
    for (const edge of this.host.adjacency.get(fromRouter) ?? []) {
      if (excludeNeighbor && edge.neighbor === excludeNeighbor) continue;
      const peer = this.host.nodes.get(edge.neighbor);
      const link = this.host.links.get(edge.linkId);
      if (!isL3Router(peer) || !link || !link.isUp) continue;
      this.host.sendControlPacket(fromRouter, edge.neighbor, edge.linkId, size, {
        kind: 'ospf-lsa',
        fromRouter,
        lsa: {
          ...lsa,
          links: lsa.links.map((l) => ({ ...l })),
        },
      });
    }
  }

  /**
   * Look up next hop strictly from this router's own RIP/OSPF table.
   * Returns null if router has no active route (packet will be dropped).
   */
  lookupNextHop(routerId: string, dstNodeId: string): { nextHop: string; linkId: string } | null {
    if (this.host.protocol === 'rip') {
      return this.ripRouters.get(routerId)?.getNextHop(dstNodeId) ?? null;
    }
    return this.ospfRouters.get(routerId)?.getNextHop(dstNodeId) ?? null;
  }

  getDisplayTables(nowSec: number): Record<string, RoutingTableEntry[]> {
    const labelOf = (id: string): string => {
      const n = this.host.nodes.get(id);
      if (!n) return id;
      return n.subnet ? `${n.id} (${n.subnet})` : n.id;
    };
    const out: Record<string, RoutingTableEntry[]> = {};
    for (const rId of this.routerIds) {
      if (this.host.protocol === 'rip') {
        out[rId] = this.ripRouters.get(rId)?.toDisplayEntries(nowSec, labelOf) ?? [];
      } else {
        out[rId] = this.ospfRouters.get(rId)?.toDisplayEntries(nowSec, labelOf) ?? [];
      }
    }
    return out;
  }

  /** Compute ground-truth optimal next hops strictly for measuring post-failure convergence time. */
  private computeReferenceOptimalRoutes(): void {
    this.expectedOptimal.clear();
    const allIds = Array.from(this.host.nodes.keys());

    for (const srcId of this.routerIds) {
      const dist = new Map<string, number>();
      const visited = new Set<string>();
      dist.set(srcId, 0);

      while (true) {
        let cur: string | null = null;
        let best = Infinity;
        for (const [id, d] of dist.entries()) {
          if (!visited.has(id) && d < best) {
            best = d;
            cur = id;
          }
        }
        if (!cur) break;
        visited.add(cur);

        const curNode = this.host.nodes.get(cur);
        if (cur !== srcId && !isL3Router(curNode)) continue;

        for (const edge of this.host.adjacency.get(cur) ?? []) {
          const link = this.host.links.get(edge.linkId);
          if (!link || !link.isUp) continue;
          const neighborNode = this.host.nodes.get(edge.neighbor);
          // For switches, respect active uplink
          if (neighborNode?.kind === 'switch') {
            const gw = this.getActiveGatewayForEndpoint(neighborNode);
            if (!gw || gw.linkId !== edge.linkId) continue;
          }
          const w = this.host.protocol === 'ospf' ? getEffectiveLinkCost(link) : 1;
          const alt = best + w;
          if (alt < (dist.get(edge.neighbor) ?? Infinity)) {
            dist.set(edge.neighbor, alt);
          }
        }
      }

      // Compute reverse distance from every reachable dst to find ALL equal-cost valid next hops
      for (const dstId of allIds) {
        if (dstId === srcId) continue;
        const optDist = dist.get(dstId);
        if (optDist === undefined) {
          this.expectedOptimal.set(`${srcId}->${dstId}`, {
            optimalMetric: Infinity,
            validNextHops: new Set(),
          });
          continue;
        }

        const validNextHops = new Set<string>();
        // Shortest distance from every node to dstId
        const distToDst = this.distancesTo(dstId);
        for (const edge of this.host.adjacency.get(srcId) ?? []) {
          const link = this.host.links.get(edge.linkId);
          if (!link || !link.isUp) continue;
          const neighborNode = this.host.nodes.get(edge.neighbor);
          if (neighborNode?.kind === 'switch') {
            const gw = this.getActiveGatewayForEndpoint(neighborNode);
            if (!gw || gw.linkId !== edge.linkId) continue;
          }
          const w = this.host.protocol === 'ospf' ? getEffectiveLinkCost(link) : 1;
          const dFromNbr = distToDst.get(edge.neighbor);
          if (dFromNbr !== undefined && w + dFromNbr === optDist) {
            validNextHops.add(edge.neighbor);
          }
        }
        this.expectedOptimal.set(`${srcId}->${dstId}`, {
          optimalMetric: optDist,
          validNextHops,
        });
      }
    }
  }

  private distancesTo(dstId: string): Map<string, number> {
    const dist = new Map<string, number>();
    const visited = new Set<string>();
    dist.set(dstId, 0);

    while (true) {
      let cur: string | null = null;
      let best = Infinity;
      for (const [id, d] of dist.entries()) {
        if (!visited.has(id) && d < best) {
          best = d;
          cur = id;
        }
      }
      if (!cur) break;
      visited.add(cur);

      const curNode = this.host.nodes.get(cur);
      if (cur !== dstId && !isL3Router(curNode)) continue;

      for (const edge of this.host.adjacency.get(cur) ?? []) {
        const link = this.host.links.get(edge.linkId);
        if (!link || !link.isUp) continue;
        if (curNode?.kind === 'switch') {
          const gw = this.getActiveGatewayForEndpoint(curNode);
          if (!gw || gw.linkId !== edge.linkId) continue;
        }
        const w = this.host.protocol === 'ospf' ? getEffectiveLinkCost(link) : 1;
        const alt = best + w;
        if (alt < (dist.get(edge.neighbor) ?? Infinity)) {
          dist.set(edge.neighbor, alt);
        }
      }
    }
    return dist;
  }

  /**
   * Verify whether EVERY L3 router has:
   * 1. Actually received the failure information (post-failure LSAs propagated over real links in OSPF,
   *    or processed post-failure update/timeout in RIP),
   * 2. Rerun its route calculation (SPF or distance-vector update), AND
   * 3. Valid optimal post-failure routes matching the ground-truth topology.
   */
  private checkConvergence(nowSec: number): void {
    if (!this.failureTriggeredAtLeastOnce || this.activeFailureTimeSec === null) return;
    if (this.convergenceMeasuredForFailure) return;

    if (this.host.protocol === 'ospf') {
      // Every reachable L3 router must hold every post-failure LSA originated by the failed link endpoints
      for (const rId of this.routerIds) {
        const or = this.ospfRouters.get(rId);
        if (!or) return;
        for (const origin of this.requiredOspfOrigins) {
          // Only require origin LSA if there is a path from `origin` to `rId`
          const key = `${rId}->${origin}`;
          const reachable = origin === rId || (this.expectedOptimal.get(key)?.optimalMetric ?? Infinity) < Infinity;
          if (!reachable) continue;
          const preSeq = this.preFailureLsaSeq.get(origin) ?? 0;
          if (or.getLsdbSeq(origin) <= preSeq) {
            return; // Router has NOT yet received the post-failure LSA over the simulated links!
          }
        }
        // Also require that every router has actually recalculated SPF after the failure
        if (!this.routersRecalculated.has(rId) && this.requiredOspfOrigins.size > 0) {
          return;
        }
      }
    } else {
      // RIP: at least every router with a changed/affected route must have recalculated,
      // and we require every L3 router in the network to have processed post-failure info
      // (either a link-down poison, timeout, or incoming RIP update) before stopping the clock.
      for (const rId of this.routerIds) {
        if (!this.routersRecalculated.has(rId)) return;
      }
    }

    for (const [key, exp] of this.expectedOptimal.entries()) {
      const [srcId, dstId] = key.split('->');
      const actual = this.lookupNextHop(srcId, dstId);
      if (exp.optimalMetric === Infinity) {
        if (actual !== null) return; // Still has stale route to unreachable dst
      } else {
        if (!actual) return; // Missing route
        const link = this.host.links.get(actual.linkId);
        if (!link || !link.isUp) return; // Still pointing to a dead link!
        if (!exp.validNextHops.has(actual.nextHop)) return; // Not yet optimal
      }
    }

    const elapsed = Math.max(0, nowSec - this.activeFailureTimeSec);
    this.convergenceMeasuredForFailure = true;
    this.host.setConvergenceTime(elapsed);
    this.host.logRouting(
      'routing',
      `All routers converged (${this.host.protocol.toUpperCase()}) in ${elapsed.toFixed(3)} s`
    );
  }
}
