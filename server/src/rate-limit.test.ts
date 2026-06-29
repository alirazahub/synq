import { describe, it, expect, vi, afterEach } from "vitest";
import { TokenBucket } from "./rate-limit.js";

afterEach(() => vi.useRealTimers());

describe("TokenBucket", () => {
  it("allows a burst up to capacity, then blocks", () => {
    const bucket = new TokenBucket(5, 1);
    for (let i = 0; i < 5; i++) expect(bucket.take("k")).toBe(true);
    expect(bucket.take("k")).toBe(false);
  });

  it("refills over time", () => {
    vi.useFakeTimers();
    const bucket = new TokenBucket(2, 2); // 2 tokens/sec
    bucket.take("k");
    bucket.take("k");
    expect(bucket.take("k")).toBe(false);
    vi.advanceTimersByTime(600); // +1.2 tokens
    expect(bucket.take("k")).toBe(true);
    expect(bucket.take("k")).toBe(false);
  });

  it("tracks keys independently", () => {
    const bucket = new TokenBucket(1, 1);
    expect(bucket.take("a")).toBe(true);
    expect(bucket.take("b")).toBe(true);
    expect(bucket.take("a")).toBe(false);
  });
});
