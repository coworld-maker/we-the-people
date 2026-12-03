// app/api/sync-bills/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { checkSyncAuth } from '@/lib/auth/syncAuth'
import { normalizeBillStatus, maxStatus, statusFromHistory, statusRank } from '@/lib/bill-status'

const CONGRESS_API_BASE = 'https://api.congress.gov/v3'
const API_KEY = process.env.CONGRESS_API_KEY

async function fetchBills(congress: number, limit: number, offset: number, policyArea?: string, fromDateTime?: string) {
  let url = `${CONGRESS_API_BASE}/bill/${congress}?limit=${limit}&offset=${offset}&sort=updateDate+desc&api_key=${API_KEY}&format=json`
  if (policyArea) url += `&policyArea=${encodeURIComponent(policyArea)}`
  // Only bills Congress.gov changed since then. The nightly workflow pages
  // through this window instead of taking the first 50: on busy days hundreds
  // of bills change, and the rest used to go stale for months (375 found
  // 2026-12-03, incl. 22 enacted bills still showing "Received in the Senate").
  if (fromDateTime) url += `&fromDateTime=${encodeURIComponent(fromDateTime)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Congress API error: ${res.status} - ${await res.text()}`)
  const data = await res.json()
  return data.bills ?? []
}

async function fetchBillDetails(congress: number, billType: string, billNumber: string) {
  try {
    const url = `${CONGRESS_API_BASE}/bill/${congress}/${billType.toLowerCase()}/${billNumber}?api_key=${API_KEY}&format=json`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    return data.bill ?? null
  } catch {
    return null
  }
}

// A latest action like "Motion to reconsider laid on the table Agreed to
// without objection." is the procedural tail after a floor vote: it names no
// stage, so on its own it reads as "introduced". An existing row keeps its
// stored status (maxStatus), but a bill first seen at that point — three House
// resolutions after the Nov 2026 outage — was stored as Introduced although
// the House had agreed to it. For those, read the full action history.
const STAGELESS_TAIL = /motion to reconsider|laid on the table/i

async function fetchActionTexts(congress: number, billType: string, billNumber: string): Promise<string[] | null> {
  try {
    const url = `${CONGRESS_API_BASE}/bill/${congress}/${billType.toLowerCase()}/${billNumber}/actions?limit=250&api_key=${API_KEY}&format=json`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    return (data.actions ?? []).map((a: any) => a?.text).filter((t: unknown): t is string => typeof t === 'string')
  } catch {
    return null
  }
}


export async function POST(req: NextRequest) {
  if (!checkSyncAuth(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (!API_KEY) {
    return NextResponse.json({ error: 'CONGRESS_API_KEY not configured' }, { status: 500 })
  }

  const body = await req.json().catch(() => ({}))
  const congress = body.congress ?? 119
  const limit = Math.min(body.limit ?? 50, 250)
  const offset = body.offset ?? 0
  const policyArea = body.policyArea
  // Congress.gov wants YYYY-MM-DDTHH:MM:SSZ; anything else is refused rather
  // than silently widening the sync to every bill.
  const fromDateTime: string | undefined = body.fromDateTime
  if (fromDateTime !== undefined && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(String(fromDateTime))) {
    return NextResponse.json({ error: 'fromDateTime must look like 2026-12-01T00:00:00Z' }, { status: 400 })
  }

  let bills: any[]
  try {
    bills = await fetchBills(congress, limit, offset, policyArea, fromDateTime)
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }

  let created = 0
  let updated = 0
  let failed = 0
  const errors: any[] = []

  for (const bill of bills) {
    try {
      // Congress API list-level uses: type, number, congress, title, introducedDate
      const billType = (bill.type ?? bill.billType ?? 'HR').toUpperCase()
      const billNumber = String(bill.number ?? bill.billNumber ?? '')
      const billCongress = String(bill.congress ?? congress)

      if (!billNumber) throw new Error('Missing bill number')

      // Fetch full details for richer data (sponsors, policyArea, etc.)
      // The list item has no sponsors or introducedDate, so writing it in place
      // of the detail used to stamp the sync time as the introduction date and
      // wipe the sponsors — on existing rows too (1,117 bills, backfilled
      // 2026-12-03). If the detail fetch fails, skip; the next run retries.
      const src = await fetchBillDetails(Number(billCongress), billType, billNumber)
      if (!src) throw new Error('Bill detail fetch failed; skipped so stored data is kept')
      if (!src.introducedDate) throw new Error('Detail has no introducedDate; skipped')
      const introducedDate = new Date(src.introducedDate)
      const origin = src.originChamber ?? bill.originChamber
      let status = normalizeBillStatus(src.latestAction?.text, src.laws, origin)
      if (STAGELESS_TAIL.test(src.latestAction?.text ?? '') && statusRank(status) < statusRank('passed_chamber')) {
        const texts = await fetchActionTexts(Number(billCongress), billType, billNumber)
        if (texts?.length) status = maxStatus(status, statusFromHistory(texts, src.laws, origin))
      }

      const data = {
        congress: billCongress,
        billType,
        billNumber,
        title: src.title ?? bill.title ?? 'Untitled',
        // NOT a Congress.gov field. Verified against the live API: the bill
        // object exposes `title`, `titles` (a sub-resource link), and no
        // `shortTitle` — so the sync used to write null, which is why the
        // column is empty on most rows. It's now left out entirely so a
        // popular name set by hand (H.R. 1 → "One Big Beautiful Bill Act",
        // whose official title is only the reconciliation wording) survives
        // re-syncs. Search matches it; the list shows it in place of `title`.
        // Only write a summary Congress.gov actually returned — a missing one
        // must not erase a stored official summary (see H.R. 1).
        ...(src.summaries?.[0]?.text ? { summary: src.summaries[0].text } : {}),
        introducedDate,
        latestActionDate: src.latestAction?.actionDate
          ? new Date(src.latestAction.actionDate)
          : null,
        latestActionText: src.latestAction?.text ?? null,
        status,
        originChamber: src.originChamber ?? bill.originChamber ?? 'House',
        policyArea: src.policyArea?.name ?? bill.policyArea?.name ?? null,
        subjects: [],
        sponsors: src.sponsors?.length
          ? src.sponsors.map((s: any) => ({
              bioguideId: s.bioguideId ?? '',
              firstName: s.firstName ?? '',
              lastName: s.lastName ?? '',
              party: s.party ?? '',
              state: s.state ?? '',
            }))
          : [],
        cosponsors: Prisma.JsonNull,
        actions: Prisma.JsonNull,
      }

      const existing = await prisma.bill.findUnique({
        where: {
          congress_billType_billNumber: {
            congress: data.congress,
            billType: data.billType,
            billNumber: data.billNumber,
          },
        },
        select: { id: true, status: true },
      })

      if (existing) {
        // Never demote: a procedural latest action can read like an earlier stage.
        await prisma.bill.update({
          where: { id: existing.id },
          data: { ...data, status: maxStatus(existing.status, data.status) },
        })
        updated++
      } else {
        await prisma.bill.create({ data })
        created++
      }

      await new Promise(r => setTimeout(r, 150))
    } catch (err: any) {
      failed++
      errors.push({
        bill: `${bill.type ?? '?'}${bill.number ?? '?'}`,
        error: err.message,
      })
    }
  }

  return NextResponse.json({
    success: true,
    congress,
    billsFetched: bills.length,
    // A full page means there may be more: the workflow asks for offset+limit.
    limit,
    offset,
    created,
    updated,
    failed,
    sampleErrors: errors.slice(0, 3),
  })
}
