'use client'

import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { ChevronRight, Home } from 'lucide-react'
import { abbrToName } from '@/lib/utils/state-codes'
import { useHomeHref } from './useHomeHref'
import { parseBillSlug } from '@/lib/data/billSlug'
import { formatBillCode } from '@/lib/data/repVotes'

const LABEL_MAP: Record<string, string> = {
  dashboard: 'Dashboard',
  bills: 'Bills',
  ballot: 'Ballot',
  states: 'States',
  'policy-areas': 'Policy Areas',
  'action-center': 'Action Center',
  'voting-records': 'Voting Records',
  'my-representatives': 'My Representatives',
  documents: 'Founding Documents',
  scorecards: 'Scorecards',
  learn: 'Learn',
  transparency: 'Transparency',
  news: 'News',
  about: 'About',
  elections: 'Elections',
  'state-bills': 'State Legislature',
  account: 'Account',
}

// Path prefixes with no page of their own — shown as plain text, not links.
const NO_INDEX = new Set(['/account'])

export default function Breadcrumbs() {
  const pathname = usePathname()
  const homeHref = useHomeHref()

  // Don't show on dashboard root
  if (pathname === '/dashboard') return null

  // Build crumb segments
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .filter(s => s !== '(dashboard)') // strip route group

  // Don't render for single-segment paths (they're top-level pages)
  if (segments.length <= 1) return null

  const crumbs = segments.map((segment, i) => {
    const href = '/' + segments.slice(0, i + 1).join('/')
    const isLast = i === segments.length - 1
    const decoded = decodeURIComponent(segment).replace(/-/g, ' ')
    // /ballot/ga and /states/ga read as "Ga" otherwise.
    const stateName = segment.length === 2 ? abbrToName(segment) : null
    // /bills/119-hr-1 read as "119 Hr 1" (or "Detail" once longer than 8 chars).
    const billKey = segments[i - 1] === 'bills' ? parseBillSlug(segment) : null
    const label =
      LABEL_MAP[segment] ||
      stateName ||
      (billKey ? formatBillCode(billKey.billType, billKey.billNumber) : null) ||
      // A bioguide ID (/scorecards/G000555) or a database id says nothing to a reader.
      (/^[A-Z]\d{6}$/.test(segment) ? 'Member' : null) ||
      (/[0-9]/.test(segment) && segment.length > 8 ? 'Detail' : null) ||
      // Sentence case: CSS `capitalize` made "How A Bill Becomes Law".
      decoded.charAt(0).toUpperCase() + decoded.slice(1)

    return { href, label, isLast }
  })

  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex items-center gap-1 text-xs">
        <li>
          <Link href={homeHref} className="text-[--text-muted] hover:text-[--accent] transition-colors flex items-center gap-1">
            <Home className="w-3 h-3" />
            <span className="sr-only">Home</span>
          </Link>
        </li>

        {crumbs.map((crumb, i) => (
          <li key={crumb.href} className="flex items-center gap-1">
            <ChevronRight className="w-3 h-3 text-[--text-muted]/40" />
            {crumb.isLast ? (
              <span className="text-[--text] font-medium">{crumb.label}</span>
            ) : NO_INDEX.has(crumb.href) ? (
              <span className="text-[--text-muted]">{crumb.label}</span>
            ) : (
              <Link href={crumb.href} className="text-[--text-muted] hover:text-[--accent] transition-colors">
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
