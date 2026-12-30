import Link from 'next/link'
import { Vote, ArrowRight, Landmark, Scale } from 'lucide-react'
import CivicHero, { type FeaturedBill } from '@/components/landing/CivicHero'
import { StartLink } from '@/components/landing/AuthAwareLinks'
import SiteHeader from '@/components/ui/SiteHeader'
import { featuredLobbying } from '@/lib/data/lobbying'
import prisma from '@/lib/prisma'
import Logo from '@/components/ui/Logo'
import CookieConsent from '@/components/legal/CookieConsent'
import PageViewTracker from '@/components/ui/PageViewTracker'
import { billHref } from '@/lib/data/billSlug'

// ── STATIC DATA ──────────────────────────────────────────────────────────────
// One section, three steps, in the order the product is actually used — and
// leading with the differentiator (your votes next to your reps' real votes),
// not the summaries. Summaries and lobbying disclosures are supporting facts.
// Every sentence here must be literally true of the product: no headcounts
// (the true figure moves with vacancies), no "AI" in a heading.
const STEPS = [
  {
    icon: Landmark,
    title: 'See how your representatives voted',
    desc: 'Real roll-call votes from the House Clerk and Senate records, on bills that each link to their official text on Congress.gov.',
  },
  {
    icon: Vote,
    title: 'Cast your own vote',
    desc: 'Take a position on the same bills. Alongside each: a plain-English summary, and any Senate lobbying disclosures filed on it.',
  },
  {
    icon: Scale,
    title: 'See where you agree',
    desc: 'Your votes next to theirs, bill by bill — where you line up, and where you don’t.',
  },
]

// ─────────────────────────────────────────────────────────────────────────────

const BILL_TYPE_LABEL: Record<string, string> = {
  HR: 'H.R.', S: 'S.', HRES: 'H.Res.', SRES: 'S.Res.',
  HJRES: 'H.J.Res.', SJRES: 'S.J.Res.', HCONRES: 'H.Con.Res.', SCONRES: 'S.Con.Res.',
}

/**
 * The real bill (or law) the page leads with. Which one is a fixed rule, not a
 * choice: see featuredLobbying(). null when nothing qualifies or the lookup
 * fails, and the hero falls back to its general headline.
 */
async function getFeatured(): Promise<FeaturedBill | null> {
  try {
    const f = await featuredLobbying()
    if (!f) return null
    return {
      href: billHref(f.bill),
      code: `${BILL_TYPE_LABEL[f.bill.billType] ?? f.bill.billType} ${f.bill.billNumber}`,
      title: f.bill.shortTitle || f.bill.title,
      isLaw: f.isLaw,
      count: f.count,
      partial: f.partial,
      clients: f.clients,
    }
  } catch (e) {
    console.error('[getFeatured]', e)
    return null
  }
}

// Cached for an hour: the bill count and featured bill change daily at most,
// and the signed-in links are decided in the browser (AuthAwareLinks).
// Everything here is read from our own database.
export const revalidate = 3600

