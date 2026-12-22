import { PACKET_SIZE } from '../packetSizes';
import type { RoutingTableEntry } from '../types';

export const RIP_INFINITY = 16;
export const RIP_UPDATE_INTERVAL_SEC = 30;
export const RIP_TIMEOUT_SEC = 180;
export const RIP_GARBAGE_COLLECT_SEC = 120;
export const RIP_TRIGGER_DEBOUNCE_SEC = 0.1;

export interface RipVectorEntry {
  destination: string;
  metric: number;
}

export interface RipPacketPayload {
  kind: 'rip-update';
  fromRouter: string;
  entries: RipVectorEntry[];
  triggered: boolean;
}

export interface RipRouteState {
  destination: string;
  nextHop: string;
  interfaceLinkId: string;
  metric: number;
  lastUpdatedSec: number;
  learned: boolean;
  state: 'active' | 'poisoned' | 'stale';
  poisonedAtSec?: number;
}

export function ripPacketSizeBytes(entryCount: number): number {
  return PACKET_SIZE.RIP_HEADER_BYTES + entryCount * PACKET_SIZE.RIP_ENTRY_BYTES;
}

/**
 * Per-router RIPv2 state machine (simplified):
 * - Distance vector, hop count metric, infinity = 16
 * - Periodic updates every 30 s + triggered updates on route change
 * - Route timeout = 180 s (marks poisoned at 16 and triggers update)
 * - Split horizon with poison reverse
 */
export class RipRouter {
  public readonly routerId: string;
  public readonly table = new Map<string, RipRouteState>();
  public lastTriggeredSentSec = -Infinity;
  public pendingTrigger = false;

  constructor(routerId: string) {
    this.routerId = routerId;
  }

  /** Install or refresh a directly connected destination (metric 0 for own node/attached area). */
  setConnectedRoute(
    destination: string,
    nextHop: string,
    linkId: string,
    metric: number,
    nowSec: number,
    isPeerRouter = false
  ): boolean {
    const existing = this.table.get(destination);
    if (
      existing &&
      existing.nextHop === nextHop &&
      existing.interfaceLinkId === linkId &&
      existing.metric === metric &&
      existing.state === 'active'
    ) {
      existing.lastUpdatedSec = nowSec;
      return false;
    }
    this.table.set(destination, {
      destination,
      nextHop,
      interfaceLinkId: linkId,
      metric,
      lastUpdatedSec: nowSec,
      // Peer router adjacency routes are refreshed by periodic RIP updates so silent failures time out at 180 s
      learned: isPeerRouter,
      state: 'active',
    });
    return true;
  }

  /** Withdraw a directly connected destination (poison to metric 16). */
  poisonConnectedRoute(destination: string, nowSec: number): boolean {
    const existing = this.table.get(destination);
    if (!existing || existing.learned || existing.metric >= RIP_INFINITY) return false;
    existing.metric = RIP_INFINITY;
    existing.state = 'poisoned';
    existing.poisonedAtSec = nowSec;
    existing.lastUpdatedSec = nowSec;
    return true;
  }

