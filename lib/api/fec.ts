import { summarizeRace, type FecElectionCandidate, type SenateRace } from '@/lib/data/senateRaces'

const FEC_BASE = 'https://api.open.fec.gov/v1'
const FEC_API_KEY = process.env.OPEN_FEC_API_KEY || 'DEMO_KEY'

export interface FECDonor {
  /**
   * The employer string an individual contributor self-reported to the FEC.
   * This is a GROUPING KEY, not a donor. The organization itself gave nothing:
   * corporations and unions may not contribute to federal candidates from their
   * treasuries at all.
   */
  employer: string
  /**
   * Sum of ITEMIZED CONTRIBUTIONS FROM INDIVIDUALS who named `employer`, to one
   * of the candidate's committees, over a whole election cycle. It is NOT money
   * given by that organization, and it has no connection to any particular bill.
   * Any UI showing this must say whose money it is — see
   * components/bills/WhosBehind.
   */
  total: number
  /** Number of itemized contributions summed into `total`. */
  count: number
}

export interface FECCommittee {
  committeeId: string
  name: string
  cycle: number
}

async function fecFetch<T>(
  path: string, params: Record<string, string> = {}, fresh = false,
): Promise<T | null> {
  const url = new URL(`${FEC_BASE}${path}`)
  url.searchParams.set('api_key', FEC_API_KEY)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)

  try {
    const res = await fetch(url.toString(), {
      // The syncs store what they read, so they skip Vercel's cache (each entry
      // is a metered write); page renders keep a 24h copy.
      ...(fresh ? { cache: 'no-store' as const } : { next: { revalidate: 86400 } }),
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return null
    return (await res.json()) as T // awaited, so a timeout mid-reply is caught below
  } catch {
    return null
  }
}

// FEC election cycles end in even years. Compute the current cycle dynamically.
function currentFECCycle(): string {
  const year = new Date().getFullYear()
  return String(year % 2 === 0 ? year : year + 1)
}

/**
 * Every Senate race in `cycle` (35 in 2026, specials included), each trimmed to
 * its top fundraisers — see lib/data/senateRaces.ts for what the FEC data can
 * and can't say. Returns null when the FEC can't be reached at all, so the page
 * says so instead of rendering an empty list; states whose own lookup failed
 * are listed in `missing`.
 */
export async function getSenateRaces(
  cycle: string = currentFECCycle(),
): Promise<{ races: SenateRace[]; missing: string[] } | null> {
  const search = await fecFetch<{ results: Array<{ state: string }> }>(
    '/elections/search/', { cycle, office: 'senate', per_page: '100' },
  )
  if (!search?.results?.length) return null

  const states = [...new Set(search.results.map(r => r.state))].sort()
  const results = await Promise.all(states.map(async state => {
    const data = await fecFetch<{ results: FecElectionCandidate[] }>('/elections/', {
      cycle, office: 'senate', state, election_full: 'true', sort: '-total_receipts', per_page: '20',
    })
    return { state, race: data ? summarizeRace(state, data.results ?? []) : null }
  }))

  return {
    races: results.flatMap(r => (r.race ? [r.race] : [])),
    missing: results.filter(r => !r.race).map(r => r.state),
  }
}

export async function getFECCommittees(fecCandidateId: string): Promise<FECCommittee[]> {
  return (await fetchPrincipalCommittees(fecCandidateId)) ?? []
}

/** Like getFECCommittees, but null when the FEC lookup failed (vs. found none). */
async function fetchPrincipalCommittees(fecCandidateId: string): Promise<FECCommittee[] | null> {
  const data = await fecFetch<{ results: Array<{ committee_id: string; name: string; cycles: number[] }> }>(
    `/candidate/${fecCandidateId}/committees/`,
    { per_page: '10', designation: 'P' } // principal committees
  )
  if (!data?.results) return null

  return data.results.map(r => ({
    committeeId: r.committee_id,
    name: r.name,
    // Guard against an empty cycles array: [] is truthy, so `|| fallback`
    // would not fire and Math.max(...[]) returns -Infinity.
    cycle: Math.max(
      ...(r.cycles?.length ? r.cycles : [Number(currentFECCycle())])
    ),
  }))
}

// FEC "employer" buckets that carry no funder signal (occupation status, not an
// organization). Without filtering these, "RETIRED" and "SELF-EMPLOYED" dominate
// every candidate's top-employer list and the panel looks meaningless.
const NON_EMPLOYER_BUCKETS = new Set([
  'NONE', 'NULL', 'N/A', 'NA', 'NOT EMPLOYED', 'UNEMPLOYED', 'RETIRED',
  'SELF-EMPLOYED', 'SELF EMPLOYED', 'SELF', 'HOMEMAKER', 'INFORMATION REQUESTED',
  'REQUESTED', 'BEST EFFORTS', 'DECLINED', 'REFUSED', 'NOT PROVIDED',
])

function isMeaningfulEmployer(employer: string | null | undefined): boolean {
  if (!employer) return false
  return !NON_EMPLOYER_BUCKETS.has(employer.trim().toUpperCase())
}

/** null = a lookup failed, which is not the same as "no donors reported". */
export async function getTopDonorsByEmployer(
  committeeId: string,
  cycle = currentFECCycle(),
  fresh = false,
): Promise<{ donors: FECDonor[]; cycle: string } | null> {
  // Try current cycle first, fall back to previous cycle.
  //
  // Returns the cycle the rows ACTUALLY came from, not the one requested. This
  // used to return the donor array alone, so a caller that fell back to the
  // previous cycle still labelled the figures with the current one — two-year-old
  // contributions captioned as this cycle's.
  for (const c of [cycle, String(Number(cycle) - 2)]) {
    const data = await fecFetch<{
      results: Array<{ employer: string; total: number; count: number }>
    }>('/schedules/schedule_a/by_employer/', {
      committee_id: committeeId,
      cycle: c,
      // Pull extra rows so we still have 8 real employers after dropping the
      // occupation-status buckets (RETIRED/SELF-EMPLOYED, etc.).
      per_page: '30',
      sort: '-total',
    }, fresh)
    // Stop here: going on to the previous cycle would pass off old figures as
    // the latest ones just because the FEC was briefly unreachable.
    if (!data?.results) return null

    const results = data.results.filter(r => isMeaningfulEmployer(r.employer))
    if (results.length > 0) {
      return {
        donors: results.slice(0, 8).map(r => ({
          employer: r.employer,
          total: r.total,
          count: r.count,
        })),
        cycle: c,
      }
    }
  }
  return { donors: [], cycle }
}

/**
 * The candidate ids for the office a member holds now. FEC candidate ids start
 * with the office: H (House), S (Senate), P (President). congress-legislators
 * lists a member's ids oldest first, so a senator who served in the House has
 * the H id first. Taking ids in that order made bill pages show donors to the
 * old House committee (or, once it closed, no donors at all). Falls back to
 * every id when none matches, e.g. an unknown chamber.
 */
export function currentOfficeFecIds(fecIds: string[], chamber: string | null | undefined): string[] {
  const c = chamber?.trim().toLowerCase()
  const prefix = c === 'senate' ? 'S' : c === 'house' ? 'H' : null
  if (!prefix) return [...fecIds]
  const matching = fecIds.filter(id => id.toUpperCase().startsWith(prefix))
  return matching.length > 0 ? matching : [...fecIds]
}

/** Committee ids, most recent cycle first, without duplicates. */
export function orderCommitteesNewestFirst(committees: FECCommittee[]): string[] {
  const sorted = [...committees].sort((a, b) => b.cycle - a.cycle)
  return [...new Set(sorted.map(c => c.committeeId))]
}

/**
 * Principal committees for the office the member holds now, newest first.
 * The first one is the committee whose donors the bill page shows.
 * Returns null if any FEC lookup failed, so callers keep what they have
 * instead of overwriting it with a partial list.
 */
export async function getCurrentPrincipalCommittees(
  fecIds: string[],
  chamber: string | null | undefined,
): Promise<string[] | null> {
  const committees: FECCommittee[] = []
  for (const fecId of currentOfficeFecIds(fecIds, chamber).slice(0, 2)) {
    const found = await fetchPrincipalCommittees(fecId)
    if (found === null) return null
    committees.push(...found)
  }
  return orderCommitteesNewestFirst(committees)
}

export async function getTopDonorsForCandidate(
  fecIds: string[],
  committeeIds: string[],
  chamber?: string | null,
): Promise<{ donors: FECDonor[]; cycle: string } | null> {
  if (!process.env.OPEN_FEC_API_KEY) return null

  // Prefer pre-fetched committeeIds (the sync stores the current office's
  // newest committee first); else resolve them for the office held now.
  let resolvedCommitteeIds = [...committeeIds]

  if (resolvedCommitteeIds.length === 0 && fecIds.length > 0) {
    resolvedCommitteeIds = (await getCurrentPrincipalCommittees(fecIds, chamber)) ?? []
  }

  if (resolvedCommitteeIds.length === 0) return null

  // Note: only the first principal committee is queried, so these are the top
  // employers behind one of the candidate's committees, not all of them.
  const top = await getTopDonorsByEmployer(resolvedCommitteeIds[0], currentFECCycle())
  if (!top || top.donors.length === 0) return null
  const { donors, cycle } = top

  // `cycle` is the cycle the rows came from, which may be the fallback rather
  // than the current one. Pass it through unchanged — the UI labels with it.
  return { donors, cycle }
}
