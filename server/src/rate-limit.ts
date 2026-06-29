/**
 * Token-bucket rate limiter, one bucket per key (socket id).
 * Refills continuously; a burst of `capacity` events is allowed,
 * then sustained throughput is capped at `refillPerSec`.
 */
export class TokenBucket {
  private buckets = new Map<string, { tokens: number; last: number }>();

  constructor(
    private capacity: number,
    private refillPerSec: number
  ) {}

  take(key: string, cost = 1): boolean {
    const now = Date.now();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, last: now };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refillPerSec);
    b.last = now;
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }

  drop(key: string): void {
    this.buckets.delete(key);
  }
}
