import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const ok = () => new Response('{"id":"x"}', { status: 200 })
const limited = (retryAfter?: string) =>
  new Response('{"name":"rate_limit_exceeded"}', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} })
const msg = { to: 'a@example.com', subject: 's', html: '<p>h</p>' }

describe('sendEmail pacing and 429 retry', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    process.env.RESEND_API_KEY = 'test'
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('spaces back-to-back sends at least 250 ms apart', async () => {
    const times: number[] = []
    vi.stubGlobal('fetch', vi.fn(async () => { times.push(Date.now()); return ok() }))
    const { sendEmail } = await import('../lib/email')
    const all = Promise.all([sendEmail(msg), sendEmail(msg), sendEmail(msg)])
    await vi.runAllTimersAsync()
    expect(await all).toEqual([true, true, true])
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(250)
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(250)
  })

  it('retries a 429 and succeeds', async () => {
    const f = vi.fn().mockResolvedValueOnce(limited('1')).mockResolvedValueOnce(ok())
    vi.stubGlobal('fetch', f)
    const { sendEmail } = await import('../lib/email')
    const p = sendEmail(msg)
    await vi.runAllTimersAsync()
    expect(await p).toBe(true)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('gives up after 3 retries', async () => {
    const f = vi.fn(async () => limited())
    vi.stubGlobal('fetch', f)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { sendEmail } = await import('../lib/email')
    const p = sendEmail(msg)
    await vi.runAllTimersAsync()
    expect(await p).toBe(false)
    expect(f).toHaveBeenCalledTimes(4)
  })

  it('does not retry other errors', async () => {
    const f = vi.fn(async () => new Response('bad', { status: 422 }))
    vi.stubGlobal('fetch', f)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { sendEmail } = await import('../lib/email')
    const p = sendEmail(msg)
    await vi.runAllTimersAsync()
    expect(await p).toBe(false)
    expect(f).toHaveBeenCalledTimes(1)
  })
})
