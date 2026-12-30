import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import manifest from '@/app/manifest'

/** Width, height and color type from a PNG's header. Types 0, 2 and 3 have no alpha channel. */
function png(path: string) {
  const b = readFileSync(path)
  return { size: `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, colorType: b[25] }
}

it('the home-screen version opens on a page that works signed out', () => {
  expect(manifest().start_url).toBe('/')
})

it('every icon exists at the size the manifest claims', () => {
  const icons = manifest().icons ?? []
  expect(icons.map(i => i.purpose)).toContain('maskable')
  for (const i of icons) expect(png(`public${i.src}`).size, i.src).toBe(i.sizes)
})

it('the iPhone icon has no transparency, which iOS would show as black', () => {
  const icon = png('app/apple-icon.png')
  expect(icon.size).toBe('180x180')
  expect([0, 2, 3]).toContain(icon.colorType)
})

it('the install steps are readable signed out', () => {
  expect(readFileSync('middleware.ts', 'utf8')).toContain("'/add-to-home-screen'")
})
