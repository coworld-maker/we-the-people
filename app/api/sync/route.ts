import { NextRequest, NextResponse } from 'next/server'
import { BillService } from '@/lib/services/billService'
import { checkSyncAuth } from '@/lib/auth/syncAuth'

/**
 * POST — pull the 50 most recently changed bills. Needs CRON_SECRET, like every
 * other sync route: any signed-in member could start it before, by GET as well,
 * and use up the Congress.gov allowance. The nightly job uses /api/sync-bills;
 * nothing on the site calls this one.
 */
export async function POST(request: NextRequest) {
  if (!checkSyncAuth(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const result = await BillService.syncBills()
    return NextResponse.json({
      success: true,
      message: `Synced ${result.count} bills`,
      count: result.count
    })
  } catch (error) {
    console.error('Sync API error:', error)
    return NextResponse.json(
      { error: 'Failed to sync bills' },
      { status: 500 }
    )
  }
}
