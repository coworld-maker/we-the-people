import type { Metadata, Viewport } from 'next'
import { Inter, Source_Serif_4 } from 'next/font/google'
import { ClerkProvider } from '@clerk/nextjs'
import { Analytics } from '@vercel/analytics/next'
import './globals.css'

// Sans for all UI/body; editorial serif exposed as --font-serif for opt-in
// display use (hero/marketing) via the `.font-serif` utility — UI chrome stays sans.
const inter = Inter({ subsets: ['latin'], variable: '--font-sans' })
// 700 too: page titles now use this serif, and many carry font-bold/extrabold.
const sourceSerif = Source_Serif_4({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--font-serif' })

export const metadata: Metadata = {
  metadataBase: new URL('https://www.democracyunlocked.com'),
  title: {
    default: 'Democracy Unlocked',
    template: '%s | Democracy Unlocked',
  },
  description:
    'Read real legislation, cast your vote, and see how your views compare to Congress — ' +
    'powered by AI and official data from Congress.gov.',
  applicationName: 'Democracy Unlocked',
  // Google Search Console ownership (URL-prefix property for www). Public by
  // design — it is served in the page head. Needed to submit sitemap.xml and
  // to see which pages Google actually indexes.
  verification: { google: 'y0TNydFLUD7TAF4D70bojDXSi8Y9uX2f432wXHIdS0Q' },
  // iOS PWA support — pairs with the web app manifest at app/manifest.ts to
  // make "Add to Home Screen" launch the site as a standalone app
  appleWebApp: {
    capable: true,
    // 'default' shows the iOS status bar on top of the app content with its
    // own background — works well for our light dashboard.
    statusBarStyle: 'default',
    title: 'Democracy',
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    title: 'Democracy Unlocked',
    description: 'Vote on real legislation. Compare your views to Congress. Powered by AI.',
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Democracy Unlocked',
    description: 'Vote on real legislation. Compare your views to Congress. Powered by AI.',
  },
}

// Viewport config (themeColor moved here per Next.js 14+ convention).
// theme_color matches the manifest so mobile browser chrome / Android status
// bar follow the brand color.
export const viewport: Viewport = {
  themeColor: '#0A2463', // Old Glory navy
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <ClerkProvider
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
    >
      <html lang="en">
        <body className={`${inter.variable} ${sourceSerif.variable} ${inter.className}`}>
          {children}
          {/* Vercel Web Analytics: pageviews, referrers and UTM tags on every
              page (the site's own /api/track only fires on a few). Cookieless
              and no personal data, so it needs no consent gate. Must also be
              switched on in the Vercel dashboard: Project → Analytics. */}
          <Analytics />
        </body>
      </html>
    </ClerkProvider>
  )
}