  /** Handle interface-down signal immediately (link-down-signal mode). */
  handleNeighborDown(neighborId: string, linkId: string, nowSec: number): boolean {
    let changed = false;
    for (const entry of this.table.values()) {
      if (
        (entry.nextHop === neighborId || entry.interfaceLinkId === linkId) &&
        entry.metric < RIP_INFINITY
      ) {
        entry.metric = RIP_INFINITY;
        entry.state = 'poisoned';
        entry.poisonedAtSec = nowSec;
        entry.lastUpdatedSec = nowSec;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Build the RIP update payload to send to `neighborId` applying
   * **split horizon with poison reverse**: routes learned from `neighborId`
   * are advertised back to it with metric = 16 (infinity).
   */
  buildUpdateForNeighbor(neighborId: string, triggered: boolean): RipPacketPayload {
    const entries: RipVectorEntry[] = [];
    for (const route of this.table.values()) {
      if (route.destination === this.routerId) continue;
      // Split horizon with poison reverse
      const advertisedMetric =
        route.learned && route.nextHop === neighborId ? RIP_INFINITY : route.metric;
      entries.push({
        destination: route.destination,
        metric: Math.min(RIP_INFINITY, advertisedMetric),
      });
    }
    return {
      kind: 'rip-update',
      fromRouter: this.routerId,
      entries,
      triggered,
    };
  }

  /**
   * Process an incoming RIP update from `fromRouter` arriving on `incomingLinkId`.
   * Returns true if any forwarding entry changed (to trigger an update).
   */
  receiveUpdate(
    payload: RipPacketPayload,
    incomingLinkId: string,
    nowSec: number
  ): boolean {
    const sender = payload.fromRouter;
    let changed = false;

    // Receiving a valid RIP update from directly-connected neighbor `sender`
    // refreshes the 1-hop route to `sender` itself (so live neighbors never time out).
    const existingSender = this.table.get(sender);
    if (!existingSender || existingSender.metric > 1 || existingSender.state !== 'active') {
      this.table.set(sender, {
        destination: sender,
        nextHop: sender,
        interfaceLinkId: incomingLinkId,
        metric: 1,
        lastUpdatedSec: nowSec,
        learned: true,
        state: 'active',
      });
      changed = true;
    } else if (existingSender.nextHop === sender) {
      existingSender.interfaceLinkId = incomingLinkId;
      existingSender.lastUpdatedSec = nowSec;
    }

    for (const incoming of payload.entries) {
      const dst = incoming.destination;
      if (dst === this.routerId) continue;

      const advertised = Math.min(RIP_INFINITY, incoming.metric);
      const newMetric = Math.min(RIP_INFINITY, advertised + 1);
      const existing = this.table.get(dst);

      // Never overwrite a directly connected active route with a worse learned route
      if (existing && !existing.learned && existing.state === 'active' && newMetric >= existing.metric) {
        continue;
      }

      if (!existing) {
        if (newMetric < RIP_INFINITY) {
          this.table.set(dst, {
            destination: dst,
            nextHop: sender,
            interfaceLinkId: incomingLinkId,
            metric: newMetric,
            lastUpdatedSec: nowSec,
            learned: true,
            state: 'active',
          });
          changed = true;
        }
        continue;
      }

      // Update from the current next hop (trust it even if metric increased or became infinity)
      if (existing.learned && existing.nextHop === sender) {
        if (newMetric >= RIP_INFINITY) {
          if (existing.metric < RIP_INFINITY) {
            existing.metric = RIP_INFINITY;
            existing.state = 'poisoned';
            existing.poisonedAtSec = nowSec;
            existing.lastUpdatedSec = nowSec;
            changed = true;
          }
        } else {
          const metricChanged = existing.metric !== newMetric || existing.state !== 'active';
          existing.metric = newMetric;
          existing.interfaceLinkId = incomingLinkId;
          existing.state = 'active';
          existing.poisonedAtSec = undefined;
          existing.lastUpdatedSec = nowSec;
          if (metricChanged) changed = true;
        }
        continue;
      }

      // Better route from a different neighbor
      if (newMetric < existing.metric) {
        existing.nextHop = sender;
        existing.interfaceLinkId = incomingLinkId;
        existing.metric = newMetric;
        existing.learned = true;
        existing.state = 'active';
        existing.poisonedAtSec = undefined;
        existing.lastUpdatedSec = nowSec;
        changed = true;
      }
    }

    return changed;
  }

  /**
   * Check for RIP route timeouts (180 s) and garbage collection (120 s after poison).
   * Returns true if any route timed out (should trigger an update).
   */
  checkTimeouts(nowSec: number): boolean {
    let changed = false;
    for (const [dst, entry] of this.table.entries()) {
      if (!entry.learned) continue;

      if (entry.state === 'active' && nowSec - entry.lastUpdatedSec >= RIP_TIMEOUT_SEC) {
        entry.metric = RIP_INFINITY;
        entry.state = 'poisoned';
        entry.poisonedAtSec = nowSec;
        changed = true;
      } else if (
        entry.state === 'poisoned' &&
        entry.poisonedAtSec !== undefined &&
        nowSec - entry.poisonedAtSec >= RIP_GARBAGE_COLLECT_SEC
      ) {
        this.table.delete(dst);
      }
    }
    return changed;
  }

  getNextHop(destination: string): { nextHop: string; linkId: string } | null {
    const entry = this.table.get(destination);
    if (!entry || entry.state !== 'active' || entry.metric >= RIP_INFINITY) {
      return null;
    }
    return { nextHop: entry.nextHop, linkId: entry.interfaceLinkId };
  }

  toDisplayEntries(nowSec: number, destLabelLookup: (id: string) => string): RoutingTableEntry[] {
    const list: RoutingTableEntry[] = [];
    for (const entry of this.table.values()) {
      list.push({
        destination: destLabelLookup(entry.destination),
        nextHop: entry.nextHop,
        interfaceLinkId: entry.interfaceLinkId,
        metric: entry.metric,
        protocol: entry.learned ? 'rip' : 'connected',
        ageSec: Math.max(0, nowSec - entry.lastUpdatedSec),
        state: entry.state,
      });
    }
    return list.sort((a, b) => a.destination.localeCompare(b.destination));
  }
}
