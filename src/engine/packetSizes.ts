/** Exact SI unit conversions required by spec: 1 Mbps = 1,000,000 bit/s */
export const BITS_PER_BYTE = 8;
export const MBPS_TO_BPS = 1_000_000;

/** On-wire packet sizes in bytes */
export const PACKET_SIZE = {
  /** Standard Ethernet/IPv4/TCP data packet (incl. 40 B IP+TCP header) */
  DATA_TOTAL_BYTES: 1500,
  /** Header overhead for TCP/IPv4 data packets */
  TCP_IP_HEADER_BYTES: 40,
  /** Payload bytes for a full 1500 B data packet */
  DATA_PAYLOAD_BYTES: 1460,
  /** TCP ACK packet (20 B IP + 20 B TCP + Ethernet/L2 framing rounded cleanly) */
  ACK_BYTES: 64,
  /** Voice/video CBR UDP packet (e.g. 160 B codec payload + 40 B headers) */
  VOICE_TOTAL_BYTES: 200,
  VOICE_PAYLOAD_BYTES: 160,
  /** UDP header + IPv4 header */
  UDP_IP_HEADER_BYTES: 28,
  /** Background UDP flood packet */
  FLOOD_TOTAL_BYTES: 1500,
  FLOOD_PAYLOAD_BYTES: 1472,
  /** RIPv2 packet base (20 B IP + 8 B UDP + 4 B RIP header) + 20 B per route entry */
  RIP_HEADER_BYTES: 32,
  RIP_ENTRY_BYTES: 20,
  /** OSPF Hello packet (IP + OSPF header + Hello body) */
  OSPF_HELLO_BYTES: 64,
  /** OSPF LSA update base + 12 B per link descriptor */
  OSPF_LSA_HEADER_BYTES: 44,
  OSPF_LSA_LINK_BYTES: 12,
} as const;

export function serializationDelaySec(sizeBytes: number, bandwidthMbps: number): number {
  const capacityBps = bandwidthMbps * MBPS_TO_BPS;
  if (capacityBps <= 0) return Infinity;
  return (sizeBytes * BITS_PER_BYTE) / capacityBps;
}
