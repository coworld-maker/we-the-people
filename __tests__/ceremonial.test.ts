import { describe, it, expect } from 'vitest'
import { isCeremonial } from '@/lib/data/ceremonial'

describe('isCeremonial', () => {
  it.each([
    ['HRES', 'Honoring the life and impact of Fiona the hippopotamus of the Cincinnati Zoo and Botanical Garden.'],
    ['SRES', 'A resolution expressing support for the designation of September 2026 as "National Prostate Cancer Awareness Month".'],
    ['SRES', 'A resolution recognizing the 60th anniversary of the University of Missouri Research Reactor.'],
    ['HRES', 'Supporting the designation of September 19, 2026, as "National Stillbirth Prevention and Awareness Day".'],
    ['SRES', 'A resolution designating July 2025 as "American Grown Flower and Foliage Month".'],
    ['HRES', 'Expressing support for the observance of December 4th as "Senior Scam Prevention Day".'],
  ])('%s %s', (type, title) => expect(isCeremonial(type, title)).toBe(true))

  it.each([
    // Bills and joint resolutions can carry law, whatever the title says.
    ['HR', 'Designating the facility of the United States Postal Service located at 1 Main Street as the "Jane Doe Post Office".'],
    ['SJRES', 'A joint resolution recognizing the authority of Congress.'],
    // Rules, procedure and political statements stay visible.
    ['HRES', 'Providing for consideration of the bill (H.R. 1) to provide for reconciliation.'],
    ['HRES', 'Condemning the attack on the Capitol.'],
    ['SRES', 'A resolution expressing the sense of the Senate that tariffs should be lowered.'],
    // The verb must open the title, not appear inside it.
    ['HRES', 'Calling on the Secretary to stop honoring expired permits.'],
  ])('not ceremonial: %s %s', (type, title) => expect(isCeremonial(type, title)).toBe(false))
})
