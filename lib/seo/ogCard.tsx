/**
 * The 1200×630 share card drawn by next/og (satori) for link previews.
 * Used by app/opengraph-image.tsx (the site card) and
 * app/(dashboard)/bills/[id]/opengraph-image.tsx (one card per bill).
 *
 * Only facts from the record go on a card — the bill's code, title, stage,
 * where it stands (Congress.gov's latest action reworded by fixed rules, not
 * AI), latest-action date, sponsor and lobbying-registration count (see
 * billShareCard in ./billSeo.ts). No AI summary, no vote tallies, no dollar
 * figures: a preview is shown out of context and must hold up on its own.
 *
 * satori rule: every element with more than one child needs display:flex.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BillShareCard } from './billSeo'

export const OG_SIZE = { width: 1200, height: 630 }

// Inter, the site's UI font, as static WOFF files (satori can't read woff2 or
// variable fonts). Without these, next/og falls back to a single regular
// weight and every fontWeight is ignored. Read via process.cwd() so Vercel's
// file tracing ships them with the function.
const FONT_DIR = join(process.cwd(), 'assets/og-fonts')
let fontsPromise: Promise<{ name: string; data: ArrayBuffer; weight: 400 | 700 | 800; style: 'normal' }[]> | null = null

export function ogFonts() {
  fontsPromise ??= Promise.all(
    ([400, 700, 800] as const).map(async (weight) => {
      const buf = await readFile(join(FONT_DIR, `inter-${weight}.woff`))
      const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
      return { name: 'Inter', data, weight, style: 'normal' as const }
    }),
  ).catch((err) => {
    fontsPromise = null // retry on the next request rather than caching the failure
    throw err
  })
  return fontsPromise
}

/** Image options with Inter loaded; falls back to the built-in font if the files can't be read. */
export async function ogImageOptions() {
  try {
    return { ...OG_SIZE, fonts: await ogFonts() }
  } catch (err) {
    console.error('[og] font load failed, using default font', err)
    return OG_SIZE
  }
}

const NAVY = '#0A2463'
const NAVY_DEEP = '#071A48'
const GOLD = '#E8B33C'
const MUTED = '#C5CEE6'

// app/icon.svg, recoloured gold for the navy background.
const LOGO_SVG =
  `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">` +
  `<path fill="${GOLD}" d="M21.2 6.5V4L24 .8 26.8 4v2.5z M11.5 18C11.5 10.6 17 5.5 24 5.5s12.5 5.1 12.5 12.5z M10.5 17.5h27a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-27a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z M11 21h6.5v9H11z M30.5 21H37v9h-6.5z"/>` +
  `<path fill-rule="evenodd" fill="${GOLD}" d="M8 27.5h32a3 3 0 0 1 3 3V43a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V30.5a3 3 0 0 1 3-3z M24 30.5a4.2 4.2 0 0 0-2.3 7.7L20.6 43h6.8l-1.1-4.8A4.2 4.2 0 0 0 24 30.5z"/>` +
  `</svg>`
const LOGO_SRC = `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG).toString('base64')}`

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
        background: `linear-gradient(135deg, ${NAVY} 0%, ${NAVY_DEEP} 100%)`,
        color: 'white', padding: '56px 72px', fontFamily: 'Inter',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1 }}>{children}</div>
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          borderTop: `2px solid ${GOLD}`, paddingTop: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_SRC} width={44} height={44} alt="" />
          <span style={{ marginLeft: 16, fontSize: 30, fontWeight: 700 }}>Democracy Unlocked</span>
        </div>
        <span style={{ fontSize: 24, color: MUTED }}>democracyunlocked.com · Nonpartisan</span>
      </div>
    </div>
  )
}

/** Smaller type for longer titles (already clipped to SHARE_TITLE_MAX); satori has no line-clamp. */
function titleSize(title: string): number {
  if (title.length > 110) return 40
  if (title.length > 70) return 46
  return 54
}

export function BillOgCard({ card }: { card: BillShareCard }) {
  const details = [card.sponsor, card.lobbying].filter((x): x is string => !!x)
  return (
    <Frame>
      <div style={{ display: 'flex', alignItems: 'baseline' }}>
        <span style={{ fontSize: 44, fontWeight: 800, color: GOLD }}>{card.code}</span>
        <span style={{ marginLeft: 20, fontSize: 26, color: MUTED }}>
          {`${card.kind} · ${card.congress}`}
        </span>
      </div>

      <div
        style={{
          display: 'flex', marginTop: 24, fontSize: titleSize(card.title),
          fontWeight: 700, lineHeight: 1.2,
        }}
      >
        {card.title}
      </div>

      {card.whereItStands && (
        <div
          style={{
            display: 'flex', marginTop: card.title.length > 110 ? 16 : 28, paddingLeft: 20, borderLeft: `4px solid ${GOLD}`,
            fontSize: card.title.length > 110 ? 26 : 30, lineHeight: 1.3, color: 'white',
          }}
        >
          {card.whereItStands}
        </div>
      )}

      <div style={{ display: 'flex', flexGrow: 1 }} />

      {/* marginTop: the spacer above collapses to 0 with a long title and a two-line status. */}
      <div style={{ display: 'flex', alignItems: 'center', marginTop: 18, marginBottom: 14 }}>
        <span
          style={{
            display: 'flex', fontSize: 26, fontWeight: 700, color: NAVY,
            background: GOLD, borderRadius: 999, padding: '8px 22px',
          }}
        >
          {card.status}
        </span>
        {card.latestAction && (
          <span style={{ marginLeft: 20, fontSize: 24, color: MUTED }}>{card.latestAction}</span>
        )}
      </div>

      {details.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 24 }}>
          {details.map((d) => (
            <span key={d} style={{ fontSize: 24, color: 'white', marginTop: 4 }}>{d}</span>
          ))}
        </div>
      )}
    </Frame>
  )
}

export function SiteOgCard() {
  return (
    <Frame>
      <div style={{ display: 'flex', flexGrow: 1 }} />
      <div style={{ display: 'flex', fontSize: 68, fontWeight: 800, lineHeight: 1.1 }}>
        Track every bill in Congress.
      </div>
      <div style={{ display: 'flex', marginTop: 24, fontSize: 32, color: MUTED, lineHeight: 1.35 }}>
        Plain-language bill pages, how your representatives vote, and who lobbied on what — from the public record.
      </div>
      <div style={{ display: 'flex', flexGrow: 1 }} />
    </Frame>
  )
}
