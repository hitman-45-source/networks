import type { TcpCongestionAlgo } from './tcpBase';

const CUBIC_C = 0.4;
const CUBIC_BETA = 0.7;

/**
 * TCP CUBIC congestion control (RFC 8312):
 * - Cubic window growth: W_cubic(t) = C * (t - K)^3 + W_max
 *   where K = cbrt(W_max * (1 - beta) / C)
 * - Fast convergence when W_max decreases
 * - TCP-friendly region check so CUBIC never grows slower than Reno on low-BDP paths
 * - Multiplicative decrease retains 70% of cwnd (beta = 0.7) vs Reno's 50%
 */
export class TcpCubic implements TcpCongestionAlgo {
  public readonly variant = 'cubic' as const;

  private wMax = 0;
  private lastWMax = 0;
  private k = 0;
  private epochStartSec: number | null = null;

  private enterDecrease(cwnd: number, nowSec: number): number {
    if (cwnd < this.lastWMax) {
      // Fast convergence
      this.lastWMax = cwnd;
      this.wMax = cwnd * ((1 + CUBIC_BETA) / 2);
    } else {
      this.lastWMax = cwnd;
      this.wMax = cwnd;
    }
    this.k = Math.cbrt((this.wMax * (1 - CUBIC_BETA)) / CUBIC_C);
    this.epochStartSec = nowSec;
    return Math.max(2, cwnd * CUBIC_BETA);
  }

  onAvoidanceAck(cwnd: number, srttSec: number, nowSec: number): number {
    if (this.epochStartSec === null) {
      this.epochStartSec = nowSec;
      if (this.wMax <= cwnd) {
        this.wMax = cwnd;
        this.k = 0;
      } else {
        this.k = Math.cbrt((this.wMax - cwnd) / CUBIC_C);
      }
    }

    const t = Math.max(0, nowSec - this.epochStartSec);
    const wCubic = CUBIC_C * Math.pow(t - this.k, 3) + this.wMax;

    // TCP-friendly region estimate (Reno equivalence)
    const rtt = Math.max(0.005, srttSec);
    const wTcp =
      this.wMax * CUBIC_BETA +
      ((3 * (1 - CUBIC_BETA)) / (1 + CUBIC_BETA)) * (t / rtt);

    const target = Math.max(wCubic, wTcp, cwnd);
    const inc = (target - cwnd) / Math.max(1, cwnd);
    return cwnd + Math.max(0, inc);
  }

  onMultiplicativeDecrease(cwnd: number, nowSec: number): { cwnd: number; ssthresh: number } {
    const ssthresh = this.enterDecrease(cwnd, nowSec);
    return { cwnd: ssthresh, ssthresh };
  }

  onTimeout(cwnd: number, nowSec: number): { cwnd: number; ssthresh: number } {
    const ssthresh = this.enterDecrease(cwnd, nowSec);
    this.epochStartSec = null;
    return { cwnd: 1, ssthresh };
  }
}
