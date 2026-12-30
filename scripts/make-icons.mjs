/**
 * Phone home-screen icons, drawn from app/icon.svg. Run after changing it:
 *   node scripts/make-icons.mjs
 * `sharp` comes with Next.js, so there is nothing to install.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url))
const svg = readFileSync(at('app/icon.svg'))

/** The logo centered on white, filling `share` of the width. White because iOS turns transparency black. */
async function icon(path, size, share) {
  const width = Math.round(size * share)
  const logo = await sharp(svg, { density: (72 * width) / 48 }).resize(width, width).png().toBuffer()
  await sharp({ create: { width: size, height: size, channels: 3, background: '#FFFFFF' } })
    .composite([{ input: logo }])
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(at(path))
  console.log(path)
}

await icon('public/icon-192.png', 192, 0.8)
await icon('public/icon-512.png', 512, 0.8)
// Android may crop this one to a circle 80% as wide, so the logo's corners must fit inside it.
await icon('public/icon-maskable-512.png', 512, 0.54)
await icon('app/apple-icon.png', 180, 0.7)
