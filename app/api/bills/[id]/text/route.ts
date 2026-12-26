import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { BillService } from '@/lib/services/billService'
import { congressGovBillUrl } from '@/lib/congress-url'
import { LIMITS, takeShared, clientIp } from '@/lib/rate-limit'

export const maxDuration = 30

// Bills Congress.gov had no text for, so repeat views don't ask it again for a
// while. Per server instance; the limits below cover the rest.
const noText = new Map<string, number>()
const NO_TEXT_MS = 3_600_000

/**
 * The bill's full text: ours if stored, otherwise fetched from Congress.gov
 * once and kept. Only that fetch is limited. Over the limit, or when there is
 * no text, the page links to Congress.gov instead.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const bill = await prisma.bill.findUnique({
    where: { id },
    select: { congress: true, billType: true, billNumber: true, fullText: true },
  })
  if (!bill) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
  if (bill.fullText) return NextResponse.json({ text: bill.fullText })

  const recentlyMissing = Date.now() - (noText.get(id) ?? 0) < NO_TEXT_MS
  if (
    !recentlyMissing &&
    await takeShared(LIMITS.billTextVisitor, clientIp(request.headers)) &&
    await takeShared(LIMITS.billTextAll)
  ) {
    try {
      const text = await BillService.fetchAndSaveBillText(id)
      if (text) return NextResponse.json({ text })
      if (noText.size > 5000) noText.clear()
      noText.set(id, Date.now())
    } catch (error) {
      console.error('Bill text error:', error)
    }
  }

  const base = congressGovBillUrl(bill)
  return NextResponse.json({
    text: null,
    fallbackUrl: base ? `${base}/text` : null,
    message: 'Text not available here — use the direct link.',
  })
}
