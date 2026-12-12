import { describe, expect, it } from 'vitest';
import { fullBucket, takeToken, type Bucket, type BucketConfig } from './tokenBucket';

const config: BucketConfig = { refillPerMs: 10 / 60_000, burst: 20 };

const takeMany = (start: Bucket, count: number, now: number): { bucket: Bucket; granted: number } => {
  let bucket = start;
  let granted = 0;
  for (let i = 0; i < count; i += 1) {
    const take = takeToken(bucket, config, now);
    bucket = take.bucket;
    granted += take.granted ? 1 : 0;
  }
  return { bucket, granted };
};

describe('takeToken', () => {
  it('lets a burst of 20 through and refuses the 21st', () => {
    expect(takeMany(fullBucket(config, 0), 25, 0).granted).toBe(20);
  });

  it('refills 10 a minute', () => {
    const drained = takeMany(fullBucket(config, 0), 20, 0).bucket;
    expect(takeToken(drained, config, 5_999).granted).toBe(false);
    expect(takeToken(drained, config, 6_000).granted).toBe(true);
    expect(takeMany(drained, 20, 60_000).granted).toBe(10);
  });

  it('never refills past the burst', () => {
    const drained = takeMany(fullBucket(config, 0), 20, 0).bucket;
    expect(takeMany(drained, 40, 3_600_000).granted).toBe(20);
  });

  it('does not change the bucket it is given', () => {
    const bucket = fullBucket(config, 0);
    takeToken(bucket, config, 1_000);
    expect(bucket).toEqual({ tokens: 20, updatedAt: 0 });
  });
});
