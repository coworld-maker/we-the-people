import { NextRequest, NextResponse } from 'next/server'
import { BillService } from '@/lib/services/billService'
import { intParam } from '@/lib/utils/params'

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    
    const filters = {
      policyArea: searchParams.get('policyArea') || undefined,
      status: searchParams.get('status') || undefined,
      search: searchParams.get('search') || undefined,
      limit: intParam(searchParams.get('limit'), { def: 20, max: 100 }),
      offset: intParam(searchParams.get('offset'), { def: 0, min: 0, max: 100_000 }),
      // The API returns every measure; only the browse page trims ceremonial ones.
      includeCeremonial: true,
    }

    const result = await BillService.getBills(filters)
    
    return NextResponse.json(result)
  } catch (error) {
    console.error('Bills API error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch bills' },
      { status: 500 }
    )
  }
}
