import { describe, it, expect } from 'vitest'
import {
  billSeoTitle, billSeoDescription, billJsonLd, jsonLdScript,
  reliableIntroducedDate, billLastModified, billSitemapPriority,
  billShareCard, SHARE_TITLE_MAX,
  type BillSeoInput,
} from '../lib/seo/billSeo'
import { lobbyingRegistrationsLabel } from '../lib/data/lobbyingLabel'

const base: BillSeoInput = {
  billType: 'S', billNumber: '123', congress: '119',
  title: 'Example Transparency Act of 2026', shortTitle: null, summary: null,
  sponsors: [{ firstName: 'Pat', lastName: 'Example', party: 'D', state: 'XX', bioguideId: 'E000001' }],
  status: 'in_committee', originChamber: 'Senate', policyArea: 'Government Operations and Politics',
  latestActionDate: new Date('2026-09-23T00:00:00Z'), introducedDate: new Date('2026-09-20T00:00:00Z'),
  lobbyingFirmCount: 12, lobbyingCountPartial: false,
}

describe('billSeoTitle', () => {
  it('leads with the bill number people search for', () => {
    expect(billSeoTitle(base)).toBe('S. 123: Example Transparency Act of 2026')
    expect(billSeoTitle({ ...base, billType: 'HR', billNumber: '5304' })).toBe('H.R. 5304: Example Transparency Act of 2026')
  })

  it('prefers the short title', () => {
    expect(billSeoTitle({ ...base, shortTitle: 'ETA' })).toBe('S. 123: ETA')
  })

  it('does not repeat a number the title already starts with', () => {
    expect(billSeoTitle({ ...base, title: 'S. 123 — a bill' })).toBe('S. 123 — a bill')
  })
})

describe('billSeoDescription', () => {
  it('is built from the bill facts when there is no summary', () => {
    expect(billSeoDescription({ ...base, policyArea: 'Taxation' })).toBe(
      'S. 123, sponsored by Sen. Pat Example (D-XX). In committee; latest action Sep 23, 2026. ' +
      'Named in 12 lobbying registrations. Taxation. Status, sponsors, votes and lobbying.',
    )
  })

  it('drops optional extras whole rather than cutting mid-sentence', () => {
    const area = 'Armed Forces and National Security and Related Matters'
    const d = billSeoDescription({ ...base, policyArea: area }) // the tagline no longer fits
    expect(d.length).toBeLessThanOrEqual(200)
    expect(d.endsWith(`${area}.`)).toBe(true)
    expect(d).not.toMatch(/…$/)
  })

  it('differs between bills, unlike the old boilerplate', () => {
    const other = billSeoDescription({ ...base, billNumber: '9', lobbyingFirmCount: 0, status: 'enacted' })
    expect(other).not.toBe(billSeoDescription(base))
    expect(other).not.toMatch(/lobbying registration/)
    expect(other).toMatch(/Became law/)
  })

  it('never promises an AI summary', () => {
    expect(billSeoDescription(base)).not.toMatch(/AI summary/i)
  })

  it('marks a partial lobbying count as a floor', () => {
    expect(billSeoDescription({ ...base, lobbyingFirmCount: 386, lobbyingCountPartial: true })).toMatch(/Named in 386\+ lobbying registrations\./)
  })

  it('handles a bill with no sponsors', () => {
    expect(billSeoDescription({ ...base, sponsors: [] })).toMatch(/^S\. 123, 119th Congress\./)
  })

  it('drops the Congress.gov title heading and decodes entities', () => {
    const d = billSeoDescription({
      ...base,
      summary: '<p><strong>Example Transparency Act of 2026</strong></p><p>This bill requires&nbsp;agencies to publish R&amp;D data.</p>',
    })
    expect(d).toBe('S. 123: This bill requires agencies to publish R&D data.')
  })

  it('uses the summary when there is one, stripped of HTML and clipped', () => {
    const d = billSeoDescription({ ...base, summary: '<p>This bill ' + 'does a thing '.repeat(40) + '</p>' })
    expect(d.startsWith('S. 123: This bill does a thing')).toBe(true)
    expect(d.length).toBeLessThanOrEqual(200)
    expect(d.endsWith('…')).toBe(true)
    expect(d).not.toMatch(/<p>/)
  })
})

