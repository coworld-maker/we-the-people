import { NextResponse } from 'next/server'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { runAlerts } from '@/lib/data/alerts'

export const maxDuration = 60

/**
 * POST — daily alerts in the bell (CRON_SECRET), after the overnight sync.
 * `?dry=1` writes nothing and returns the text of each alert with a head count.
 * Safe to re-run: nobody gets the same alert twice.
 */
export async function POST(req: Request) {
  if (!checkSyncAuth(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const dry = new URL(req.url).searchParams.get('dry')
  try {
    // Anything but an explicit 0 is a dry run, so a typo like ?dry=yes can't send.
    return NextResponse.json(await runAlerts({ dryRun: dry !== null && dry !== '0' }))
  } catch (e) {
    console.error('[alerts] run failed:', (e as Error)?.message?.slice(0, 500))
    return NextResponse.json({ error: 'Alerts failed. It is safe to run again.' }, { status: 500 })
  }
}
