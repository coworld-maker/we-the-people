/**
 * Public author shape for discussion comments. Comments are anonymous to
 * everyone, signed in or not: the only thing that leaves the server is the
 * username the author chose. No real name (not even an initial) and no account
 * id, which would let comments be tied to a person or linked across the site.
 * Posting requires a username; an old comment without one shows "Citizen".
 */

export interface RawAuthor {
  username: string | null
}

export interface PublicAuthor {
  username: string | null
  displayName: string
}

export function toPublicAuthor(u: RawAuthor): PublicAuthor {
  return {
    username: u.username ?? null,
    displayName: u.username ? `@${u.username}` : 'Citizen',
  }
}

type Thread = { user: RawAuthor; replies?: Thread[] }
type PublicThread<T> = Omit<T, 'user' | 'replies'> & { user: PublicAuthor; replies?: PublicThread<T>[] }

/** Swap every author in a comment (and its nested replies) for the public shape. */
export function publicThread<T extends Thread>(item: T): PublicThread<T> {
  const { user, replies, ...rest } = item
  return {
    ...rest,
    user: toPublicAuthor(user),
    ...(replies ? { replies: replies.map(r => publicThread(r as T)) } : {}),
  }
}
