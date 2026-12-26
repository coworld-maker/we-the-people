/**
 * Automatic checks on user-written text, before it is saved. Used by the
 * discussion board and the username picker.
 *
 * No `g` flags: a global regex keeps its position between .test() calls, so
 * every other match would slip through.
 *
 * Patterns are written around the names and subjects of real bills and members:
 * "Dick Durbin" and "flame retardant" have to pass.
 */

const BLOCKED_PATTERNS = [
  /\bf+u+c+k+/i,
  /\bs+h+i+t+(s|ty|head|hole)?\b/i,
  /\ba+s+s+h+o+l+e/i,
  /\bb+i+t+c+h/i,
  /\bc+u+n+t+s?\b/i,
  /\bd+i+c+k+\s?heads?\b/i,
  /\bp+u+s+s+y/i,
  /\bn+i+g+g+(e+r+|a+h*)s?\b/i,
  /\bf+a+g+g+(o+t+)?s?\b/i,
  /\br+e+t+a+r+d+(s|ed)?\b/i,
  /\bk+i+l+l\s+(your|my|him|her|them)sel(f|ves)/i,
  /\bk+y+s\b/i,
]

const SPAM_PATTERNS = [
  /(.)\1{6,}/, // same character 7+ times
  /(https?:\/\/|www\.)\S+/i, // links: not allowed in comments
  /\b(buy|sell|free|click|subscribe|follow)\s+(now|here|me)\b/i,
  /\b(free money|act now)\b/i,
]

export interface ModerationResult {
  allowed: boolean
  reason?: string
}

export function moderateContent(content: string): ModerationResult {
  const text = content.trim()
  if (text.length < 3) return { allowed: false, reason: 'Comment is too short.' }
  if (text.length > 2000) return { allowed: false, reason: 'Comment is too long (max 2000 characters).' }

  if (BLOCKED_PATTERNS.some(p => p.test(text))) {
    return {
      allowed: false,
      reason: 'Your comment contains language that violates our community guidelines. Please keep the discussion respectful and constructive.',
    }
  }

  if (SPAM_PATTERNS.some(p => p.test(text))) {
    return { allowed: false, reason: 'This content was flagged as spam. Links aren’t allowed; please revise.' }
  }

  // More than 70% capitals in a longer comment reads as shouting.
  const letters = (text.match(/[a-zA-Z]/g) || []).length
  const upper = (text.match(/[A-Z]/g) || []).length
  if (letters > 20 && upper / letters > 0.7) {
    return { allowed: false, reason: 'Please avoid writing in all capitals.' }
  }

  return { allowed: true }
}

/** Slurs and obscenities inside a username, ignoring underscores and digits. */
export function isOffensiveName(name: string): boolean {
  const letters = name.toLowerCase().replace(/[^a-z]/g, '')
  return /fuck|cunt|nigg(er|a)|faggot|asshole|bitch|rapist|hitler/.test(letters)
}
