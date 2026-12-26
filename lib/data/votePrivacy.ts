/**
 * How citizen votes may be shown by state.
 *
 * The site promises that nobody can see anyone else's vote. A state total of
 * "1 yes, 0 no" breaks that promise when only one person from that state voted,
 * and the state page also names recent commenters. So nothing about a state's
 * votes is published until at least MIN_GROUP people from it have voted.
 */
export const MIN_GROUP = 5

export interface VoteSplit { yes: number; no: number; abstain: number; total: number }

export function splitOf(positions: Iterable<string>): VoteSplit {
  const s: VoteSplit = { yes: 0, no: 0, abstain: 0, total: 0 }
  for (const p of positions) {
    if (p === 'yes') s.yes++
    else if (p === 'no') s.no++
    else s.abstain++
    s.total++
  }
  return s
}

/** Splits per key (state or bill), leaving out every group too small to publish. */
export function publishableSplits<T>(
  votes: Iterable<T>,
  keyOf: (v: T) => string | null | undefined,
  positionOf: (v: T) => string,
): { splits: Map<string, VoteSplit>; withheld: number } {
  const groups = new Map<string, string[]>()
  for (const v of votes) {
    const key = keyOf(v)
    if (!key) continue
    const list = groups.get(key)
    if (list) list.push(positionOf(v))
    else groups.set(key, [positionOf(v)])
  }
  const splits = new Map<string, VoteSplit>()
  let withheld = 0
  for (const [key, positions] of groups) {
    if (positions.length >= MIN_GROUP) splits.set(key, splitOf(positions))
    else withheld++
  }
  return { splits, withheld }
}
