import { ImageResponse } from 'next/og'
import { SiteOgCard, OG_SIZE, ogImageOptions } from '@/lib/seo/ogCard'

// The default link-preview image for every page that doesn't draw its own
// (bill pages do: app/(dashboard)/bills/[id]/opengraph-image.tsx).
export const size = OG_SIZE
export const contentType = 'image/png'
export const alt = 'Democracy Unlocked — track every bill in Congress'

export default async function SiteOgImage() {
  return new ImageResponse(<SiteOgCard />, await ogImageOptions())
}
