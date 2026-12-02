'use client'

/**
 * Clerk's browser-side <SignedIn>/<SignedOut>, for use in server components.
 *
 * Imported straight from '@clerk/nextjs' inside a server component, these are
 * Clerk's server versions, which call auth() — and one of them in a layout
 * makes every page under it render on demand. On Nov 2, 2026 that (plus
 * crawlers working through the sitemap) used up the Hobby plan's CPU and
 * Vercel paused the site. Re-exported from this 'use client' file they read
 * the session in the browser instead, so pages can be cached.
 */
export { SignedIn, SignedOut } from '@clerk/nextjs'
