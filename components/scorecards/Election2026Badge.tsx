import Link from 'next/link'
import { Vote } from 'lucide-react'
import { senate2026OutcomeFor } from '@/lib/data/results2026'

/**
 * A senator's Nov 3, 2026 result, when their name is in their state's race.
 * Renders nothing otherwise (not up this cycle, or retiring; see
 * senate2026OutcomeFor for why we don't guess which). Neutral colours either
 * way: this records an outcome, it doesn't cheer or mourn it.
 */
export default function Election2026Badge({
  state, name, chamber, className = '',
}: { state: string; name: string; chamber: string; className?: string }) {
  if (chamber !== 'Senate') return null
  const match = senate2026OutcomeFor(state, name)
  if (!match) return null
  const { outcome, race } = match
  const label = outcome === 'won'
    ? `Won ${race.special ? 'Nov 3 special election' : 'Nov 3 election'}`
    : `Lost Nov 3 to ${race.winner} · leaves office ${race.special ? 'when the winner is sworn in' : 'Jan 3, 2027'}`
  return (
    <Link
      href="/elections"
      title="2026 election results"
      className={`badge border flex items-center gap-1 bg-[--surface-secondary] text-[--text-secondary] border-[--border] hover:border-[--accent] hover:text-[--accent] transition-colors ${className}`}
    >
      <Vote className="w-3 h-3" aria-hidden /> {label}
    </Link>
  )
}