export default async function LandingPage() {
  const [billCount, featured] = await Promise.all([
    prisma.bill.count().catch(() => 0),
    getFeatured(),
  ])

  return (
    <main className="min-h-screen bg-[--bg] text-[--text] selection:bg-[--accent] selection:text-white">

      {/* The same header as every other page (components/ui/SiteHeader). */}
      <SiteHeader />

      {/* Leads with who lobbied on one real bill, ZIP lookup right below it.
          No campaign donors here: beside a bill they could suggest a vote was
          bought. */}
      <CivicHero billCount={billCount} featured={featured} />

      {/* ── HOW IT WORKS ───────────────────────────────────────────────── */}
      {/* One section, composed like a document rather than a bento grid: serif
          heading on the left, a numbered list on the right. Numbering is kept
          because the order is real — you need their votes before a comparison
          means anything. One icon treatment throughout (navy on a navy tint). */}
      <section aria-labelledby="how-it-works" className="py-20 sm:py-24 px-6 bg-[--bg]">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[--gold-text] mb-4">
              How it works
            </p>
            <h2 id="how-it-works" className="font-serif font-normal text-3xl sm:text-4xl lg:text-[2.75rem] leading-[1.15] tracking-tight text-[--accent] text-balance">
              Your votes, next to the votes that count.
            </h2>
            <p className="mt-5 text-lg text-[--text-secondary] leading-relaxed max-w-md">
              Vote on the same bills Congress votes on, and see how your record compares
              with the people who represent you.
            </p>
          </div>

          <ol className="lg:col-span-7 border-t border-[--border]">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex gap-5 sm:gap-6 py-7 border-b border-[--border]">
                <span className="font-serif text-2xl leading-none text-[--gold-text] w-6 shrink-0 pt-1 tabular-nums" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="flex items-center gap-3 font-serif font-normal text-xl sm:text-2xl leading-snug text-[--text]">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[--accent-light] shrink-0" aria-hidden="true">
                      <step.icon className="w-[18px] h-[18px] text-[--accent]" />
                    </span>
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[--text-secondary] leading-relaxed max-w-xl">{step.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── CTA ────────────────────────────────────────────────────────── */}
      {/* Flat navy, like the hero. No gradient: blue→red read as the two
          parties. White on #0A2463 is ~14:1; #C8D0E2 sub-line is ~10:1. */}
      <section className="px-6 pb-20 sm:pb-24 bg-[--bg]">
        <div className="max-w-6xl mx-auto rounded-2xl bg-[#0A2463] px-8 py-14 sm:px-16 sm:py-20">
          <div className="max-w-3xl">
            <h2 className="font-serif font-normal text-3xl sm:text-4xl lg:text-5xl leading-[1.15] tracking-tight text-white text-balance">
              See how often your representatives vote the way you would.
            </h2>
            <p className="mt-5 text-lg text-[#C8D0E2]">
              Free, nonpartisan, and drawn from the official congressional record.
            </p>
            <StartLink
              className="mt-9 inline-flex items-center justify-center min-h-[48px] px-7 text-base font-semibold rounded-[--radius] bg-[#E8B33C] text-[#0A2463] hover:bg-[#F0C35A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors"
            >
              Get started — it&rsquo;s free <ArrowRight className="w-5 h-5 ml-2" aria-hidden="true" />
            </StartLink>
          </div>
        </div>
      </section>

      {/* ── FOOTER ─────────────────────────────────────────────────────── */}
      <footer className="bg-[--surface] py-10 px-6 border-t border-[--border]">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[--accent]">
            <Logo className="w-6 h-6" decorative />
            <span className="font-display text-sm font-semibold text-[--text-secondary]">Democracy Unlocked<span className="align-super text-2xs ml-0.5">™</span></span>
          </div>
          <nav className="flex items-center gap-2 text-sm font-medium text-[--text-muted]">
            <Link href="/about" className="inline-flex items-center min-h-[44px] px-2 hover:text-[--accent] transition-colors">About</Link>
            <Link href="/add-to-home-screen" className="inline-flex items-center min-h-[44px] px-2 hover:text-[--accent] transition-colors">Add to phone</Link>
            <Link href="/privacy" className="inline-flex items-center min-h-[44px] px-2 hover:text-[--accent] transition-colors">Privacy</Link>
            <Link href="/terms" className="inline-flex items-center min-h-[44px] px-2 hover:text-[--accent] transition-colors">Terms</Link>
          </nav>
          <p className="text-xs text-[--text-muted]">
            &copy; {new Date().getFullYear()} Democracy Unlocked&trade;. &ldquo;Democracy Unlocked&rdquo; and the logo are trademarks of Democracy Unlocked.
          </p>
        </div>
      </footer>

      {/* The page most shared links land on: without this, arrivals from
          Instagram (and the utm_ tags on those links) were never recorded. */}
      <PageViewTracker page="landing" />

      {/* GDPR cookie banner — renders only when the user hasn't decided yet */}
      <CookieConsent />
    </main>
  )
}
