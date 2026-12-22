import { PACKET_SIZE } from '../packetSizes';
import type { RoutingTableEntry } from '../types';

export const OSPF_HELLO_INTERVAL_SEC = 10;
export const OSPF_DEAD_INTERVAL_SEC = 40;

export interface OspfLinkAd {
  neighborId: string;
  linkId: string;
  cost: number;
  isStub: boolean;
}

export interface OspfLsa {
  originId: string;
  seqNum: number;
  ageSec: number;
  generatedAtSec: number;
  links: OspfLinkAd[];
}

export interface OspfHelloPayload {
  kind: 'ospf-hello';
  fromRouter: string;
  linkId: string;
}

export interface OspfLsaPayload {
  kind: 'ospf-lsa';
  fromRouter: string;
  lsa: OspfLsa;
}

export type OspfPacketPayload = OspfHelloPayload | OspfLsaPayload;

export interface OspfRouteState {
  destination: string;
  nextHop: string;
  interfaceLinkId: string;
  cost: number;
  isConnected: boolean;
  updatedAtSec: number;
}

export function ospfLsaSizeBytes(linkCount: number): number {
  return PACKET_SIZE.OSPF_LSA_HEADER_BYTES + linkCount * PACKET_SIZE.OSPF_LSA_LINK_BYTES;
}

/**
 * Per-router single-area OSPF state machine (simplified):
 * - Hello interval: 10 s (64 B packets)
 * - Dead interval: 40 s
 * - LSA flooding with sequence numbers
 * - Dijkstra SPF over cost = max(1, round(100 / bandwidthMbps)) (or manual override)
 */
export class OspfRouter {
  public readonly routerId: string;
  /** Live router neighbors discovered via Hello packets: neighborId -> lastHelloTimeSec + linkId */
  public readonly neighbors = new Map<string, { linkId: string; cost: number; lastHelloSec: number }>();
  /** Directly attached non-router destinations (switches active here, local server, internet) */
  public readonly stubs = new Map<string, { linkId: string; cost: number }>();
  /** Link-State Database indexed by origin router ID */
  public readonly lsdb = new Map<string, OspfLsa>();
  /** Computed shortest-path routing table */
  public readonly table = new Map<string, OspfRouteState>();

  private lsaSeq = 0;

  constructor(routerId: string) {
    this.routerId = routerId;
  }

  setStub(dstId: string, linkId: string, cost: number): boolean {
    const prev = this.stubs.get(dstId);
    if (prev && prev.linkId === linkId && prev.cost === cost) return false;
    this.stubs.set(dstId, { linkId, cost });
    return true;
  }

  removeStub(dstId: string): boolean {
    return this.stubs.delete(dstId);
  }

  /** Receive a Hello packet from a peer router. Returns true if peer is newly discovered. */
  receiveHello(fromRouter: string, linkId: string, cost: number, nowSec: number): boolean {
    const existing = this.neighbors.get(fromRouter);
    if (existing) {
      existing.lastHelloSec = nowSec;
      const changed = existing.linkId !== linkId || existing.cost !== cost;
      existing.linkId = linkId;
      existing.cost = cost;
      return changed;
    }
    this.neighbors.set(fromRouter, { linkId, cost, lastHelloSec: nowSec });
    return true;
  }

