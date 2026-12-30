import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { billSlug, parseBillSlug } from '@/lib/data/billSlug';

const isPublicRoute = createRouteMatcher([
  '/',                          // landing page
  '/privacy',                   // legal pages must be readable signed out
  '/terms',
  '/about',                     // founder page
  '/add-to-home-screen',        // how to install the site on a phone
  '/sign-in(.*)',               // CRITICAL: prevents redirect loop on mobile Safari
  '/sign-up(.*)',               // CRITICAL: prevents redirect loop on mobile Safari

  // ── Browsing pages — public until you vote or comment ───────────────────
  // Signing up is only required for write actions (voting on a bill, posting
  // a comment). All read/browse pages are open so visitors can explore before
  // committing to an account.
  '/bills(.*)',                 // bills list + detail pages — public for SEO
  '/elections(.*)',             // FEC Senate races, ratings, House counts
  '/ballot(.*)',                // per-state Nov 3 races — public for SEO
  '/news(.*)',                  // news feed — no per-user data
  '/documents(.*)',             // reference documents — read-only
  '/policy-areas(.*)',          // policy browsing
  '/my-representatives(.*)',    // rep profiles — public (no personal data until signed in)
  '/scorecards(.*)',            // congressional scorecards
  '/voting-records(.*)',        // roll call votes
  '/states(.*)',                // state-level pages
  '/state-bills(.*)',           // state legislature browser — its page gate is gone too
  '/learn(.*)',                 // civic education
  '/act(.*)',                   // action hub (links to external resources)
  '/action-center(.*)',         // vote.org links + rep finder; "Contact Reps" in the Act nav
  '/transparency(.*)',          // site stats + data sources
  '/get-started(.*)',           // onboarding (shown signed-out too)
  '/meet-your-delegation(.*)',  // ZIP -> delegation, committees, FEC donors (public records)
  '/digest(.*)',                // account-free weekly digest signup + confirm/unsubscribe status

  '/robots.txt',                // crawlers: both were answered with a 307 to /sign-in
  '/sitemap.xml',
  '/opengraph-image(.*)',       // site link-preview image (bill cards live under /bills)
  // Read-only data behind public bill-page sections. The matcher is by path,
  // not method: every write handler on these routes (generate impacts, post,
  // delete) runs its own auth check and stays signed-in only.
  '/api/bills/(.*)/state-impact',     // stored per-state impact analysis
  '/api/bills/(.*)/state-sentiment',  // per-state vote totals, no identities
  '/api/bills/(.*)/discussions',      // comments; authors as usernames, never real names
  '/api/bills/(.*)/text',             // full bill text (public record; fetches from Congress.gov are limited)
  '/api/bills/(.*)/lobbying',         // stored lobbying registrations (public filings)
  '/api/bills/(.*)/slug',             // id -> readable slug, for the old-link redirect below
  '/api/state-bills',                 // Open States feed behind the public /state-bills page
  '/api/compare',                     // rep records on /my-representatives; your-vote match only when signed in
  '/api/explain-document',            // AI explanations on /documents: site's own text only, cached, rate-limited
  '/api/sync-bills',            // bill sync (protected by CRON_SECRET)
  '/api/sync-congress-votes',   // vote sync (protected by CRON_SECRET)
  '/api/sync-representatives',  // rep sync (protected by CRON_SECRET)
  '/api/sync-fec-ids',          // FEC ID sync (protected by CRON_SECRET)
  '/api/sync-committees',       // committee assignments sync (protected by CRON_SECRET)
  '/api/sync-lobbying',         // LDA lobbying firm count sync (protected by CRON_SECRET)
  '/api/sync-news',             // per-bill news sync (protected by CRON_SECRET)
  '/api/sync-summaries',        // AI summary pre-warm (protected by CRON_SECRET)
  '/api/sync',                  // 50 most recently changed bills, by hand (protected by CRON_SECRET)
  '/api/sync-voted-bills',      // bills missing from roll calls, by hand (protected by CRON_SECRET)
  '/api/sync-senator-lis-ids',  // senators' vote-file IDs, by hand (protected by CRON_SECRET)
  '/api/cron/digest',          // weekly email digest (protected by CRON_SECRET)
  '/api/cron/alerts',           // daily alerts in the bell (protected by CRON_SECRET)
  '/api/cron/maintenance',      // nightly housekeeping (protected by CRON_SECRET)
  '/api/cron/new-delegation',   // one-off new-Congress email (CRON_SECRET; dry run unless ?send=1)
  '/api/landing/reps-by-zip',   // public zip->reps lookup for the landing hero
  '/api/landing/district-by-address', // public street address->district (Census geocoder) for ambiguous ZIPs; address never stored/logged
  '/api/rep-photo/(.*)',        // member portraits for emails (public-domain images; initials fallback)
  '/api/digest/(.*)',           // digest subscribe (rate-limited, double opt-in), confirm, unsubscribe (token)
  '/api/landing/rep-votes',     // public: each shown rep's latest passage votes (public roll-call facts)
  '/api/alignment',            // alignment API
  '/api/scorecard/(.*)',        // scorecard API
  '/api/track',                 // anonymous analytics — signed-out share-link visitors included
  // Read-only APIs backing the public browsing pages above.
  // Write actions in these handlers (POST /api/votes, POST discussions, etc.)
  // run their own auth.protect() call — the middleware only controls page access.
  '/api/representatives(.*)',   // rep profiles, committee assignments
  '/api/voting-records(.*)',    // congressional roll call votes
  '/api/elections(.*)',         // FEC senate races, election data
  '/api/states(.*)',            // state-level data
  '/api/search(.*)',            // search — useful signed-out
  '/api/news(.*)',              // news articles
  '/api/webhooks/(.*)',         // inbound mail forwarder (verified by Svix signature, not a session)
]);

