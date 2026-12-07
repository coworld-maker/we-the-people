'use client'

/**
 * Signed-in-aware links, decided in the browser so the
 * page itself can be cached (it used to call auth() on every visit). Until
 * Clerk loads, and for everyone signed out, they render the signed-out links —
 * so the cached HTML always has a working call to action.
 */

import Link from 'next/link'
import { useAuth } from '@clerk/nextjs'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * The shared site header's sign-in links (light header). Signed in, the header
 * shows the avatar instead, so this renders nothing. Until Clerk loads it
 * renders the signed-out links, so cached HTML always has a way to sign in;
 * the inner pages used to have none at all for signed-out visitors.
 */
export function SiteAuthLinks() {
  const { isSignedIn } = useAuth()
  if (isSignedIn) return null
  return (
    <>
      <Link href="/sign-in" className="hidden sm:inline-flex items-center min-h-[40px] px-3 text-sm font-medium text-[--text-secondary] hover:text-[--accent] transition-colors">
        Log in
      </Link>
      <Link href="/sign-up" className="inline-flex items-center min-h-[40px] px-3 sm:px-4 text-sm font-semibold whitespace-nowrap rounded-[--radius] bg-[--accent] text-white hover:bg-[--accent-hover] transition-colors">
        {/* Shorter on phones so the name, search and this fit in 375px. */}
        <span className="sm:hidden">Sign up</span>
        <span className="hidden sm:inline">Get started</span>
        <ArrowRight className="hidden sm:block w-4 h-4 ml-1.5" />
      </Link>
    </>
  )
}

/** "Get started" for visitors, the dashboard for people already signed in. */
export function StartLink({ className, children }: { className: string; children: ReactNode }) {
  const { isSignedIn } = useAuth()
  return (
    <Link href={isSignedIn ? '/dashboard' : '/get-started'} className={className}>
      {children}
    </Link>
  )
}
