import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { buildBillData } from '@/lib/data/billImport'

const detail = {
  title: 'A joint resolution providing for congressional disapproval',
  introducedDate: '2025-03-04',
  originChamber: 'Senate',
  latestAction: { actionDate: '2025-04-02', text: 'Passed Senate without amendment by Yea-Nay Vote. 51 - 48.' },
  policyArea: { name: 'Energy' },
  sponsors: [{ bioguideId: 'X000001', firstName: 'Pat', lastName: 'Doe', party: 'R', state: 'TX' }],
}

describe('buildBillData', () => {
  it('maps a Congress.gov detail to a Bill row', async () => {
    const d = await buildBillData(detail, '119', 'SJRES', '84')
    expect(d).toMatchObject({
      congress: '119', billType: 'SJRES', billNumber: '84',
      originChamber: 'Senate', policyArea: 'Energy', status: 'passed_chamber',
      latestActionText: detail.latestAction.text,
    })
    expect(d.introducedDate.toISOString().slice(0, 10)).toBe('2025-03-04')
    expect(d.sponsors).toHaveLength(1)
    expect('summary' in d).toBe(false) // never blanks a stored summary
  })

  it('refuses a detail with no introduction date rather than inventing one', async () => {
    await expect(buildBillData({ ...detail, introducedDate: undefined }, '119', 'SJRES', '84')).rejects.toThrow(/introducedDate/)
  })
})
