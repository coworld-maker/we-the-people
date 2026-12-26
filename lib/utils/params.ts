/**
 * Checks on values that arrive in a URL. A bad value becomes the default or
 * null, never NaN, a negative offset, or part of someone else's URL.
 */
import { ABBR_TO_NAME } from '@/lib/utils/state-codes'

/** A whole number from a query string, kept between min and max. */
export function intParam(raw: string | null | undefined, opts: { def: number; min?: number; max: number }): number {
  const min = opts.min ?? 1
  const n = raw != null && /^-?\d{1,9}$/.test(raw.trim()) ? Number(raw) : opts.def
  return Math.min(Math.max(n, min), opts.max)
}

/** 'ga' → 'GA'; anything that isn't a state, DC or territory → null. */
export function stateParam(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toUpperCase()
  return Object.prototype.hasOwnProperty.call(ABBR_TO_NAME, code) ? code : null
}

/** A member's Bioguide id ("P000197"), or null. */
export function bioguideParam(raw: string | null | undefined): string | null {
  const id = (raw ?? '').trim().toUpperCase()
  return /^[A-Z]\d{6}$/.test(id) ? id : null
}
