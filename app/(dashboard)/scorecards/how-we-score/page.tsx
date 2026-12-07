import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

export const metadata = {
  title: 'How scorecards work',
  description:
    'What each number on a Democracy Unlocked scorecard measures — Yea, Nay, Attendance, Party line and your alignment — and what it leaves out.',
}

// Every statement here describes app/api/scorecard/[bioguideId]/route.ts and
// lib/data/voteKinds.ts. Change the page when the calculation changes.

const H2 = 'font-serif text-xl font-semibold text-[--text] mt-10 mb-3'
const P = 'text-[--text-secondary] leading-relaxed mb-3'

const METRICS = [
  {
    name: 'Yea and Nay',
    what: 'The share of the votes we track (see above) where the member voted Yea, and where they voted Nay.',
    note: 'They can add up to less than 100%: a "Present" or "Not voting" still counts as one of the tracked votes.',
  },
  {
    name: 'Attendance',
    what: 'Of every roll-call vote we have for the member, procedural votes included, the share where they voted Yea, Nay or Present. "Not voting" counts as missed.',
    note: 'It covers our whole record for the member, not just the 100 votes the other figures use. Hover the figure on a scorecard to see the counts.',
  },
  {
    name: 'Party line',
    what: 'Of the member’s tracked Yea and Nay votes, the share that matched how most of the other members of their own party voted on the same roll call.',
    note: 'The member’s own vote isn’t counted in "how the party voted". Roll calls where the party split evenly are skipped. Independents get no figure, since they have no party caucus to compare with.',
  },
  {
    name: 'Your alignment',
    what: 'Signed in only, and visible only to you: of the bills you and the member have both voted on, how often your Yes or No matched their Yea or Nay.',
    note: 'Bills where either of you didn’t take a side are left out.',
  },
]

export default function HowWeScorePage() {
  return (
    <article className="max-w-2xl">
      <Link href="/scorecards" className="inline-flex items-center gap-1.5 text-sm text-[--text-muted] hover:text-[--accent] mb-6">
        <ArrowLeft className="w-4 h-4" /> Scorecards
      </Link>

      <h1 className="font-serif text-3xl font-semibold text-[--text] mb-3">How scorecards work</h1>
      <p className={P}>
        A scorecard counts what a member of Congress did on recorded votes. It doesn&apos;t grade them:
        there are no letter grades, no weighting of &ldquo;important&rdquo; bills, and no AI in any of the numbers.
        A high or low figure isn&apos;t good or bad on its own.
      </p>

      <h2 className={H2}>Which votes count</h2>
      <p className={P}>
        The member&apos;s 100 most recent votes <strong className="text-[--text] font-semibold">on bills themselves</strong>:
        final passage, adoption of a resolution, or agreeing to the other chamber&apos;s changes. For each bill we keep
        their latest such vote.
      </p>
      <p className={P}>
        Procedural votes are left out: cloture, motions to proceed, and House &ldquo;rules&rdquo; that only set up
        debate on another bill. A Yea on cloture isn&apos;t a Yea on the bill, so counting it as one would
        misstate the member&apos;s position. The one exception is Attendance, which counts every roll call.
      </p>
      <p className={P}>
        Votes come from the official roll calls published by the House Clerk and the Senate. Only bills in our
        database appear, and a new roll call shows up after our next update, not instantly.
      </p>

      <h2 className={H2}>What each number means</h2>
      <dl className="divide-y divide-[--border] border-y border-[--border]">
        {METRICS.map(m => (
          <div key={m.name} className="py-4">
            <dt className="font-semibold text-[--text] mb-1">{m.name}</dt>
            <dd className="text-[--text-secondary] leading-relaxed">{m.what}</dd>
            <dd className="text-sm text-[--text-muted] leading-relaxed mt-1">{m.note}</dd>
          </div>
        ))}
      </dl>

      <h2 className={H2}>Reading party line</h2>
      <p className={P}>
        Party line says how often a member voted with the majority of their party, and so how often they broke
        from it. It doesn&apos;t say whether they were right to.
      </p>

      <h2 className={H2}>Spot a mistake?</h2>
      <p className={P}>
        Each vote on a scorecard links to its bill, and bill pages link to the official record.
        If something doesn&apos;t match,{' '}
        <a href="mailto:privacy@democracyunlocked.com?subject=Scorecard%20looks%20wrong" className="text-[--accent] underline">tell us</a>.
      </p>
    </article>
  )
}
