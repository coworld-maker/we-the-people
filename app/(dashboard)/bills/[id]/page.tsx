import BillDetailView, { generateBillMetadata, resolveBillPage } from '@/components/bills/BillDetailView'

// The public, cached bill page: what crawlers and signed-out visitors get.
// Signed-in visitors are rewritten by the middleware to ./signed-in, which
// renders the same view with their vote. Rebuilt at most daily per bill: the
// data changes once a night, and hourly rebuilds for crawlers used most of
// the free tier's page writes and CPU.
export const revalidate = 86400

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
