import { UserButton } from '@clerk/nextjs'
// Browser-side SignedIn: Clerk's server one calls auth() and made every page
// under this layout render on demand (see components/auth/ClientAuth.tsx).
import { SignedIn } from '@/components/auth/ClientAuth'
import Link from 'next/link'
import Breadcrumbs from '@/components/ui/Breadcrumbs'
import NavBar from '@/components/ui/NavBar'
import Logo from '@/components/ui/Logo'
import HomeLink from '@/components/ui/HomeLink'
import CookieConsent from '@/components/legal/CookieConsent'
import NotificationBell from '@/components/ui/NotificationBell'
import CommandPalette from '@/components/ui/CommandPalette'
import SearchButton from '@/components/ui/SearchButton'
import MobileTabBar from '@/components/ui/MobileTabBar'
import MobileSectionNav from '@/components/ui/MobileSectionNav'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-[--surface-secondary] flex flex-col">
      <nav className="sticky top-0 z-50 bg-[--surface] border-b border-[--border] shadow-sm">
        <div className="max-w-6xl mx-auto px-5">
          <div className="flex items-center h-14 gap-3">
            {/* Logo */}
            <HomeLink className="flex items-center gap-2 shrink-0">
              <Logo className="w-7 h-7 text-[--accent]" />
              <span className="font-display text-sm font-bold text-[--text] hidden sm:block">
                Democracy Unlocked<span className="align-super text-[8px] font-semibold ml-0.5">™</span>
              </span>
              <span
                className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200"
                title="This site is in beta — expect rough edges and incomplete data while we keep building."
              >
                Beta
              </span>
            </HomeLink>

            {/* Nav links — flex-1 so it's bounded between logo and avatar */}
            <NavBar />

            {/* Spacer on mobile (NavBar is hidden < md; tab bar handles nav) */}
            <div className="flex-1 md:hidden" />

            {/* Search + Notification bell + Avatar */}
            <div className="shrink-0 flex items-center gap-2">
              <SearchButton />
              {/* Signed-in only: /api/notifications is protected, so for a
                  signed-out visitor on a public page the fetch just 404s. */}
              <SignedIn>
                <NotificationBell />
              </SignedIn>
              <UserButton
                afterSignOutUrl="/"
                appearance={{ elements: { avatarBox: 'w-8 h-8' } }}
              />
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-1 max-w-6xl mx-auto px-5 pt-4 pb-24 md:py-8 md:pb-8 w-full">
        <MobileSectionNav />
        <Breadcrumbs />
        {/* No page-transition wrapper: it hid each page for ~150ms on every
            navigation, then faded it in — the "blank flash" between pages. */}
        {children}
      </main>

      {/* ── Legal footer ── */}
      <footer className="border-t border-[--border] bg-[--surface] mt-12">
        <div className="max-w-6xl mx-auto px-5 py-6 flex flex-col gap-3 text-xs text-[--text-muted]">
          <p className="text-center sm:text-left bg-amber-50 border border-amber-200 text-amber-800 rounded px-3 py-2">
            <strong className="font-semibold">Beta:</strong> Data may be incomplete, and AI summaries can err — check the bill text before acting.
            Spot something wrong? <a href="mailto:privacy@democracyunlocked.com?subject=Something%20looks%20wrong" className="underline">Tell us</a>.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <p>
              &copy; {new Date().getFullYear()} Democracy Unlocked&trade;. Not affiliated with the U.S. Government. &ldquo;Democracy Unlocked&rdquo; and the Democracy Unlocked logo are trademarks of Democracy Unlocked.
            </p>
            <nav className="flex items-center gap-4 font-medium flex-wrap justify-center">
              <Link href="/about" className="hover:text-[--accent] transition-colors">About</Link>
              <Link href="/news" className="hover:text-[--accent] transition-colors">News</Link>
              <Link href="/elections" className="hover:text-[--accent] transition-colors">Elections</Link>
              <Link href="/privacy" className="hover:text-[--accent] transition-colors">Privacy</Link>
              <Link href="/terms" className="hover:text-[--accent] transition-colors">Terms</Link>
              {/* Per-account controls — signed out there's no data to show. */}
              <SignedIn>
                <Link href="/account/privacy" className="hover:text-[--accent] transition-colors">Your data</Link>
              </SignedIn>
            </nav>
          </div>
        </div>
      </footer>

      {/* Global search palette (Cmd+K) + mobile bottom tabs */}
      <CommandPalette />
      <MobileTabBar />

      {/* GDPR cookie banner — renders only when the user hasn't decided yet */}
      <CookieConsent />
    </div>
  )
}
