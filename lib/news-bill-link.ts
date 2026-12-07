/**
 * Linking a news story to the bill it's about when the story doesn't cite the
 * bill's number or exact name. Stories describe bills ("the permitting reform
 * bill", "the stock trading bill") instead of naming them, so exact matching
 * linked 6 of 377 stored stories. Two steps:
 *
 *  1. shortlistBills: a keyword score picks the few recently-active bills that
 *     share distinctive words with the story. No AI, no network.
 *  2. Claude picks one of those, or none. The prompt and reply parsing live
 *     here; the call itself is made by the sync route.
 *
 * Pure (no DB, no network) so it's unit-testable.
 */

export interface LinkCandidate {
  id: string
  /** "HR2347": matches billCodeKeys() and the model's reply. */
  code: string
  /** "H.R. 2347", for the prompt. */
  label: string
  name: string
  /** Plain one-line summary (AI TL;DR) when there is one. */
  summary: string | null
  status: string
  latestAction: string | null
  latestActionDate: string | null
  /** ISO date. */
  introducedDate: string
}

// Words that appear in most political stories or most bill titles, and so say
// nothing about which bill a story is about.
const STOP = new Set(
  ('the a an and or of to in on for with by from at as is are was were be been it its this that these those ' +
   'his her their they them he she we you our your who what when where why how not no but if than then so ' +
   'about after before over under into out up down new more most other some all any each would could should ' +
   'will can may might must has have had do does did says said say amid after against between through ' +
   'bill bills act acts law laws legislation legislative measure measures package proposal provision ' +
   'congress congressional senate senator senators house representative representatives rep sen lawmaker ' +
   'lawmakers member members committee committees panel vote votes voted passes passed pass signs signed ' +
   'sign trump biden president white gop republican republicans democrat democrats democratic bipartisan ' +
   'federal government national united states america american americans year years week day today ' +
   'introduce introduced introduces amend amends amended title section purpose purposes provide provides ' +
   'require requires required establish establishes certain other related program programs department ' +
   'secretary agency agencies make makes made allow allows allowed use used including include includes ' +
   // Headline filler: common in stories, and rare enough in bill titles to
   // outscore the words that matter ("landmark permitting reform bill").
   'reform reforms landmark historic sweeping major big top key desk send sends sent push pushes pushed ' +
   'plan plans deal deals talk talks fight fights call calls called warn warns clash clashes urge urges ' +
   'want wants seek seeks back backs backed slam slams blast blasts move moves step steps win wins ' +
   'first last next latest still just now could expected faces face set sets heads head die dies dead ' +
   'leader leaders chief official officials people group groups report reports news live updates').split(' '),
)

function stem(w: string): string {
  let s = w
  if (s.length > 4) s = s.replace(/(?:ing|ed|s)$/, '')
  if (s.length >= 4) s = s.replace(/e$/, '')
  // "permitt" (from "permitting") → "permit"
  if (/([b-df-hj-np-tv-z])\1$/.test(s) && !/(ss|ll)$/.test(s)) s = s.slice(0, -1)
  return s
}

/** Distinctive, lightly stemmed words of a text. */
export function tokens(text: string): string[] {
  const t = text
    .replace(/&#?\w+;/g, ' ')
    .toLowerCase()
    .replace(/[’']s\b/g, '')
  const out: string[] = []
  for (const raw of t.split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw) || /^\d+$/.test(raw)) continue
    const s = stem(raw)
    if (s.length >= 3 && !STOP.has(s)) out.push(s)
  }
  return out
}

/**
 * Initials of a bill's popular name, the way coverage abbreviates it:
 * "Bipartisan American Affordability and Jobs Act of 2026" → "baaja". Small
 * words are skipped; under 4 letters is too ambiguous to use.
 */
export function acronym(name: string): string[] {
  const words = name.replace(/\bof (19|20)\d\d\b/g, '').split(/[^A-Za-z]+/)
    .filter(w => w && !/^(and|of|the|for|to|in|on|a|an)$/i.test(w))
  const a = words.map(w => w[0]).join('').toLowerCase()
  return a.length >= 4 ? [a] : []
}

/**
 * The candidates most likely to be what the story is about, best first; empty
 * when nothing shares enough distinctive words to be worth asking about.
 * Weighting is inverse document frequency over the candidate set, so a word
 * shared with one bill ("epstein") counts far more than one shared with fifty
 * ("health").
 */
export function shortlistBills(storyText: string, candidates: LinkCandidate[], k = 6): LinkCandidate[] {
  const story = new Set(tokens(storyText))
  if (story.size === 0 || candidates.length === 0) return []

  const names = candidates.map(c => new Set([...tokens(c.name), ...acronym(c.name)]))
  const docs = candidates.map((c, i) => new Set([...names[i], ...tokens(c.summary ?? '')]))
  const df = new Map<string, number>()
  for (const d of docs) for (const t of d) df.set(t, (df.get(t) ?? 0) + 1)
  const n = candidates.length

  const scored: Array<{ c: LinkCandidate; score: number }> = []
  docs.forEach((d, i) => {
    let score = 0
    let shared = 0
    for (const t of story) {
      if (!d.has(t)) continue
      const f = df.get(t) ?? 1
      // A word in more than 1 in 15 candidates isn't evidence of anything.
      if (f > Math.max(3, n / 15)) continue
      score += Math.log(n / f)
      shared++
    }
    // Two distinctive shared words, or one rare one (in at most 3 bills) that
    // is in the bill's name: "Epstein", "Flock", "hemp", "BAAJA". A rare word
    // found only in a summary ("dies" → bereavement leave) isn't enough.
    const rare = [...story].some(t => names[i].has(t) && (df.get(t) ?? 99) <= 3)
    if (shared >= 2 || rare) scored.push({ c: candidates[i], score })
  })
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, k).map(s => s.c)
}

