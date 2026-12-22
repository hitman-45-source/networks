import type { SimEvent, SimEventType } from './types';

/**
 * Deterministic binary min-heap priority queue ordered by (time, seq).
 * Equal timestamps always dequeue in FIFO insertion order.
 */
export class EventQueue {
  private heap: SimEvent[] = [];
  private nextSeq = 0;

  get size(): number {
    return this.heap.length;
  }

  isEmpty(): boolean {
    return this.heap.length === 0;
  }

  clear(): void {
    this.heap = [];
    this.nextSeq = 0;
  }

  peek(): SimEvent | undefined {
    return this.heap[0];
  }

  push(time: number, type: SimEventType, data: unknown): SimEvent {
    const event: SimEvent = {
      time,
      seq: this.nextSeq++,
      type,
      data,
    };
    this.heap.push(event);
    this.siftUp(this.heap.length - 1);
    return event;
  }

  pop(): SimEvent | undefined {
    if (this.heap.length === 0) return undefined;
    const min = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.siftDown(0);
    }
    return min;
  }

  private isLess(a: SimEvent, b: SimEvent): boolean {
    if (a.time !== b.time) return a.time < b.time;
    return a.seq < b.seq;
  }

  private siftUp(index: number): void {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.isLess(this.heap[i], this.heap[parent])) {
        const tmp = this.heap[i];
        this.heap[i] = this.heap[parent];
        this.heap[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  private siftDown(index: number): void {
    let i = index;
    const n = this.heap.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      if (left < n && this.isLess(this.heap[left], this.heap[smallest])) {
        smallest = left;
      }
      if (right < n && this.isLess(this.heap[right], this.heap[smallest])) {
        smallest = right;
      }
      if (smallest !== i) {
        const tmp = this.heap[i];
        this.heap[i] = this.heap[smallest];
        this.heap[smallest] = tmp;
        i = smallest;
      } else {
        break;
      }
    }
  }
}
