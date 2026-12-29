import type { Metadata } from 'next'
import Link from 'next/link'
import DigestSignup from '@/components/digest/DigestSignup'

export const metadata: Metadata = {
  title: 'Weekly delegation digest',
  description: 'Every Monday: how your two senators and your House member voted on bills, with links to the official record. ZIP code and email only, no account.',
  alternates: { canonical: '/digest' },
}

const MESSAGES: Record<string, { title: string; body: string }> = {
  confirmed: { title: "You're subscribed.", body: 'Your first digest arrives Monday morning. Every email has a one-click unsubscribe link.' },
  unsubscribed: { title: "You're unsubscribed.", body: 'Your email address has been deleted. You can sign up again any time.' },
  invalid: { title: 'That link has expired or was already used.', body: 'Sign up again below and we will send a fresh confirmation link.' },
}

export default async function DigestPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const m = status ? MESSAGES[status] : undefined
  return (
    <div className="max-w-xl mx-auto px-4 py-10 space-y-6">
      {m && (
        <div role="status" className="card p-5">
          <p className="font-display text-lg font-bold text-[--text]">{m.title}</p>
          <p className="mt-1 text-sm text-[--text-secondary]">{m.body}</p>
        </div>
      )}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[--text]">How did your members of Congress vote this week?</h1>
        <p className="mt-2 text-sm text-[--text-secondary]">
          One email every Monday covering your two senators and your House member: each vote they cast on a bill, what the vote was for, and a link to the House Clerk or senate.gov record. Nonpartisan, no commentary.
        </p>
      </div>
      <DigestSignup heading="Sign up with your ZIP code" />
      <p className="text-xs text-[--text-muted]">
        We store your email encrypted and use it only for this digest. Unsubscribing deletes it.{' '}
        <Link href="/privacy" className="underline hover:text-[--text]">Privacy</Link>
      </p>
    </div>
  )
}
