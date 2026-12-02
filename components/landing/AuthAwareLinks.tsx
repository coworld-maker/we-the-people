'use client'

/**
 * The landing page's two signed-in-aware links, decided in the browser so the
 * page itself can be cached (it used to call auth() on every visit). Until
 * Clerk loads, and for everyone signed out, they render the signed-out links —
 * so the cached HTML always has a working call to action.
 */

import Link from 'next/link'
import { useAuth } from '@clerk/nextjs'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'

const SOLID =
  'inline-flex items-center min-h-[44px] px-4 sm:px-5 text-sm font-semibold whitespace-nowrap rounded-[--radius] bg-[#F4F6FA] text-[#0A2463] hover:bg-white transition-colors'

export function HeaderAuthLinks() {
  const { isSignedIn } = useAuth()
  if (isSignedIn) {
    return (
      <Link href="/dashboard" className={SOLID}>
        Dashboard <ArrowRight className="hidden sm:block w-4 h-4 ml-1.5" />
      </Link>
    )
  }
  return (
    <>
      <Link href="/sign-in" className="hidden sm:inline-flex items-center min-h-[44px] px-4 text-sm font-medium text-[#B7C1D8] hover:text-white transition-colors">
        Log in
      </Link>
      <Link href="/sign-up" className={SOLID}>
        Get started <ArrowRight className="hidden sm:block w-4 h-4 ml-1.5" />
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
