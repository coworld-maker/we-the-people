/**
 * A link from someone else's data (news feeds, Congress.gov), or null unless
 * it is a plain http(s) address. React escapes text but not a `javascript:`
 * href, so every outside link goes through this before it is stored or shown.
 */
export function httpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const link = raw.trim()
  try {
    const u = new URL(link)
    // The original text, not u.href: stored articles are matched by exact URL.
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? link : null
  } catch {
    return null
  }
}
