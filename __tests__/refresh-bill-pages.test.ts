import { describe, it, expect, vi, beforeEach } from 'vitest'

const revalidatePath = vi.fn()
const findMany = vi.fn()
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => revalidatePath(p) }))
vi.mock('@/lib/prisma', () => ({ default: { bill: { findMany: (a: unknown) => findMany(a) } } }))

import { refreshBillPage, refreshBillPagesById } from '@/lib/data/refreshBillPages'

beforeEach(() => { revalidatePath.mockReset(); findMany.mockReset() })

describe('refreshBillPages', () => {
  it('marks the readable bill path stale', () => {
    refreshBillPage({ congress: '119', billType: 'HR', billNumber: '5304' })
    expect(revalidatePath).toHaveBeenCalledWith('/bills/119-hr-5304')
  })

  it('never throws (revalidatePath throws outside a request)', async () => {
    revalidatePath.mockImplementation(() => { throw new Error('static generation store missing') })
    expect(() => refreshBillPage({ congress: '119', billType: 'S', billNumber: '1' })).not.toThrow()
    findMany.mockRejectedValue(new Error('db down'))
    await expect(refreshBillPagesById(['a'])).resolves.toBeUndefined()
  })

  it('looks up each id once and skips empty ids without a query', async () => {
    await refreshBillPagesById([null, undefined, ''])
    expect(findMany).not.toHaveBeenCalled()

    findMany.mockResolvedValue([{ congress: '119', billType: 'S', billNumber: '2296' }])
    await refreshBillPagesById(['a', 'a', null])
    expect(findMany.mock.calls[0][0].where.id.in).toEqual(['a'])
    expect(revalidatePath).toHaveBeenCalledWith('/bills/119-s-2296')
  })
})
