/** Tokens added per millisecond, and the most the bucket holds (it also starts full). */
export interface BucketConfig {
  readonly refillPerMs: number;
  readonly burst: number;
}

export interface Bucket {
  readonly tokens: number;
  /** When `tokens` was last brought up to date, in epoch milliseconds. */
  readonly updatedAt: number;
}

export interface Take {
  readonly bucket: Bucket;
  readonly granted: boolean;
}

export const fullBucket = (config: BucketConfig, now: number): Bucket => ({ tokens: config.burst, updatedAt: now });

/**
 * A token bucket as a pure step: refill for the time since the last call (never past the burst),
 * then take one token if there is one. A short burst passes, a sustained flood above the refill
 * rate does not.
 */
export function takeToken(bucket: Bucket, config: BucketConfig, now: number): Take {
  const elapsed = Math.max(0, now - bucket.updatedAt);
  const tokens = Math.min(config.burst, bucket.tokens + elapsed * config.refillPerMs);
  return tokens >= 1
    ? { bucket: { tokens: tokens - 1, updatedAt: now }, granted: true }
    : { bucket: { tokens, updatedAt: now }, granted: false };
}
