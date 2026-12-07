import { UserButton } from '@clerk/nextjs'
// Browser-side SignedIn: Clerk's server one calls auth() and made every page
// using it render on demand (see components/auth/ClientAuth.tsx).
import { SignedIn } from '@/components/auth/ClientAuth'
import NavBar from '@/components/ui/NavBar'
import Logo from '@/components/ui/Logo'
import HomeLink from '@/components/ui/HomeLink'
import NotificationBell from '@/components/ui/NotificationBell'
import CommandPalette from '@/components/ui/CommandPalette'
import SearchButton from '@/components/ui/SearchButton'
import { SiteAuthLinks } from '@/components/landing/AuthAwareLinks'

/**
 * The one header, on every page including the homepage. The homepage used to
 * have its own (About / Log in / Get started) and every other page this one,
 * so the site felt like two products one click apart; this one also showed
 * signed-out visitors no way to sign in, and dropped the name on phones.
 *
 * Mounts the search palette too (SearchButton opens it by window event), so
 * search works wherever the header is.
 */
export default function SiteHeader() {
  return (
    <>
      <nav className="sticky top-0 z-50 bg-[--surface] border-b border-[--border] shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-5">
          <div className="flex items-center h-14 gap-2 sm:gap-3">
            <HomeLink className="flex items-center gap-2 shrink-0 min-w-0">
              <Logo className="w-7 h-7 text-[--accent] shrink-0" />
              <span className="font-serif text-sm sm:text-lg font-semibold text-[--text] tracking-tight whitespace-nowrap">
                Democracy Unlocked<span className="align-super text-2xs font-semibold ml-0.5">™</span>
              </span>
              {/* Shown from xl only. The row is measured to fit with ~20px spare at
                375, 1024 and 1280px signed out (Log in also hides below xl);
                a wider name, gap or button here makes the nav links overlap. */}
              <span
                className="hidden xl:inline text-2xs font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200"
                title="This site is in beta — expect rough edges and incomplete data while we keep building."
              >
                Beta
              </span>
            </HomeLink>

            {/* Nav links: flex-1 so they sit between the name and the actions */}
            <NavBar />

            {/* Spacer on mobile (NavBar is hidden < md; the tab bar handles nav) */}
            <div className="flex-1 md:hidden" />

            <div className="shrink-0 flex items-center gap-1.5 sm:gap-2">
              <SearchButton />
              {/* Signed-in only: /api/notifications is protected. */}
              <SignedIn>
                <NotificationBell />
              </SignedIn>
              <SiteAuthLinks />
              <UserButton
                afterSignOutUrl="/"
                appearance={{ elements: { avatarBox: 'w-8 h-8' } }}
              />
            </div>
          </div>
        </div>
      </nav>
      <CommandPalette />
    </>
  )
}
