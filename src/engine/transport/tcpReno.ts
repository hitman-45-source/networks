import type { TcpCongestionAlgo } from './tcpBase';

/**
 * TCP Reno congestion control (RFC 5681):
 * - AIMD: +1 MSS per RTT in congestion avoidance (`cwnd += 1 / cwnd` per ACK)
 * - Multiplicative decrease on loss/ECN: ssthresh = cwnd / 2, cwnd = ssthresh
 * - Timeout: ssthresh = cwnd / 2, cwnd = 1 (slow start)
 */
export class TcpReno implements TcpCongestionAlgo {
  public readonly variant = 'reno' as const;

  onAvoidanceAck(cwnd: number, _srttSec: number, _nowSec: number): number {
    return cwnd + 1 / Math.max(1, cwnd);
  }

  onMultiplicativeDecrease(cwnd: number, _nowSec: number): { cwnd: number; ssthresh: number } {
    const ssthresh = Math.max(2, cwnd / 2);
    return { cwnd: ssthresh, ssthresh };
  }

  onTimeout(cwnd: number, _nowSec: number): { cwnd: number; ssthresh: number } {
    const ssthresh = Math.max(2, cwnd / 2);
    return { cwnd: 1, ssthresh };
  }
}
