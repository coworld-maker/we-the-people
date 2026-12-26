// Sent with every response. No script-src: a strict one needs a new nonce per
// request, which would stop pages being served from the cache.
const securityHeaders = [
  // Nobody else can put our pages in a frame (tricking people into clicking).
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Other sites learn which site a visitor came from, not which page.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
  // The share-card routes (opengraph-image.tsx) read these fonts from disk at
  // runtime; the file tracer can't see a path built at runtime, so ship them
  // explicitly. ~90 KB; included for every route so the glob can't miss one.
  outputFileTracingIncludes: {
    '/**': ['./assets/og-fonts/*.woff'],
  },
}

module.exports = nextConfig
