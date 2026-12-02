/**
 * /ballot — pick a state, land on its Nov 3, 2026 federal results. Public and
 * indexable; was "what's on your ballot" before the election, and the URL is
 * kept because the per-state pages are indexed and linked.
 */

import Link from 'next/link'
import { Vote, ArrowRight } from 'lucide-react'
import { ABBR_TO_NAME } from '@/lib/utils/state-codes'
import { SENATE_RESULTS_2026, GOV_WINNERS_2026 } from '@/lib/data/results2026'

export const metadata = {
  title: '2026 election results by state',
  description:
    'Who each state elected on November 3, 2026 — U.S. Senate and governor winners, and the House members serving until January 3, 2027.',
}

const SENATE_STATES = new Set(SENATE_RESULTS_2026.map(r => r.state))

export default function BallotIndexPage() {
  const states = Object.entries(ABBR_TO_NAME).sort((a, b) => a[1].localeCompare(b[1]))

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="hero-gradient rounded-2xl px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex items-center gap-2 mb-1">
          <Vote className="w-5 h-5 text-white/80" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
            November 3, 2026 · Results
          </span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white mb-2">
          2026 election results by state
        </h1>
        <p className="text-sm text-white/75">
          Pick your state for its Senate and governor results and the House members serving it.
        </p>
      </div>

      <div className="card p-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
          {states.map(([code, name]) => {
            const tags = [SENATE_STATES.has(code) && 'Senate', GOV_WINNERS_2026[code] && 'Governor'].filter(Boolean)
            return (
              <Link
                key={code}
                href={`/ballot/${code.toLowerCase()}`}
                className="flex items-center justify-between gap-1 px-3 py-2.5 min-h-[44px] rounded-lg text-sm text-[--text-secondary] hover:bg-[--surface-secondary] hover:text-[--accent] transition-colors group"
              >
                <span className="min-w-0">
                  {name}
                  {tags.length > 0 && (
                    <span className="block text-[10px] text-[--text-muted]">{tags.join(' · ')}</span>
                  )}
                </span>
                <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 shrink-0" aria-hidden="true" />
              </Link>
            )
          })}
        </div>
      </div>

      <p className="text-xs text-[--text-muted] text-center px-4">
        Federal races only. Your state election office has state and local results and certifies the
        official totals.
      </p>
    </div>
  )
}