describe('reliableIntroducedDate', () => {
  it('accepts a real (midnight UTC) date', () => {
    expect(reliableIntroducedDate(base)?.toISOString()).toBe('2026-09-20T00:00:00.000Z')
  })

  it('rejects a sync timestamp (has a time of day)', () => {
    expect(reliableIntroducedDate({ introducedDate: '2026-03-17T04:23:16.802Z', latestActionDate: null })).toBeNull()
  })

  it('rejects a date later than the latest action', () => {
    expect(reliableIntroducedDate({ introducedDate: '2026-03-17T00:00:00Z', latestActionDate: '2025-09-11T00:00:00Z' })).toBeNull()
  })
})

describe('billJsonLd', () => {
  it('describes the bill as schema.org Legislation', () => {
    const ld = billJsonLd({ ...base, id: 'abc' }, 'https://www.congress.gov/bill/119th-congress/senate-bill/123')
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Legislation',
      name: 'Example Transparency Act of 2026',
      legislationIdentifier: 'S. 123',
      legislationType: 'Senate Bill',
      legislationJurisdiction: 'US',
      url: 'https://www.democracyunlocked.com/bills/119-s-123',
      sameAs: 'https://www.congress.gov/bill/119th-congress/senate-bill/123',
      legislationDate: '2026-09-20',
      dateModified: '2026-09-23',
      sponsor: { '@type': 'Person', name: 'Pat Example' },
    })
  })

  it('leaves out an unreliable introduced date and missing sponsor', () => {
    const ld = billJsonLd({ ...base, id: 'abc', sponsors: [], introducedDate: '2026-03-17T04:23:16Z' })
    expect(ld).not.toHaveProperty('legislationDate')
    expect(ld).not.toHaveProperty('sponsor')
  })

  it('escapes </script> so a title cannot break out of the tag', () => {
    const s = jsonLdScript(billJsonLd({ ...base, id: 'abc', title: '</script><script>alert(1)</script>' }))
    expect(s).not.toContain('</script>')
    expect(JSON.parse(s).name).toBe('</script><script>alert(1)</script>')
  })
})

describe('sitemap helpers', () => {
  it('uses the latest action, not our sync time, as lastmod', () => {
    expect(billLastModified(base)?.toISOString()).toBe('2026-09-23T00:00:00.000Z')
    expect(billLastModified({ latestActionDate: null, introducedDate: '2026-03-17T04:23:16Z' })).toBeUndefined()
  })

  it('ranks ceremonial resolutions lower', () => {
    expect(billSitemapPriority('SRES')).toBe(0.3)
    expect(billSitemapPriority('HCONRES')).toBe(0.3)
    expect(billSitemapPriority('HR')).toBe(0.6)
    expect(billSitemapPriority('SJRES')).toBe(0.6)
  })
})

describe('lobbyingRegistrationsLabel', () => {
  it('counts registrations, not firms', () => {
    expect(lobbyingRegistrationsLabel(1)).toBe('1 lobbying registration')
    expect(lobbyingRegistrationsLabel(12)).toBe('12 lobbying registrations')
  })
  it('marks a partial count as a floor', () => {
    expect(lobbyingRegistrationsLabel(1, true)).toBe('1+ lobbying registrations')
    expect(lobbyingRegistrationsLabel(250, true)).toBe('250+ lobbying registrations')
  })
})

describe('billShareCard', () => {
  it('carries only facts from the record', () => {
    expect(billShareCard(base)).toEqual({
      code: 'S. 123',
      kind: 'Senate Bill',
      congress: '119th Congress',
      title: 'Example Transparency Act of 2026',
      status: 'In committee',
      latestAction: 'Latest action Sep 23, 2026',
      whereItStands: null,
      sponsor: 'Sponsored by Sen. Pat Example (D-XX)',
      lobbying: 'Named in 12 lobbying registrations',
    })
  })
  it('omits missing facts instead of inventing them', () => {
    const card = billShareCard({ ...base, sponsors: [], latestActionDate: null, lobbyingFirmCount: 0, status: null })
    expect(card.sponsor).toBeNull()
    expect(card.latestAction).toBeNull()
    expect(card.lobbying).toBeNull()
    expect(card.status).toBe('Introduced')
  })
  it('says where the bill stands, from the latest action text', () => {
    expect(billShareCard({ ...base, latestActionText: 'Read twice and referred to the Committee on Finance.' }).whereItStands)
      .toBe('Waiting in the Senate Finance Committee.')
    expect(billShareCard({ ...base, latestActionText: 'Some phrasing no rule covers.' }).whereItStands).toBeNull()
  })
  it('clips very long titles', () => {
    const card = billShareCard({ ...base, title: 'A'.repeat(400) })
    expect(card.title.length).toBeLessThanOrEqual(SHARE_TITLE_MAX)
  })
})
