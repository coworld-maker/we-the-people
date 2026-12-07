import Link from 'next/link'
import { FileQuestion } from 'lucide-react'

// Most 404s are old or mistyped bill links, and most visitors are signed out:
// "Back to dashboard" sent them to a sign-in wall. Offer bills and home instead.
export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="text-center max-w-md">
        <div className="w-16 h-16 bg-[--surface-secondary] rounded-2xl flex items-center justify-center mx-auto mb-6">
          <FileQuestion className="w-8 h-8 text-[--text-muted]" />
        </div>
        <h1 className="font-display text-2xl font-extrabold text-[--text] mb-2">Page not found</h1>
        <p className="text-[--text-secondary] mb-6">
          This page doesn&apos;t exist or has moved. If you were looking for a bill, search for it by
          number or name.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/bills" className="btn-primary">Search bills</Link>
          <Link href="/" className="btn-secondary">Home</Link>
        </div>
      </div>
    </div>
  )
}
