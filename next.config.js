/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    domains: ['images.clerk.dev', 'img.clerk.com']
  },
  // The share-card routes (opengraph-image.tsx) read these fonts from disk at
  // runtime; the file tracer can't see a path built at runtime, so ship them
  // explicitly. ~90 KB; included for every route so the glob can't miss one.
  outputFileTracingIncludes: {
    '/**': ['./assets/og-fonts/*.woff'],
  },
}

module.exports = nextConfig
