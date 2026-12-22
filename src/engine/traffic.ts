import { BITS_PER_BYTE, MBPS_TO_BPS, PACKET_SIZE } from './packetSizes';
import type { FlowSpec, TrafficType } from './types';

/**
 * Default department traffic mix designed around a 20 Mbps ISP bottleneck:
 * - Voice / video class (UDP CBR, High): ~3.6 Mbps total to Internet
 * - LMS / web browsing (TCP short bursts, Medium): mix to local LMS_SRV (no ISP load) & Internet
 * - File download (TCP bulk, Low): long-lived transfers across ISP uplink
 * - Background flood (UDP, Low, toggleable): congestion stress across ISP uplink
 */
export function createDefaultFlows(floodEnabled: boolean, floodRateMbps = 12): FlowSpec[] {
  return [
    // High priority: Voice / video class (UDP CBR)
    {
      id: 'F_VOICE_SEM',
      label: 'Seminar Live Stream',
      srcNode: 'SW_SEM',
      dstNode: 'INET',
      trafficType: 'voice',
      transport: 'udp',
      priority: 'high',
      rateMbps: 2.0,
      startTime: 2.0,
      enabled: true,
    },
    {
      id: 'F_VOICE_HOD',
      label: 'HOD Video Call',
      srcNode: 'SW_HOD',
      dstNode: 'INET',
      trafficType: 'voice',
      transport: 'udp',
      priority: 'high',
      rateMbps: 1.2,
      startTime: 2.0,
      enabled: true,
    },
    {
      id: 'F_VOICE_FAC',
      label: 'Faculty VoIP',
      srcNode: 'SW_FAC',
      dstNode: 'INET',
      trafficType: 'voice',
      transport: 'udp',
      priority: 'high',
      rateMbps: 0.4,
      startTime: 2.0,
      enabled: true,
    },
    // Medium priority: LMS / web browsing (TCP short bursts, server -> client)
    {
      id: 'F_LMS_LAB1',
      label: 'CS Lab 1 LMS (Local)',
      srcNode: 'LMS_SRV',
      dstNode: 'SW_LAB1',
      trafficType: 'lms',
      transport: 'tcp',
      priority: 'medium',
      rateMbps: 4.0,
      startTime: 2.2,
      enabled: true,
      burstOnMeanSec: 0.6,
      burstOffMeanSec: 1.0,
      burstBytes: 120_000,
    },
    {
      id: 'F_WEB_WIFI',
      label: 'Wi-Fi Web Browsing',
      srcNode: 'INET',
      dstNode: 'AP_WIFI',
      trafficType: 'lms',
      transport: 'tcp',
      priority: 'medium',
      rateMbps: 5.0,
      startTime: 2.4,
      enabled: true,
      burstOnMeanSec: 0.5,
      burstOffMeanSec: 1.1,
      burstBytes: 150_000,
    },
    {
      id: 'F_WEB_FAC',
      label: 'Faculty Research Web',
      srcNode: 'INET',
      dstNode: 'SW_FAC',
      trafficType: 'lms',
      transport: 'tcp',
      priority: 'medium',
      rateMbps: 3.5,
      startTime: 2.6,
      enabled: true,
      burstOnMeanSec: 0.45,
      burstOffMeanSec: 1.2,
      burstBytes: 120_000,
    },
    // Low priority: File downloads (TCP bulk, long-lived, server -> client across ISP->CORE)
    {
      id: 'F_FILE_LAB1',
      label: 'CS Lab 1 Bulk Download',
      srcNode: 'INET',
      dstNode: 'SW_LAB1',
      trafficType: 'file',
      transport: 'tcp',
      priority: 'low',
      rateMbps: 8.0,
      startTime: 2.5,
      enabled: true,
    },
    {
      id: 'F_FILE_LAB2',
      label: 'CS Lab 2 Bulk Download',
      srcNode: 'INET',
      dstNode: 'SW_LAB2',
      trafficType: 'file',
      transport: 'tcp',
      priority: 'low',
      rateMbps: 8.0,
      startTime: 2.8,
      enabled: true,
    },
    // Low priority: Background UDP flood (toggleable, downstream ISP->CORE congestion stress)
    {
      id: 'F_FLOOD_WIFI',
      label: 'Background UDP Flood',
      srcNode: 'INET',
      dstNode: 'AP_WIFI',
      trafficType: 'flood',
      transport: 'udp',
      priority: 'low',
      rateMbps: floodRateMbps,
      startTime: 2.0,
      enabled: floodEnabled,
    },
  ];
}

export function getPacketSizesForTraffic(type: Exclude<TrafficType, 'control'>): {
  totalBytes: number;
  payloadBytes: number;
} {
  switch (type) {
    case 'voice':
      return {
        totalBytes: PACKET_SIZE.VOICE_TOTAL_BYTES,
        payloadBytes: PACKET_SIZE.VOICE_PAYLOAD_BYTES,
      };
    case 'flood':
      return {
        totalBytes: PACKET_SIZE.FLOOD_TOTAL_BYTES,
        payloadBytes: PACKET_SIZE.FLOOD_PAYLOAD_BYTES,
      };
    case 'lms':
    case 'file':
      return {
        totalBytes: PACKET_SIZE.DATA_TOTAL_BYTES,
        payloadBytes: PACKET_SIZE.DATA_PAYLOAD_BYTES,
      };
  }
}

export function packetIntervalSec(rateMbps: number, totalBytes: number): number {
  const bps = rateMbps * MBPS_TO_BPS;
  if (bps <= 0) return Infinity;
  return (totalBytes * BITS_PER_BYTE) / bps;
}
