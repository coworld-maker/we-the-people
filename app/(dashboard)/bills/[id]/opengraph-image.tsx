import { ImageResponse } from 'next/og'
import prisma from '@/lib/prisma'
import { billShareCard } from '@/lib/seo/billSeo'
import { billWhere } from '@/lib/data/billSlug'
import { BillOgCard, SiteOgCard, OG_SIZE, ogImageOptions } from '@/lib/seo/ogCard'

// The link-preview image for one bill (og:image / twitter:image). Built from
// the bill's stored facts only — see lib/seo/ogCard.tsx. Refreshed daily,
// like the page.
export const revalidate = 86400
export const size = OG_SIZE
export const contentType = 'image/png'
export const alt = 'Bill summary card from Democracy Unlocked'

export default async function BillOgImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const bill = await prisma.bill
    .findUnique({
      where: billWhere(id), // a slug ("119-hr-5304") or an old cuid
      select: {
        billType: true, billNumber: true, congress: true, title: true, shortTitle: true,
        sponsors: true, status: true, originChamber: true, latestActionDate: true, latestActionText: true,
        introducedDate: true, lobbyingFirmCount: true, lobbyingCountPartial: true,
      },
    })
    .catch(() => null)

  // A missing bill (or a database hiccup) still gets a valid image: the site
  // card, never a broken preview.
  return new ImageResponse(
    bill ? <BillOgCard card={billShareCard(bill)} /> : <SiteOgCard />,
    await ogImageOptions(),
  )
}
