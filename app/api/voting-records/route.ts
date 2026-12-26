// app/api/voting-records/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { intParam } from '@/lib/utils/params';

// The filter menus change once a day at most. They were rebuilt on every
// request by reading every roll-call position in the table into memory
// (Prisma's `distinct` doesn't run in the database).
const filterOptions = unstable_cache(
  async (chamber: string) => {
    const [bills, states] = await Promise.all([
      prisma.bill.findMany({
        where: { congressVotes: { some: {} } },
        select: { id: true, title: true, billType: true, billNumber: true, congress: true },
        orderBy: { billType: 'asc' },
      }),
      prisma.representative.groupBy({ by: ['state'], where: { chamber }, orderBy: { state: 'asc' } }),
    ]);
    return { bills, states: states.map(s => s.state) };
  },
  ['voting-record-filters-v1'],
  { revalidate: 6 * 3600 },
);

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const chamber = searchParams.get('chamber') === 'House' ? 'House' : 'Senate';
  const party = searchParams.get('party') || '';
  const state = searchParams.get('state') || '';
  const position = searchParams.get('position') || '';
  const billId = searchParams.get('billId') || '';
  const page = intParam(searchParams.get('page'), { def: 1, max: 20_000 });
  const limit = intParam(searchParams.get('limit'), { def: 50, max: 100 });
  const offset = (page - 1) * limit;

  // Step 1: Get senators matching filters
  const repWhere: any = { chamber };
  if (party) repWhere.party = party;
  if (state) repWhere.state = state;

  const senators = await prisma.representative.findMany({
    where: repWhere,
    select: {
      bioguideId: true,
      fullName: true,
      firstName: true,
      lastName: true,
      party: true,
      state: true,
    },
  });

  const bioguideIds = senators.map(s => s.bioguideId);
  if (bioguideIds.length === 0) {
    return NextResponse.json({ votes: [], total: 0, page, limit, totalPages: 0, filterOptions: { bills: [], states: [] } });
  }

  // Build senator lookup map
  const senatorMap = new Map(senators.map(s => [s.bioguideId, s]));

  // Step 2: Get votes for those senators
  // Votes on bills themselves only; procedural roll calls (cloture, recommit,
  // motions to proceed) would otherwise be listed as a Yea/Nay on the bill.
  // See lib/data/voteKinds.ts.
  const voteWhere: any = { bioguideId: { in: bioguideIds }, kind: 'passage' };
  if (position) voteWhere.position = position;
  if (billId) voteWhere.billId = billId;

  const [rawVotes, total] = await Promise.all([
    prisma.congressVote.findMany({
      where: voteWhere,
      select: {
        id: true,
        bioguideId: true,
        billId: true,
        position: true,
        chamber: true,
        rollNumber: true,
        votedAt: true,
      },
      orderBy: { votedAt: 'desc' },
      skip: offset,
      take: limit,
    }),
    prisma.congressVote.count({ where: voteWhere }),
  ]);

  // Step 3: Get bills for those votes
  const billIds = [...new Set(rawVotes.map(v => v.billId).filter(Boolean))] as string[];
  const bills = billIds.length > 0
    ? await prisma.bill.findMany({
        where: { id: { in: billIds } },
        select: { id: true, title: true, billType: true, billNumber: true, congress: true },
      })
    : [];
  const billMap = new Map(bills.map(b => [b.id, b]));

  // Step 4: Join in memory
  const votes = rawVotes.map(v => ({
    id: v.id,
    position: v.position,
    chamber: v.chamber,
    rollNumber: v.rollNumber,
    votedAt: v.votedAt,
    representative: senatorMap.get(v.bioguideId) ?? null,
    bill: v.billId ? billMap.get(v.billId) ?? null : null,
  })).filter(v => v.representative && v.bill);

  return NextResponse.json({
    votes,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    filterOptions: await filterOptions(chamber),
  });
}
