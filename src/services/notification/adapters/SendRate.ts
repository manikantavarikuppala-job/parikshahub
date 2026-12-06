import type { Redis } from 'ioredis';

/**
 * Keeps sending under a vendor's per-second limit across ALL worker copies: one Redis counter per
 * channel per clock second (the same buckets the vendor counts in). When the second is full, wait
 * for the next one: back-pressure instead of flooding the vendor. O(1) per message.
 */
export class SendRate {
  constructor(private readonly redis: Redis) {}

  async acquire(channel: string, perSecond: number): Promise<void> {
    for (;;) {
      const second = Math.floor(Date.now() / 1000);
      const key = `sendrate:${channel}:${second}`;
      const [[, used]] = (await this.redis.multi().incr(key).expire(key, 5).exec()) as [[unknown, number], unknown];
      if (used <= perSecond) return;
      await new Promise((r) => setTimeout(r, (second + 1) * 1000 - Date.now() + 5));
    }
  }
}