  /** Immediate neighbor removal on link-down signal. Returns true if a neighbor was removed. */
  handleLinkDown(linkId: string): boolean {
    let changed = false;
    for (const [nbrId, info] of this.neighbors.entries()) {
      if (info.linkId === linkId) {
        this.neighbors.delete(nbrId);
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Check for neighbors that missed Hellos beyond OSPF_DEAD_INTERVAL_SEC (40 s).
   * Returns list of newly dead neighbor IDs.
   */
  checkDeadNeighbors(nowSec: number): string[] {
    const dead: string[] = [];
    for (const [nbrId, info] of this.neighbors.entries()) {
      if (nowSec - info.lastHelloSec >= OSPF_DEAD_INTERVAL_SEC) {
        this.neighbors.delete(nbrId);
        dead.push(nbrId);
      }
    }
    return dead;
  }

  /** Originate a fresh Router-LSA reflecting current live neighbors and stub areas. */
  originateLsa(nowSec: number): OspfLsa {
    this.lsaSeq++;
    const links: OspfLinkAd[] = [];
    for (const [nbrId, info] of this.neighbors.entries()) {
      links.push({
        neighborId: nbrId,
        linkId: info.linkId,
        cost: info.cost,
        isStub: false,
      });
    }
    for (const [stubId, info] of this.stubs.entries()) {
      links.push({
        neighborId: stubId,
        linkId: info.linkId,
        cost: info.cost,
        isStub: true,
      });
    }
    const lsa: OspfLsa = {
      originId: this.routerId,
      seqNum: this.lsaSeq,
      ageSec: 0,
      generatedAtSec: nowSec,
      links,
    };
    this.lsdb.set(this.routerId, lsa);
    this.runSpf(nowSec);
    return lsa;
  }

  /**
   * Process an incoming LSA. If strictly newer (higher seqNum), install it,
   * recompute Dijkstra SPF, and return true so the caller floods it further.
   */
  receiveLsa(lsa: OspfLsa, nowSec: number): boolean {
    if (lsa.originId === this.routerId) return false;
    const existing = this.lsdb.get(lsa.originId);
    if (existing && existing.seqNum >= lsa.seqNum) {
      return false;
    }
    // Deep copy link list to guarantee strict router-local LSDB isolation
    this.lsdb.set(lsa.originId, {
      originId: lsa.originId,
      seqNum: lsa.seqNum,
      ageSec: lsa.ageSec,
      generatedAtSec: lsa.generatedAtSec,
      links: lsa.links.map((l) => ({ ...l })),
    });
    this.runSpf(nowSec);
    return true;
  }

  /**
   * Dijkstra Shortest Path First computation solely over this router's LSDB.
   * For transit router-to-router edges, requires bidirectional adjacency
   * (or neighbor present in this router's live table) for safety against stale LSAs.
   */
  runSpf(nowSec: number): void {
    const dist = new Map<string, number>();
    const firstHop = new Map<string, { nextHop: string; linkId: string }>();
    const visited = new Set<string>();
    const newTable = new Map<string, OspfRouteState>();

    dist.set(this.routerId, 0);

    while (true) {
      let current: string | null = null;
      let bestDist = Infinity;
      for (const [id, d] of dist.entries()) {
        if (!visited.has(id) && d < bestDist) {
          bestDist = d;
          current = id;
        }
      }
      if (!current) break;
      visited.add(current);

      const lsa = this.lsdb.get(current);
      if (!lsa) continue;

      for (const edge of lsa.links) {
        // Stub destinations (switches, LMS_SRV, INET) are leaf nodes (no transit)
        if (edge.isStub) {
          const totalCost = bestDist + edge.cost;
          const prevBest = dist.get(edge.neighborId) ?? Infinity;
          if (totalCost < prevBest) {
            dist.set(edge.neighborId, totalCost);
            if (current === this.routerId) {
              firstHop.set(edge.neighborId, { nextHop: edge.neighborId, linkId: edge.linkId });
            } else {
              const fh = firstHop.get(current);
              if (fh) firstHop.set(edge.neighborId, fh);
            }
          }
          continue;
        }

        // For router-to-router links originating from `this.routerId`, require active neighbor entry
        if (current === this.routerId && !this.neighbors.has(edge.neighborId)) continue;

        // Verify two-way check when destination's LSA is already present
        const peerLsa = this.lsdb.get(edge.neighborId);
        if (peerLsa) {
          const hasBackEdge = peerLsa.links.some((l) => !l.isStub && l.neighborId === current);
          if (!hasBackEdge) continue;
        }

        const alt = bestDist + edge.cost;
        if (alt < (dist.get(edge.neighborId) ?? Infinity)) {
          dist.set(edge.neighborId, alt);
          if (current === this.routerId) {
            firstHop.set(edge.neighborId, { nextHop: edge.neighborId, linkId: edge.linkId });
          } else {
            const fh = firstHop.get(current);
            if (fh) firstHop.set(edge.neighborId, fh);
          }
        }
      }
    }

    for (const [dst, cost] of dist.entries()) {
      if (dst === this.routerId) continue;
      const fh = firstHop.get(dst);
      if (!fh) continue;
      const isConnected = this.stubs.has(dst) && fh.nextHop === dst;
      newTable.set(dst, {
        destination: dst,
        nextHop: fh.nextHop,
        interfaceLinkId: fh.linkId,
        cost,
        isConnected,
        updatedAtSec: nowSec,
      });
    }

    this.table.clear();
    for (const [k, v] of newTable.entries()) {
      this.table.set(k, v);
    }
  }

  getLsdbSeq(originId: string): number {
    return this.lsdb.get(originId)?.seqNum ?? 0;
  }

  getNextHop(destination: string): { nextHop: string; linkId: string } | null {
    const entry = this.table.get(destination);
    if (!entry) return null;
    return { nextHop: entry.nextHop, linkId: entry.interfaceLinkId };
  }

  toDisplayEntries(nowSec: number, destLabelLookup: (id: string) => string): RoutingTableEntry[] {
    const list: RoutingTableEntry[] = [];
    for (const entry of this.table.values()) {
      list.push({
        destination: destLabelLookup(entry.destination),
        nextHop: entry.nextHop,
        interfaceLinkId: entry.interfaceLinkId,
        metric: entry.cost,
        protocol: entry.isConnected ? 'connected' : 'ospf',
        ageSec: Math.max(0, nowSec - entry.updatedAtSec),
        state: 'active',
      });
    }
    return list.sort((a, b) => a.destination.localeCompare(b.destination));
  }
}
