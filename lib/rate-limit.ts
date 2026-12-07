/**
 * Sliding-window counter for features that cost money per use (AI calls) and
 * are open to signed-out visitors. Per server instance, so not a hard global
 * limit, but it stops one visitor or script looping an endpoint.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>()

  constructor(private max: number, private windowMs: number) {}

  /** Records a use for `key` and returns true, or returns false if `key` is at its limit. */
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(t => now - t < this.windowMs)
    if (recent.length >= this.max) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    // Keep the map from growing without bound on a long-lived instance.
    if (this.hits.size > 5000) {
      for (const [k, ts] of this.hits) if (ts.every(t => now - t >= this.windowMs)) this.hits.delete(k)
    }
    return true
  }
}

/** The visitor's IP as Vercel reports it, for per-visitor limits. */
export function clientIp(headers: Headers): string {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown'
}