// The pages that need an account. Signed out, these go to sign-in; every
// other non-public path is a URL that doesn't exist and gets the 404 page.
const isSignedInSection = createRouteMatcher([
  '/dashboard(.*)',
  '/account(.*)',
  '/moderation(.*)',
  '/sync-admin(.*)',
]);

/** The readable slug for an old /bills/<cuid> link, or null (unknown id, lookup failed). */
async function slugForBillId(id: string, base: string): Promise<string | null> {
  try {
    const res = await fetch(new URL(`/api/bills/${encodeURIComponent(id)}/slug`, base), {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const { slug } = (await res.json()) as { slug?: string | null };
    return slug ?? null;
  } catch {
    return null;
  }
}

export default clerkMiddleware(async (auth, req) => {
  // A null character is never typed by a person, and Postgres refuses it: any
  // route that looked such an id up answered with a server error.
  if (/%00/.test(req.nextUrl.pathname + req.nextUrl.search)) {
    return new NextResponse('Bad request', { status: 400 });
  }

  // A bill page is served from the hourly cache to crawlers and signed-out
  // visitors; a signed-in reader is quietly switched to the per-request
  // version that shows their own vote. The address bar doesn't change.
  const billPage = req.nextUrl.pathname.match(/^\/bills\/([^/]+)$/);
  if (billPage) {
    // Readable URLs (/bills/119-hr-5304). Anything else gets a real 308 to the
    // canonical slug here, before the page streams — after that a redirect
    // can only go out as a 200 + meta refresh. The page still redirects as a
    // fallback if this lookup fails.
    const seg = billPage[1];
    const key = parseBillSlug(seg);
    const canonical = key ? billSlug(key) : await slugForBillId(seg, req.url);
    if (canonical && canonical !== seg) {
      return NextResponse.redirect(new URL(`/bills/${canonical}${req.nextUrl.search}`, req.url), 308);
    }

    const { userId } = await auth();
    if (userId) {
      return NextResponse.rewrite(new URL(`/bills/${billPage[1]}/signed-in${req.nextUrl.search}`, req.url));
    }
    return;
  }

  if (isPublicRoute(req)) return;

  const { userId } = await auth();
  if (userId) return;

  // API callers keep the existing response; there's no page to send them to.
  if (req.nextUrl.pathname.startsWith('/api/') || req.nextUrl.pathname.startsWith('/trpc/')) {
    await auth.protect();
    return;
  }

  // Any other path isn't a page at all ("/foo"): let Next render the real 404
  // (app/not-found.tsx) instead of asking a visitor to sign in for nothing.
  // Not a security boundary: each signed-in section also checks for itself
  // (dashboard and account redirect, moderation's API returns 403, sync-admin
  // needs the sync secret). Add a new signed-in section here too.
  if (!isSignedInSection(req)) return;

  // A signed-out person opening a signed-in page (e.g. /dashboard) got a bare
  // 404 from auth.protect(), which reads as "this page doesn't exist". Send
  // them to sign in and back to where they were going instead.
  // Path + query only (never a full URL), so this can't become an open redirect.
  const signIn = new URL('/sign-in', req.url);
  signIn.searchParams.set('redirect_url', req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(signIn);
});

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
