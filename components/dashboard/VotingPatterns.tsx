import CollapsibleCard from '@/components/ui/CollapsibleCard'

// Your Yes share per policy area, as labelled horizontal bars. It was an SVG
// column chart that cut every area name to 12 characters ("Armed Forces…")
// and carried unused red/blue party series for representatives.

interface PolicyData {
  area: string
  userPct: number   // share of your votes in this area that were Yes
  total: number     // your votes in this area
}

export default function VotingPatterns({ data }: { data: PolicyData[] }) {
  if (data.length === 0) {
    return (
      <CollapsibleCard storageKey="voting-patterns" title="Your Voting Patterns">
        <div className="px-6 py-8 text-center">
          <p className="text-sm text-[--text-muted]">Vote on bills across different policy areas to see patterns.</p>
        </div>
      </CollapsibleCard>
    )
  }

  return (
    <CollapsibleCard storageKey="voting-patterns" title="Your Voting Patterns">
      <div className="p-5">
        <p className="text-xs text-[--text-muted] mb-4">
          How often you voted Yes, in the policy areas you&apos;ve voted on most.
        </p>
        <ul className="space-y-4">
          {data.map(d => (
            <li key={d.area}>
              <div className="flex items-baseline justify-between gap-3 mb-1.5">
                <span className="text-sm font-medium text-[--text] leading-snug">{d.area}</span>
                <span className="text-xs text-[--text-muted] shrink-0 tabular-nums">
                  {d.userPct}% Yes · {d.total} vote{d.total !== 1 ? 's' : ''}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[--surface-tertiary] overflow-hidden"
                role="img" aria-label={`${d.area}: ${d.userPct}% Yes across ${d.total} votes`}>
                <div className="h-full rounded-full bg-[--accent]" style={{ width: `${d.userPct}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </CollapsibleCard>
  )
}
