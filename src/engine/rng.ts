/**
 * Deterministic seeded PRNG (Mulberry32).
 * Same seed always produces the exact same sequence of numbers in [0, 1).
 */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    // Normalize seed to unsigned 32-bit integer
    this.state = seed >>> 0;
  }

  /** Returns a float uniformly distributed in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float uniformly distributed in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Returns an integer uniformly distributed in [min, max]. */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /** Returns an exponentially distributed value with the given mean (> 0). */
  exponential(mean: number): number {
    // Avoid log(0)
    const u = Math.max(1e-12, 1 - this.next());
    return -mean * Math.log(u);
  }

  getState(): number {
    return this.state;
  }

  setState(state: number): void {
    this.state = state >>> 0;
  }
}
