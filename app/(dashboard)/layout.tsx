// Browser-side SignedIn: Clerk's server one calls auth() and made every page
// under this layout render on demand (see components/auth/ClientAuth.tsx).
import { SignedIn } from '@/components/auth/ClientAuth'
import Link from 'next/link'
import Breadcrumbs from '@/components/ui/Breadcrumbs'
import CookieConsent from '@/components/legal/CookieConsent'
import MobileTabBar from '@/components/ui/MobileTabBar'
import SiteHeader from '@/components/ui/SiteHeader'
import MobileSectionNav from '@/components/ui/MobileSectionNav'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-[--surface-secondary] flex flex-col">
      <SiteHeader />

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
              <Link href="/add-to-home-screen" className="hover:text-[--accent] transition-colors">Add to phone</Link>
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

      {/* Mobile bottom tabs (the search palette mounts with SiteHeader) */}
      <MobileTabBar />

      {/* GDPR cookie banner — renders only when the user hasn't decided yet */}
      <CookieConsent />
    </div>
  )
}
