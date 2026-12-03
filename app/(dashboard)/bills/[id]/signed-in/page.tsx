import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { UserService } from '@/lib/services/userService'
import { VoteService } from '@/lib/services/voteService'
import BillDetailView, { generateBillMetadata, resolveBillPage } from '@/components/bills/BillDetailView'

// The per-reader bill page. Not linked anywhere: the middleware rewrites
// signed-in visitors from /bills/[id] to here, so the address bar keeps the
// public URL. Rendered on every request because it shows the reader's vote.
export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return { ...(await generateBillMetadata(id)), robots: { index: false, follow: true } }
}

export default async function SignedInBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { userId } = await auth()
  if (!userId) redirect(`/bills/${id}`)

  // The URL segment is a slug ("119-hr-5304"); votes are keyed by the bill's id.
  const bill = await resolveBillPage(id)
  const user = await UserService.getCurrentUser()
  const vote = user ? await VoteService.getUserVote(user.id, bill.id) : null

  return <BillDetailView id={id} viewer={user ? { state: user.state ?? null, vote } : null} />
}
