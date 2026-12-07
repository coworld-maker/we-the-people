import { describe, it, expect } from 'vitest'
import {
  tokens, acronym, shortlistBills, buildLinkPrompt, parseLinkReply, checkPick, type LinkCandidate,
} from '@/lib/news-bill-link'

const bill = (code: string, name: string, summary: string | null = null, introducedDate = '2025-03-01T00:00:00Z'): LinkCandidate => ({
  id: `id-${code}`, code, label: code, name, summary, status: 'in_committee',
  latestAction: null, latestActionDate: null, introducedDate,
})

// A small field like the real one: a few distinctive bills among filler.
const filler = Array.from({ length: 40 }, (_, i) =>
  bill(`HR${9000 + i}`, `Health Care Access Improvement Act ${i}`, 'Expands health programs for veterans and families'))
const field = [
  bill('HR2347', 'Bipartisan American Affordability and Jobs Act of 2026', 'Bill speeds up federal permits for energy and infrastructure projects'),
  bill('HR185', 'Epstein Files Transparency Act II', 'Strengthens requirements for DOJ to disclose records'),
  bill('HR11142', 'Stop Insider Trading Act', 'Congress members cannot buy stocks'),
  bill('HR11235', 'Stop Insider Trading Act', 'Members, the President and justices cannot buy stocks'),
  bill('HR11202', 'End Flock Abuse Act', 'Requires a warrant before accessing license plate readers'),
  ...filler,
]

describe('tokens / acronym', () => {
  it('stems so "permitting" and "permits" meet, and drops filler', () => {
    expect(tokens('permitting reform')).toEqual(['permit'])
    expect(tokens('federal permits')).toEqual(['permit'])
    expect(tokens('Senate passes landmark bill')).toEqual([])
  })
  it('builds the acronym coverage uses', () => {
    expect(acronym('Bipartisan American Affordability and Jobs Act of 2026')).toEqual(['baaja'])
    expect(acronym('Tax Act')).toEqual([])
  })
})

describe('shortlistBills', () => {
  it('finds the bill a story describes', () => {
    expect(shortlistBills('Senate approves bill to compel release of more Epstein files', field)[0].code).toBe('HR185')
    expect(shortlistBills('BAAJA becomes law', field).map(c => c.code)).toEqual(['HR2347'])
  })
  it('returns nothing for stories about people or hearings', () => {
    expect(shortlistBills("Chuck Schumer won't seek reelection in 2028", field)).toEqual([])
    expect(shortlistBills('Warren Buffett dies at 96', field)).toEqual([])
  })
})

describe('parseLinkReply', () => {
  const sl = field.slice(0, 3)
  it('accepts only shortlisted codes', () => {
    expect(parseLinkReply('{"bill": "HR185"}', sl)?.id).toBe('id-HR185')
    expect(parseLinkReply('Sure! {"bill":"H.R. 185"}', sl)?.id).toBe('id-HR185')
    expect(parseLinkReply('{"bill": "HR99999"}', sl)).toBeNull()
    expect(parseLinkReply('{"bill": null}', sl)).toBeNull()
    expect(parseLinkReply('no idea', sl)).toBeNull()
  })
})

describe('checkPick', () => {
  const story = { publishedAt: '2026-12-05T12:00:00Z' }
  it('drops a pick when another shortlisted bill has the same name', () => {
    const sl = [field[2], field[3]]
    expect(checkPick(field[3], sl, story)).toEqual({ pick: null, dropped: 'look-alike' })
    expect(checkPick(field[3], [field[3]], story).pick?.code).toBe('HR11235')
  })
  it('drops a bill introduced after the story', () => {
    const later = bill('S1', 'Future Act', null, '2026-12-20T00:00:00Z')
    expect(checkPick(later, [later], story)).toEqual({ pick: null, dropped: 'date' })
  })
})

describe('buildLinkPrompt', () => {
  it('lists each bill with status, and strips HTML from the summary', () => {
    const p = buildLinkPrompt({ title: 'BAAJA becomes law', description: '<p>The permitting <b>bill</b></p>' }, [field[0]])
    expect(p).toContain('Summary: The permitting bill')
    expect(p).toContain('1. HR2347 (HR2347): Bipartisan American Affordability')
    expect(p).toContain('Status: in_committee')
  })
})
