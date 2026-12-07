'use client'

// Latest votes on bills for a delegation — one implementation for both ZIP
// lookups (the homepage hero and signed-out /my-representatives). They used
// to differ: the hero had photos and votes, /my-representatives showed
// initials, no votes, and linked to a route that doesn't exist.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Sparkles } from 'lucide-react'
import { voteSentence, type RepVote } from '@/lib/data/repVotes'

export type VotesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'done'; votes: Record<string, RepVote[]> }

/** Fetches latest votes for the given bioguide ids; a changed list aborts the old request. */
export function useRepVotes(bioguideIds: string[]): VotesState | null {
  const key = bioguideIds.join(',')
  const [state, setState] = useState<VotesState | null>(null)
  useEffect(() => {
    if (!key) { setState(null); return }
    const ctrl = new AbortController()
    setState({ status: 'loading' })
    fetch(`/api/landing/rep-votes?ids=${encodeURIComponent(key)}`, { signal: ctrl.signal })
      .then(async res => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data || typeof data.votes !== 'object') throw new Error('bad response')
        setState({ status: 'done', votes: data.votes })
      })
      .catch(() => { if (!ctrl.signal.aborted) setState({ status: 'error' }) })
    return () => ctrl.abort()
  }, [key])
  return state
}

/** Page of the bill of the most recent vote across the delegation, for a "vote on these yourself" link. */
export function mostRecentBillHref(state: VotesState | null): string | null {
  if (state?.status !== 'done') return null
  const all = Object.values(state.votes).flat()
  const dated = all.filter(v => v.votedAt).sort((a, b) => b.votedAt!.localeCompare(a.votedAt!))
  // `?? billId`: a response cached before `href` existed has none.
  const pick = dated[0] ?? all[0]
  return pick ? (pick.href ?? `/bills/${pick.billId}`) : null
}

const fmtDate = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  : null

const TONES = {
  // On the navy hero. #B7C1D8 on #0A2463 is 8.9:1.
  dark: { strong: 'text-white', muted: 'text-[#B7C1D8]', hover: 'hover:text-white', divide: 'divide-white/10' },
  light: { strong: 'text-[--text]', muted: 'text-[--text-muted]', hover: 'hover:text-[--text]', divide: 'divide-[--border]' },
} as const

/**
 * One member's latest votes. Neutral wording only — no party or stance colours
 * on positions. Each row says what the vote was for ("Voted Yes to pass").
 */
export function RepVoteList({ state, bioguideId, fullName, tone }: {
  state: VotesState | null; bioguideId: string; fullName: string; tone: keyof typeof TONES
}) {
  const t = TONES[tone]
  if (!state) return null
  if (state.status === 'loading') return <p className={`py-2 text-xs ${t.muted}`}>Loading votes…</p>
  if (state.status === 'error') return <p className={`py-2 text-xs ${t.muted}`}>Couldn&apos;t load votes right now.</p>
  const list = state.votes[bioguideId] ?? []
  if (list.length === 0) return <p className={`py-2 text-xs ${t.muted}`}>No recorded votes on bills yet.</p>
  return (
    <ul aria-label={`${fullName}'s latest votes on bills`} className={`divide-y ${t.divide}`}>
      {list.map(v => {
        const date = fmtDate(v.votedAt)
        return (
          <li key={v.billId} className="py-2 text-sm">
            <p className={`text-xs font-semibold ${t.strong}`}>{voteSentence(v.position, v.question)}</p>
            <Link href={v.href ?? `/bills/${v.billId}`} className={`block min-h-[44px] py-1 ${t.muted} ${t.hover}`}>
              <span className={`font-mono text-xs ${t.strong}`}>{v.code}</span>
              {/* Plain-language headline (AI one-liner, marked) over the official
                  title. `tldr` is absent on CDN-cached responses from before it
                  existed, so the title alone is the fallback. */}
              {v.tldr ? (
                <>
                  <span className={`block line-clamp-2 ${t.strong}`}>
                    <Sparkles className="inline w-3.5 h-3.5 mr-1 -mt-0.5 opacity-70" aria-label="Summary written by AI" />
                    {v.tldr}
                  </span>
                  {v.title && <span className="block text-xs line-clamp-1">{v.title}</span>}
                </>
              ) : v.title && <span className="block line-clamp-2">{v.title}</span>}
            </Link>
            <div className={`flex flex-wrap items-center gap-x-3 text-xs ${t.muted}`}>
              {date && <span>{date}</span>}
              {v.sourceUrl && (
                <a href={v.sourceUrl} target="_blank" rel="noopener noreferrer"
                  className={`inline-flex items-center min-h-[44px] underline ${t.hover}`}>
                  Official record<span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
