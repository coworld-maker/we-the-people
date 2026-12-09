import { revalidatePath } from 'next/cache'
import prisma from '@/lib/prisma'
import { billPath, type BillKey } from '@/lib/data/billSlug'

/**
 * Mark public bill pages stale after their data changes, so the next visit
 * rebuilds them. Nothing is rendered here: a page nobody visits costs nothing.
 *
 * The cached page (app/(dashboard)/bills/[id]/page.tsx) otherwise rebuilds only
 * weekly. Each rebuild is a Vercel ISR write, and the Hobby plan allows 200K
 * write units a month; rebuilding all ~8,500 bill pages daily for crawlers
 * used more than that (Dec 2026). So pages rebuild when a bill changes, and the
 * weekly rebuild only catches anything that changed without calling this.
 *
 * Never throws: a failed refresh leaves the page to the weekly rebuild rather
 * than failing a sync or a vote. Outside a request (a script) revalidatePath
 * throws, which is caught here too.
 */
export function refreshBillPage(bill: BillKey): void {
  try {
    revalidatePath(billPath(bill))
  } catch (e) {
    console.warn('[refreshBillPage] not refreshed:', billPath(bill), String(e))
  }
}

/** refreshBillPage for bills known only by id. */
export async function refreshBillPagesById(ids: Iterable<string | null | undefined>): Promise<void> {
  const unique = [...new Set([...ids].filter((id): id is string => !!id))]
  if (unique.length === 0) return
  try {
    const bills = await prisma.bill.findMany({
      where: { id: { in: unique } },
      select: { congress: true, billType: true, billNumber: true },
    })
    for (const b of bills) refreshBillPage(b)
  } catch (e) {
    console.warn('[refreshBillPagesById] lookup failed; pages left to the weekly rebuild:', String(e))
  }
}
