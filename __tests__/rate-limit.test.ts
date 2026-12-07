import { describe, it, expect } from 'vitest'
import { RateLimiter, clientIp } from '@/lib/rate-limit'

describe('RateLimiter', () => {
  it('allows up to max uses per window, then refuses', () => {
    const l = new RateLimiter(2, 1000)
    expect(l.take('a', 0)).toBe(true)
    expect(l.take('a', 10)).toBe(true)
    expect(l.take('a', 20)).toBe(false)
  })

  it('counts keys separately', () => {
    const l = new RateLimiter(1, 1000)
    expect(l.take('a', 0)).toBe(true)
    expect(l.take('b', 0)).toBe(true)
    expect(l.take('a', 1)).toBe(false)
  })

  it('frees a use once it leaves the window', () => {
    const l = new RateLimiter(1, 1000)
    expect(l.take('a', 0)).toBe(true)
    expect(l.take('a', 999)).toBe(false)
    expect(l.take('a', 1000)).toBe(true)
  })
})

describe('clientIp', () => {
  it('takes the first forwarded address', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('1.2.3.4')
  })
  it('falls back to unknown', () => {
    expect(clientIp(new Headers())).toBe('unknown')
  })
})
