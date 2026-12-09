import BillDetailView, { generateBillMetadata, resolveBillPage } from '@/components/bills/BillDetailView'

// The public, cached bill page: what crawlers and signed-out visitors get.
// Signed-in visitors are rewritten by the middleware to ./signed-in, which
// renders the same view with their vote.
//
// Rebuilt when the bill changes (syncs, AI summaries and community votes call
// lib/data/refreshBillPages), and otherwise at most weekly as a backstop. Every
// rebuild is a Vercel ISR write: with daily rebuilds, crawlers re-walking all
// ~8,500 bill pages (ClaudeBot: 9.1K requests in 12 hours, 2026-12-09) took the
// free tier past its 200K monthly write units.
export const revalidate = 604800

// Build none at deploy time; each bill is rendered on its first visit and
// then served from the cache.
export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return generateBillMetadata(id)
}

export default async function BillDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  // 404 for no bill; old /bills/<cuid> links redirect to /bills/119-hr-5304.
  await resolveBillPage(id)
  return <BillDetailView id={id} viewer={null} />
}