export const LINK_SYSTEM_PROMPT = `You match news stories to the U.S. congressional bill they are about.

You get a story's headline and summary, and a numbered list of bills that recently had action in Congress. Reply with the code of the one bill the story is mainly about, or null.

Reply null when:
- the story is about a hearing, investigation, nomination, election or person rather than a bill;
- the story only mentions a bill in passing;
- the story is about a state legislature or another country;
- the story's bill is not in the list;
- two listed bills fit and the story doesn't make clear which one (bills with similar names often compete).

Use each bill's status and latest action to tell similar bills apart: a story about a bill being signed into law is about the enacted one, not a later bill that amends it.

When unsure, reply null. A wrong link is worse than no link.

Reply with JSON only: {"bill": "HR1234"} or {"bill": null}`

export function buildLinkPrompt(story: { title: string; description?: string | null }, shortlist: LinkCandidate[]): string {
  const lines = shortlist.map((c, i) => {
    const parts = [`${i + 1}. ${c.code} (${c.label}): ${c.name}`]
    if (c.summary) parts.push(`   Summary: ${c.summary}`)
    parts.push(`   Status: ${c.status}${c.latestAction ? `. Latest action${c.latestActionDate ? ` (${c.latestActionDate})` : ''}: ${c.latestAction}` : ''}`)
    return parts.join('\n')
  })
  const desc = story.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)
  return `Headline: ${story.title}\n${desc ? `Summary: ${desc}\n` : ''}\nBills:\n${lines.join('\n')}`
}

function baseName(name: string): string {
  return name.toLowerCase().replace(/\bof (19|20)\d\d\b/g, '').replace(/[^a-z]/g, '')
}

/**
 * Rule checks on the model's pick, applied after parseLinkReply. Returns the
 * pick, or null with the reason it was dropped (reported by the sync run).
 *  - look-alike: another shortlisted bill has the same name (H.R. 11142 and
 *    H.R. 11235 are both "Stop Insider Trading Act"); without a bill number
 *    the story can't tell us which, so the model's choice is a guess.
 *  - date: a story can't be about a bill introduced after it was published.
 */
export function checkPick(
  pick: LinkCandidate,
  shortlist: LinkCandidate[],
  story: { publishedAt: string },
): { pick: LinkCandidate | null; dropped?: 'look-alike' | 'date' } {
  const name = baseName(pick.name)
  if (name.length > 0 && shortlist.some(c => c.code !== pick.code && baseName(c.name) === name)) {
    return { pick: null, dropped: 'look-alike' }
  }
  const published = Date.parse(story.publishedAt)
  const introduced = Date.parse(pick.introducedDate)
  // One day of slack for time zones and feeds that date stories at midnight.
  if (!isNaN(published) && !isNaN(introduced) && introduced > published + 24 * 3600 * 1000) {
    return { pick: null, dropped: 'date' }
  }
  return { pick }
}

/** The model's pick, if it's one of the shortlisted bills; otherwise null. */
export function parseLinkReply(reply: string, shortlist: LinkCandidate[]): LinkCandidate | null {
  const m = /\{[\s\S]*?\}/.exec(reply)
  if (!m) return null
  try {
    const code = JSON.parse(m[0])?.bill
    if (typeof code !== 'string') return null
    const norm = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
    return shortlist.find(c => c.code.toUpperCase() === norm) ?? null
  } catch {
    return null
  }
}
